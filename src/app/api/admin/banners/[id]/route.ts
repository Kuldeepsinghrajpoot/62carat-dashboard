import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { bannerInput } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteImages } from "@/lib/images";
import { z } from "zod";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Banner not found.", 404);
  await connectDB();
  const doc = await prisma.banner.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Banner not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  // Quick toggle sends only { active }; the edit form sends the full banner.
  const partial = z.object({ active: z.boolean() }).safeParse(body);
  if (partial.success && Object.keys(body).length === 1) {
    await prisma.banner.update({ where: { id: doc.id }, data: { active: partial.data.active } });
  } else {
    const v = bannerInput.parse(body);
    if (doc.image && doc.image !== v.image) await deleteImages([doc.image]);
    await prisma.banner.update({ where: { id: doc.id }, data: { ...v, image: v.image ?? null } });
  }
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  await deleteImages([doc.image]);
  await prisma.banner.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
