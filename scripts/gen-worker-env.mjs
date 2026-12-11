// Runs after `vite build` (inside `npx convex deploy --cmd`), when VITE_CONVEX_URL
// is set. Writes the Convex HTTP actions URL for the Worker to proxy to.
import fs from "node:fs";
const cloud = process.env.VITE_CONVEX_URL ?? "";
const site = cloud.replace(/\.convex\.cloud\/?$/, ".convex.site");
fs.writeFileSync(new URL("../worker/convex-site.gen.ts", import.meta.url), `export const CONVEX_SITE_URL = ${JSON.stringify(site)};\n`);
console.log(`Worker will proxy /v1 to ${site || "(unset)"}`);
