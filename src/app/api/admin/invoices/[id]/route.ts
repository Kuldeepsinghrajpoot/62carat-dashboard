import { isId } from "@/lib/db-map";
import { HttpError, adminRoute, ok, readJson } from "@/lib/api-helpers";
import { editInvoice, invoiceEditSchema } from "@/lib/invoice-admin";
import { getInvoiceWithDoc, toInvoiceRow } from "@/lib/repo-invoices";

export const dynamic = "force-dynamic";

export const GET = adminRoute(async (_req, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Invoice not found.", 404);
  const inv = await getInvoiceWithDoc(id);
  if (!inv) throw new HttpError("Invoice not found.", 404);
  return ok({ invoice: inv });
});

/** Edit an invoice (a reason is required and is saved on the invoice and in the Activity log). */
export const PATCH = adminRoute(async (req, { params }, session) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Invoice not found.", 404);
  const v = invoiceEditSchema.parse(await readJson(req));
  const r = await editInvoice(id, v, session);
  return ok({ invoice: toInvoiceRow(r.invoice, true), changed: r.changed });
});