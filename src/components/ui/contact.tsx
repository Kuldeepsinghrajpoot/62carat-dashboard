import * as React from "react";
import {
  AlertCircle, BarChart3, Boxes, CalendarDays, CircleDot, CreditCard, Eye, FileText, Gem, Globe, IndianRupee, Mail, MapPin, MessageSquare, Package,
  Palette, Percent, Phone, Repeat, Ruler, ShieldCheck, ShoppingBag, ShoppingCart, Tag, TrendingUp, User, Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Ico = React.ComponentType<{ className?: string }>;

/** A small round icon tile used in front of phone numbers, emails and section titles. */
export function IconDot({ Icon, tone = "primary", className }: { Icon: Ico; tone?: "primary" | "green" | "sky" | "amber"; className?: string }) {
  const t = { primary: "bg-primary/10 text-primary", green: "bg-emerald-50 text-emerald-600", sky: "bg-sky-50 text-sky-600", amber: "bg-amber-50 text-amber-600" }[tone];
  return <span aria-hidden className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full", t, className)}><Icon className="h-3 w-3" /></span>;
}

/** Phone number with a phone icon. Shows nothing when there is no number (or `empty` text if given). */
export function PhoneText({ value, className, empty }: { value?: string | null; className?: string; empty?: string }) {
  if (!value) return empty ? <span className={cn("text-xs", className)}>{empty}</span> : null;
  return <span className={cn("inline-flex max-w-full items-center gap-1.5", className)}><IconDot Icon={Phone} tone="green" /><span className="truncate">{value}</span></span>;
}

/** Email address with a mail icon. Guest placeholder addresses are hidden. */
export function EmailText({ value, className, empty }: { value?: string | null; className?: string; empty?: string }) {
  if (!value || value.endsWith("@guest.invalid")) return empty ? <span className={cn("text-xs", className)}>{empty}</span> : null;
  return <span className={cn("inline-flex max-w-full items-center gap-1.5", className)}><IconDot Icon={Mail} tone="sky" /><span className="truncate">{value}</span></span>;
}

const AVATAR_TONES = ["bg-primary/10 text-primary", "bg-emerald-50 text-emerald-700", "bg-sky-50 text-sky-700", "bg-amber-50 text-amber-700", "bg-rose-50 text-rose-700", "bg-violet-50 text-violet-700"];
/** Round tile with the customer's initials (colour is picked from the name, so it stays the same). */
export function Avatar({ name, className }: { name?: string | null; className?: string }) {
  const n = (name || "?").trim();
  const initials = n.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
  const tone = AVATAR_TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  return <span aria-hidden className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold", tone, className)}>{initials}</span>;
}

/** Name + email + phone, each line with its icon, next to an initials avatar. */
export function PersonCell({ name, email, phone, className }: { name?: string | null; email?: string | null; phone?: string | null; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <Avatar name={name} />
      <div className="min-w-0 space-y-0.5">
        <p className="truncate font-semibold text-ink">{name || "Customer"}</p>
        <EmailText value={email} className="flex text-xs" />
        <PhoneText value={phone} className="flex text-xs" />
      </div>
    </div>
  );
}

const LABEL_ICONS: Record<string, Ico> = {
  order: ShoppingBag, orders: ShoppingBag, customer: User, who: User, phone: Phone, email: Mail, items: Package, total: IndianRupee, price: IndianRupee, spent: IndianRupee,
  payment: CreditCard, status: CircleDot, placed: CalendarDays, joined: CalendarDays, date: CalendarDays, when: CalendarDays, cart: ShoppingCart, wallet: Wallet,
  product: Gem, "sizes in stock": Ruler, stock: Boxes, views: Eye, invoice: FileText, message: MessageSquare, source: Globe, for: Tag, answer: ShieldCheck,
  where: MapPin, policy: ShieldCheck, size: Ruler, issues: AlertCircle,
};
/** Table heading text with a small matching icon (picked from the label). Unknown labels are left as plain text. */
export function HeadLabel({ children }: { children: string }) {
  const Icon = LABEL_ICONS[children.trim().toLowerCase()];
  if (!Icon) return <>{children}</>;
  return <span className="inline-flex items-center gap-1.5"><Icon className="h-3.5 w-3.5 text-primary/70" aria-hidden />{children}</span>;
}

const TITLE_ICONS: [RegExp, Ico][] = [
  [/enquir/i, MessageSquare], [/customer|people|new users|users/i, User], [/order/i, ShoppingBag], [/running low|stock/i, Boxes], [/top viewed|most viewed/i, TrendingUp],
  [/sales|revenue/i, IndianRupee], [/size/i, Ruler], [/product/i, Gem], [/colour|color/i, Palette], [/pay/i, CreditCard], [/return|exchange|come back/i, Repeat], [/week/i, BarChart3], [/rate/i, Percent],
];
/** Icon for a section title, chosen from the words in it. */
export function TitleIcon({ title, className }: { title: string; className?: string }) {
  const Icon = TITLE_ICONS.find(([re]) => re.test(title))?.[1];
  if (!Icon) return null;
  return <span aria-hidden className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-sm bg-primary/10 text-primary", className)}><Icon className="h-4 w-4" /></span>;
}
