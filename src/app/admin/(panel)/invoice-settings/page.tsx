import { InvoiceSettingsAdmin } from "@/components/admin/invoice-settings-admin";
import { getInvoiceSettings } from "@/lib/invoice-store";

export const metadata = { title: "Invoice settings" };
export const dynamic = "force-dynamic";

export default async function InvoiceSettingsPage() {
  return <InvoiceSettingsAdmin initial={await getInvoiceSettings()} />;
}