import { connectDB, prisma } from "@/lib/db";
import { couponInput } from "@/lib/coupon-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { logActivity } from "@/lib/activity";

export const POST = adminRoute(async (req, _ctx, session) => {
  const v = couponInput.parse(await readJson(req));
  await connectDB();
  const code = v.code.trim().toUpperCase(); // Mongoose upper-cased and trimmed it on save
  if (await prisma.coupon.findUnique({ where: { code }, select: { id: true } })) throw new HttpError("A coupon with this code already exists.", 409);
  let doc;
  try {
    doc = await prisma.coupon.create({ data: { ...v, code } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw new HttpError("A coupon with this code already exists.", 409);
    throw e;
  }
  await logActivity(session, { action: "coupon.create", kind: "coupon", entityId: doc.id, label: code, summary: "Created coupon" });
  return ok({ id: doc.id }, 201);
});
