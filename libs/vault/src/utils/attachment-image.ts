/**
 * Image types the browser can render in an `<img>`. SVG is left out on purpose so attachments that
 * can carry active content are never rendered inline.
 */
const IMAGE_MIME_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
};

/** Attachments larger than this keep the plain file row rather than being fetched for a preview. */
export const MAX_IMAGE_PREVIEW_BYTES = 10 * 1024 * 1024;

/**
 * Returns the image MIME type for a file name based on its extension, or `null` when the file is
 * not an image that can be previewed.
 */
export function getImageMimeType(fileName: string | undefined | null): string | null {
  const extension = fileName?.split(".").pop()?.toLowerCase();
  if (!fileName?.includes(".") || !extension) {
    return null;
  }
  return IMAGE_MIME_TYPES[extension] ?? null;
}
