export function localImageUrl(source: string): string;
export function localImageUrl(source: string | null | undefined): string | undefined;
export function localImageUrl(source: string | null | undefined): string | undefined {
  if (!source) return undefined;
  try {
    const url = new URL(source);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") return source;
    return `/api/external-images?url=${encodeURIComponent(url.toString())}`;
  } catch {
    return source;
  }
}

const trustedImageHosts = [
  "res.cloudinary.com",
  "googleusercontent.com",
  "ytimg.com",
  "shopify.com",
  "shopifycdn.com",
  "cdninstagram.com",
  "fbcdn.net",
  "gravatar.com",
];

export function isAllowedExternalImageUrl(source: string, configuredHosts: string[] = []): URL | null {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;

  const hosts = [...trustedImageHosts, ...configuredHosts];
  const hostname = url.hostname.toLowerCase();
  return hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`)) ? url : null;
}
