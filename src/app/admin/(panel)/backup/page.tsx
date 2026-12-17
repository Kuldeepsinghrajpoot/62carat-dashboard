import { BackupAdmin } from "@/components/admin/backup-admin";

export const metadata = { title: "Backup & restore" };
export const dynamic = "force-dynamic";

export default function BackupPage() {
  return <BackupAdmin />;
}