/**
 * API endpoints that should respond to anonymous requests.
 */
import { test, expect } from '@playwright/test';

test.describe('public API endpoints', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'one browser is enough for API');

  test('/api/feed returns JSON with posts', async ({ request }) => {
    const resp = await request.get('/api/feed');
    expect(resp.status()).toBe(200);
    const body = await resp.json();
    expect(body).toHaveProperty('posts');
    expect(Array.isArray(body.posts)).toBe(true);
  });

  test('/api/feed accepts a direction parameter', async ({ request }) => {
    const upcoming = await request.get('/api/feed?direction=upcoming');
    const past = await request.get('/api/feed?direction=past');
    expect(upcoming.status()).toBe(200);
    expect(past.status()).toBe(200);
  });

  test('anonymous /api/feed never exposes author identity', async ({ request }) => {
    // Even with search/past params (which signed-in users use), anonymous
    // callers get the clamped public wall with author fields stripped.
    for (const qs of ['', '?direction=past', '?q=a', '?source=bot']) {
      const resp = await request.get(`/api/feed${qs}`);
      expect(resp.status()).toBe(200);
      const { posts } = await resp.json();
      for (const p of posts) {
        expect(p.authorUsername).toBeUndefined();
        expect(p.authorDisplay).toBeUndefined();
      }
    }
  });
});

test.describe('auth-gated API endpoints', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'one browser is enough for API');

  // Middleware redirects unauthenticated requests to /login *before* the route
  // handler runs (302). The route's own 401 only fires for endpoints that opt
  // out of middleware redirect. Either way: the request must NOT succeed.
  const isUnauthorized = (status: number) => status === 302 || status === 303 || status === 307 || status === 401;

  test('/api/rsvp/<id> POST without session is unauthorized', async ({ request }) => {
    const resp = await request.post('/api/rsvp/some-id', { maxRedirects: 0 });
    expect(isUnauthorized(resp.status())).toBe(true);
  });

  test('/api/onboarding-done POST without session is unauthorized', async ({ request }) => {
    const resp = await request.post('/api/onboarding-done', { maxRedirects: 0 });
    expect(isUnauthorized(resp.status())).toBe(true);
  });

  test('/api/me/avatar POST without session is unauthorized', async ({ request }) => {
    const resp = await request.post('/api/me/avatar', {
      data: { avatar_url: '/i/test.jpg' },
      maxRedirects: 0,
    });
    expect(isUnauthorized(resp.status())).toBe(true);
  });

  test('/api/upload-image POST without session is unauthorized', async ({ request }) => {
    const resp = await request.post('/api/upload-image', { maxRedirects: 0 });
    expect(isUnauthorized(resp.status())).toBe(true);
  });

  test('/api/resolve-url without session is unauthorized (SSRF surface stays gated)', async ({ request }) => {
    const resp = await request.get('/api/resolve-url?url=https://example.com', { maxRedirects: 0 });
    expect(isUnauthorized(resp.status())).toBe(true);
  });
});
