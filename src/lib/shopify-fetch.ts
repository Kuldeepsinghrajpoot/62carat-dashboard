import { connectDB, prisma } from "./db";
import { productData } from "./db-map";
import { deleteImages, saveImageBuffer } from "./images";
import { fieldsFromInput, uniqueSlug } from "./product-write";
import { productInput } from "./validation";
import { shopifyGroupToProduct, type ShopifyRow } from "./shopify-import";

/* Server side of the Shopify import: downloads each picture from Shopify, stores it on our VPS media storage and Image record,
   exactly like a picture uploaded in the dashboard) and saves the product with /api/images/<id> links only. */

const MAX_BYTES = 8 * 1024 * 1024;
// Only Shopify's own hosts are downloaded (so nobody can make the server fetch arbitrary addresses).
// EXTRA hosts (comma separated, http allowed) can be added with SHOPIFY_IMPORT_EXTRA_HOSTS, e.g. for a custom image domain.
const extraHosts = () => (process.env.SHOPIFY_IMPORT_EXTRA_HOSTS || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
const SHOPIFY_HOST = /(^|\.)(shopify\.com|myshopify\.com|shopifycdn\.com)$/i;

export function allowedImageUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const extra = extraHosts().includes(u.host.toLowerCase());
  if (extra) return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  return u.protocol === "https:" && SHOPIFY_HOST.test(u.hostname) ? u : null;
}

async function downloadAndStore(url: string): Promise<string> {
  const u = allowedImageUrl(url);
  if (!u) throw new Error("Link is not a Shopify picture");
  const res = await fetch(u, { signal: AbortSignal.timeout(20_000), redirect: "error", headers: { accept: "image/*" } });
  if (!res.ok) throw new Error(`Shopify answered ${res.status}`);
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error("Link is not a picture");
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > MAX_BYTES) throw new Error("Picture is larger than 8 MB");
  const buf = Buffer.from(await res.arrayBuffer());
  return saveImageBuffer(buf, u.pathname.split("/").pop() || "picture");
}

/** Runs `fn` over `items` with at most `n` at a time. */
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } }));
}

export interface ImportOutcome {
  status: "created" | "skipped" | "failed";
  name: string;
  message?: string;
  images?: { saved: number; total: number };
  warnings: string[];
}

/** Imports ONE Shopify product (all of its rows). Safe to call again: an already imported Handle is skipped. */
export async function importShopifyProduct(rows: ShopifyRow[], opts: { includeDrafts?: boolean } = {}): Promise<ImportOutcome> {
  const name = rows.find((r) => r.title)?.title ?? rows[0]?.handle ?? "Product";
  const r = shopifyGroupToProduct(rows, opts);
  if (!r.ok) return r.skip ? { status: "skipped", name, message: r.skip, warnings: [] } : { status: "failed", name, message: r.error ?? "Invalid product", warnings: [] };
  const p = r.ok;
  await connectDB();
  if (await prisma.product.findFirst({ where: { sourceHandle: p.handle }, select: { id: true } })) return { status: "skipped", name, message: "Already imported earlier", warnings: [] };

  // 1) download + store every picture once (a colour picture that is also a main picture is stored only once)
  const warnings = [...p.notes];
  const all = [...new Set([...p.imageUrls, ...Object.values(p.colorImageUrls).flat()])];
  const stored = new Map<string, string>();
  await pool(all, 4, async (url) => {
    try { stored.set(url, await downloadAndStore(url)); }
    catch (e) { warnings.push(`Picture could not be saved (${e instanceof Error ? e.message : "error"}): ${url.split("?")[0].split("/").pop()}`); }
  });
  const images = p.imageUrls.map((u) => stored.get(u)).filter((u): u is string => !!u);

  // 2) save the product with OUR links only
  const colors = p.input.colors.map((c) => ({ ...c, images: (p.colorImageUrls[c.name] ?? []).map((u) => stored.get(u)).filter((u): u is string => !!u) }));
  const input = productInput.safeParse({ ...p.input, images, colors });
  try {
    if (!input.success) throw new Error(input.error.issues[0]?.message ?? "Invalid product");
    await prisma.product.create({ data: productData({ ...fieldsFromInput(input.data), slug: await uniqueSlug(input.data.name), views: 0, sourceHandle: p.handle }, "create"), select: { id: true } });
  } catch (e) {
    await deleteImages([...stored.values()]).catch(() => {}); // do not leave pictures of a product that was not saved
    return { status: "failed", name, message: e instanceof Error ? e.message : "Could not save", warnings: [] };
  }
  return { status: "created", name, images: { saved: images.length, total: p.imageUrls.length }, warnings };
}
