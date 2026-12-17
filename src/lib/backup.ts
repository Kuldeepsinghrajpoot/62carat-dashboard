/* Backup (download) and restore (upload) of the store's records. Restore is a MERGE: records are added or updated, nothing is ever deleted. */
import { connectDB, prisma } from "./db";
import { addressRows, doc, json, jsonOr, orderData, orderDoc, orderInclude, productData, productInclude, productDoc, userDoc, userInclude } from "./db-map";
 
import { BATCH, type BackupType, type RestoreResult } from "./backup-meta";
export { BACKUP_APP, BACKUP_TYPES, BATCH } from "./backup-meta";
export type { BackupType, RestoreResult } from "./backup-meta";

const isoDeep = (v: any): any => {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(isoDeep);
  if (v && typeof v === "object") {
    const o: any = {};
    for (const [k, x] of Object.entries(v)) o[k] = isoDeep(x);
    return o;
  }
  return v;
};

/** Records in the file format of the old MongoDB backups: `_id`, `user`, `order`, ... (no Postgres-only keys such as `id`). */
export async function readRecords(type: BackupType): Promise<any[]> {
  await connectDB();
  let docs: any[];
  if (type === "products") docs = (await prisma.product.findMany({ include: productInclude, orderBy: { createdAt: "asc" } })).map(productDoc);
  else if (type === "orders") docs = (await prisma.order.findMany({ include: orderInclude, orderBy: { createdAt: "asc" } })).map(orderDoc);
  else if (type === "customers") docs = (await prisma.user.findMany({ where: { guest: { not: true } }, include: userInclude, orderBy: { createdAt: "asc" } })).map((u) => userDoc(u)); // passwords are never exported
  else docs = (await prisma.invoice.findMany({ orderBy: { seq: "asc" } })).map((i) => { const d = doc(i, { orderId: "order", userId: "user" }); return d; });
  return docs.map((d) => { const o = isoDeep(d); delete o.id; delete o.passwordHash; if (Array.isArray(o.addresses)) o.addresses.forEach((x: any) => delete x.id); return o; });
}

/* ---------------------------------------------------------------- CSV (for Excel / Google Sheets) */
const cell = (v: unknown): string => {
  let s = v === undefined || v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // a spreadsheet must never run text from a customer as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const row = (cols: unknown[]) => cols.map(cell).join(",");
const d = (iso?: string) => (iso ? iso.slice(0, 10) : "");

const CSV: Record<BackupType, { head: string[]; map: (r: any) => unknown[] }> = {
  products: {
    head: ["Name", "Slug", "Category", "Price", "MRP", "Total stock", "Stock by size", "Colours", "Fabric", "Wash care", "Occasion", "Fit", "Featured", "Custom stitching", "Created"],
    map: (r) => [r.name, r.slug, r.category, r.price, r.mrp, r.quantity, (r.sizes ?? []).map((s: any) => `${s.label}:${s.qty}`).join(" "), (r.colors ?? []).map((c: any) => c.name).join(" / "), r.fabric, r.washCare, r.occasion, r.fit, r.featured ? "yes" : "", r.customStitch ? "yes" : "", d(r.createdAt)],
  },
  orders: {
    head: ["Order no.", "Date", "Status", "Customer", "Phone", "Email", "Items", "Subtotal", "Discount", "Delivery", "Gift wrap", "Stitching", "Total", "Payment", "Payment status", "Ship to", "City", "State", "Pincode", "Courier", "AWB"],
    map: (r) => [r.orderNumber, d(r.createdAt), r.status, r.customer?.name, r.customer?.phone, r.customer?.email, (r.items ?? []).map((i: any) => `${i.quantity} x ${i.name}${i.size ? ` (${i.size})` : ""}`).join("; "), r.subtotal, r.discount, r.shipping, r.giftFee, r.stitchingFee, r.total, r.payment?.method, r.payment?.status, r.address?.name, r.address?.city, r.address?.state, r.address?.pincode, r.tracking?.carrier, r.tracking?.number],
  },
  customers: {
    head: ["Name", "Email", "Phone", "Wallet balance", "City", "State", "Joined"],
    map: (r) => [r.name, r.email, r.phone, r.walletBalance, r.lastAddress?.city, r.lastAddress?.state, d(r.createdAt)],
  },
  invoices: {
    head: ["Invoice no.", "Date", "Order no.", "Customer", "Total", "Cancelled", "Version"],
    map: (r) => [r.number, d(r.issuedAt), r.orderNumber, r.customerName, r.total, r.voided ? "yes" : "", r.version],
  },
};

export const toCsv = (type: BackupType, records: any[]) => `\uFEFF${[row(CSV[type].head), ...records.map((r) => row(CSV[type].map(r)))].join("\r\n")}\r\n`;

/* ---------------------------------------------------------------- restore (merge) */
const isId = (v: unknown) => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);
const dt = (v: any) => (v === undefined || v === null || v === "" ? undefined : new Date(v));
const dtn = (v: any) => (v === undefined ? undefined : v === null || v === "" ? null : new Date(v));
/** Only the named keys, and never `undefined`; `null` is dropped for required columns. */
const take = (r: any, keys: string[], nullable: string[] = []) => {
  const o: any = {};
  for (const k of keys) if (r[k] !== undefined && r[k] !== null) o[k] = r[k];
  for (const k of nullable) if (r[k] !== undefined) o[k] = r[k];
  return o;
};

const PRODUCT_REQ = ["slug", "type", "name", "brand", "category", "tags", "price", "stock", "highlights", "description", "images", "videoUrl", "returnable", "exchangeable", "fabric", "washCare", "careIcons", "customStitch", "sizeGuides", "fit", "occasion", "badges", "featured", "views"];
const PRODUCT_OPT = ["mrp", "stockCount", "quantity", "flashPrice", "reorderLevel", "ratingAvg", "ratingCount", "sourceHandle"];
const ORDER_KEYS = ["orderNumber", "subtotal", "discount", "shipping", "total", "status", "giftFee", "stitchingFee", "walletUsed", "walletRefunded", "stockReleased"];
const ORDER_OPT = ["customer", "coupon", "address", "gift", "reviewRequest", "timeline", "trackingEvents", "items", "payment", "tracking", "user", "_id"];

/** The row-id → real product ids that exist (an order line may point at a product that is gone: keep the line, drop the link). */
async function knownProducts(items: any[] | undefined): Promise<Set<string>> {
  const ids = [...new Set((items ?? []).map((i) => i?.product && String(i.product)).filter((x) => isId(x)))] as string[];
  if (!ids.length) return new Set();
  return new Set((await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id));
}

const errText = (e: any) => {
  const lines = String(e?.message ?? "Could not save").split("\n").map((l) => l.trim()).filter(Boolean);
  return (e?.code === "P2002" ? "Already exists (duplicate value)." : e?.code === "P2003" ? "Refers to a record that does not exist." : lines[lines.length - 1] ?? "Could not save").slice(0, 140);
};

/** Adds or updates up to BATCH records. With `onlyNew`, records that already exist are left exactly as they are. */
export async function restoreRecords(type: BackupType, records: any[], onlyNew: boolean): Promise<RestoreResult> {
  await connectDB();
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0, failed: [] };

  for (const r of records.slice(0, BATCH)) {
    if (!r || typeof r !== "object") { res.skipped++; continue; }
    const id = isId(r._id) ? String(r._id).toLowerCase() : undefined;
    const idPart = id ? { id } : {};
    let label = "";
    try {
      if (type === "products") {
        if (!r.slug) throw new NoKey();
        label = String(r.slug);
        const base: any = { ...take(r, PRODUCT_REQ, PRODUCT_OPT) };
        base.slug = label;
        for (const k of ["flashEndsAt", "createdAt", "updatedAt"]) { const v = k === "flashEndsAt" ? dtn(r[k]) : dt(r[k]); if (v !== undefined) base[k] = v; }
        if (r.specs !== undefined) base.specs = r.specs;
        if (r.art !== undefined) base.art = r.art;
        if (r.colors !== undefined) base.colors = r.colors;
        if (r.kidSizes !== undefined) base.kidSizes = r.kidSizes;
        if (Array.isArray(r.sizes)) base.sizes = r.sizes;
        const exists = await prisma.product.findUnique({ where: { slug: label }, select: { id: true } });
        if (exists) { if (onlyNew) res.skipped++; else { await prisma.product.update({ where: { id: exists.id }, data: productData(base, "update") }); res.updated++; } }
        else { await prisma.product.create({ data: { ...idPart, ...productData(base, "create") } }); res.added++; }
      } else if (type === "orders") {
        if (!r.orderNumber) throw new NoKey();
        label = String(r.orderNumber);
        const src: any = { ...take(r, ORDER_KEYS, ORDER_OPT), orderNumber: label };
        for (const k of ["deliveredAt", "expectedBy", "expiresAt"]) { const v = dtn(r[k]); if (v !== undefined) src[k] = v; }
        for (const k of ["createdAt", "updatedAt"]) { const v = dt(r[k]); if (v !== undefined) src[k] = v; }
        if (src.payment) src.payment = { ...src.payment, ...(src.payment.paidAt ? { paidAt: new Date(src.payment.paidAt) } : {}) };
        if (src.user === undefined || src.user === null) throw new Error("This order has no customer (user).");
        const known = await knownProducts(src.items);
        if (Array.isArray(src.items)) src.items = src.items.map((i: any) => (i?.product && known.has(String(i.product)) ? i : { ...i, product: undefined }));
        const data = orderData(src);
        delete data.id;
        const exists = await prisma.order.findUnique({ where: { orderNumber: label }, select: { id: true } });
        if (exists) {
          if (onlyNew) res.skipped++;
          else {
            const { items, userId, ...rest } = data;
            await prisma.order.update({ where: { id: exists.id }, data: { ...rest, user: { connect: { id: userId } }, items: { deleteMany: {}, create: items.create } } });
            res.updated++;
          }
        } else { await prisma.order.create({ data: { ...idPart, ...data } }); res.added++; }
      } else if (type === "customers") {
        if (!r.email) throw new NoKey();
        const email = String(r.email).toLowerCase().trim();
        label = String(r.email);
        const base: any = { ...take(r, ["name", "phone", "wishlist", "walletBalance", "guest", "emailVerified"], ["shareToken", "googleId"]), email };
        for (const k of ["createdAt", "updatedAt"]) { const v = dt(r[k]); if (v !== undefined) base[k] = v; }
        const del = dtn(r.deletedAt); if (del !== undefined) base.deletedAt = del;
        if (r.lastAddress !== undefined) base.lastAddress = json(r.lastAddress);
        const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (exists) {
          if (onlyNew) res.skipped++;
          else { await prisma.user.update({ where: { id: exists.id }, data: { ...base, ...(Array.isArray(r.addresses) ? { addresses: { deleteMany: {}, create: addressRows(r.addresses) } } : {}) } }); res.updated++; }
        } else {
          await prisma.user.create({ data: { ...idPart, ...base, name: base.name ?? "", passwordHash: "!restored-from-backup", ...(Array.isArray(r.addresses) ? { addresses: { create: addressRows(r.addresses) } } : {}) } }); // can never match a password: the customer uses “Forgot password”
          res.added++;
        }
      } else {
        if (!r.number) throw new NoKey();
        label = String(r.number);
        const base: any = { ...take(r, ["seq", "orderNumber", "customerName", "total", "version", "voided"]), number: label, doc: jsonOr(r.doc, {}), edits: jsonOr(r.edits, []) };
        if (r.order !== undefined && r.order !== null) base.orderId = String(r.order);
        if (r.user !== undefined) base.userId = r.user === null ? null : String(r.user);
        for (const k of ["issuedAt", "createdAt", "updatedAt"]) { const v = dt(r[k]); if (v !== undefined) base[k] = v; }
        const exists = await prisma.invoice.findUnique({ where: { number: label }, select: { id: true } });
        if (exists) { if (onlyNew) res.skipped++; else { await prisma.invoice.update({ where: { id: exists.id }, data: base }); res.updated++; } }
        else {
          if (!base.orderId || base.seq === undefined || !base.orderNumber) throw new Error("An invoice needs its order, order number and sequence number.");
          await prisma.invoice.create({ data: { ...idPart, ...base } }); res.added++;
        }
      }
    } catch (e: any) {
      if (e instanceof NoKey) res.failed.push({ key: String(r?.name ?? r?.orderNumber ?? "?"), error: "This record has no name / number to match it by." });
      else res.failed.push({ key: label || "?", error: errText(e) });
    }
  }
  return res;
}

class NoKey extends Error {}
