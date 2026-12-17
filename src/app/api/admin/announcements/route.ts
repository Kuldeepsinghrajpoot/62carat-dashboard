import { connectDB, prisma } from "@/lib/db";
import { doc as toDoc } from "@/lib/db-map";
import { announcementInput } from "@/lib/validation";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";
import { toAnnouncement } from "@/lib/repo";

export const POST = adminRoute(async (req) => {
  const v = announcementInput.parse(await readJson(req));
  await connectDB();
  const row = await prisma.announcement.create({ data: v });
  return ok(toAnnouncement(toDoc(row)), 201);
});
