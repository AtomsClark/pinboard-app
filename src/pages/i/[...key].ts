/**
 * GET /i/<key>
 *   Serves images from the R2 `IMAGES` bucket. Public — image URLs already
 *   live on rendered cards. Long-cached via the upload's cache-control header.
 */
import type { APIRoute } from 'astro';
import type { R2Bucket } from '../../lib/r2.ts';

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
  const key = Array.isArray(params.key) ? params.key.join('/') : params.key;
  if (!key) return new Response('not found', { status: 404 });

  const env = (locals as any)?.runtime?.env ?? {};
  const bucket = env.pinboard_images as R2Bucket | undefined;
  if (!bucket) return new Response('r2 not configured', { status: 503 });

  const obj = await bucket.get(key);
  if (!obj) return new Response('not found', { status: 404 });

  const headers = new Headers({
    'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
    'cache-control': obj.httpMetadata?.cacheControl ?? 'public, max-age=31536000, immutable',
    'content-length': String(obj.size),
  });
  return new Response(obj.body, { status: 200, headers });
};
