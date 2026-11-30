import { beforeEach, describe, expect, it, vi } from "vitest";
import { listImodels, listItwins } from "@/providers/bentley/discovery";
import { getLatestCompletedExport } from "@/providers/bentley/meshExport";
import { getRealityDataLease, isCesiumRealityData, listRealityData } from "@/providers/bentley/realityData";
import { resolveMeshLease, resolveRealityDataLease, trustedChildUrl } from "@/providers/bentley/accessLease";
import type { BentleySession } from "@/providers/bentley/auth";

const session: BentleySession = { accessToken: "bentley-token", accountKey: "issuer|subject", epoch: 1 };

describe("Bentley read-only provider contracts", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));

  it("uses the documented discovery media types and pagination URLs", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ iTwins: [{ id: "123e4567-e89b-12d3-a456-426614174000", displayName: "Project" }], _links: { next: { href: "https://api.bentley.com/itwins/?page=2" } } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ iModels: [{ id: "223e4567-e89b-12d3-a456-426614174000", name: "Building", iTwinId: "123e4567-e89b-12d3-a456-426614174000" }] })));
    const itwinPage = await listItwins(session);
    expect(itwinPage.next).toContain("page=2");
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({
      Accept: "application/vnd.bentley.itwin-platform.v1+json",
      "X-Max-Return": "1000",
    });
    const imodelPage = await listImodels(session, "123e4567-e89b-12d3-a456-426614174000");
    expect(imodelPage.data.iModels).toHaveLength(1);
    expect(vi.mocked(fetch).mock.calls[1][1]?.headers).toMatchObject({
      Accept: "application/vnd.bentley.itwin-platform.v2+json",
      Prefer: "return=representation",
    });
    expect(vi.mocked(fetch).mock.calls[1][1]?.headers).not.toHaveProperty("X-Max-Return");
  });

  it("selects only a completed pinned export and accepts an empty initial changeset", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      exports: [
        {
          id: "pending",
          status: "IN_PROGRESS",
          request: { iModelId: "123e4567-e89b-12d3-a456-426614174000", exportType: "3DTiles", changesetId: "v2" },
          _links: { mesh: { href: "https://storage.example/container?sig=temporary" } },
        },
        {
          id: "complete",
          status: "Complete",
          request: { iModelId: "123e4567-e89b-12d3-a456-426614174000", exportType: "3DTiles", changesetId: "" },
          _links: { mesh: { href: "https://storage.example/container?sig=temporary" } },
        },
      ],
    })));
    const result = await getLatestCompletedExport(session, "123e4567-e89b-12d3-a456-426614174000");
    expect(result).toMatchObject({ id: "complete", changesetId: "" });
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).toMatchObject({
      Accept: "application/vnd.bentley.itwin-platform.v1+json",
      Prefer: "return=representation",
    });
  });

  it("preserves same-container SAS data and rejects untrusted child resources", () => {
    const lease = resolveMeshLease("https://storage.example/container?sig=temporary");
    expect(lease.tilesetUrl).toContain("tileset.json?sig=temporary");
    expect(trustedChildUrl(lease, "content.b3dm")).toContain("sig=temporary");
    expect(() => trustedChildUrl(lease, "https://evil.example/tile.b3dm")).toThrow();
  });

  it("lists reality data, filters Cesium3DTiles, and resolves rootDocument with SAS access", async () => {
    const iTwinId = "123e4567-e89b-12d3-a456-426614174000";
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({
        realityData: [
          { id: "rd-1", displayName: "City Mesh", type: "Cesium3DTiles" },
          { id: "rd-2", displayName: "Point Cloud", type: "OPC" },
        ],
        _links: { next: { href: "https://api.bentley.com/reality-management/reality-data?continuationToken=abc" } },
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        realityData: { id: "rd-1", rootDocument: "Scene/Production_1.json", type: "Cesium3DTiles" },
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        _links: { containerUrl: { href: "https://storage.example/reality-container?sv=2024&sig=secret" } },
      })));

    const page = await listRealityData(session, iTwinId);
    expect(page.next).toContain("continuationToken=abc");
    expect(page.data.realityData).toHaveLength(2);
    expect(page.data.realityData.filter(isCesiumRealityData)).toEqual([
      { id: "rd-1", iTwinId, displayName: "City Mesh", type: "Cesium3DTiles" },
    ]);

    const lease = await getRealityDataLease(session, iTwinId, "rd-1");
    expect(lease.tilesetUrl).toBe("https://storage.example/reality-container/Scene/Production_1.json?sv=2024&sig=secret");
    expect(() => resolveRealityDataLease("https://storage.example/container?sig=ok", "../../escape.json")).toThrow();
  });
});
