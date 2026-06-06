import { describe, it, expect, vi, afterEach } from 'vitest';
import { cacheRemoteImage } from '../../src/lib/poster.ts';

function fakeBucket() {
  const puts: { key: string; bytes: number; contentType?: string }[] = [];
  return {
    puts,
    async put(key: string, value: ArrayBuffer, opts?: any) {
      puts.push({ key, bytes: value.byteLength, contentType: opts?.httpMetadata?.contentType });
    },
  };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('cacheRemoteImage', () => {
  it('caches the edge-resized webp in one fetch when the transform succeeds', async () => {
    const bucket = fakeBucket();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200, headers: { 'content-type': 'image/webp' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const out = await cacheRemoteImage(bucket as any, 'post1', 'https://cdn.example/x.jpg');
    expect(out).toBe('/i/bot/post1.webp');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bucket.puts).toHaveLength(1);
  });

  it('falls back to the original image when the edge resize returns a non-image error body', async () => {
    const bucket = fakeBucket();
    const fetchMock = vi.fn(async (_url: string, init?: any) => {
      if (init?.cf) {
        return new Response('ERROR 9523: resizing not enabled', {
          status: 200, headers: { 'content-type': 'text/plain', 'cf-resized': 'err=9523' },
        });
      }
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const out = await cacheRemoteImage(bucket as any, 'post2', 'https://cdn.example/x.jpg');
    expect(out).toBe('/i/bot/post2.jpg');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bucket.puts[0].contentType).toBe('image/jpeg');
  });

  it('returns null when both the resize and the original fail', async () => {
    const bucket = fakeBucket();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', {
      status: 404, headers: { 'content-type': 'text/plain' },
    })));
    const out = await cacheRemoteImage(bucket as any, 'post3', 'https://cdn.example/x.jpg');
    expect(out).toBeNull();
    expect(bucket.puts).toHaveLength(0);
  });
});
