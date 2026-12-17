import sharp from "sharp";
import { connectDB, prisma } from "../src/lib/db";
import { cloudinaryConfigured, deleteFromCloudinary } from "../src/lib/cloudinary";
import { downloadExternalImage } from "../src/lib/external-image";
import { readLocalImage, writeLocalImage } from "../src/lib/local-media";
import { saveImageBuffer } from "../src/lib/images";
import { cloudinaryImageId } from "../src/lib/repo-reviews";

const cloudinaryIds = new Set<string>();
const blockedCloudinaryIds = new Set<string>();
const cachedUrls = new Map<string, string>();
let migrated = 0;
let failed = 0;

async function migrateReferences<T>(
  label: string,
  rows: T[],
  rowId: (row: T) => string,
  values: (row: T) => string[],
  update: (row: T, next: string[]) => Promise<void>,
) {
  for (const row of rows) {
    try {
      const current = values(row);
      const next = await Promise.all(current.map(localizeUrl));
      if (next.some((value, index) => value !== current[index])) {
        await update(row, next);
        migrated++;
      }
    } catch (error) {
      failed++;
      for (const source of values(row)) {
        const id = cloudinaryImageId(source);
        if (id) blockedCloudinaryIds.add(id);
      }
      console.error(`[media] failed to migrate ${label} ${rowId(row)}:`, error);
    }
  }
}

async function localizeUrl(source: string): Promise<string> {
  const secureSource = source.replace(/^http:/i, "https:");
  if (!/^https:\/\//i.test(secureSource)) return source;
  const cached = cachedUrls.get(secureSource);
  if (cached) return cached;
  const bytes = await downloadExternalImage(secureSource);
  const localUrl = await saveImageBuffer(bytes, "migrated-image");
  cachedUrls.set(secureSource, localUrl);
  const id = cloudinaryImageId(secureSource);
  if (id) cloudinaryIds.add(id);
  return localUrl;
}

async function migrateStoredImages() {
  const images = await prisma.image.findMany({ where: { resourceType: "image" } });
  if (images.some((image) => image.publicId) && !cloudinaryConfigured()) {
    throw new Error("Cloudinary credentials are required to migrate and remove existing uploaded images.");
  }

  for (const image of images) {
    try {
      const fileName = `${image.id}.webp`;
      let bytes = await readLocalImage(fileName);
      if (!bytes) {
        if (image.data) bytes = Buffer.from(image.data);
        else if (image.url) bytes = await downloadExternalImage(image.url);
        else {
          console.warn(`[media] skipped ${image.id}: no local file, database bytes, or downloadable URL`);
          failed++;
          continue;
        }
        const result = await sharp(bytes).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
        bytes = result.data;
        await writeLocalImage(fileName, bytes);
        await prisma.image.update({
          where: { id: image.id },
          data: { data: null, url: null, contentType: "image/webp", size: bytes.length, width: result.info.width, height: result.info.height },
        });
      } else {
        await prisma.image.update({ where: { id: image.id }, data: { data: null, url: null, contentType: "image/webp", size: bytes.length } });
      }

      if (image.publicId) {
        await deleteFromCloudinary(image.publicId, "image");
        await prisma.image.update({ where: { id: image.id }, data: { publicId: null } });
      } else {
        const id = image.url ? cloudinaryImageId(image.url) : null;
        if (id) cloudinaryIds.add(id);
      }
      migrated++;
    } catch (error) {
      failed++;
      console.error(`[media] failed to migrate image ${image.id}:`, error);
    }
  }
}

async function migrateReferencedImages() {
  const reviews = await prisma.review.findMany({ select: { id: true, avatar: true, photos: true } });
  await migrateReferences("review images", reviews, (row) => row.id, (row) => [row.avatar, ...row.photos], async (row, next) => {
    await prisma.review.update({ where: { id: row.id }, data: { avatar: next[0], photos: next.slice(1) } });
  });

  const videos = await prisma.video.findMany({ select: { id: true, poster: true } });
  await migrateReferences("video poster", videos, (row) => row.id, (row) => [row.poster], async (row, [poster]) => {
    await prisma.video.update({ where: { id: row.id }, data: { poster } });
  });

  const products = await prisma.product.findMany({ select: { id: true, images: true } });
  await migrateReferences("product images", products, (row) => row.id, (row) => row.images, async (row, images) => {
    await prisma.product.update({ where: { id: row.id }, data: { images } });
  });

  const collections = await prisma.collection.findMany({ select: { id: true, image: true } });
  await migrateReferences("collection image", collections, (row) => row.id, (row) => [row.image], async (row, [image]) => {
    await prisma.collection.update({ where: { id: row.id }, data: { image } });
  });

  const banners = await prisma.banner.findMany({ select: { id: true, image: true } });
  await migrateReferences("banner image", banners, (row) => row.id, (row) => row.image ? [row.image] : [], async (row, [image]) => {
    await prisma.banner.update({ where: { id: row.id }, data: { image } });
  });

  const slides = await prisma.slide.findMany({ select: { id: true, image: true, mobileImage: true } });
  await migrateReferences("slide image", slides, (row) => row.id, (row) => [row.image, ...(row.mobileImage ? [row.mobileImage] : [])], async (row, next) => {
    await prisma.slide.update({ where: { id: row.id }, data: { image: next[0], mobileImage: row.mobileImage ? next[1] : null } });
  });

  const brands = await prisma.brand.findMany({ select: { id: true, logo: true } });
  await migrateReferences("brand logo", brands, (row) => row.id, (row) => row.logo ? [row.logo] : [], async (row, [logo]) => {
    await prisma.brand.update({ where: { id: row.id }, data: { logo } });
  });

  const returnRequests = await prisma.returnRequest.findMany({ select: { id: true, photos: true } });
  await migrateReferences("return photos", returnRequests, (row) => row.id, (row) => row.photos, async (row, photos) => {
    await prisma.returnRequest.update({ where: { id: row.id }, data: { photos } });
  });

  const orderItems = await prisma.orderItem.findMany({ where: { image: { not: null } }, select: { id: true, image: true } });
  await migrateReferences("order item image", orderItems, (row) => row.id, (row) => row.image ? [row.image] : [], async (row, [image]) => {
    await prisma.orderItem.update({ where: { id: row.id }, data: { image } });
  });
}

async function removeMigratedCloudinaryImages() {
  for (const id of cloudinaryIds) {
    if (blockedCloudinaryIds.has(id)) continue;
    try {
      await deleteFromCloudinary(id, "image");
    } catch (error) {
      failed++;
      console.error(`[media] local copy is saved, but Cloudinary image ${id} could not be deleted:`, error);
    }
  }
}

async function main() {
  await connectDB();
  await migrateStoredImages();
  await migrateReferencedImages();
  const deletableCloudinaryIds = [...cloudinaryIds].filter((id) => !blockedCloudinaryIds.has(id));
  if (deletableCloudinaryIds.length && !cloudinaryConfigured()) {
    console.warn("[media] Cloudinary copies referenced directly by reviews or video posters were not deleted; configure credentials and rerun.");
    failed++;
  } else {
    await removeMigratedCloudinaryImages();
  }
  console.log(`[media] migration finished: ${migrated} records moved, ${failed} issues, ${deletableCloudinaryIds.length} Cloudinary images queued for deletion.`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error("[media] migration failed:", error);
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
