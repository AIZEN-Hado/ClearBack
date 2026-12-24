/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as demo from "../demo.js";
import type * as flow from "../flow.js";
import type * as http from "../http.js";
import type * as ledger from "../ledger.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_engine from "../lib/engine.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_razorpay from "../lib/razorpay.js";
import type * as lib_records from "../lib/records.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_urls from "../lib/urls.js";
import type * as merchants from "../merchants.js";
import type * as migrations from "../migrations.js";
import type * as offers from "../offers.js";
import type * as payouts from "../payouts.js";
import type * as razorpay from "../razorpay.js";
import type * as team from "../team.js";
import type * as users from "../users.js";
import type * as webhooks from "../webhooks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  crons: typeof crons;
  dashboard: typeof dashboard;
  demo: typeof demo;
  flow: typeof flow;
  http: typeof http;
  ledger: typeof ledger;
  "lib/access": typeof lib_access;
  "lib/crypto": typeof lib_crypto;
  "lib/engine": typeof lib_engine;
  "lib/limits": typeof lib_limits;
  "lib/razorpay": typeof lib_razorpay;
  "lib/records": typeof lib_records;
  "lib/roles": typeof lib_roles;
  "lib/urls": typeof lib_urls;
  merchants: typeof merchants;
  migrations: typeof migrations;
  offers: typeof offers;
  payouts: typeof payouts;
  razorpay: typeof razorpay;
  team: typeof team;
  users: typeof users;
  webhooks: typeof webhooks;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
