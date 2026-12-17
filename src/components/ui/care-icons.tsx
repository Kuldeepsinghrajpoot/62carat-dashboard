import { Ban, CircleDot, Droplet, Flame, Gem, Hand, Layers, Package, Shield, ShieldCheck, Sparkles, Waves, Wind, type LucideIcon } from "lucide-react";
import { CARE_ICONS, careIconLabel } from "@/lib/extras";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  goldplated: Sparkles, rosegold: Sparkles, silver925: Gem, brass: CircleDot, steel: Shield, oxidised: Sparkles,
  cz: Gem, pearl: CircleDot, hypoallergenic: ShieldCheck, nickelfree: Ban, antitarnish: ShieldCheck,
  keepdry: Droplet, noperfume: Wind, pouch: Package, softcloth: Hand, noswim: Waves, separately: Layers, noheat: Flame,
};

/** Material & care icons shown on the product page (the owner ticks them for each product in the dashboard). */
export function CareIcons({ keys, className }: { keys?: string[]; className?: string }) {
  const list = (keys ?? []).filter((k) => CARE_ICONS.some((c) => c.key === k));
  if (!list.length) return null;
  return (
    <ul aria-label="Material and care" className={cn("flex flex-wrap gap-3", className)}>
      {list.map((k) => {
        const Icon = ICONS[k] ?? Gem;
        return (
          <li key={k} className="flex w-[4.5rem] flex-col items-center gap-1.5 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-primary"><Icon className="h-5 w-5" aria-hidden /></span>
            <span className="text-[11px] leading-tight text-body">{careIconLabel(k)}</span>
          </li>
        );
      })}
    </ul>
  );
}