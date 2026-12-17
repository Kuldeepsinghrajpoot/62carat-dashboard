import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { sizeGuideInput } from "@/lib/size-guide-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Size guide not found.", 404);
  await connectDB();
  const doc = await prisma.sizeGuide.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Size guide not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const quick = z.object({ active: z.boolean() }).safeParse(body); // show/hide switch
  const data = quick.success && Object.keys(body as object).length === 1 ? { active: quick.data.active } : sizeGuideInput.parse(body); // the slug stays the same, products refer to it
  await prisma.sizeGuide.update({ where: { id: doc.id }, data });
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  await prisma.$transaction([
    // untick it everywhere
    prisma.$executeRaw`UPDATE "Product" SET "sizeGuides" = array_remove("sizeGuides", ${doc.slug}), "updatedAt" = now() WHERE ${doc.slug} = ANY("sizeGuides")`,
    prisma.sizeGuide.delete({ where: { id: doc.id } }),
  ]);
  return ok({ ok: true });
});
