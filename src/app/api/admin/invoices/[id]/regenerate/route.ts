import { isId } from "@/lib/db-map";
import { HttpError, adminRoute, ok } from "@/lib/api-helpers";
import { regenerateInvoice } from "@/lib/invoice-admin";
import { toInvoiceRow } from "@/lib/repo-invoices";

export const POST = adminRoute(async (_req, { params }, session) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Invoice not found.", 404);
  return ok({ invoice: toInvoiceRow(await regenerateInvoice(id, session), true) });
});
