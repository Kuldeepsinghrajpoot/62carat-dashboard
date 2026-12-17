/* Invoices in the database: settings, numbering, creating an invoice from an order, the PDF bytes.
   Used by the dashboard (admin) and the website (customer download). An invoice is created once and then kept as its own record. */
import sharp from "sharp";
import { connectDB, prisma } from "./db";
import { Prisma } from "@/generated/prisma/client";
import { doc as toDoc, orderDoc, orderInclude, reviveDates } from "./db-map";
import { buildInvoiceDoc, counterKey, formatInvoiceNumber, mergeInvoiceSettings, type InvoiceDoc, type InvoiceSettings } from "./invoice-core";
import { renderInvoicePdf } from "./invoice-pdf";

 
export const INVOICE_STATUSES = ["placed", "confirmed", "shipped", "delivered"]; // orders that get an invoice

export async function getInvoiceSettings(): Promise<InvoiceSettings> {
  try {
    await connectDB();
    const doc = await prisma.setting.findUnique({ where: { key: "invoice" } });
    return mergeInvoiceSettings(doc?.data as any);
  } catch {
    return mergeInvoiceSettings(null);
  }
}

export async function saveInvoiceSettings(s: InvoiceSettings): Promise<InvoiceSettings> {
  await connectDB();
  const data = s as unknown as Prisma.InputJsonValue;
  await prisma.setting.upsert({ where: { key: "invoice" }, create: { key: "invoice", data }, update: { data } });
  return s;
}

/** Next running number for the series, handed out atomically (two orders at once never get the same number). */
async function nextSeq(s: InvoiceSettings, when: Date): Promise<number> {
  const key = counterKey(s, when);
  const first = Math.max(1, Math.floor(s.startAt || 1));
  const rows = await prisma.$queryRawUnsafe<{ seq: number }[]>(
    `INSERT INTO "Setting" (key, data, "updatedAt") VALUES ($1, '{"seq":1}'::jsonb, now()) ON CONFLICT (key) DO UPDATE SET data = jsonb_set("Setting".data, '{seq}', to_jsonb(COALESCE(("Setting".data->>'seq')::int, 0) + 1)), "updatedAt" = now() RETURNING (data->>'seq')::int AS seq`,
    key,
  );
  let seq: number = Number(rows[0]?.seq ?? 1);
  if (seq < first) { // the owner moved the starting number up
    await prisma.setting.update({ where: { key }, data: { data: { seq: first } } });
    seq = first;
  }
  return seq;
}

const asObj = (o: any) => (o?.toObject ? o.toObject() : o);

/** An invoice row as the old document: `_id`, `order`, `user`, and `edits[].at` as Dates. */
export function invoiceDoc(row: any): InvoiceRecord {
  if (!row) return row;
  const d: any = toDoc(row, { orderId: "order", userId: "user" });
  d.edits = reviveDates(row.edits ?? [], ["at"]);
  return d;
}

async function categoriesOf(order: any): Promise<Record<string, string>> {
  const ids = (order.items ?? []).map((i: any) => String(i.product)).filter(Boolean);
  if (!ids.length) return {};
  try {
    const docs = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, category: true } });
    return Object.fromEntries(docs.map((d) => [d.id, d.category]));
  } catch { return {}; }
}

/** Builds the invoice snapshot for an order from the current settings. */
export async function snapshotForOrder(order: any, settings?: InvoiceSettings, when = new Date()): Promise<InvoiceDoc> {
  const s = settings ?? (await getInvoiceSettings());
  const o = asObj(order);
  return buildInvoiceDoc(o, s, await categoriesOf(o), when);
}

export interface InvoiceRecord {
  _id: any; number: string; seq: number; order: any; orderNumber: string; user?: any; customerName: string; total: number;
  issuedAt: Date; version: number; voided: boolean; doc: InvoiceDoc; edits: { at: Date; by?: string; summary?: string }[];
}

/**
 * Returns the invoice of an order, creating it the first time (so every order that is confirmed has one).
 * Returns null for orders that should not have an invoice yet (waiting for payment) or never will (cancelled).
 */
export async function ensureInvoice(orderId: string, opts: { issuedAt?: Date } = {}): Promise<InvoiceRecord | null> {
  await connectDB();
  const existing = await prisma.invoice.findUnique({ where: { orderId } });
  if (existing) return invoiceDoc(existing);
  const order = orderDoc(await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude }));
  if (!order || !INVOICE_STATUSES.includes(order.status)) return null;

  const settings = await getInvoiceSettings();
  const issued = opts.issuedAt ?? new Date(); // old orders are back-filled with their own order date
  const doc = await snapshotForOrder(order, settings, issued);
  for (let attempt = 0; attempt < 3; attempt++) {
    const seq = await nextSeq(settings, issued);
    const number = formatInvoiceNumber(settings, issued, seq);
    try {
      const created = await prisma.invoice.create({ data: { number, seq, orderId: order._id, orderNumber: order.orderNumber, userId: order.user, customerName: doc.buyer.name, total: doc.totals.total, issuedAt: issued, doc: doc as unknown as Prisma.InputJsonValue, edits: [{ at: issued.toISOString(), by: "system", summary: "Invoice created" }] } });
      return invoiceDoc(created);
    } catch (e: any) {
      if (e?.code === "P2002") { // someone else created this order's invoice a moment ago (or the number clashed): take theirs / try the next number
        const again = await prisma.invoice.findUnique({ where: { orderId } });
        if (again) return invoiceDoc(again);
        continue;
      }
      throw e;
    }
  }
  return null;
}

/** Best effort, never throws: called (and awaited) when an order is confirmed, so the invoice exists before the customer opens the order. */
export async function invoiceOnConfirm(orderId: string): Promise<void> {
  try { await ensureInvoice(orderId); } catch (e) { console.error("[invoice] could not create:", e); }
}

/** A cancelled order's invoice is kept but marked cancelled (its number is never reused). */
export async function voidInvoiceForOrder(orderId: string) {
  try { await connectDB(); await prisma.invoice.updateMany({ where: { orderId }, data: { voided: true } }); } catch (e) { console.error("[invoice] could not void:", e); }
}

/** The logo as PNG bytes for the PDF (the PDF library cannot read WebP). Best effort. */
export async function loadLogoPng(logo?: string): Promise<Uint8Array | undefined> {
  const m = /^\/api\/images\/([a-f0-9]{24})$/.exec(logo ?? "");
  if (!m) return undefined;
  try {
    await connectDB();
    const img = await prisma.image.findUnique({ where: { id: m[1] } });
    let input: Buffer | undefined = img?.data ? Buffer.from(img.data) : undefined;
    if (!input && img?.url) { const r = await fetch(img.url); if (r.ok) input = Buffer.from(await r.arrayBuffer()); }
    if (!input) return undefined;
    return new Uint8Array(await sharp(input).resize({ height: 140, withoutEnlargement: true }).png().toBuffer());
  } catch { return undefined; }
}

export async function invoicePdf(inv: Pick<InvoiceRecord, "number" | "doc" | "voided">, opts: { hidePrices?: boolean } = {}): Promise<Uint8Array> {
  return renderInvoicePdf({ number: inv.number, doc: inv.doc, voided: inv.voided, hidePrices: opts.hidePrices, logoPng: await loadLogoPng(inv.doc.seller.logo) });
}