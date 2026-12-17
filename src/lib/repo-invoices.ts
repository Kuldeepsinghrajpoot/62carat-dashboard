import { connectDB, prisma } from "./db";
import { doc } from "./db-map";
import type { InvoiceDoc } from "./invoice-core";

 
export interface InvoiceRow {
  id: string; number: string; orderId: string; orderNumber: string; customerName: string; total: number; issuedAt: string; version: number; voided: boolean; gst: boolean;
  edits: { at: string; by?: string; summary?: string }[];
  doc?: InvoiceDoc; // sent only when one invoice is opened for editing
}

export function toInvoiceRow(d: any, withDoc = false): InvoiceRow {
  return {
    id: String(d._id), number: d.number, orderId: String(d.order ?? d.orderId), orderNumber: d.orderNumber, customerName: d.customerName || d.doc?.buyer?.name || "", total: d.total ?? d.doc?.totals?.total ?? 0,
    issuedAt: new Date(d.issuedAt).toISOString(), version: d.version ?? 1, voided: !!d.voided, gst: !!d.doc?.gst,
    edits: (d.edits ?? []).map((e: any) => ({ at: new Date(e.at).toISOString(), by: e.by || undefined, summary: e.summary || undefined })),
    doc: withDoc ? d.doc : undefined,
  };
}

/** Newest first. The invoice contents are loaded only when one is opened. */
export async function getInvoiceRows(limit = 500): Promise<InvoiceRow[]> {
  await connectDB();
  const rows = await prisma.invoice.findMany({ orderBy: [{ issuedAt: "desc" }, { seq: "desc" }], take: limit, omit: { doc: true } });
  return rows.map((r) => toInvoiceRow(doc(r, { orderId: "order", userId: "user" })));
}

export async function getInvoiceWithDoc(id: string): Promise<InvoiceRow | null> {
  await connectDB();
  const d = await prisma.invoice.findUnique({ where: { id } });
  return d ? toInvoiceRow(doc(d, { orderId: "order", userId: "user" }), true) : null;
}