import { ProductAdmin } from "@/components/admin/product-admin";
import { getProducts } from "@/lib/repo";

export const metadata = { title: "Jewellery" };
export const dynamic = "force-dynamic";

export default async function AdminJewelleryPage() {
  return <ProductAdmin initial={await getProducts()} />;
}