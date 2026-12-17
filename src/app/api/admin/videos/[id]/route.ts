import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { videoInput } from "@/lib/video-validation";
import { deleteVideoFile, resolveVideo } from "@/lib/repo-videos";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteImages } from "@/lib/images";

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Video not found.", 404);
  await connectDB();
  const doc = await prisma.video.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Video not found.", 404);
  return doc;
};

export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const body = await readJson(req);
  const quick = z.object({ active: z.boolean() }).safeParse(body); // show/hide switch
  let result: { kind?: string; src?: string } = {};
  if (quick.success && Object.keys(body as object).length === 1) await prisma.video.update({ where: { id: doc.id }, data: { active: quick.data.active } });
  else {
    const v = videoInput.parse(body);
    const { kind, src } = await resolveVideo(v.source, v.poster);
    if (doc.src !== src) await deleteVideoFile(doc.src);
    if (doc.poster && doc.poster !== v.poster) await deleteImages([doc.poster]);
    await prisma.video.update({ where: { id: doc.id }, data: { title: v.title, kind, src, poster: v.poster ?? "", products: v.products, active: v.active } });
    result = { kind, src };
  }
  return ok({ ok: true, ...result });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  await deleteVideoFile(doc.src);
  await deleteImages([doc.poster]);
  await prisma.video.delete({ where: { id: doc.id } });
  return ok({ ok: true });
});
