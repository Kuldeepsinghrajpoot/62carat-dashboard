import { adminRoute, ok } from "@/lib/api-helpers";
import { generateMissing } from "@/lib/invoice-admin";

export const maxDuration = 60;
/** Creates invoices for older confirmed orders that have none (up to 150 at a time). */
export const POST = adminRoute(async (_req, _ctx, session) => ok(await generateMissing(session)));