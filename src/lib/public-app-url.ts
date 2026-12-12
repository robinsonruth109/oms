// Never derive a production browser redirect from the internal listen address
// or untrusted forwarded host headers. OAuth registrations use this public origin.
const OMS_PRODUCTION_ORIGIN = "https://oms-production-f0a9.up.railway.app";
type OriginEnvironment = { NEXTAUTH_URL?: string; RAILWAY_PUBLIC_DOMAIN?: string; NODE_ENV?: string };
function parseOrigin(value: string | undefined, production: boolean): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (host === "0.0.0.0" || host === "[::]") return null;
    if (production && (url.protocol !== "https:" || host === "localhost" || host.startsWith("127.") || host.endsWith(".railway.internal") || !host.includes("."))) return null;
    return url.origin;
  } catch { return null; }
}
export function publicAppOrigin(requestOrigin?: string, env: OriginEnvironment = process.env): string {
  const production = env.NODE_ENV === "production" || Boolean(env.RAILWAY_PUBLIC_DOMAIN);
  const configured = parseOrigin(env.NEXTAUTH_URL, production);
  if (configured) return configured;
  const railway = parseOrigin(env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : undefined, true);
  if (railway) return railway;
  if (production) return OMS_PRODUCTION_ORIGIN;
  return parseOrigin(requestOrigin, false) || "http://localhost:3000";
}
export function publicAppUrl(path: string, requestOrigin?: string, env?: OriginEnvironment): URL {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) throw new Error("Expected an internal application path.");
  return new URL(path, publicAppOrigin(requestOrigin, env));
}
