import bcrypt from "bcryptjs";
import { connectDB, prisma } from "@/lib/db";
import { resetSchema } from "@/lib/validation";
import { fail, ok, publicRoute, readJson } from "@/lib/api-helpers";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { sha256 } from "@/lib/tokens";

export const POST = publicRoute(async (req) => {
  if (!rateLimit(`reset:${clientIp(req)}`, 10, 15 * 60_000)) return fail("Too many attempts. Please try again in a few minutes.", 429);

  const body = await readJson(req);
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    const weak = parsed.error.issues.find((i) => i.path[0] === "password");
    return fail(weak ? weak.message : "This reset link is invalid or has expired. Please request a new one.", 400);
  }
  const { email, token, password } = parsed.data;

  await connectDB();
  const admin = await prisma.admin.findFirst({
    where: { email: email.toLowerCase(), resetTokenHash: sha256(token), resetExpires: { gt: new Date() } },
  });
  if (!admin) return fail("This reset link is invalid or has expired. Please request a new one.", 400);

  // resetTokenHash / resetExpires cleared: single use
  await prisma.admin.update({ where: { id: admin.id }, data: { passwordHash: await bcrypt.hash(password, 10), resetTokenHash: null, resetExpires: null } });
  return ok({ ok: true });
});
