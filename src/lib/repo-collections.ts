import { connectDB, prisma } from "./db";
import { docs as toDocs } from "./db-map";
import type { CollectionItem } from "./collection-types";


type Doc = Record<string, any>;

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "collection";

const toItem = (d: Doc): CollectionItem => ({
  id: String(d._id), name: d.name, slug: d.slug, description: d.description ?? "", image: d.image || undefined,
  products: (d.products ?? []).map(String), active: !!d.active, order: d.order ?? 0,
});

export async function getCollectionItems(): Promise<CollectionItem[]> {
  await connectDB();
  const docs = toDocs<Doc>(await prisma.collection.findMany({ orderBy: [{ order: "asc" }, { createdAt: "asc" }] }));
  return docs.map(toItem);
}

/** A slug nobody else uses (adds -2, -3… when taken). A collection keeps its slug when renamed, so links keep working. */
export async function uniqueCollectionSlug(name: string): Promise<string> {
  await connectDB();
  const base = slugify(name);
  for (let i = 1; i < 200; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await prisma.collection.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

export async function nextCollectionOrder(): Promise<number> {
  await connectDB();
  const last = await prisma.collection.findFirst({ orderBy: { order: "desc" }, select: { order: true } });
  return (last?.order ?? -1) + 1;
}