import { connectDB, prisma } from "@/lib/db";
import { returnDoc } from "@/lib/db-map";
import { ReturnsAdmin } from "@/components/admin/returns-admin";
import { toReturn } from "@/lib/repo-returns";
import { shiprocketConfigured } from "@/lib/shiprocket";
import { razorpayConfigured } from "@/lib/razorpay";
import { getRules } from "@/lib/settings";

export const metadata = { title: "Returns" };
export const dynamic = "force-dynamic";

export default async function AdminReturnsPage() {
  await connectDB();
  const rows = await prisma.returnRequest.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
  const rules = await getRules();
  return <ReturnsAdmin initial={rows.map((r) => toReturn(returnDoc(r)))} shiprocket={shiprocketConfigured()} online={razorpayConfigured()} wallet={{ bonus: rules.wallet.enabled ? rules.wallet.bonusPercent : 0 }} />;
}
