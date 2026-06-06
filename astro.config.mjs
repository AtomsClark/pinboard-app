import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  output: 'server',
  adapter: cloudflare(),
  site: 'https://pinboard.club',
  // Disable Astro 5's default same-origin POST check. Our /api/* endpoints
  // are deliberately callable cross-site:
  //   - /api/ingest is hit by curl + the cron worker (no Origin header)
  //   - /api/feature and /api/posts are public-trust until Phase 6 auth
  // Each endpoint has its own auth model (secret header for /ingest, public
  // for the others) so origin matching adds nothing.
  security: { checkOrigin: false },
});
