import { connectDB, prisma } from "./db";
import { docs as toDocs } from "./db-map";
import { slideState, type BrandItem, type Slide } from "./carousel-types";


type Doc = Record<string, any>;

const toSlide = (d: Doc): Slide => ({
  id: String(d._id), title: d.title, href: d.href ?? "", image: d.image,
  mobileImage: d.mobileImage || undefined, active: !!d.active, order: d.order ?? 0,
  heading: d.heading || undefined, subtext: d.subtext || undefined, buttonLabel: d.buttonLabel || undefined,
  startsAt: d.startsAt ? new Date(d.startsAt).toISOString() : undefined, endsAt: d.endsAt ? new Date(d.endsAt).toISOString() : undefined,
});
const toBrand = (d: Doc): BrandItem => ({
  id: String(d._id), name: d.name, logo: d.logo || undefined, href: d.href ?? "", active: !!d.active, order: d.order ?? 0,
});

export async function getSlides(onlyActive = false): Promise<Slide[]> {
  await connectDB();
  const docs = toDocs(await prisma.slide.findMany({ where: onlyActive ? { active: true } : {}, orderBy: [{ order: "asc" }, { createdAt: "desc" }] }));
  // The website asks for onlyActive: also hide slides that have not started yet or have already ended.
  return (docs as Doc[]).map(toSlide).filter((s) => !onlyActive || slideState(s) === "live");
}

/**
 * Brands for the home page. Until the owner adds any in the dashboard, the strip falls back to the brands
 * found on the products so the section is never empty.
 */
export async function getBrands(onlyActive = false): Promise<BrandItem[]> {
  await connectDB();
  const docs = toDocs<Doc>(await prisma.brand.findMany({ orderBy: [{ order: "asc" }, { createdAt: "desc" }] }));
  if (docs.length === 0 && onlyActive) {
    const names = (await prisma.product.findMany({ distinct: ["brand"], select: { brand: true } })).map((p) => p.brand).filter(Boolean).sort();
    return names.map((name, i) => ({ id: `auto-${i}`, name, href: "", active: true, order: i }));
  }
  return docs.map(toBrand).filter((b) => !onlyActive || b.active);
}

export async function nextOrder(model: "slide" | "brand"): Promise<number> {
  await connectDB();
  const last = await (prisma[model] as typeof prisma.slide).findFirst({ orderBy: { order: "desc" }, select: { order: true } });
  return (last?.order ?? -1) + 1;
}