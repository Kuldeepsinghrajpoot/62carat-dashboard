import * as React from "react";
import type { ArtKind, Product, Tone } from "@/lib/types";
import { localImageUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";

/* Soft jewellery illustration shown until real product photos are uploaded.
   Every product gets 4 "views" so the gallery, zoom and swipe still work without photos. */

interface ArtProps {
  kind?: ArtKind;
  tone?: Tone;
  hue: number;
  view?: number;
  className?: string;
  title?: string;
}

/** Elegant placeholder shown until real photos are uploaded (a ring with a stone on a soft tinted background). */
function GemArt({ hue, view, className, title }: { hue: number; view: number; className?: string; title?: string }) {
  const uid = React.useId().replace(/:/g, "");
  const sparks = Array.from({ length: 6 }, (_, i) => ({ x: 70 + ((i * 71 + view * 23) % 170), y: 70 + ((i * 47 + view * 31) % 250), r: 6 + ((i + view) % 3) * 3 }));
  return (
    <svg viewBox="0 0 300 400" className={cn("h-full w-full", className)} role="img" aria-label={title ?? "Jewellery illustration"} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`bg${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={`hsl(${hue} 70% 96%)`} /><stop offset="1" stopColor={`hsl(${(hue + 20) % 360} 55% 88%)`} /></linearGradient>
        <linearGradient id={`gold${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3d98b" /><stop offset="0.5" stopColor="#c99a2e" /><stop offset="1" stopColor="#8f6a10" /></linearGradient>
        <linearGradient id={`gem${uid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={`hsl(${hue} 80% 88%)`} /><stop offset="1" stopColor={`hsl(${(hue + 30) % 360} 70% 60%)`} /></linearGradient>
      </defs>
      <rect width="300" height="400" fill={`url(#bg${uid})`} />
      <circle cx="240" cy="70" r="70" fill="#fff" opacity="0.35" />
      <circle cx="150" cy="250" r="78" fill="none" stroke={`url(#gold${uid})`} strokeWidth="16" />
      <path d="M128 182 L150 150 L172 182" fill="none" stroke={`url(#gold${uid})`} strokeWidth="6" strokeLinejoin="round" />
      <polygon points="150,96 186,128 150,184 114,128" fill={`url(#gem${uid})`} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
      <path d="M114 128 H186 M150 96 L132 128 L150 184 L168 128 Z" fill="none" stroke="#fff" strokeWidth="1.6" opacity="0.8" />
      {sparks.map((d, i) => <path key={i} d={`M${d.x} ${d.y - d.r} L${d.x + d.r / 3} ${d.y - d.r / 3} L${d.x + d.r} ${d.y} L${d.x + d.r / 3} ${d.y + d.r / 3} L${d.x} ${d.y + d.r} L${d.x - d.r / 3} ${d.y + d.r / 3} L${d.x - d.r} ${d.y} L${d.x - d.r / 3} ${d.y - d.r / 3} Z`} fill="#fff" opacity="0.85" />)}
      <ellipse cx="150" cy="352" rx="86" ry="6" fill="#28181d" opacity="0.08" />
    </svg>
  );
}

export function ProductArt({ hue, view = 0, className, title }: ArtProps) {
  return <GemArt hue={hue} view={view} className={className} title={title} />;
}

/* ------------------------------ Product image ----------------------------- */
export function ProductVisual({ product, view = 0, className }: { product: Product; view?: number; className?: string }) {
  const { hue } = product.art;
  const src = product.images?.[view];
  return (
    <div
      className={cn("relative w-full overflow-hidden", "aspect-[3/4]", className)}
      style={{ background: `linear-gradient(140deg, hsl(${hue} 100% 98%), hsl(${hue} 85% 92%))` }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={localImageUrl(src)} alt={product.name} className="h-full w-full object-cover" loading="lazy" decoding="async" />
      ) : (
        <ProductArt {...product.art} view={view} title={product.name} />
      )}
    </div>
  );
}