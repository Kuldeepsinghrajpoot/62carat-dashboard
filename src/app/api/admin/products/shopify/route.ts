import { z } from "zod";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { importShopifyProduct } from "@/lib/shopify-fetch";
import { logActivity } from "@/lib/activity";

export const maxDuration = 60; // one product per request: its pictures are downloaded here

const body = z.union([
  // one Shopify product = all of its rows
  z.object({ rows: z.array(z.record(z.string().max(60), z.string().max(20_000))).min(1).max(300), includeDrafts: z.boolean().optional() }),
  // sent once at the end, so the activity log gets one line instead of one per product
  z.object({ done: z.object({ created: z.number().int().min(0), skipped: z.number().int().min(0), failed: z.number().int().min(0) }) }),
]);

export const POST = adminRoute(async (req, _ctx, session) => {
  const b = body.parse(await readJson(req));
  if ("done" in b) {
    if (b.done.created) await logActivity(session, { action: "product.shopify-import", kind: "product", label: `${b.done.created} products`, summary: `Shopify import: ${b.done.created} added, ${b.done.skipped} skipped, ${b.done.failed} failed` });
    return ok({ ok: true });
  }
  return ok(await importShopifyProduct(b.rows, { includeDrafts: b.includeDrafts }), 200);
});
