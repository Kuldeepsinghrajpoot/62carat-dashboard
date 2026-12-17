import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { doc as toDoc, isId } from "@/lib/db-map";
import { announcementInput } from "@/lib/validation";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { toAnnouncement } from "@/lib/repo";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Message not found.", 404);
  await connectDB();
  const doc = await prisma.announcement.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Message not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const toggle = z.object({ active: z.boolean() }).safeParse(body); // quick on/off switch sends only { active }
  const data = toggle.success && Object.keys(body).length === 1 ? { active: toggle.data.active } : (() => { const v = announcementInput.parse(body); return { ...v, href: v.href ?? null }; })();
  const row = await prisma.announcement.update({ where: { id: doc.id }, data });
  return ok(toAnnouncement(toDoc(row)));
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  await prisma.announcement.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
