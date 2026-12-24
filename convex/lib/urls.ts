/** https, a real public hostname, no credentials. Stops webhooks being aimed at internal addresses. */
export function safeWebhookUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password) return false;
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return false; // IP addresses
  return host.includes(".") && !/(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(host);
}
