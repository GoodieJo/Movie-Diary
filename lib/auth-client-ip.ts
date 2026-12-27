import { getCloudflareContext } from "@opennextjs/cloudflare";
export async function trustedClientIp(request: Request): Promise<string | null> {
  try {
    if (!getCloudflareContext().cf || process.env.NODE_ENV === "development") return null;
    const ip=request.headers.get("CF-Connecting-IP");
    return ip && /^[0-9a-f:.]{3,45}$/i.test(ip) ? ip : null;
  } catch { return null; }
}
