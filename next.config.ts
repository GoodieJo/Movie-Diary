import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
if (process.env.NODE_ENV === "development") void initOpenNextCloudflareForDev({configPath:"wrangler.local.jsonc",remoteBindings:false});
const nextConfig: NextConfig = {
  images: { unoptimized:true,remotePatterns:[{protocol:"https",hostname:"image.tmdb.org"},{protocol:"https",hostname:"*.r2.dev"},{protocol:"https",hostname:"*.r2.cloudflarestorage.com"},{protocol:"https",hostname:"picsum.photos"}] },
  async headers(){return [{ source:"/:path*", headers:[{key:"X-Content-Type-Options",value:"nosniff"},{key:"X-Frame-Options",value:"DENY"},{key:"Referrer-Policy",value:"no-referrer"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"}]},{source:"/api/:path*",headers:[{key:"Cache-Control",value:"private, no-store, max-age=0"}]}];},
};
export default nextConfig;
