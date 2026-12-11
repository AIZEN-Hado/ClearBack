import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authPasskey from "@convex-dev/auth/components/passkey/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";

const app = defineApp({
  env: {
    // Origin of the frontend, e.g. https://clearback.fizzmoth.dev. Comma-separated for several.
    SITE_URL: v.optional(v.string()),
    // Domain the passkeys belong to, e.g. clearback.fizzmoth.dev.
    RP_ID: v.optional(v.string()),
    // Base64 of 32 random bytes. Encrypts merchants' Razorpay secrets at rest.
    ENCRYPTION_KEY: v.optional(v.string()),
  },
});

app.use(auth);
app.use(authPasskey);
app.use(authUsername);
app.use(rateLimiter);

export default app;
