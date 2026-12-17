export interface Slide {
  id: string; title: string; href: string; image: string; mobileImage?: string; active: boolean; order: number;
  heading?: string; subtext?: string; buttonLabel?: string;
  /** ISO date-times. Empty = no start / no end. */
  startsAt?: string; endsAt?: string;
}
export interface BrandItem { id: string; name: string; logo?: string; href: string; active: boolean; order: number }

/** Where a brand tile leads when no custom link is set. */
export const brandHref = (b: Pick<BrandItem, "name" | "href">) => b.href || `/shop?collection=${encodeURIComponent(b.name)}`;

export type SlideState = "live" | "scheduled" | "expired" | "hidden";
/** What a visitor sees right now: the on/off switch first, then the schedule window. */
export function slideState(s: Pick<Slide, "active" | "startsAt" | "endsAt">, now = Date.now()): SlideState {
  if (!s.active) return "hidden";
  if (s.startsAt && Date.parse(s.startsAt) > now) return "scheduled";
  if (s.endsAt && Date.parse(s.endsAt) <= now) return "expired";
  return "live";
}
