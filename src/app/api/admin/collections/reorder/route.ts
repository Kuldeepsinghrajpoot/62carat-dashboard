import { connectDB, prisma } from "@/lib/db";
import { reorderInput } from "@/lib/carousel-validation";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req) => {
  const { ids } = reorderInput.parse(await readJson(req));
  await connectDB();
  // updateMany: an unknown id just matches nothing (like the old bulkWrite), it does not fail the whole reorder
  await prisma.$transaction(ids.map((id, order) => prisma.collection.updateMany({ where: { id }, data: { order } })));
  return ok({ ok: true });
});
