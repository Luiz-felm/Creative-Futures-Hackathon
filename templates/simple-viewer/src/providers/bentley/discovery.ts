import { z } from "zod";
import { safeError } from "@/errors/safeError";
import type { BentleySession } from "./auth";

const API_ORIGIN = "https://api.bentley.com";
const itwinPageSchema = z.object({
  iTwins: z.array(z.object({ id: z.string().uuid(), displayName: z.string().min(1).max(512) })),
  _links: z.object({ next: z.object({ href: z.string().url() }).optional() }).optional(),
});
const imodelPageSchema = z.object({
  iModels: z.array(z.object({ id: z.string().uuid(), name: z.string().min(1).max(512), iTwinId: z.string().uuid() })),
  _links: z.object({ next: z.object({ href: z.string().url() }).optional() }).optional(),
});

async function requestPage<T>(
  session: BentleySession,
  url: string,
  accept: string,
  schema: z.ZodType<T>,
  extraHeaders: Record<string, string>,
): Promise<{ data: T; next: string | null }> {
  const parsedUrl = new URL(url, API_ORIGIN);
  if (parsedUrl.origin !== API_ORIGIN) throw safeError("BENTLEY_UNTRUSTED_LINK", "discovery", "Bentley returned an untrusted continuation link.", { provider: "bentley" });
  const headers: Record<string, string> = { ...extraHeaders, Authorization: `Bearer ${session.accessToken}`, Accept: accept };
  const response = await fetch(parsedUrl, { headers });
  if (!response.ok) throw safeError("BENTLEY_DISCOVERY_FAILED", "discovery", "Bentley model discovery failed.", { provider: "bentley", httpStatus: response.status, retryable: response.status >= 500 });
  const body: unknown = await response.json();
  const result = schema.safeParse(body);
  if (!result.success) throw safeError("BENTLEY_INVALID_RESPONSE", "discovery", "Bentley returned invalid discovery data.", { provider: "bentley" });
  const links = (result.data as { _links?: { next?: { href: string } } })._links;
  return { data: result.data, next: links?.next?.href ?? null };
}

export async function listItwins(session: BentleySession, url = "/itwins/?includeInactive=true") {
  return requestPage(session, url, "application/vnd.bentley.itwin-platform.v1+json", itwinPageSchema, { "X-Max-Return": "1000" });
}

export async function listImodels(session: BentleySession, iTwinId: string, url?: string) {
  if (!z.string().uuid().safeParse(iTwinId).success) throw safeError("BENTLEY_INVALID_ITWIN", "discovery", "The selected iTwin identifier is invalid.", { provider: "bentley" });
  const firstUrl = url ?? `/imodels/?iTwinId=${encodeURIComponent(iTwinId)}&$top=100`;
  // The default minimal representation omits name and iTwinId.
  const page = await requestPage(session, firstUrl, "application/vnd.bentley.itwin-platform.v2+json", imodelPageSchema, { Prefer: "return=representation" });
  if (page.data.iModels.some((item) => item.iTwinId.toLowerCase() !== iTwinId.toLowerCase())) {
    throw safeError("BENTLEY_SCOPE_MISMATCH", "discovery", "Bentley returned a model outside the selected iTwin.", { provider: "bentley" });
  }
  return page;
}
