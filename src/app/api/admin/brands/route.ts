import { connectDB, prisma } from "@/lib/db";
import { brandInput } from "@/lib/carousel-validation";
import { nextOrder } from "@/lib/repo-carousel";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req) => {
  const v = brandInput.parse(await readJson(req));
  await connectDB();
  const doc = await prisma.brand.create({ data: { ...v, logo: v.logo || null, order: await nextOrder("brand") } });
  return ok({ id: doc.id }, 201);
});
