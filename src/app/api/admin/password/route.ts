import bcrypt from "bcryptjs";
import { connectDB, prisma } from "@/lib/db";
import { passwordSchema } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req, _ctx, session) => {
  const v = passwordSchema.parse(await readJson(req));
  await connectDB();
  const admin = await prisma.admin.findUnique({ where: { id: session.id } });
  if (!admin || !(await bcrypt.compare(v.current, admin.passwordHash))) throw new HttpError("Your current password is incorrect.", 400);
  await prisma.admin.update({ where: { id: admin.id }, data: { passwordHash: await bcrypt.hash(v.next, 10) } });
  return ok({ ok: true });
});
