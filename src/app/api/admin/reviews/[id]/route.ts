import { z } from "zod";
import { connectDB, prisma } from "@/lib/db";
import { isId, json } from "@/lib/db-map";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { deleteReviewPhotos, recalcRating } from "@/lib/repo-reviews";

const patch = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  featured: z.boolean().optional(),
  reply: z.string().trim().max(600, "Keep the reply under 600 characters").optional(), // "" removes the reply
});

const load = async (id: string) => {
  if (!isId(id)) throw new HttpError("Review not found.", 404);
  await connectDB();
  const doc = await prisma.review.findUnique({ where: { id } });
  if (!doc) throw new HttpError("Review not found.", 404);
  return doc;
};

/** Approve / reject, feature on the home page, or reply publicly. */
export const PUT = adminRoute(async (req, { params }) => {
  const doc = await load((await params).id);
  const v = patch.parse(await readJson(req));
  const status = v.status ?? doc.status;
  const featured = status !== "approved" ? false : v.featured ?? doc.featured; // only approved reviews can be shown on the home page
  const updated = await prisma.review.update({
    where: { id: doc.id },
    data: { status, featured, ...(v.reply !== undefined ? { reply: json(v.reply ? { text: v.reply, at: new Date().toISOString() } : null) } : {}) },
  });
  await recalcRating(doc.productId);
  return ok({ ok: true, status: updated.status, featured: updated.featured });
});

export const DELETE = adminRoute(async (_req, { params }) => {
  const doc = await load((await params).id);
  const photos: string[] = [...(doc.photos ?? []), ...(doc.avatar ? [doc.avatar] : [])];
  await prisma.review.delete({ where: { id: doc.id } });
  await recalcRating(doc.productId);
  await deleteReviewPhotos(photos);
  return ok({ ok: true });
});
