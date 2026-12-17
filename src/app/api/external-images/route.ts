import { createHash } from "node:crypto";
import sharp from "sharp";
import { allowedExternalImageUrl, downloadExternalImage } from "@/lib/external-image";
import { readLocalImage, writeLocalImage } from "@/lib/local-media";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const imageHeaders = { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" };

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url");
  if (!raw || raw.length > 4096) return new Response("A valid image URL is required.", { status: 400 });
  const source = allowedExternalImageUrl(raw);
  if (!source) return new Response("Image host is not allowed.", { status: 403 });

  const fileName = `${createHash("sha256").update(source.toString()).digest("hex")}.webp`;
  try {
    let image = await readLocalImage(fileName);
    if (!image) {
      if (!rateLimit(`external-image:${clientIp(request)}`, 30, 60_000)) return new Response("Too many external image requests.", { status: 429 });
      const downloaded = await downloadExternalImage(source.toString());
      const converted = await sharp(downloaded).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      await writeLocalImage(fileName, converted);
      image = converted;
    }
    return new Response(new Uint8Array(image), { headers: imageHeaders });
  } catch (error) {
    console.error("[media] external image cache failed:", error);
    return new Response("Could not store this image on local media storage.", { status: 502 });
  }
}
