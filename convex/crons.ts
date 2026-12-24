import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("clean up old quotes, invites and webhook logs", { hours: 1 }, internal.flow.cleanup, {});
crons.daily("refresh demo store", { hourUTC: 21, minuteUTC: 30 }, internal.demo.refresh, {});
export default crons;
