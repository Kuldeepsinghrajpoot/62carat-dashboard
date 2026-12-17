import { ActivityAdmin } from "@/components/admin/activity-admin";

export const metadata = { title: "Activity log" };
export const dynamic = "force-dynamic";

export default function ActivityPage() {
  return <ActivityAdmin />;
}