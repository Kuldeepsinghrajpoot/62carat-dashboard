import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { connectDB, prisma } from "./db";
import { HttpError } from "./api-helpers";
import { cloudinaryConfigured, deleteFromCloudinary, uploadToCloudinary } from "./cloudinary";
import { deleteLocalImage, writeLocalImage } from "./local-media";


const MAX_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const URL_RE = /^\/api\/(?:images|videos)\/([a-f0-9]{24})$/;

/**
 * Validates and resizes an image (max 1600px, WebP), stores it on the VPS and returns its stable URL.
 */
export async function saveImage(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new HttpError("Each photo must be smaller than 8 MB.", 413);
  return saveImageBuffer(Buffer.from(await file.arrayBuffer()), file.name);
}

/** Same as saveImage, for image bytes we already hold (for example a picture downloaded during the Shopify import). */
export async function saveImageBuffer(input: Buffer, name: string): Promise<string> {
  if (input.length > MAX_BYTES) throw new HttpError("Each photo must be smaller than 8 MB.", 413);
  let out: Buffer;
  let width: number | undefined;
  let height: number | undefined;
  try {
    const result = await sharp(input).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    out = result.data;
    width = result.info.width;
    height = result.info.height;
  } catch {
    throw new HttpError(`"${name}" is not a valid image.`, 400);
  }
  const id = randomBytes(12).toString("hex");
  const fileName = `${id}.webp`;
  try {
    await writeLocalImage(fileName, out);
  } catch (e) {
    console.error("[media] local image write failed:", e);
    throw new HttpError("Could not save the photo to local media storage. Check the VPS media directory.", 500);
  }
  try {
    await connectDB();
    await prisma.image.create({ data: { id, contentType: "image/webp", size: out.length, width, height, resourceType: "image" } });
    return `/api/images/${id}`;
  } catch (e) {
    await deleteLocalImage(fileName);
    throw e;
  }
}

/** Uploads a video to Cloudinary, saves its details in the database and returns /api/videos/<id>. Needs Cloudinary. */
export async function saveVideo(file: File): Promise<string> {
  if (!cloudinaryConfigured()) throw new HttpError("Video upload needs Cloudinary. Add the CLOUDINARY_* settings, or paste a video link instead.", 503);
  if (!file.type.startsWith("video/")) throw new HttpError(`"${file.name}" is not a video.`, 400);
  if (file.size > MAX_VIDEO_BYTES) throw new HttpError("Each video must be smaller than 50 MB.", 413);
  let up;
  try { up = await uploadToCloudinary(Buffer.from(await file.arrayBuffer()), "video"); }
  catch (e) { console.error("[cloudinary] video upload failed:", e); throw new HttpError("Could not upload the video. Please try again.", 502); }
  await connectDB();
  try {
    const doc = await prisma.image.create({ data: { url: up.secure_url, publicId: up.public_id, contentType: file.type, size: up.bytes, width: up.width, height: up.height, duration: up.duration, resourceType: "video" } });
    return `/api/videos/${doc.id}`;
  } catch (e) {
    await deleteFromCloudinary(up.public_id, "video").catch(() => {});
    throw e;
  }
}

/** Removes the records and their local files or legacy Cloudinary objects. */
export async function deleteImages(urls: (string | undefined | null)[]) {
  const ids = urls.map((u) => (u ? URL_RE.exec(u)?.[1] : undefined)).filter(Boolean) as string[];
  if (!ids.length) return;
  await connectDB();
  const docs = await prisma.image.findMany({ where: { id: { in: ids } }, select: { id: true, publicId: true, resourceType: true } });
  await Promise.all(docs.map(async (d) => {
    if (d.resourceType === "image") await deleteLocalImage(`${d.id}.webp`);
    if (d.publicId) {
      try { await deleteFromCloudinary(d.publicId, d.resourceType === "video" ? "video" : "image"); }
      catch (e) { console.error("[cloudinary] delete failed:", e); }
    }
  }));
  await prisma.image.deleteMany({ where: { id: { in: ids } } });
}
