/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { mutationGeneric } from "convex/server";
import { v } from "convex/values";
import schema from "../convex/schema";
import { components } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import rateLimiter from "@convex-dev/rate-limiter/test";
import authCore from "@convex-dev/auth/test";
import authUsername from "@convex-dev/auth/components/username/test";

export const modules = import.meta.glob(["../convex/**/*.ts", "../convex/**/*.js", "!../convex/**/*.d.ts"]);

// The real sign-in component, plus one test-only function to open a session without a passkey.
const authModules = {
  ...authCore.modules,
  "../component/testOnly.ts": async () => ({
    openSession: mutationGeneric({
      args: { userId: v.string() },
      handler: async (ctx, { userId }) => (await ctx.db.insert("sessions" as any, { userId, component: "test" })) as string,
    }),
  }),
};

export function makeT() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  t.registerComponent("auth", authCore.schema as any, authModules);
  authUsername.registerUsername(t as any);
  return t;
}

/** Create a user with this username (or use `userId`) and return a client signed in as them. */
export async function signedIn(t: ReturnType<typeof makeT>, username: string, userId?: Id<"users">) {
  const id = userId ?? (await t.run((ctx) => ctx.db.insert("users", {})));
  const subject = await t.run(async (ctx) => {
    await ctx.runMutation(components.authUsername.public.setUsername, { userId: id, username });
    return (await ctx.runMutation((components.auth as any).testOnly.openSession, { userId: id })) as string;
  });
  return { as: t.withIdentity({ subject }), userId: id };
}
