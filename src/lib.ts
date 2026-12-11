import { ConvexError } from "convex/values";

export const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string;
/** HTTP actions live on the .convex.site domain of the same deployment. */
export const CONVEX_SITE_URL = (import.meta.env.VITE_CONVEX_SITE_URL as string | undefined) ?? CONVEX_URL?.replace(/\.convex\.cloud$/, ".convex.site");
/** Public API base shown in docs and snippets: this site, which proxies /v1 to Convex. */
export const PUBLIC_API = typeof window !== "undefined" && !location.hostname.includes("localhost") ? location.origin : CONVEX_SITE_URL;

export function inr(paise: number) {
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
}
export function dateText(ms: number, withTime = false) {
  return new Date(ms).toLocaleString("en-IN", withTime ? { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
}
export function ago(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return dateText(ms);
}
export function errorText(e: unknown): string {
  if (e instanceof ConvexError) return (e.data as { message?: string })?.message ?? "Something went wrong.";
  return "Something went wrong. Please try again.";
}
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
