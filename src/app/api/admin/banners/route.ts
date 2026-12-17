import { connectDB, prisma } from "@/lib/db";
import { bannerInput } from "@/lib/validation";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req) => {
  const v = bannerInput.parse(await readJson(req));
  await connectDB();
  const doc = await prisma.banner.create({ data: { ...v, image: v.image ?? null } });
  return ok({ id: doc.id }, 201);
});
