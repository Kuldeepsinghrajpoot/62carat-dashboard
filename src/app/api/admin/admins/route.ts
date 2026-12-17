import bcrypt from "bcryptjs";
import { connectDB, prisma } from "@/lib/db";
import { newAdminSchema } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req) => {
  const v = newAdminSchema.parse(await readJson(req));
  await connectDB();
  const email = v.email.toLowerCase().trim();
  if (await prisma.admin.findUnique({ where: { email }, select: { id: true } })) throw new HttpError("An admin with this email already exists.", 409);
  const doc = await prisma.admin.create({ data: { name: v.name.trim(), email, passwordHash: await bcrypt.hash(v.password, 10) } });
  return ok({ id: doc.id, name: doc.name, email: doc.email }, 201);
});
