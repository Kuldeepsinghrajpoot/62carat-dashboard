import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { doc as toDoc, isId } from "@/lib/db-map";
import { couponInput } from "@/lib/coupon-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { COUPON_TRACKED, diffFields, logActivity } from "@/lib/activity";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Coupon not found.", 404);
  await connectDB();
  const doc = await prisma.coupon.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Coupon not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }, session) => {
  const before = await load((await params).id);
  const body = await readJson(req);
  const quick = z.object({ active: z.boolean().optional(), visible: z.boolean().optional() }).strict().safeParse(body); // the two switches
  let data;
  if (quick.success) data = quick.data;
  else {
    const { code: _code, ...v } = couponInput.parse(body);
    data = v; // the code never changes, so past orders keep pointing at it
  }
  const doc = await prisma.coupon.update({ where: { id: before.id }, data });
  const changes = diffFields(toDoc(before), toDoc(doc), COUPON_TRACKED);
  await logActivity(session, { action: "coupon.update", kind: "coupon", entityId: doc.id, label: doc.code, summary: changes.length ? `Edited coupon (${changes.map((c) => c.field).join(", ")})` : "Saved coupon", changes });
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }, session) => {
  const doc = await load((await params).id);
  await prisma.coupon.delete({ where: { id: doc.id } });
  await logActivity(session, { action: "coupon.delete", kind: "coupon", entityId: doc.id, label: doc.code, summary: "Deleted coupon" });
  return ok({ ok: true });
});
