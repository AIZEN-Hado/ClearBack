import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

export const limits = new RateLimiter(components.rateLimiter, {
  // Per API key.
  quote: { kind: "token bucket", rate: 300, period: MINUTE, capacity: 100 },
  orders: { kind: "token bucket", rate: 120, period: MINUTE, capacity: 60 },
  read: { kind: "token bucket", rate: 600, period: MINUTE, capacity: 200 },
  // Public demo store, shared by all visitors.
  demoPay: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 10 },
});
