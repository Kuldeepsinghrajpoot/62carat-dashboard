import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";

export const PATCH = adminRoute(async (req, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Enquiry not found.", 404);
  const { status } = z.object({ status: z.enum(["new", "contacted", "closed"]) }).parse(await readJson(req));
  await connectDB();
  const res = await prisma.enquiry.updateMany({ where: { id }, data: { status } });
  if (!res.count) throw new HttpError("Enquiry not found.", 404);
  return ok({ ok: true });
});
