import { z } from "zod";
import { safeError } from "@/errors/safeError";
import type { BentleySession } from "./auth";

const exportsSchema = z.object({
  exports: z.array(z.object({
    id: z.string().min(1).max(256),
    status: z.string().min(1).max(64),
    request: z.object({
      iModelId: z.string().uuid(),
      exportType: z.string(),
      changesetId: z.string().max(256),
    }),
    _links: z.object({ mesh: z.object({ href: z.string().url() }).optional() }).optional(),
  })),
});

export type MeshExport = {
  id: string;
  iModelId: string;
  changesetId: string;
  meshUrl: string;
};

export async function getLatestCompletedExport(session: BentleySession, iModelId: string): Promise<MeshExport | null> {
  if (!z.string().uuid().safeParse(iModelId).success) throw safeError("BENTLEY_INVALID_IMODEL", "mesh-export", "The selected iModel identifier is invalid.", { provider: "bentley" });
  const url = new URL("/mesh-export/", "https://api.bentley.com");
  url.searchParams.set("iModelId", iModelId);
  url.searchParams.set("exportType", "3DTiles");
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      Accept: "application/vnd.bentley.itwin-platform.v1+json",
      Prefer: "return=representation",
    },
  });
  if (!response.ok) throw safeError("BENTLEY_EXPORT_LOOKUP_FAILED", "mesh-export", "The iModel visualization status could not be checked.", { provider: "bentley", httpStatus: response.status });
  const result = exportsSchema.safeParse(await response.json());
  if (!result.success) throw safeError("BENTLEY_INVALID_EXPORT", "mesh-export", "Bentley returned invalid visualization metadata.", { provider: "bentley" });
  const selected = result.data.exports.find((item) =>
    item.request.iModelId.toLowerCase() === iModelId.toLowerCase() &&
    item.request.exportType.toLowerCase() === "3dtiles" &&
    ["complete", "completed"].includes(item.status.toLowerCase()) &&
    item._links?.mesh?.href,
  );
  if (!selected?._links?.mesh?.href) return null;
  return {
    id: selected.id,
    iModelId: selected.request.iModelId,
    changesetId: selected.request.changesetId,
    meshUrl: selected._links.mesh.href,
  };
}
