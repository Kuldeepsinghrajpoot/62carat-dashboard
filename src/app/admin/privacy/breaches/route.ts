import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { breachSchema, createBreach, listBreaches } from "@/lib/privacy-admin";

export const dynamic = "force-dynamic";
export const GET = adminRoute(async () => ok({ items: await listBreaches() }));
export const POST = adminRoute(async (req) => ok({ item: await createBreach(breachSchema.parse(await readJson(req))) }, 201));