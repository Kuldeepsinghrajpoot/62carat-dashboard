"use client";
import { PhoneText, EmailText, PersonCell, HeadLabel, TitleIcon } from "@/components/ui/contact";
import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { postJson } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import type { PrivacySettings } from "@/lib/privacy-core";
import type { BreachRow, ConsentRow, DeletionRow, PersonRow } from "@/lib/privacy-admin";
import { AdminPageHeader } from "./shell";

const TABS = [["overview", "Overview"], ["policy", "Policy & officer"], ["consents", "Consent log"], ["deletions", "Deletions"], ["breaches", "Breach register"]] as const;
type Tab = (typeof TABS)[number][0];
const when = (iso: string) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "—");
const day = (iso: string) => (iso ? iso.slice(0, 10) : "");
const SOURCE: Record<string, string> = { signup: "Sign-up", google: "Google sign-in", checkout: "Checkout", newsletter: "Newsletter box", contact: "Contact form", account: "My account", unsubscribe: "Unsubscribe page", deletion: "Account deleted" };
const PURPOSE: Record<string, string> = { privacy_terms: "Privacy policy", marketing: "Offers & marketing" };

function Card({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-sm border border-line bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-lg">{title}</h2>
      {hint && <p className="mt-1 text-sm">{hint}</p>}
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

export function PrivacyAdmin({ settings, consent, deletions, breaches: initialBreaches }: {
  settings: PrivacySettings;
  consent: { log: ConsentRow[]; marketing: PersonRow[]; total: number; withdrawn: number };
  deletions: DeletionRow[];
  breaches: BreachRow[];
}) {
  const [tab, setTab] = React.useState<Tab>("overview");
  const openBreaches = initialBreaches.filter((b) => b.status !== "closed").length;
  const officerOk = !!(settings.grievanceEmail && settings.grievanceName);

  return (
    <>
      <AdminPageHeader title="Privacy (DPDP)" description="Your privacy policy, customer consent records, account deletions and breach register, for India's Digital Personal Data Protection Act." />
      <div role="tablist" aria-label="Privacy" className="no-scrollbar mb-5 flex gap-1 overflow-x-auto rounded-sm bg-card p-1 shadow-card ring-1 ring-line">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("min-h-10 shrink-0 rounded-lg px-3.5 text-sm font-medium transition", tab === k ? "bg-primary text-white" : "text-body hover:bg-surface")}>{label}</button>
        ))}
      </div>
      <div className="space-y-6 pb-24">
        {tab === "overview" && <Overview settings={settings} consent={consent} deletions={deletions.length} openBreaches={openBreaches} officerOk={officerOk} go={setTab} />}
        {tab === "policy" && <PolicyForm initial={settings} />}
        {tab === "consents" && <ConsentLog consent={consent} />}
        {tab === "deletions" && <Deletions rows={deletions} />}
        {tab === "breaches" && <Breaches initial={initialBreaches} />}
      </div>
    </>
  );
}

/* --------------------------------- overview --------------------------------- */
function Overview({ settings, consent, deletions, openBreaches, officerOk, go }: { settings: PrivacySettings; consent: { marketing: PersonRow[]; total: number; withdrawn: number }; deletions: number; openBreaches: number; officerOk: boolean; go: (t: Tab) => void }) {
  const stat = (label: string, value: string | number, hint?: string) => (
    <div className="rounded-sm border border-line bg-card p-4 shadow-card"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-ink">{value}</p>{hint && <p className="mt-0.5 text-xs">{hint}</p>}</div>
  );
  const items: [boolean, string, string, Tab | null][] = [
    [officerOk, "Grievance Officer name and email are set", "Policy & officer", "policy"],
    [!!settings.version, "Privacy policy saved at least once (gives it a “last updated” date)", "Policy & officer", "policy"],
    [true, "Consent tick boxes on sign-up, checkout, contact form and newsletter (built in)", "", null],
    [true, "Customers can download their data and delete their account (built in)", "", null],
    [openBreaches === 0, openBreaches ? `${openBreaches} breach incident(s) still open` : "No open breach incidents", "Breach register", "breaches"],
  ];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stat("Allow offers", consent.marketing.length, "people who currently said yes")}
        {stat("Stopped offers", consent.withdrawn, "withdrew their consent")}
        {stat("Consent records", consent.total, "saved as proof")}
        {stat("Accounts deleted", deletions)}
      </div>
      <Card title="DPDP checklist" hint="The main duties start in May 2027. This is a guide and not legal advice: ask your lawyer or CA to read the policy once.">
        <ul className="space-y-2">
          {items.map(([done, text, link, t]) => (
            <li key={text} className="flex items-start gap-3 text-sm">
              <CheckCircle2 className={cn("mt-0.5 h-5 w-5 shrink-0", done ? "text-emerald-600" : "text-slate-300")} />
              <span className="flex-1">{text}</span>
              {!done && t && <button type="button" onClick={() => go(t)} className="shrink-0 font-semibold text-primary hover:underline">{link}</button>}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Sending offers" hint="Send offers and campaigns ONLY to people on this list. Anyone who is not on it has not agreed, or has stopped.">
        <Button asChild variant="outline"><a href="/api/admin/privacy/marketing"><Download className="h-4 w-4" /> Download offers list (CSV)</a></Button>
        <p className="text-xs">Order and delivery messages are not marketing and can go to everyone who ordered.</p>
      </Card>
      <Card title="If a customer writes to you" hint="Rules you must follow">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Download, correction and deletion are self-service for customers (My account → Privacy &amp; my data). If someone writes to you instead, ask them to use that page, or help them do it.</li>
          <li>Reply to every privacy complaint. The law allows up to 90 days, our policy promises 7 days to reply and 30 days to resolve: change it in the Policy tab if you need to.</li>
          <li>If customer data is ever leaked, write it in the Breach register at once. You must tell the affected customers and the Data Protection Board, with a detailed report within 72 hours.</li>
          <li>After {settings.retentionYears} years you may delete old order and invoice records. They are kept until then because of tax law.</li>
        </ul>
      </Card>
    </>
  );
}

/* ------------------------------ policy & officer ------------------------------ */
function PolicyForm({ initial }: { initial: PrivacySettings }) {
  const router = useRouter();
  const [s, setS] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof PrivacySettings>(k: K, v: PrivacySettings[K]) => setS((c) => ({ ...c, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await postJson<{ settings: PrivacySettings }>("/api/admin/privacy", s, "PUT");
      setS(r.settings);
      toast.success("Privacy settings saved", { description: "The privacy page on the website is updated." });
      router.refresh();
    } catch (e) { toast.error("Could not save", { description: e instanceof Error ? e.message : "Please check the values." }); }
    finally { setBusy(false); }
  };
  return (
    <>
      <Card title="Grievance Officer" hint="The person customers write to about privacy. Shown on the privacy page and in each customer's account. Empty fields use your shop email and phone.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name (legal)"><Input value={s.businessName} onChange={(e) => set("businessName", e.target.value)} /></Field>
          <Field label="Officer name"><Input value={s.grievanceName} onChange={(e) => set("grievanceName", e.target.value)} placeholder="e.g. Aarti Sharma, Owner" /></Field>
          <Field label="Officer email"><Input type="email" value={s.grievanceEmail} onChange={(e) => set("grievanceEmail", e.target.value)} /></Field>
          <Field label="Officer phone"><Input value={s.grievancePhone} onChange={(e) => set("grievancePhone", e.target.value)} /></Field>
        </div>
      </Card>
      <Card title="Policy details" hint="The website builds a full privacy policy from these. Last updated: automatic.">
        <Field label="Keep order and invoice records for (years)" hint="Tax and accounting law. 8 is a safe default; check with your CA."><Select value={String(s.retentionYears)} onChange={(e) => set("retentionYears", Number(e.target.value))}>{[6, 7, 8, 10].map((y) => <option key={y} value={y}>{y} years</option>)}</Select></Field>
        <Field label="Services that receive customer data" hint="One per line: Name | what it does. Remove ones you do not use, add new ones."><Textarea className="min-h-36 font-mono text-xs" value={s.processors} onChange={(e) => set("processors", e.target.value)} /></Field>
        <Field label="Extra paragraphs (optional)" hint="Added before “Changes to this policy”. Blank line = new paragraph."><Textarea className="min-h-24" value={s.extra} onChange={(e) => set("extra", e.target.value)} /></Field>
      </Card>
      <Card title="Write your own policy (optional)" hint="If you fill this, it replaces the generated policy completely. Start a heading with “## ”, and leave a blank line between paragraphs. Leave empty to use the generated one.">
        <Textarea className="min-h-48" value={s.customPolicy} onChange={(e) => set("customPolicy", e.target.value)} placeholder={"## Who we are\nText…\n\n## Your rights\nText…"} />
      </Card>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 p-3 backdrop-blur lg:left-72"><div className="mx-auto flex max-w-5xl justify-end"><Button onClick={save} disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save privacy settings"}</Button></div></div>
    </>
  );
}

/* --------------------------------- consent log --------------------------------- */
function ConsentLog({ consent }: { consent: { log: ConsentRow[]; marketing: PersonRow[]; total: number } }) {
  const [q, setQ] = React.useState("");
  const [purpose, setPurpose] = React.useState("all");
  const rows = consent.log.filter((r) => (purpose === "all" || r.purpose === purpose) && (!q || `${r.name} ${r.email} ${r.phone}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <Card title="Consent log" hint={`Newest ${consent.log.length} of ${consent.total} records. Every “I agree” and every “stop” is saved with the exact words and the policy date. Nothing here can be edited.`}>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone" aria-label="Search consents" className="sm:max-w-xs" />
        <Select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="sm:max-w-xs" aria-label="Purpose"><option value="all">All purposes</option><option value="marketing">Offers &amp; marketing</option><option value="privacy_terms">Privacy policy</option></Select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-176 text-left text-sm">
          <thead><tr className="border-b border-line text-xs uppercase tracking-wide text-slate-500"><th className="py-2 pr-3"><HeadLabel>When</HeadLabel></th><th className="pr-3"><HeadLabel>Who</HeadLabel></th><th className="pr-3"><HeadLabel>For</HeadLabel></th><th className="pr-3"><HeadLabel>Answer</HeadLabel></th><th className="pr-3"><HeadLabel>Where</HeadLabel></th><th><HeadLabel>Policy</HeadLabel></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line/60 align-top" title={r.text}>
                <td className="whitespace-nowrap py-2 pr-3">{when(r.at)}</td>
                <td className="pr-3"><span className="font-medium text-ink">{r.name || "—"}</span><br /><span className="mt-0.5 flex flex-wrap gap-x-2 text-xs"><EmailText value={r.email} /><PhoneText value={r.phone} /></span></td>
                <td className="pr-3">{PURPOSE[r.purpose] ?? r.purpose}</td>
                <td className="pr-3"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.granted ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700")}>{r.granted ? "Agreed" : "Withdrawn"}</span></td>
                <td className="pr-3">{SOURCE[r.source] ?? r.source}</td>
                <td>{r.policyVersion || "—"}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="py-8 text-center">Nothing to show yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------------------------- deletions ---------------------------------- */
function Deletions({ rows }: { rows: DeletionRow[] }) {
  return (
    <Card title="Account deletions" hint="Customers delete their own accounts from My account. Each one is recorded here as proof, without personal details.">
      {rows.length === 0 && <p className="py-6 text-center text-sm">No accounts have been deleted.</p>}
      <ul className="space-y-3">
        {rows.map((d) => (
          <li key={d.id} className="rounded-sm border border-line p-4 text-sm">
            <p className="font-semibold text-ink">{d.emailHint || "Customer"} <span className="font-normal">· {when(d.at)}</span></p>
            <p className="mt-2"><strong className="text-ink">Erased:</strong> {d.erased.join(", ")}</p>
            <p className="mt-1"><strong className="text-ink">Kept (law):</strong> {d.kept.join("; ")}</p>
            {d.walletForfeited > 0 && <p className="mt-1">Store credit given up: ₹{d.walletForfeited}</p>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ------------------------------- breach register ------------------------------- */
const blank = { title: "", discoveredAt: new Date().toISOString().slice(0, 10), description: "", dataAffected: "", peopleAffected: 0, actionsTaken: "", boardNotifiedAt: "", peopleNotifiedAt: "", status: "open" as BreachRow["status"] };

function Breaches({ initial }: { initial: BreachRow[] }) {
  const router = useRouter();
  const [items, setItems] = React.useState(initial);
  const [now, setNow] = React.useState(() => Date.now());
  const [form, setForm] = React.useState<(typeof blank & { id?: string }) | null>(null);
  const [busy, setBusy] = React.useState(false);
  const f = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setForm((c) => (c ? { ...c, [k]: v } : c));

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const body = { ...form, boardNotifiedAt: form.boardNotifiedAt || null, peopleNotifiedAt: form.peopleNotifiedAt || null };
      const r = form.id ? await postJson<{ item: BreachRow }>(`/api/admin/privacy/breaches/${form.id}`, body, "PUT") : await postJson<{ item: BreachRow }>("/api/admin/privacy/breaches", body);
      setItems((cur) => (form.id ? cur.map((x) => (x.id === form.id ? r.item : x)) : [r.item, ...cur]));
      setForm(null); toast.success("Saved"); router.refresh();
    } catch (e) { toast.error("Could not save", { description: e instanceof Error ? e.message : "Please check the values." }); }
    finally { setBusy(false); }
  };
  const del = async (id: string) => {
    if (!window.confirm("Delete this incident record?")) return;
    try { await postJson(`/api/admin/privacy/breaches/${id}`, {}, "DELETE"); setItems((c) => c.filter((x) => x.id !== id)); toast.success("Deleted"); router.refresh(); }
    catch (e) { toast.error("Could not delete", { description: e instanceof Error ? e.message : "Try again." }); }
  };
  const hoursLeft = (b: BreachRow) => (b.discoveredAt && !b.boardNotifiedAt && b.status !== "closed" ? 72 - Math.floor((now - +new Date(b.discoveredAt)) / 3_600_000) : null);

  return (
    <Card title="Breach register" hint="Write here any time customer data may have leaked or been seen by the wrong person (hacked account, lost phone with the dashboard logged in, wrong email sent to many, and so on). Tell the affected customers and the Data Protection Board without delay, and send the Board a detailed report within 72 hours.">
      {!form && <Button onClick={() => setForm({ ...blank })}><Plus className="h-4 w-4" /> Record an incident</Button>}
      {form && (
        <div className="space-y-4 rounded-sm border border-line bg-surface p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" className="sm:col-span-2"><Input value={form.title} onChange={(e) => f("title", e.target.value)} placeholder="e.g. Admin password shared by mistake" /></Field>
            <Field label="Date you found out"><Input type="date" value={day(form.discoveredAt)} onChange={(e) => f("discoveredAt", e.target.value)} /></Field>
            <Field label="Status"><Select value={form.status} onChange={(e) => f("status", e.target.value as BreachRow["status"])}><option value="open">Open</option><option value="contained">Contained (stopped)</option><option value="closed">Closed</option></Select></Field>
            <Field label="What happened" className="sm:col-span-2"><Textarea value={form.description} onChange={(e) => f("description", e.target.value)} /></Field>
            <Field label="What data was involved"><Input value={form.dataAffected} onChange={(e) => f("dataAffected", e.target.value)} placeholder="Names, phone numbers, addresses…" /></Field>
            <Field label="How many people"><Input type="number" min={0} value={form.peopleAffected} onChange={(e) => f("peopleAffected", Number(e.target.value))} /></Field>
            <Field label="What you did about it" className="sm:col-span-2"><Textarea value={form.actionsTaken} onChange={(e) => f("actionsTaken", e.target.value)} /></Field>
            <Field label="Data Protection Board told on"><Input type="date" value={day(form.boardNotifiedAt)} onChange={(e) => f("boardNotifiedAt", e.target.value)} /></Field>
            <Field label="Affected customers told on"><Input type="date" value={day(form.peopleNotifiedAt)} onChange={(e) => f("peopleNotifiedAt", e.target.value)} /></Field>
          </div>
          <div className="flex gap-2"><Button onClick={save} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save incident</Button><Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button></div>
        </div>
      )}
      {items.length === 0 && !form && <p className="py-4 text-sm">No incidents recorded. That is good news.</p>}
      <ul className="space-y-3">
        {items.map((b) => {
          const left = hoursLeft(b);
          return (
            <li key={b.id} className="rounded-sm border border-line p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold text-ink">{b.title}</p><p className="text-xs">Found {when(b.discoveredAt)} · {b.peopleAffected} people · {b.status}</p></div>
                <div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => setForm({ ...b })}>Edit</Button><Button size="sm" variant="ghost" onClick={() => void del(b.id)} aria-label="Delete incident"><Trash2 className="h-4 w-4" /></Button></div>
              </div>
              {left !== null && <p className={cn("mt-2 rounded-sm px-3 py-2 text-xs font-semibold", left > 0 ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700")}>{left > 0 ? `About ${left} hours left to send the Board a detailed report.` : "The 72-hour report to the Board is overdue. Do it now."}</p>}
              {b.description && <p className="mt-2">{b.description}</p>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}