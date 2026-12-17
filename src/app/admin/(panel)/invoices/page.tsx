import { InvoicesAdmin } from "@/components/admin/invoices-admin";
import { getInvoiceRows } from "@/lib/repo-invoices";

export const metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

export default async function InvoicesPage() {
  return <InvoicesAdmin initial={await getInvoiceRows()} />;
}