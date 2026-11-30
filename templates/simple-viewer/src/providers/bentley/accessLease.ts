import { safeError } from "@/errors/safeError";

export type AccessLease = {
  tilesetUrl: string;
  containerUrl: URL;
};

export function resolveMeshLease(meshHref: string): AccessLease {
  let mesh: URL;
  try {
    mesh = new URL(meshHref);
  } catch {
    throw safeError("BENTLEY_INVALID_MESH_URL", "access", "Bentley returned an invalid visualization URL.", { provider: "bentley" });
  }
  if (mesh.protocol !== "https:" || !mesh.hostname || mesh.username || mesh.password) {
    throw safeError("BENTLEY_INVALID_MESH_URL", "access", "Bentley returned an unsafe visualization URL.", { provider: "bentley" });
  }
  const containerUrl = new URL(mesh.href);
  const isTileset = containerUrl.pathname.toLowerCase().endsWith("tileset.json");
  const tilesetUrl = isTileset ? containerUrl.href : new URL(`${containerUrl.pathname.replace(/\/?$/, "/")}tileset.json${containerUrl.search}`, containerUrl).href;
  return { tilesetUrl, containerUrl };
}

export function resolveRealityDataLease(containerHref: string, rootDocument: string): AccessLease {
  let containerUrl: URL;
  try {
    containerUrl = new URL(containerHref);
  } catch {
    throw safeError("BENTLEY_INVALID_REALITY_URL", "access", "Bentley returned an invalid reality data URL.", { provider: "bentley" });
  }
  if (containerUrl.protocol !== "https:" || !containerUrl.hostname || containerUrl.username || containerUrl.password) {
    throw safeError("BENTLEY_INVALID_REALITY_URL", "access", "Bentley returned an unsafe reality data URL.", { provider: "bentley" });
  }
  const normalizedRoot = rootDocument.trim().replace(/^\/+/, "");
  if (!normalizedRoot) {
    throw safeError("BENTLEY_MISSING_ROOT_DOCUMENT", "access", "Reality data does not specify a root document.", { provider: "bentley" });
  }
  const basePath = containerUrl.pathname.replace(/\/?$/, "/");
  const resolved = new URL(`${basePath}${normalizedRoot}${containerUrl.search}`, containerUrl);
  if (resolved.origin !== containerUrl.origin || !resolved.pathname.startsWith(basePath)) {
    throw safeError("BENTLEY_UNTRUSTED_REALITY_ROOT", "access", "Reality data root document points outside its container.", { provider: "bentley" });
  }
  return { tilesetUrl: resolved.href, containerUrl };
}

export function trustedChildUrl(lease: AccessLease, child: string): string {
  const url = new URL(child, lease.tilesetUrl);
  if (url.protocol !== "https:" || url.origin !== lease.containerUrl.origin || !url.pathname.startsWith(lease.containerUrl.pathname.replace(/\/?$/, "/"))) {
    throw safeError("BENTLEY_UNTRUSTED_TILE", "access", "A visualization tile referenced an untrusted resource.", { provider: "bentley" });
  }
  for (const [key, value] of lease.containerUrl.searchParams) {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.href;
}
