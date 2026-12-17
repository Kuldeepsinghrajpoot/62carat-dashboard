import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { slideInput } from "@/lib/carousel-validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteImages } from "@/lib/images";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Slide not found.", 404);
  await connectDB();
  const doc = await prisma.slide.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Slide not found.", 404);
  return doc;
};
const urls = (...u: (string | null | undefined)[]) => u.filter((x): x is string => !!x);

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const partial = z.object({ active: z.boolean() }).safeParse(body); // quick show/hide toggle
  if (partial.success && Object.keys(body as object).length === 1) {
    await prisma.slide.update({ where: { id: doc.id }, data: { active: partial.data.active } });
  } else {
    const v = slideInput.parse(body);
    const gone = urls(doc.image !== v.image ? doc.image : null, doc.mobileImage && doc.mobileImage !== v.mobileImage ? doc.mobileImage : null);
    if (gone.length) await deleteImages(gone);
    // empty optional fields are cleared (NULL); dates arrive as text
    await prisma.slide.update({
      where: { id: doc.id },
      data: {
        title: v.title, href: v.href, image: v.image, active: v.active,
        mobileImage: v.mobileImage || null, heading: v.heading ?? null, subtext: v.subtext ?? null, buttonLabel: v.buttonLabel ?? null,
        startsAt: v.startsAt ? new Date(v.startsAt) : null, endsAt: v.endsAt ? new Date(v.endsAt) : null,
      },
    });
  }
  return ok({ ok: true });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  const files = urls(doc.image, doc.mobileImage);
  if (files.length) await deleteImages(files);
  await prisma.slide.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
