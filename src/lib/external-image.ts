import { isAllowedExternalImageUrl } from "./media-url";

const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function allowedUrl(source: string) {
  const configuredHosts = (process.env.MEDIA_EXTERNAL_IMAGE_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return isAllowedExternalImageUrl(source, configuredHosts);
}

export const allowedExternalImageUrl = allowedUrl;

export async function downloadExternalImage(source: string): Promise<Buffer> {
  let url = allowedUrl(source);
  if (!url) throw new Error("Image source host is not allowed.");

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { accept: "image/*" } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || redirects === MAX_REDIRECTS) throw new Error("Image source redirected too many times.");
      const next = new URL(location, url);
      url = allowedUrl(next.toString());
      if (!url) throw new Error("Image source redirected to a host that is not allowed.");
      continue;
    }
    if (!response.ok) throw new Error(`Image source returned ${response.status}.`);
    if (!(response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) throw new Error("Image source did not return an image.");

    const length = Number(response.headers.get("content-length") || 0);
    if (length > MAX_SOURCE_BYTES) throw new Error("Image source exceeds the size limit.");
    if (!response.body) throw new Error("Image source returned an empty response.");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SOURCE_BYTES) {
        await reader.cancel();
        throw new Error("Image source exceeds the size limit.");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  }
  throw new Error("Could not download image source.");
}
