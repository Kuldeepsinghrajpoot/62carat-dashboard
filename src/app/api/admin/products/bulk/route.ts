import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { productData } from "@/lib/db-map";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { fieldsFromInput, uniqueSlug } from "@/lib/product-write";
import { BULK_MAX, rowToProduct } from "@/lib/bulk";
import { logActivity } from "@/lib/activity";

const body = z.object({ rows: z.array(z.record(z.string(), z.string())).min(1, "The file has no products.").max(BULK_MAX, `Upload at most ${BULK_MAX} products at a time.`) });

/** Adds many products at once. Every row is validated again here; bad rows are reported, good rows are saved. */
export const POST = adminRoute(async (req, _ctx, session) => {
  const { rows } = body.parse(await readJson(req));
  await connectDB();
  const created: string[] = [];
  const failed: { row: number; name: string; error: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rowToProduct(rows[i]);
    const input = r.input;
    if (!input) { failed.push({ row: i + 2, name: rows[i].name ?? "", error: r.error ?? "Invalid row" }); continue; }
    try {
      await prisma.product.create({ data: productData({ ...fieldsFromInput(input), slug: await uniqueSlug(input.name), views: 0 }, "create"), select: { id: true } });
      created.push(input.name);
    } catch (e) { failed.push({ row: i + 2, name: input.name, error: e instanceof Error ? e.message : "Could not save" }); }
  }
  if (created.length) await logActivity(session, { action: "product.bulk", kind: "product", label: `${created.length} products`, summary: `Bulk upload: ${created.length} added, ${failed.length} skipped` });
  return ok({ created: created.length, failed }, created.length ? 201 : 200);
});