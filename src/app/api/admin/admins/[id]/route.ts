import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { HttpError, adminRoute, ok } from "@/lib/api-helpers";

export const DELETE = adminRoute(async (_req, { params }, session) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Admin not found.", 404);
  if (id === session.id) throw new HttpError("You cannot remove your own account.", 400);
  await connectDB();
  if ((await prisma.admin.count()) <= 1) throw new HttpError("At least one admin must remain.", 400);
  await prisma.admin.deleteMany({ where: { id } });
  return ok({ ok: true });
});
