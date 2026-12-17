import { connectDB, prisma } from "@/lib/db";
import { isId, productData, productDoc, productInclude } from "@/lib/db-map";
import { productInput } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { fieldsFromInput } from "@/lib/product-write";
import { deleteImages } from "@/lib/images";
import { toProduct } from "@/lib/repo";
import { PRODUCT_TRACKED, diffFields, logActivity } from "@/lib/activity";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Product not found.", 404);
  await connectDB();
  const row = await prisma.product.findUnique({ where: { id }, include: productInclude });
  if (!row) throw new HttpError("Product not found.", 404);
  return productDoc(row);
};

export const PUT = adminRoute(async (req, { params }, session) => {
  const before = await load((await params).id);
  const v = productInput.parse(await readJson(req));
  const colorImgs = (c: { images?: string[] }[] | undefined) => (c ?? []).flatMap((x) => x.images ?? []);
  const keep = new Set([...v.images, ...colorImgs(v.colors)]);
  const removed = [...(before.images as string[]), ...colorImgs(before.colors)].filter((u) => !keep.has(u));
  const f = fieldsFromInput(v);
  // Mongoose unset a field that was set to undefined; Prisma leaves undefined alone, so the optional columns are cleared with null
  const data = productData({ ...f, mrp: v.mrp && v.mrp > v.price ? v.mrp : null, stockCount: f.stockCount ?? null, reorderLevel: f.reorderLevel ?? null }, "update");
  const doc = productDoc(await prisma.product.update({ where: { id: before._id }, data, include: productInclude }));
  await deleteImages(removed);
  const changes = diffFields(before, doc, PRODUCT_TRACKED);
  await logActivity(session, { action: "product.update", kind: "product", entityId: String(doc._id), label: doc.name, summary: changes.length ? `Edited product (${changes.map((c) => c.field).join(", ")})` : "Saved product (no tracked changes)", changes });
  return ok(toProduct(doc));
});

export const DELETE = adminRoute(async (_req, { params }, session) => {
  const doc = await load((await params).id);
  await deleteImages([...(doc.images as string[]), ...((doc.colors ?? []) as { images?: string[] }[]).flatMap((c) => c.images ?? [])]);
  await prisma.product.delete({ where: { id: doc._id } });
  await logActivity(session, { action: "product.delete", kind: "product", entityId: String(doc._id), label: doc.name, summary: "Deleted product" });
  return ok({ ok: true });
});
