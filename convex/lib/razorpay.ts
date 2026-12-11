// Minimal Razorpay REST client for actions. https://razorpay.com/docs/api/

export class RazorpayError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | null,
  ) {
    super(message);
  }
}

export async function razorpay<T = any>(
  creds: { keyId: string; keySecret: string },
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: "Basic " + btoa(`${creds.keyId}:${creds.keySecret}`),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const desc = data?.error?.description ?? `Razorpay returned HTTP ${res.status}`;
    throw new RazorpayError(desc, res.status, data?.error?.code ?? null);
  }
  return data as T;
}
