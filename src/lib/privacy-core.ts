/* DPDP (India) privacy settings and the generated privacy policy. Same file in the website and the dashboard. */

export interface PrivacySettings {
  businessName: string;
  grievanceName: string;
  grievanceEmail: string;
  grievancePhone: string;
  retentionYears: number; // how long order and invoice records are kept (tax and accounting law)
  processors: string; // one service per line: "Name | what it does"
  extra: string; // optional extra paragraphs added to the end of the policy
  customPolicy: string; // when filled, replaces the generated policy completely
  version: string; // date of the last change, set automatically when the owner saves
}

export const DEFAULT_PROCESSORS = [
  "Razorpay | takes online payments (we never see or store your card details)",
  "Shiprocket and courier partners | deliver your order (they receive your name, address and phone)",
  "Our VPS | stores product and review photos",
  "Email and WhatsApp services | send order updates and, only if you agreed, offers",
  "Google | optional \"Continue with Google\" sign-in",
  "Vercel and MongoDB Atlas | host this website and keep our database",
].join("\n");

export const defaultPrivacy = (): PrivacySettings => ({
  businessName: "", grievanceName: "", grievanceEmail: "", grievancePhone: "", retentionYears: 8,
  processors: DEFAULT_PROCESSORS, extra: "", customPolicy: "", version: "",
});

export function mergePrivacy(raw: unknown): PrivacySettings {
  const d = defaultPrivacy();
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PrivacySettings>;
  const s = (v: unknown, fb: string) => (typeof v === "string" ? v : fb);
  const years = Number(r.retentionYears);
  return {
    businessName: s(r.businessName, d.businessName).trim(),
    grievanceName: s(r.grievanceName, d.grievanceName).trim(),
    grievanceEmail: s(r.grievanceEmail, d.grievanceEmail).trim(),
    grievancePhone: s(r.grievancePhone, d.grievancePhone).trim(),
    retentionYears: Number.isFinite(years) && years >= 1 && years <= 15 ? Math.round(years) : d.retentionYears,
    processors: s(r.processors, d.processors),
    extra: s(r.extra, d.extra),
    customPolicy: s(r.customPolicy, d.customPolicy),
    version: s(r.version, d.version),
  };
}

export interface PolicySection { id: string; heading: string; paras: string[]; bullets?: string[] }

/** Text of the "I agree" lines, saved with every consent so we can show exactly what the customer saw. */
export const CONSENT_TEXT = {
  privacy_terms: "I have read the Privacy Policy and agree to my details being used as described in it.",
  marketing: "I agree to receive offers, new arrivals and updates on WhatsApp, SMS and email. I can stop this any time.",
};

/** Turns the owner's text (blank line = new paragraph, line starting with "## " = heading) into sections. */
export function parseCustomPolicy(text: string): PolicySection[] {
  const out: PolicySection[] = [];
  let cur: PolicySection | null = null;
  for (const block of text.replace(/\r/g, "").split(/\n{2,}/)) {
    const t = block.trim();
    if (!t) continue;
    if (t.startsWith("## ")) {
      const [first, ...rest] = t.split("\n");
      cur = { id: `s${out.length + 1}`, heading: first.slice(3).trim(), paras: [] };
      out.push(cur);
      if (rest.join("\n").trim()) cur.paras.push(rest.join("\n").trim());
    } else {
      if (!cur) { cur = { id: "s1", heading: "Privacy policy", paras: [] }; out.push(cur); }
      cur.paras.push(t);
    }
  }
  return out;
}

export function buildPolicy(p: PrivacySettings, c: { name: string; email: string; phone: string; address: string }): PolicySection[] {
  if (p.customPolicy.trim()) return parseCustomPolicy(p.customPolicy);
  const who = p.businessName || c.name;
  const email = p.grievanceEmail || c.email;
  const procs = p.processors.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [a, ...b] = l.split("|"); return b.length ? `${a.trim()}: ${b.join("|").trim()}` : a.trim(); });
  const sections: PolicySection[] = [
    { id: "who", heading: "Who we are", paras: [`${who} (“we”, “us”) runs this website and decides why and how your personal data is used. We follow India's Digital Personal Data Protection Act, 2023 and its Rules. You can reach us at ${email}${c.phone ? ` or ${c.phone}` : ""}${c.address ? `. Our address: ${c.address}` : ""}.`] },
    { id: "collect", heading: "What we collect and why", paras: ["We ask only for what we need, and only for the purpose shown here."], bullets: [
      "Name, email and mobile number: to create your account, confirm your order and send delivery updates.",
      "Delivery address: to ship your order and to arrange an exchange or return.",
      "Order details and payment status: to process, invoice, deliver and support your order. Card, UPI and bank details go straight to Razorpay; we never see or store them.",
      
      "Your bag, wishlist and reviews: to give you the features you use. Reviews you post are shown with your first name.",
      "Messages you send us (contact form, WhatsApp): to reply to you.",
      "Your browser's push-notification address: only if you switch on notifications.",
      "A sign-in cookie and your bag: these are needed for the site to work. We do not use advertising or tracking cookies.",
    ] },
    { id: "marketing", heading: "Offers and marketing", paras: ["We send offers and new-arrival messages only if you tick the separate box that asks for it, and never because you placed an order. Order and delivery messages are not marketing; they are part of your order. You can stop marketing any time from My account → Privacy & my data, from the Unsubscribe page, or by writing to us. Stopping is as easy as starting."] },
    { id: "share", heading: "Who we share your data with", paras: ["We do not sell your data. We share only what is needed with the services that help us run the store:"], bullets: procs },
    { id: "keep", heading: "How long we keep it", paras: [], bullets: [
      `Orders, invoices and payment records: ${p.retentionYears} years, because tax and accounting law requires it. This stays even after you delete your account, but your contact details are removed from it.`,
      "Your account, saved addresses, bag, wishlist, reviews and notification settings: until you delete your account.",
      "Marketing permission: until you withdraw it.",
      "Messages you send us: until your question is resolved, and we delete them when you ask.",
    ] },
    { id: "rights", heading: "Your rights", paras: ["You can, at any time and free of charge:"], bullets: [
      "See and download the data we hold about you: My account → Privacy & my data → Download my data.",
      "Correct it: edit your profile and saved addresses in My account.",
      "Delete it: My account → Privacy & my data → Delete my account. We erase what the law does not require us to keep.",
      "Withdraw any consent you gave, including marketing.",
      "Name another person to exercise these rights for you if you cannot, for example in case of death or incapacity. Write to the Grievance Officer.",
      "Complain. If something is wrong, write to our Grievance Officer first. We reply within 7 days and resolve it within 30 days. If you are still not satisfied, you may complain to the Data Protection Board of India.",
    ] },
    { id: "children", heading: "Children", paras: ["This store is for adults. If you are under 18, please use it with a parent or guardian. We do not knowingly collect a child's data without a parent's permission, and we do not track or target children with advertising."] },
    { id: "security", heading: "Security and breaches", paras: ["Passwords are stored in scrambled form, our site runs over HTTPS, and access to our dashboard is limited to authorised staff. If a breach ever affects your data, we will tell you and the Data Protection Board of India as the law requires."] },
  ];
  if (p.extra.trim()) sections.push({ id: "more", heading: "More information", paras: p.extra.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean) });
  sections.push({ id: "changes", heading: "Changes to this policy", paras: ["If we change this policy in an important way, we will update the date at the top and, where needed, ask for your consent again."] });
  return sections;
}