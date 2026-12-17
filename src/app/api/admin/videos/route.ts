import { connectDB, prisma } from "@/lib/db";
import { videoInput } from "@/lib/video-validation";
import { nextVideoOrder, resolveVideo } from "@/lib/repo-videos";
import { adminRoute, ok, readJson } from "@/lib/api-helpers";

export const POST = adminRoute(async (req) => {
  const v = videoInput.parse(await readJson(req));
  const { kind, src } = await resolveVideo(v.source, v.poster);
  await connectDB();
  const doc = await prisma.video.create({ data: { title: v.title, kind, src, poster: v.poster ?? "", products: v.products, active: v.active, order: await nextVideoOrder() } });
  return ok({ id: doc.id, kind, src }, 201);
});
