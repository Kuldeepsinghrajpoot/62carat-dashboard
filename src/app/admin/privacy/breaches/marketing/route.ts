import { adminRoute } from "@/lib/api-helpers";
import { getConsentOverview } from "@/lib/privacy-admin";

export const dynamic = "force-dynamic";
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;

/** CSV of everyone whose latest answer is "yes, send me offers". Use ONLY this list for offers and campaigns. */
export const GET = adminRoute(async () => {
  const { marketing } = await getConsentOverview();
  const csv = ["Name,Email,Phone,Agreed on", ...marketing.map((p) => [p.name, p.email, p.phone, p.since.slice(0, 10)].map(cell).join(","))].join("\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="marketing-allowed-${new Date().toISOString().slice(0, 10)}.csv"` } });
});