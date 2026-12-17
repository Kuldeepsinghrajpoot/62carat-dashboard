import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { HttpError, adminRoute } from "@/lib/api-helpers";
import { ensureInvoice, invoiceDoc, invoicePdf } from "@/lib/invoice-store";
import { mergePdfs } from "@/lib/invoice-pdf";
import { pdfResponse } from "@/lib/pdf-response";

export const maxDuration = 60;
const MAX = 100;
const ids = (s: string | null) => (s ?? "").split(",").map((x) => x.trim()).filter((x) => isId(x));

/** One PDF with many invoices. ?ids=<invoice ids> or ?orders=<order ids> (invoices are created for orders that have none), ?prices=0 hides prices. */
export const GET = adminRoute(async (req) => {
  const u = new URL(req.url);
  const hide = u.searchParams.get("prices") === "0" ? true : undefined;
  await connectDB();
  let list: any[] = [];
  const invIds = ids(u.searchParams.get("ids")).slice(0, MAX);
  const orderIds = ids(u.searchParams.get("orders")).slice(0, MAX);
  if (invIds.length) list = (await prisma.invoice.findMany({ where: { id: { in: invIds } }, orderBy: [{ seq: "asc" }, { issuedAt: "asc" }] })).map(invoiceDoc);
  else if (orderIds.length) { for (const o of orderIds) { const inv = await ensureInvoice(o); if (inv) list.push(inv); } }
  if (!list.length) throw new HttpError("There are no invoices to download for this selection.", 404);
  const parts: Uint8Array[] = [];
  for (const inv of list) parts.push(await invoicePdf(inv, { hidePrices: hide }));
  return pdfResponse(await mergePdfs(parts), `Invoices-${list.length}.pdf`, u.searchParams.get("download") === "1");
});