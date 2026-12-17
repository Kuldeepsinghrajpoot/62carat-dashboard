import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { breachSchema, deleteBreach, updateBreach } from "@/lib/privacy-admin";

export const PUT = adminRoute(async (req, ctx) => ok({ item: await updateBreach((await ctx.params).id, breachSchema.parse(await readJson(req))) }));
export const DELETE = adminRoute(async (_req, ctx) => { await deleteBreach((await ctx.params).id); return ok({ ok: true }); });