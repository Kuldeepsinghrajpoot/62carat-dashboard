import { connectDB, prisma } from "./db";
import { doc, isId, reviveDates } from "./db-map";
import { cloudinaryConfigured, deleteFromCloudinary } from "./cloudinary";
import type { AdminReview } from "./review-types";

/** Every review (newest first) with the product's name and the customer's email, for Dashboard → Reviews. */
export async function getAdminReviews(): Promise<AdminReview[]> {
  await connectDB();
  const rows = await prisma.review.findMany({ orderBy: { createdAt: "desc" }, take: 1000, include: { user: { select: { email: true, name: true } } } });
  const docs: any[] = rows.map((r) => { const { user, ...rest } = r; return { ...doc(rest, { productId: "product", userId: "userId" }), user, reply: reviveDates(r.reply ?? undefined) }; });
  const ids = [...new Set(docs.map((d) => String(d.product)))];
  const products: any[] = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, images: true } });
  const byId = new Map(products.map((p) => [String(p.id), p]));
  return docs.map((d) => {
    const p = byId.get(String(d.product));
    return {
      id: String(d._id),
      productId: String(d.product),
      productName: p?.name ?? "Deleted product",
      productImage: p?.images?.[0],
      customerName: d.name || d.user?.name || "Customer",
      customerEmail: d.user?.email ?? "",
      rating: d.rating,
      title: d.title ?? "",
      text: d.text,
      fit: d.fit ?? "",
      sizeBought: d.sizeBought ?? "",
      photos: d.photos ?? [],
      avatar: d.avatar ?? "",
      verified: !!d.verified,
      status: d.status,
      featured: !!d.featured,
      reply: d.reply?.text || undefined,
      createdAt: new Date(d.createdAt).toISOString(),
    };
  });
}

/** Re-counts a product's approved reviews so the stars on the shop and product page stay correct. */
export async function recalcRating(productId: unknown) {
  const pid = String(productId);
  if (!isId(pid)) return;
  await connectDB();
  const agg = await prisma.review.aggregate({ where: { productId: pid, status: "approved" }, _avg: { rating: true }, _count: { _all: true } });
  // updateMany: like Mongo's updateOne, nothing happens (and nothing throws) when the product no longer exists
  await prisma.product.updateMany({ where: { id: pid }, data: { ratingAvg: agg._count._all ? Math.round((agg._avg.rating ?? 0) * 100) / 100 : 0, ratingCount: agg._count._all } });
}

/** The id of an uploaded review photo inside Cloudinary (needed to delete it): .../image/upload/[transforms/]v123/store/reviews/abc.webp → store/reviews/abc */
export function cloudinaryImageId(url: string): string | null {
  const m = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(.+)$/.exec(url.split("?")[0]);
  if (!m) return null;
  const parts = m[1].split("/");
  const v = parts.findIndex((p) => /^v\d+$/.test(p));
  const rest = v >= 0 ? parts.slice(v + 1) : parts;
  return rest.length ? rest.join("/").replace(/\.[a-z0-9]+$/i, "") : null;
}

/** Removes review photos from Cloudinary. Never blocks the owner's action if Cloudinary is unreachable. */
export async function deleteReviewPhotos(urls: string[]) {
  if (!cloudinaryConfigured()) return;
  await Promise.all(urls.map(async (u) => {
    const id = cloudinaryImageId(u);
    if (!id) return;
    try { await deleteFromCloudinary(id, "image"); } catch (e) { console.error("[cloudinary] could not delete review photo", e); }
  }));
}