/**
 * Profile "stamps" — circle-cropped user avatars rendered on the back of any
 * card a user has RSVP'd to. Users upload their own via /account; the fallback
 * is a deterministic two-letter initial circle keyed off the username so the
 * color stays stable across renders.
 */

const PALETTE = [
  '#a45a52', '#7a8c5c', '#c08a3e', '#5b7a8e', '#8e5b7a',
  '#6b8e5b', '#a07a3e', '#3e7a8e', '#7a3e8e', '#8e7a3e',
  '#5b5b8e', '#8e5b5b', '#5b8e5b', '#8e8e3e', '#3e8e7a',
];

function hashStr(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function initialsFor(username: string | null, displayName: string | null): string {
  const src = (displayName || username || '?').trim();
  if (!src) return '?';
  const parts = src.split(/[\s_\-.]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

/**
 * Identicon-style generated stamp: a 5x5 symmetric block grid coloured from
 * the username hash so each user gets a unique-but-stable default. Mirrored
 * left/right; cropped inside a circle so it works as a card-back stamp.
 */
export function fallbackStampDataUri(username: string | null, displayName: string | null): string {
  const seed = username || displayName || 'anon';
  const h = hashStr(seed);
  const fg = PALETTE[h % PALETTE.length];
  const bg = '#f4ecd6';
  let blocks = '';
  // 5 cols × 5 rows, but mirror cols 0/4 and 1/3 so only cols 0,1,2 are derived.
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      // Deterministic on/off per cell: rotate the hash so different seeds
      // produce different patterns even when their low bits collide.
      const bit = (hashStr(seed + ':' + x + ',' + y) >> 1) & 1;
      if (!bit) continue;
      const cells = x === 2 ? [2] : [x, 4 - x];
      for (const cx of cells) {
        blocks += `<rect x="${cx * 12 + 2}" y="${y * 12 + 2}" width="12" height="12" fill="${fg}"/>`;
      }
    }
  }
  const initials = initialsFor(username, displayName);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs><clipPath id="c"><circle cx="32" cy="32" r="32"/></clipPath></defs>
    <g clip-path="url(#c)">
      <rect width="64" height="64" fill="${bg}"/>
      ${blocks}
    </g>
    <title>${initials}</title>
  </svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

export function stampUrlFor(user: { username: string | null; display_name: string | null; avatar_url: string | null }): string {
  return user.avatar_url || fallbackStampDataUri(user.username, user.display_name);
}
