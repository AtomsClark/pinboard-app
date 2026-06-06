/**
 * POST /api/upload-image
 *   multipart/form-data with field "image" (a Blob)
 *
 * Stores the image in the R2 `IMAGES` bucket and returns a JSON
 * `{ url }` pointing at `/i/<key>` (served by `[key].ts` below).
 *
 * Gracefully returns 503 when the R2 binding isn't present, so the
 * composer can fall back to its existing base64-in-D1 path.
 */
import type { APIRoute } from 'astro';
import type { R2Bucket } from '../../lib/r2.ts';

export const prerender = false;

const MAX_BYTES = 8 * 1024 * 1024;     // 8 MB after compression upstream
const ALLOWED = /^image\/(jpeg|png|webp|gif)$/i;

function newKey(ext: string): string {
  const buf = new Uint8Array(12);
  crypto.getRandomValues(buf);
  const hex = [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `img/${hex}.${ext}`;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = (locals as any)?.runtime?.env ?? {};
  const bucket = env.pinboard_images as R2Bucket | undefined;
  const user = (locals as any)?.user;
  if (!user) return new Response('not signed in', { status: 401 });
  if (!bucket) return new Response('r2 not configured', { status: 503 });

  let form: FormData;
  try { form = await request.formData(); }
  catch { return new Response('bad form', { status: 400 }); }

  const file = form.get('image');
  if (!(file instanceof Blob)) return new Response('image field required', { status: 400 });
  if (file.size > MAX_BYTES) return new Response('image too large', { status: 413 });

  const type = (file.type || '').toLowerCase();
  if (!ALLOWED.test(type)) return new Response('unsupported image type', { status: 415 });

  const ext = type.split('/')[1] === 'jpeg' ? 'jpg' : type.split('/')[1];
  const key = newKey(ext);

  await bucket.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' },
  });

  return new Response(JSON.stringify({ url: `/i/${key}` }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
