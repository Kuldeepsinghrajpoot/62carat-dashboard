import { isId } from "@/lib/db-map";
import { HttpError, adminRoute } from "@/lib/api-helpers";
import { ensureInvoice, invoicePdf } from "@/lib/invoice-store";
import { invoiceFileName } from "@/lib/invoice-core";
import { pdfResponse } from "@/lib/pdf-response";

/** The invoice PDF of an order (created now if the order has none yet). ?prices=0 = copy without prices. */
export const GET = adminRoute(async (req, { params }) => {
  const { id } = await params;
  if (!isId(id)) throw new HttpError("Order not found.", 404);
  const inv = await ensureInvoice(id);
  if (!inv) throw new HttpError("An invoice is made once the order is confirmed (not while it waits for payment or after it is cancelled).", 400);
  const u = new URL(req.url);
  const bytes = await invoicePdf(inv, { hidePrices: u.searchParams.get("prices") === "0" ? true : undefined });
  return pdfResponse(bytes, invoiceFileName(inv.number), u.searchParams.get("download") === "1");
});