// Cloudflare Worker in front of the static site. Serves the app from assets and
// forwards the public API (/v1/*) and Razorpay webhooks to Convex, so the API
// lives on the same domain as the site.
import { CONVEX_SITE_URL } from "./convex-site.gen";

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/v1/") || url.pathname.startsWith("/webhooks/")) {
      if (!CONVEX_SITE_URL) return new Response("API not configured", { status: 503 });
      const target = new URL(url.pathname + url.search, CONVEX_SITE_URL);
      return fetch(new Request(target, req));
    }
    return env.ASSETS.fetch(req);
  },
};
