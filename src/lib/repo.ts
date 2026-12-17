import { connectDB, prisma } from "./db";
import { docs, orderDoc, orderInclude, productDoc, productInclude } from "./db-map";
import { searchProducts } from "./search";
import { getShopStats, toOrder } from "./repo-shop";
import type { Announcement, ArtKind, Banner, Enquiry, Product, ProductType, Tone } from "./types";

/* All database reads used by pages. Returns plain, serialisable objects. */


type Doc = Record<string, any>;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : new Date().toISOString());

/** Units on hand. Older records (before carts existed) only had a stock label, so fall back to it. */
export function unitsOf(d: Doc): number {
  if (Array.isArray(d.sizes) && d.sizes.length) return d.sizes.reduce((n: number, s: Doc) => n + Math.max(0, s.qty ?? 0), 0);
  if (typeof d.quantity === "number") return d.quantity;
  if (d.stock === "out") return 0;
  return d.stockCount ?? 5;
}

export function toProduct(d: Doc): Product {
  const quantity = unitsOf(d);
  // a flash sale only applies while it is running; the moment it ends the normal price is back (checked on every read, also at checkout)
  const flashOn = d.flashPrice > 0 && d.flashEndsAt && new Date(d.flashEndsAt).getTime() > Date.now() && d.flashPrice < d.price;
  return {
    id: String(d._id),
    slug: d.slug,
    type: d.type,
    name: d.name,
    brand: d.brand,
    price: flashOn ? d.flashPrice : d.price,
    mrp: flashOn ? (d.mrp && d.mrp > d.price ? d.mrp : d.price) : d.mrp ?? undefined,
    flash: flashOn ? { price: d.flashPrice, endsAt: new Date(d.flashEndsAt).toISOString() } : undefined,
    base: flashOn ? { price: d.price, mrp: d.mrp ?? undefined } : undefined,
    flashRaw: d.flashPrice > 0 && d.flashEndsAt ? { price: d.flashPrice, endsAt: new Date(d.flashEndsAt).toISOString() } : undefined,
    stock: quantity <= 0 ? "out" : quantity <= 3 ? "low" : "in-stock",
    stockCount: quantity > 0 && quantity <= 3 ? quantity : undefined,
    quantity,
    category: d.category,
    tags: d.tags ?? [],
    specs: d.specs ?? {},
    highlights: d.highlights ?? [],
    description: d.description ?? "",
    featured: !!d.featured,
    views: d.views ?? 0,
    createdAt: iso(d.createdAt),
    art: d.art ?? { kind: "gem", tone: "silver", hue: 340 },
    images: d.images?.length ? d.images : undefined,
    sizes: Array.isArray(d.sizes) && d.sizes.length ? d.sizes.map((s: Doc) => ({ label: s.label, qty: s.qty ?? 0 })) : undefined,
    kidSizes: Array.isArray(d.kidSizes) && d.kidSizes.length ? d.kidSizes.map((s: Doc) => ({ label: s.label, extra: Math.max(0, s.extra ?? 0) })) : undefined,
    colors: Array.isArray(d.colors) && d.colors.length ? d.colors.map((c: Doc) => ({ name: c.name, hex: c.hex || undefined, images: c.images?.length ? c.images : undefined })) : undefined,
    videoUrl: d.videoUrl || undefined,
    returnable: d.returnable !== false,
    exchangeable: d.exchangeable !== false,
    fabric: d.fabric || undefined,
    washCare: d.washCare || undefined,
    careIcons: Array.isArray(d.careIcons) && d.careIcons.length ? d.careIcons : undefined,
    customStitch: d.customStitch || undefined,
    reorderLevel: typeof d.reorderLevel === "number" ? d.reorderLevel : undefined,
    sizeGuides: Array.isArray(d.sizeGuides) && d.sizeGuides.length ? d.sizeGuides.map(String) : undefined,
    fit: d.fit || undefined,
    occasion: d.occasion || undefined,
    badges: d.badges ?? [],
  };
}

const toBanner = (d: Doc): Banner => ({
  id: String(d._id), title: d.title, subtitle: d.subtitle ?? "", cta: d.cta ?? "Shop now",
  href: d.href ?? "/shop", theme: d.theme ?? "blue", active: !!d.active, image: d.image ?? undefined,
});

const toEnquiry = (d: Doc): Enquiry => ({
  id: String(d._id), name: d.name, phone: d.phone, source: d.source, message: d.message ?? "",
  products: d.products ?? [], status: d.status, createdAt: iso(d.createdAt),
});

export async function getProducts(type?: ProductType): Promise<Product[]> {
  await connectDB();
  const rows = await prisma.product.findMany({ where: type ? { type } : {}, orderBy: { createdAt: "desc" }, include: productInclude });
  return rows.map((r) => toProduct(productDoc(r)));
}

let cache: { at: number; items: Product[] } | null = null;
const CACHE_MS = 15_000;

/** All products, kept in memory for a few seconds so live search does not hit the database on every keystroke. */
export async function getAllProductsCached(): Promise<Product[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.items;
  const items = await getProducts();
  cache = { at: Date.now(), items };
  return items;
}
export const invalidateProductCache = () => { cache = null; };

export async function searchCatalog(q: string, limit = 24): Promise<Product[]> {
  return searchProducts(await getAllProductsCached(), q, limit);
}

export async function getFeatured(type: ProductType, limit = 4): Promise<Product[]> {
  await connectDB();
  // Mongo's { quantity: { $ne: 0 } } also matched products without a quantity, so null is allowed here too
  const featured = await prisma.product.findMany({ where: { type, featured: true, OR: [{ quantity: null }, { quantity: { not: 0 } }] }, orderBy: { views: "desc" }, take: limit, include: productInclude });
  let list = featured.map((r) => toProduct(productDoc(r)));
  if (list.length < limit) {
    // top up with the newest items so the home page never looks empty
    const ids = list.map((p) => p.id);
    const more = await prisma.product.findMany({ where: { type, id: { notIn: ids } }, orderBy: { createdAt: "desc" }, take: limit - list.length, include: productInclude });
    list = [...list, ...more.map((r) => toProduct(productDoc(r)))];
  }
  return list;
}

export async function getProductBySlug(slug: string): Promise<Product | null> {
  await connectDB();
  const d = await prisma.product.findUnique({ where: { slug }, include: productInclude });
  return d ? toProduct(productDoc(d)) : null;
}

export async function getSimilar(p: Product, limit = 4): Promise<Product[]> {
  await connectDB();
  const rows = await prisma.product.findMany({ where: { type: p.type, id: { not: p.id } }, include: productInclude });
  return rows
    .map((r) => toProduct(productDoc(r)))
    .map((x) => ({
      x,
      score: (x.category === p.category ? 3 : 0) + (x.brand === p.brand ? 2 : 0) + (1 - Math.min(Math.abs(x.price - p.price) / Math.max(p.price, 1), 1)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.x);
}

export async function getBanners(onlyActive = false): Promise<Banner[]> {
  await connectDB();
  const rows = await prisma.banner.findMany({ where: onlyActive ? { active: true } : {}, orderBy: { createdAt: "desc" } });
  return docs(rows).map(toBanner);
}

export const toAnnouncement = (d: Doc): Announcement => ({ id: String(d._id), text: d.text, href: d.href || undefined, active: !!d.active });

export async function getAnnouncements(onlyActive = false): Promise<Announcement[]> {
  await connectDB();
  const rows = await prisma.announcement.findMany({ where: onlyActive ? { active: true } : {}, orderBy: { createdAt: "desc" } });
  return docs(rows).map(toAnnouncement);
}

export async function getEnquiries(): Promise<Enquiry[]> {
  await connectDB();
  const rows = await prisma.enquiry.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  return docs(rows).map(toEnquiry);
}

export async function getAdmins() {
  await connectDB();
  const rows = await prisma.admin.findMany({ orderBy: { createdAt: "asc" } });
  return rows.map((d) => ({ id: d.id, name: d.name, email: d.email }));
}

export async function getDashboard() {
  await connectDB();
  const monthAgo = new Date(Date.now() - 30 * 86400000);
  const sevenWeeksAgo = new Date(Date.now() - 49 * 86400000);
  const [products, top, thisMonth, fresh, recent, recentDates, recentOrders, recentCustomers, lowStockItems] = await Promise.all([
    prisma.product.count(),
    prisma.product.findMany({ orderBy: { views: "desc" }, take: 4, include: productInclude }),
    prisma.enquiry.count({ where: { createdAt: { gte: monthAgo } } }),
    prisma.enquiry.count({ where: { status: "new" } }),
    prisma.enquiry.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.enquiry.findMany({ where: { createdAt: { gte: sevenWeeksAgo } }, select: { createdAt: true } }),
    prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 5, include: orderInclude }),
    prisma.user.findMany({ where: { guest: false }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.product.findMany({ where: { quantity: { gt: 0, lte: 3 } }, orderBy: { quantity: "asc" }, take: 5, include: productInclude }),
  ]);
  const weekly = Array.from({ length: 7 }, () => 0);
  for (const e of recentDates) {
    const weeksAgo = Math.floor((Date.now() - +new Date(e.createdAt as Date)) / (7 * 86400000));
    if (weeksAgo >= 0 && weeksAgo < 7) weekly[6 - weeksAgo]++;
  }
  const shop = await getShopStats();
  return {
    shop,
    products, thisMonth, fresh, weekly,
    top: top.map((r) => toProduct(productDoc(r))),
    recent: docs(recent).map(toEnquiry),
    recentOrders: recentOrders.map((r) => toOrder(orderDoc(r))),
    recentCustomers: docs<Doc>(recentCustomers).map((u) => ({ id: String(u._id), name: String(u.name ?? ""), email: String(u.email ?? ""), phone: String(u.phone ?? ""), createdAt: iso(u.createdAt) })),
    lowStockItems: lowStockItems.map((r) => toProduct(productDoc(r))),
  };
}

/* ---- placeholder-art helper used when a product is created from the dashboard ---- */
export function artFor(input: { name: string }): { kind: ArtKind; tone: Tone; hue: number } {
  let h = 0;
  for (const c of input.name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return { kind: "gem", tone: "silver", hue: [340, 300, 20, 160, 260, 40][h % 6] };
}

/** Collections = product categories of the jewellery range, with a count and a cover photo for the home page cards. */
export async function getCollections(): Promise<{ name: string; slug: string; count: number; image?: string }[]> {
  await connectDB();
  const rows = await prisma.product.findMany({ where: { type: "jewellery" }, select: { category: true, images: true, createdAt: true }, orderBy: { createdAt: "desc" } });
  const map = new Map<string, { name: string; slug: string; count: number; image?: string }>();
  for (const d of rows as Doc[]) {
    const name = String(d.category ?? "").trim();
    if (!name) continue;
    const slug = collectionSlug(name);
    const cur = map.get(slug) ?? { name, slug, count: 0, image: undefined };
    cur.count++;
    if (!cur.image && d.images?.length) cur.image = d.images[0];
    map.set(slug, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export const collectionSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** Products with a flash sale running right now, soonest-ending first. */
export async function getFlashProducts(limit = 8): Promise<Product[]> {
  await connectDB();
  const rows = await prisma.product.findMany({
    where: { type: "jewellery", flashPrice: { gt: 0 }, flashEndsAt: { gt: new Date() }, OR: [{ quantity: null }, { quantity: { not: 0 } }] },
    orderBy: { flashEndsAt: "asc" }, take: limit * 2, include: productInclude,
  });
  return rows.map((r) => toProduct(productDoc(r))).filter((p) => p.flash).slice(0, limit);
}

/** What the "shop by" pages are built from: occasions and colours that real products have. */
export async function getFacets(): Promise<{ occasions: { name: string; slug: string; count: number }[]; colors: { name: string; slug: string; hex?: string; count: number }[] }> {
  await connectDB();
  const rows = (await prisma.product.findMany({ where: { type: "jewellery" }, select: { occasion: true, colors: true } })) as Doc[];
  const occ = new Map<string, { name: string; slug: string; count: number }>();
  const col = new Map<string, { name: string; slug: string; hex?: string; count: number }>();
  for (const d of rows) {
    const o = String(d.occasion ?? "").trim();
    if (o) { const slug = collectionSlug(o); const c = occ.get(slug) ?? { name: o, slug, count: 0 }; c.count++; occ.set(slug, c); }
    for (const c of (d.colors ?? []) as Doc[]) {
      const name = String(c.name ?? "").trim(); if (!name) continue;
      const slug = collectionSlug(name); const e = col.get(slug) ?? { name, slug, hex: c.hex || undefined, count: 0 }; e.count++; if (!e.hex && c.hex) e.hex = c.hex; col.set(slug, e);
    }
  }
  const sort = <T extends { count: number }>(m: Map<string, T>) => [...m.values()].sort((a, b) => b.count - a.count);
  return { occasions: sort(occ), colors: sort(col) };
}