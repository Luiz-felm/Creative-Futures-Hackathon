import { z } from "zod";
import { safeError } from "@/errors/safeError";
import { resolveRealityDataLease, type AccessLease } from "./accessLease";
import type { BentleySession } from "./auth";

const API_ORIGIN = "https://api.bentley.com";
const ACCEPT_V1 = "application/vnd.bentley.itwin-platform.v1+json";

export type RealityDataItem = {
  id: string;
  iTwinId: string;
  displayName: string;
  type: string;
};

const realityDataListSchema = z.object({
  realityData: z.array(
    z.object({
      id: z.string().min(1),
      displayName: z.string().optional(),
      type: z.string().optional(),
    }),
  ).default([]),
  _links: z.object({ next: z.object({ href: z.string().url() }).optional() }).optional(),
});

const realityDataDetailsSchema = z.object({
  realityData: z.object({
    id: z.string().min(1),
    rootDocument: z.string().optional(),
    type: z.string().optional(),
  }).optional(),
});

const readAccessSchema = z.object({
  _links: z.object({
    containerUrl: z.object({ href: z.string().url() }).optional(),
  }).optional(),
});

export function isCesiumRealityData(item: Pick<RealityDataItem, "type">): boolean {
  return item.type.toLowerCase().startsWith("cesium3dtiles");
}

async function fetchRealityJson<T>(
  session: BentleySession,
  url: string,
  schema: z.ZodType<T>,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  const parsedUrl = new URL(url, API_ORIGIN);
  if (parsedUrl.origin !== API_ORIGIN) {
    throw safeError("BENTLEY_UNTRUSTED_LINK", "discovery", "Bentley returned an untrusted reality data link.", { provider: "bentley" });
  }
  const response = await fetch(parsedUrl, {
    headers: {
      ...extraHeaders,
      Authorization: `Bearer ${session.accessToken}`,
      Accept: ACCEPT_V1,
    },
  });
  if (!response.ok) {
    throw safeError("BENTLEY_REALITY_FAILED", "discovery", "Bentley reality data request failed.", {
      provider: "bentley",
      httpStatus: response.status,
      retryable: response.status >= 500,
    });
  }
  const body: unknown = await response.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw safeError("BENTLEY_INVALID_RESPONSE", "discovery", "Bentley returned invalid reality data.", { provider: "bentley" });
  }
  return parsed.data;
}

export async function listRealityData(
  session: BentleySession,
  iTwinId: string,
  url?: string,
): Promise<{ data: { realityData: RealityDataItem[] }; next: string | null }> {
  if (!z.string().uuid().safeParse(iTwinId).success) {
    throw safeError("BENTLEY_INVALID_ITWIN", "discovery", "The selected iTwin identifier is invalid.", { provider: "bentley" });
  }
  const firstUrl = url ?? `/reality-management/reality-data?iTwinId=${encodeURIComponent(iTwinId)}`;
  const body = await fetchRealityJson(session, firstUrl, realityDataListSchema, { Prefer: "return=representation" });
  return {
    data: {
      realityData: body.realityData.map((item) => ({
        id: item.id,
        iTwinId,
        displayName: item.displayName?.trim() || item.id,
        type: item.type?.trim() || "Unknown",
      })),
    },
    next: body._links?.next?.href ?? null,
  };
}

export async function getRealityDataLease(
  session: BentleySession,
  iTwinId: string,
  realityDataId: string,
): Promise<AccessLease> {
  if (!z.string().uuid().safeParse(iTwinId).success) {
    throw safeError("BENTLEY_INVALID_ITWIN", "access", "The selected iTwin identifier is invalid.", { provider: "bentley" });
  }
  const detailsUrl = `/reality-management/reality-data/${encodeURIComponent(realityDataId)}?iTwinId=${encodeURIComponent(iTwinId)}`;
  const details = await fetchRealityJson(session, detailsUrl, realityDataDetailsSchema, { Prefer: "return=representation" });
  const rootDocument = details.realityData?.rootDocument;
  if (!rootDocument) {
    throw safeError("BENTLEY_MISSING_ROOT_DOCUMENT", "access", "Reality data does not have a rootDocument — cannot determine tileset URL.", { provider: "bentley" });
  }

  const accessUrl = `/reality-management/reality-data/${encodeURIComponent(realityDataId)}/readaccess?iTwinId=${encodeURIComponent(iTwinId)}`;
  const access = await fetchRealityJson(session, accessUrl, readAccessSchema);
  const containerUrl = access._links?.containerUrl?.href;
  if (!containerUrl) {
    throw safeError("BENTLEY_MISSING_READ_ACCESS", "access", "Unable to obtain read access URL for reality data.", { provider: "bentley" });
  }

  return resolveRealityDataLease(containerUrl, rootDocument);
}
