/** Only known browser push gateways may receive a subscription request. */
export function isAllowedPushEndpoint(value: string): boolean {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.pathname === "/") return false;
    const host = url.hostname.toLowerCase();
    return (host === "fcm.googleapis.com" && url.pathname.startsWith("/fcm/send/"))
      || (host === "updates.push.services.mozilla.com" && url.pathname.startsWith("/wpush/"))
      || (host === "web.push.apple.com" || host.endsWith(".web.push.apple.com"))
      || (host === "notify.windows.com" || host.endsWith(".notify.windows.com"));
  } catch { return false; }
}

export function isPushKey(value: string, bytes: number, uncompressed = false): boolean {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value) || value.length > 128) return false;
  try {
    const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    return raw.length === bytes && (!uncompressed || raw.charCodeAt(0) === 4);
  } catch { return false; }
}
