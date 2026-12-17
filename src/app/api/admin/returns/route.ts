import { connectDB, prisma } from "@/lib/db";
import { returnDoc } from "@/lib/db-map";
import { adminRoute, ok } from "@/lib/api-helpers";
import { toReturn } from "@/lib/repo-returns";

export const dynamic = "force-dynamic";

export const GET = adminRoute(async (req) => {
  const status = new URL(req.url).searchParams.get("status");
  await connectDB();
  const rows = await prisma.returnRequest.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 300 });
  return ok({ returns: rows.map((r) => toReturn(returnDoc(r))) });
});
