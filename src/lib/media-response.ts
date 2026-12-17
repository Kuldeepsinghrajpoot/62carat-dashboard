import { connectDB, prisma } from "@/lib/db";
import { isId } from "@/lib/db-map";
import { readLocalImage } from "@/lib/local-media";


/** Applies Cloudinary format and quality transforms for legacy remote media. */
const optimized = (url: string, kind: "image" | "video") => url.replace(`/${kind}/upload/`, `/${kind}/upload/f_auto,q_auto/`);

/** Serves a local image, legacy database bytes, or legacy remote media by its stable id. */
export async function mediaResponse(id: string, kind: "image" | "video") {
  if (!isId(id)) return new Response("Not found", { status: 404 });
  if (kind === "image") {
    const bytes = await readLocalImage(`${id}.webp`);
    if (bytes) return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" } });
  }
  await connectDB();
  const doc = await prisma.image.findUnique({ where: { id } });
  if (!doc || doc.resourceType !== kind) return new Response("Not found", { status: 404 });
  const cache = "public, max-age=31536000, immutable"; // a media id never changes content
  if (doc.url) return new Response(null, { status: 302, headers: { Location: optimized(doc.url, kind), "Cache-Control": cache } });
  if (!doc.data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(doc.data), { headers: { "Content-Type": doc.contentType || "image/webp", "Cache-Control": cache } });
}
