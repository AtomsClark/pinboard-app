import { describe, it, expect } from 'vitest';
import { extractImageUrl } from '../../src/lib/og.ts';

describe('extractImageUrl', () => {
  it('pulls og:image', () => {
    const html = `<meta property="og:image" content="https://cdn.example.com/poster.jpg">`;
    expect(extractImageUrl(html)).toBe('https://cdn.example.com/poster.jpg');
  });

  it('handles reversed attribute order', () => {
    const html = `<meta content="https://cdn.example.com/p.png" property="og:image">`;
    expect(extractImageUrl(html)).toBe('https://cdn.example.com/p.png');
  });

  it('falls back to twitter:image', () => {
    const html = `<meta name="twitter:image" content="https://x.example/t.jpg">`;
    expect(extractImageUrl(html)).toBe('https://x.example/t.jpg');
  });

  it('falls back to a JSON-LD Event image (string or array)', () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Event', name: 'Show', image: ['https://ld.example/a.jpg', 'https://ld.example/b.jpg'],
    })}</script>`;
    expect(extractImageUrl(html)).toBe('https://ld.example/a.jpg');
  });

  it('prefers og:image over JSON-LD', () => {
    const html = `<meta property="og:image" content="https://og.example/x.jpg">
      <script type="application/ld+json">${JSON.stringify({ '@type': 'Event', image: 'https://ld.example/y.jpg' })}</script>`;
    expect(extractImageUrl(html)).toBe('https://og.example/x.jpg');
  });

  it('ignores non-http(s) and relative urls', () => {
    expect(extractImageUrl(`<meta property="og:image" content="/local/p.jpg">`)).toBeUndefined();
    expect(extractImageUrl(`<meta property="og:image" content="data:image/png;base64,AAAA">`)).toBeUndefined();
  });

  it('returns undefined when no image is present', () => {
    expect(extractImageUrl('<html><head><title>x</title></head></html>')).toBeUndefined();
  });
});
