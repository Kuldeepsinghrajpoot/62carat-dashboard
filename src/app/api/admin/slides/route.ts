import { connectDB, prisma } from "@/lib/db";
import { slideInput } from "@/lib/carousel-validation";
import { nextOrder } from "@/lib/repo-carousel";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";

/** Validated slide input → columns (dates arrive as text; empty optional fields are NULL). */
const slideColumns = (v: ReturnType<typeof slideInput.parse>) => ({
  title: v.title, href: v.href, image: v.image, active: v.active,
  mobileImage: v.mobileImage || null, heading: v.heading ?? null, subtext: v.subtext ?? null, buttonLabel: v.buttonLabel ?? null,
  startsAt: v.startsAt ? new Date(v.startsAt) : null, endsAt: v.endsAt ? new Date(v.endsAt) : null,
});

export const POST = adminRoute(async (req) => {
  const v = slideInput.parse(await readJson(req));
  await connectDB();
  const doc = await prisma.slide.create({ data: { ...slideColumns(v), order: await nextOrder("slide") } });
  return ok({ id: doc.id }, 201);
});
