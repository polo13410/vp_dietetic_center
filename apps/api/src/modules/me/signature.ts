/** Her signature, printed on her invoices: a small PNG, transparent background ideally. */

/** Large enough for a scanned signature, small enough to sit in the database and in a JSON. */
export const MAX_SIGNATURE_BYTES = 500 * 1024;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Whether the bytes are a PNG file (by its signature, not by what the browser claims). */
export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > PNG_MAGIC.length && Buffer.from(bytes.subarray(0, PNG_MAGIC.length)).equals(PNG_MAGIC);
}

/** « data:image/png;base64,… », for the PDF made in the browser. */
export function pngDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}
