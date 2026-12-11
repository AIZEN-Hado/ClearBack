/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import rateLimiter from "@convex-dev/rate-limiter/test";

export const modules = import.meta.glob(["../convex/**/*.ts", "../convex/**/*.js", "!../convex/**/*.d.ts"]);

export function makeT() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return t;
}
