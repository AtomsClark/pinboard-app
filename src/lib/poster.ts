/**
 * Download a remote poster image and cache it in the R2 `IMAGES` bucket so the
 * board serves it from /i/<key> instead of hotlinking a source CDN (which can
 * break, rate-limit, or block hotlinking). Best-effort: returns null on any
 * failure and the caller falls back to the original URL (or no image).
 *
 * Cards display the image small, so we ask Cloudflare to downscale it to a
 * poster-sized webp on the way in (the `cf.image` hint — ignored if the zone
 * doesn't have image resizing, in which case the byte cap drops anything too
 * large to be worth serving).
 */
import type { R2Bucket } from './r2.ts';

const TIMEOUT_MS = 8000;
const MAX_BYTES = 1_500_000;
const RESIZE = { image: { width: 800, quality: 82, fit: 'inside', format: 'webp' } };

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

/** Returns the served path ("/i/bot/<keyBase>.<ext>") or null on failure.
 *  Tries the edge resize first; when the zone can't transform (the resize
 *  response is a text error body, not an image — see `Cf-Resized: err=`) it
 *  falls back to caching the original bytes so we still get a poster. */
export async function cacheRemoteImage(
  bucket: R2Bucket,
  keyBase: string,
  imageUrl: string,
): Promise<string | null> {
  if (!/^https?:\/\//i.test(imageUrl)) return null;
  return (await storeImage(bucket, keyBase, imageUrl, RESIZE))
    ?? (await storeImage(bucket, keyBase, imageUrl, undefined));
}

async function storeImage(
  bucket: R2Bucket,
  keyBase: string,
  imageUrl: string,
  resize: typeof RESIZE | undefined,
): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    // `cf` is a Cloudflare fetch extension not in the standard RequestInit.
    const init = { signal: controller.signal, redirect: 'follow' } as RequestInit;
    if (resize) (init as RequestInit & { cf: unknown }).cf = resize;
    const res = await fetch(imageUrl, init);
    clearTimeout(timer);
    if (!res.ok) return null;

    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = EXT_BY_TYPE[contentType];
    if (!ext) return null;

    const declared = Number(res.headers.get('content-length') || 0);
    if (declared && declared > MAX_BYTES) return null;

    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_BYTES) return null;

    const key = `bot/${keyBase}.${ext}`;
    await bucket.put(key, buf, {
      httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
    });
    return `/i/${key}`;
  } catch {
    return null;
  }
}
