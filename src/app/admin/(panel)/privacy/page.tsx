import { PrivacyAdmin } from "@/components/admin/privacy-admin";
import { getConsentOverview, getDeletions, getPrivacySettings, listBreaches } from "@/lib/privacy-admin";

export const metadata = { title: "Privacy (DPDP)" };
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const [settings, consent, deletions, breaches] = await Promise.all([getPrivacySettings(), getConsentOverview(), getDeletions(), listBreaches()]);
  return <PrivacyAdmin settings={settings} consent={consent} deletions={deletions} breaches={breaches} />;
}