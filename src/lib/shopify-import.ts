import { productInput, type ProductInput } from "./validation";

/* Shopify product export (CSV or Excel) → our products.
   Shopify writes ONE PRODUCT OVER SEVERAL ROWS: the first row holds the title, description, price …; every further row with the same
   "Handle" is another variant (size / colour) or another picture. This file is pure (no database, no network) so the browser can preview
   a file and the server can run exactly the same code again before saving. Downloading the pictures happens on the server only
   (lib/shopify-fetch.ts) so the saved product never points at Shopify. */

export type ShopifyRow = Record<string, string>;

const key = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");

/** A Shopify export always has these columns. */
export const looksLikeShopify = (headers: string[]) => {
  const k = new Set(headers.map(key));
  return k.has("handle") && k.has("title") && (k.has("variantprice") || k.has("imagesrc"));
};

/** Table (first row = headers) → rows with simple lower-case keys: handle, title, bodyhtml, option1name, variantprice, imagesrc … */
export function shopifyRows(table: string[][]): ShopifyRow[] {
  if (table.length < 2) return [];
  const heads = table[0].map(key);
  return table.slice(1)
    .filter((r) => r.some((c) => String(c ?? "").trim() !== ""))
    .map((r) => Object.fromEntries(heads.map((h, i) => [h, String(r[i] ?? "").trim()])));
}

/** Rows of the same product together, in file order. A row without a handle belongs to the product above it. */
export function groupByHandle(rows: ShopifyRow[]): ShopifyRow[][] {
  const groups = new Map<string, ShopifyRow[]>();
  let last = "";
  for (const r of rows) {
    const h = (r.handle || last).trim();
    if (!h) continue;
    last = h;
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h)!.push({ ...r, handle: h });
  }
  return [...groups.values()];
}

const isUrl = (u: string) => /^https?:\/\/\S+$/i.test(u);
const num = (v: string | undefined) => { const n = Number(String(v ?? "").replace(/[, ₹]/g, "")); return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : undefined; };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…" };
/** Shopify descriptions are HTML; we keep plain text with line breaks. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|ul|ol|tr)\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") { const c = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) ? String.fromCodePoint(c) : m; }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

export interface ShopifyProduct {
  handle: string;
  /** Everything the product form needs except pictures (those are saved on our server first). */
  input: ProductInput;
  /** Shopify picture links, in display order (max 8). */
  imageUrls: string[];
  /** Variant pictures per colour name (links also present in imageUrls). */
  colorImageUrls: Record<string, string[]>;
  notes: string[];
}
export type ShopifyResult = { ok: ShopifyProduct; skip?: undefined; error?: undefined } | { skip: string; ok?: undefined; error?: undefined } | { error: string; ok?: undefined; skip?: undefined };

const DEFAULT_UNITS = 5;
const MAX_IMAGES = 8;

/** One product's rows → validated product (or a reason why it is skipped / cannot be imported). */
export function shopifyGroupToProduct(rows: ShopifyRow[], opts: { includeDrafts?: boolean } = {}): ShopifyResult {
  const first = rows.find((r) => r.title) ?? rows[0];
  if (!first?.handle) return { error: "Row has no Handle" };
  if (!first.title) return { error: "Product has no Title" };
  const status = (first.status || "").toLowerCase();
  const hidden = status === "draft" || status === "archived" || (first.published || "").toLowerCase() === "false";
  if (hidden && !opts.includeDrafts) return { skip: status === "archived" ? "Archived on Shopify" : status === "draft" ? "Draft on Shopify" : "Not published on Shopify" };

  const notes: string[] = [];

  // Options: Option1 Name / Option1 Value … Only Size and Colour mean something to this dashboard.
  const roles: { n: number; role: "size" | "color" | "other" }[] = [1, 2, 3].map((n) => {
    const name = (first[`option${n}name`] || "").trim();
    return { n, role: !name || name.toLowerCase() === "title" ? "other" : /size/i.test(name) ? "size" : /colou?r/i.test(name) ? "color" : "other" };
  });
  const sizeOpt = roles.find((r) => r.role === "size")?.n;
  const colorOpt = roles.find((r) => r.role === "color")?.n;
  for (const r of roles) {
    const name = (first[`option${r.n}name`] || "").trim();
    if (r.role === "other" && name && name.toLowerCase() !== "title") notes.push(`Option “${name}” was not imported (only Size and Colour are)`);
  }

  let units = 0; let anyQty = false; let tracked = false;
  const sizes = new Map<string, number>();
  const colors: { name: string }[] = [];
  const colorImageUrls: Record<string, string[]> = {};
  const prices: number[] = []; const compare: number[] = [];

  for (const r of rows) {
    const price = num(r.variantprice); if (price !== undefined) prices.push(price);
    const cmp = num(r.variantcompareatprice); if (cmp !== undefined) compare.push(cmp);
    const qtyRaw = num(r.variantinventoryqty);
    if (qtyRaw !== undefined) { anyQty = true; tracked = true; }
    const hasVariant = price !== undefined || qtyRaw !== undefined || !!r.variantsku || (sizeOpt && r[`option${sizeOpt}value`]) || (colorOpt && r[`option${colorOpt}value`]);
    if (!hasVariant) continue;
    const qty = Math.max(0, Math.trunc(qtyRaw ?? 0));
    units += qty;
    if (sizeOpt) {
      const label = (r[`option${sizeOpt}value`] || "").trim();
      if (label && label.toLowerCase() !== "default title") sizes.set(label, (sizes.get(label) ?? 0) + qty);
    }
    if (colorOpt) {
      const name = (r[`option${colorOpt}value`] || "").trim();
      if (name && name.toLowerCase() !== "default title") {
        if (!colors.some((c) => c.name.toLowerCase() === name.toLowerCase())) colors.push({ name });
        const vi = (r.variantimage || "").trim();
        if (isUrl(vi)) { const list = (colorImageUrls[name] ??= []); if (!list.includes(vi) && list.length < MAX_IMAGES) list.push(vi); }
      }
    }
  }

  // Pictures: every row's "Image Src", in "Image Position" order, no repeats.
  const pics: { url: string; pos: number; i: number }[] = [];
  rows.forEach((r, i) => { const u = (r.imagesrc || "").trim(); if (isUrl(u)) pics.push({ url: u, pos: num(r.imageposition) ?? 9999 + i, i }); });
  pics.sort((a, b) => a.pos - b.pos || a.i - b.i);
  const seen = new Set<string>(); const imageUrls: string[] = [];
  for (const p of pics) { const k = p.url.split("?")[0]; if (!seen.has(k)) { seen.add(k); imageUrls.push(p.url); } }
  if (imageUrls.length > MAX_IMAGES) { notes.push(`Only the first ${MAX_IMAGES} of ${imageUrls.length} pictures are imported`); imageUrls.length = MAX_IMAGES; }
  if (!imageUrls.length) notes.push("No pictures in the file");

  if (!prices.length) return { error: "No price (Variant Price) found" };
  const price = Math.min(...prices);
  const mrpCandidate = compare.length ? Math.max(...compare) : undefined;
  const sizeList = [...sizes].map(([label, qty]) => ({ label, qty }));
  if (!anyQty) { notes.push(`Stock is not tracked in Shopify, so each ${sizeList.length ? "size" : "product"} starts with ${DEFAULT_UNITS} in stock`); }
  const finalSizes = !tracked && sizeList.length ? sizeList.map((s) => ({ ...s, qty: DEFAULT_UNITS })) : sizeList;

  const category = (first.type || "").trim() || (first.productcategory || "").split(">").pop()!.trim() || "Jewellery";
  const text = htmlToText(first.bodyhtml || "");
  const description = text.length >= 10 ? text.slice(0, 2000) : `${first.title}${category ? ` — ${category}` : ""}`;
  if (text.length < 10) notes.push("No description in Shopify, a short one was generated");

  const tags = (first.tags || "").split(",").map((t) => t.trim().toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 8);

  const parsed = productInput.safeParse({
    type: "jewellery", name: first.title, brand: (first.vendor || "").slice(0, 60), category: category.slice(0, 60),
    price, mrp: mrpCandidate && mrpCandidate > price ? mrpCandidate : undefined,
    units: finalSizes.length ? undefined : anyQty ? units : DEFAULT_UNITS, sizes: finalSizes, colors,
    tags, description, images: [],
  });
  if (!parsed.success) { const i = parsed.error.issues[0]; return { error: `${String(i.path[0] ?? "product")}: ${i.message}` }; }
  return { ok: { handle: first.handle, input: parsed.data, imageUrls, colorImageUrls, notes } };
}
