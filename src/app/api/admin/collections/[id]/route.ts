import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { collectionInput } from "@/lib/collection-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteImages } from "@/lib/images";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Collection not found.", 404);
  await connectDB();
  const doc = await prisma.collection.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Collection not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const quick = z.object({ active: z.boolean() }).safeParse(body); // show/hide switch
  if (quick.success && Object.keys(body as object).length === 1) await prisma.collection.update({ where: { id: doc.id }, data: { active: quick.data.active } });
  else {
    const v = collectionInput.parse(body);
    if (doc.image && doc.image !== v.image) await deleteImages([doc.image]);
    await prisma.collection.update({ where: { id: doc.id }, data: { ...v, image: v.image ?? "" } }); // the slug stays the same, so links keep working
  }
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  await deleteImages([doc.image]);
  await prisma.collection.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
