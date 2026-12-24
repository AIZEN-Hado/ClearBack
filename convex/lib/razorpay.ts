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

/**
 * True when Razorpay clearly refused, so nothing happened and a new attempt is
 * safe. Timeouts, 5xx, 409 and 429 are not definite: the refund may exist.
 */
export function definitelyRefused(e: unknown): boolean {
  return e instanceof RazorpayError && e.status >= 400 && e.status < 500 && e.status !== 409 && e.status !== 429;
}

export async function razorpay<T = any>(
  creds: { keyId: string; keySecret: string },
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  /** Refunds only: repeating a request with the same key returns the same refund instead of paying twice. */
  idempotencyKey?: string,
): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: "Basic " + btoa(`${creds.keyId}:${creds.keySecret}`),
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "X-Refund-Idempotency": idempotencyKey } : {}),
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
