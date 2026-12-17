import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { brandInput } from "@/lib/carousel-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteImages } from "@/lib/images";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Brand not found.", 404);
  await connectDB();
  const doc = await prisma.brand.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Brand not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const partial = z.object({ active: z.boolean() }).safeParse(body);
  if (partial.success && Object.keys(body as object).length === 1) {
    await prisma.brand.update({ where: { id: doc.id }, data: { active: partial.data.active } });
  } else {
    const v = brandInput.parse(body);
    if (doc.logo && doc.logo !== v.logo) await deleteImages([doc.logo]);
    await prisma.brand.update({ where: { id: doc.id }, data: { ...v, logo: v.logo || null } });
  }
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  if (doc.logo) await deleteImages([doc.logo]);
  await prisma.brand.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
