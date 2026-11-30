import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config } from "@/app/config";
import { ImodelPickerDialog } from "@/ui/ImodelPickerDialog";
import { listImodels, listItwins } from "@/providers/bentley/discovery";
import { getLatestCompletedExport } from "@/providers/bentley/meshExport";
import { getRealityDataLease, listRealityData } from "@/providers/bentley/realityData";

vi.mock("@/app/config", () => ({
  config: {
    VITE_BENTLEY_CLIENT_ID: "test-client",
    VITE_BENTLEY_REDIRECT_URI: "http://127.0.0.1:5173/auth-callback.html",
  },
}));
vi.mock("@/providers/bentley/auth", () => ({
  restoreBentleySession: async () => ({ accessToken: "test-token", accountKey: "iss|sub", epoch: 1 }),
  disconnectBentley: vi.fn(),
  connectBentley: vi.fn(),
}));
vi.mock("@/providers/bentley/discovery", () => ({ listItwins: vi.fn(), listImodels: vi.fn() }));
vi.mock("@/providers/bentley/meshExport", () => ({ getLatestCompletedExport: vi.fn() }));
vi.mock("@/providers/bentley/realityData", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/bentley/realityData")>();
  return {
    ...actual,
    listRealityData: vi.fn(),
    getRealityDataLease: vi.fn(),
  };
});
vi.mock("@/providers/bentley/accessLease", () => ({
  resolveMeshLease: () => ({ tilesetUrl: "https://storage.example/tileset.json", containerUrl: new URL("https://storage.example/") }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  (config as { VITE_BENTLEY_CLIENT_ID?: string }).VITE_BENTLEY_CLIENT_ID = "test-client";
});

describe("Bentley model picker", () => {
  it("lists iTwins, searches iModels in the selected iTwin, and reports missing 3D exports", async () => {
    vi.mocked(listItwins).mockResolvedValue({
      data: { iTwins: Array.from({ length: 11 }, (_, index) => ({ id: `itwin-${index}`, displayName: `Project ${index}` })) },
      next: null,
    });
    vi.mocked(listImodels).mockResolvedValue({
      data: { iModels: Array.from({ length: 11 }, (_, index) => ({ id: `model-${index}`, name: `Rail alignment ${index}`, iTwinId: "itwin-10" })) },
      next: null,
    });
    vi.mocked(listRealityData).mockResolvedValue({ data: { realityData: [] }, next: null });
    vi.mocked(getLatestCompletedExport).mockResolvedValue(null);

    render(<ImodelPickerDialog open onClose={vi.fn()} onSelectModel={vi.fn()} />);

    const itwins = await screen.findByRole("region", { name: "iTwins" });
    const models = screen.getByRole("region", { name: "iModels" });
    await screen.findByRole("button", { name: "Project 0" });
    expect(within(itwins).getAllByRole("button", { name: /^Project/ })).toHaveLength(11);
    expect(within(models).getByRole("searchbox", { name: "Search iModels" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Project 10" }));
    await within(models).findByRole("button", { name: /Rail alignment 10/ });
    expect(within(models).getAllByRole("button", { name: /Rail alignment/ })).toHaveLength(11);
    expect(screen.getByRole("button", { name: "Project 10" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(within(models).getByRole("searchbox"), { target: { value: "missing" } });
    expect(within(models).getByText("No matching iModels.")).toBeVisible();

    fireEvent.change(within(models).getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(within(models).getByRole("button", { name: /Rail alignment 10/ }));
    await waitFor(() => expect(getLatestCompletedExport).toHaveBeenCalledWith(expect.anything(), "model-10"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No completed 3D visualization");
  });

  it("loads a selected iModel when a completed 3D Tiles export exists", async () => {
    const onSelectModel = vi.fn();
    const onClose = vi.fn();
    vi.mocked(listItwins).mockResolvedValue({
      data: { iTwins: [{ id: "itwin-1", displayName: "Bridge Project" }] },
      next: null,
    });
    vi.mocked(listImodels).mockResolvedValue({
      data: { iModels: [{ id: "model-1", name: "Main Bridge", iTwinId: "itwin-1" }] },
      next: null,
    });
    vi.mocked(listRealityData).mockResolvedValue({ data: { realityData: [] }, next: null });
    vi.mocked(getLatestCompletedExport).mockResolvedValue({
      id: "export-1",
      iModelId: "model-1",
      changesetId: "cs-1",
      meshUrl: "https://storage.example/container?sig=abc",
    });

    render(<ImodelPickerDialog open onClose={onClose} onSelectModel={onSelectModel} />);

    fireEvent.click(await screen.findByRole("button", { name: "Bridge Project" }));
    fireEvent.click(await screen.findByRole("button", { name: /Main Bridge/ }));

    await waitFor(() => expect(onSelectModel).toHaveBeenCalledWith(
      "Main Bridge",
      "imodel",
      expect.objectContaining({ tilesetUrl: "https://storage.example/tileset.json" }),
    ));
    expect(onClose).toHaveBeenCalled();
  });

  it("filters reality data to Cesium3DTiles and loads a selected reality model", async () => {
    const onSelectModel = vi.fn();
    const onClose = vi.fn();
    vi.mocked(listItwins).mockResolvedValue({
      data: { iTwins: [{ id: "itwin-1", displayName: "Bridge Project" }] },
      next: null,
    });
    vi.mocked(listImodels).mockResolvedValue({ data: { iModels: [] }, next: null });
    vi.mocked(listRealityData).mockResolvedValue({
      data: {
        realityData: [
          { id: "rd-1", iTwinId: "itwin-1", displayName: "Bridge Mesh", type: "Cesium3DTiles" },
          { id: "rd-2", iTwinId: "itwin-1", displayName: "Raw Scan", type: "OPC" },
        ],
      },
      next: null,
    });
    vi.mocked(getRealityDataLease).mockResolvedValue({
      tilesetUrl: "https://storage.example/rd/Scene/Production_1.json?sig=xyz",
      containerUrl: new URL("https://storage.example/rd?sig=xyz"),
    });

    render(<ImodelPickerDialog open onClose={onClose} onSelectModel={onSelectModel} />);

    fireEvent.click(await screen.findByRole("button", { name: "Bridge Project" }));
    fireEvent.click(await screen.findByRole("tab", { name: /Reality Models \(1\)/ }));

    expect(screen.queryByRole("button", { name: /Raw Scan/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /Bridge Mesh/ }));

    await waitFor(() => expect(getRealityDataLease).toHaveBeenCalledWith(expect.anything(), "itwin-1", "rd-1"));
    await waitFor(() => expect(onSelectModel).toHaveBeenCalledWith(
      "Bridge Mesh",
      "realityData",
      expect.objectContaining({ tilesetUrl: "https://storage.example/rd/Scene/Production_1.json?sig=xyz" }),
    ));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows Bentley setup instructions with portal link and Open .env button when unconfigured", async () => {
    (config as { VITE_BENTLEY_CLIENT_ID?: string }).VITE_BENTLEY_CLIENT_ID = undefined;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, created: true }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ImodelPickerDialog open onClose={vi.fn()} onSelectModel={vi.fn()} />);

    const portalLink = screen.getByRole("link", { name: "Bentley Developer Portal (My Apps)" });
    expect(portalLink).toHaveAttribute("href", "https://developer.bentley.com/my-apps");
    expect(screen.getByText("http://127.0.0.1:5173/auth-callback.html")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Open .env" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/__open-env", { method: "POST" }));
    expect(await screen.findByText(/Created \.env from \.env\.example and opened it/)).toBeVisible();
  });
});
