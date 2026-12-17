import { connectDB, prisma } from "./db";
import { docs as toDocs } from "./db-map";
import { DEFAULT_SIZE_GUIDES } from "./size-guide-defaults";
import type { SizeGuideItem } from "./size-guide-types";


type Doc = Record<string, any>;

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "guide";

const toItem = (d: Doc): SizeGuideItem => ({
  id: String(d._id), name: d.name, slug: d.slug, unit: d.unit ?? "inches",
  columns: (d.columns ?? []).map(String), rows: (d.rows ?? []).map((r: unknown[]) => r.map(String)), tips: (d.tips ?? []).map(String),
  active: !!d.active, order: d.order ?? 0,
});

/** All size guides. The first time, the starter charts (Ring size, Bangle size, Necklace length) are saved so the owner can edit them. */
export async function getSizeGuideItems(): Promise<SizeGuideItem[]> {
  await connectDB();
  if ((await prisma.sizeGuide.count()) === 0) {
    try {
      // skipDuplicates: two requests seeding at once keep it to one copy (the slug is unique)
      await prisma.sizeGuide.createMany({ data: DEFAULT_SIZE_GUIDES.map((g, order) => ({ ...g, active: true, order })), skipDuplicates: true });
    } catch { /* ignore a racing seed */ }
  }
  const docs = toDocs<Doc>(await prisma.sizeGuide.findMany({ orderBy: [{ order: "asc" }, { createdAt: "asc" }] }));
  return docs.map(toItem);
}

/** A slug nobody else uses (adds -2, -3… when taken). A guide keeps its slug when renamed, because products refer to it. */
export async function uniqueGuideSlug(name: string): Promise<string> {
  await connectDB();
  const base = slugify(name);
  for (let i = 1; i < 200; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await prisma.sizeGuide.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

export async function nextGuideOrder(): Promise<number> {
  await connectDB();
  const last = await prisma.sizeGuide.findFirst({ orderBy: { order: "desc" }, select: { order: true } });
  return (last?.order ?? -1) + 1;
}