import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const FILE_NAME = /^(?:[a-f0-9]{24}|[a-f0-9]{64})\.webp$/;

function mediaDirectory() {
  return path.resolve(/* turbopackIgnore: true */ process.env.MEDIA_STORAGE_DIR || path.join(process.cwd(), "storage", "media"));
}

function mediaFilePath(fileName: string) {
  if (!FILE_NAME.test(fileName)) throw new Error("Invalid local media filename.");
  return path.join(/* turbopackIgnore: true */ mediaDirectory(), fileName);
}

export async function writeLocalImage(fileName: string, bytes: Buffer) {
  const destination = mediaFilePath(fileName);
  await mkdir(mediaDirectory(), { recursive: true });
  const temporary = `${destination}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function readLocalImage(fileName: string): Promise<Buffer | null> {
  try {
    return await readFile(/* turbopackIgnore: true */ mediaFilePath(fileName));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function deleteLocalImage(fileName: string) {
  try {
    await rm(mediaFilePath(fileName));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
