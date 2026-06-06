import type { Post } from './posts.ts';

export type ShareView =
  | { kind: 'notfound' }
  | { kind: 'login' }
  | { kind: 'public' }
  | { kind: 'member' };

// Access decision for /p/<id>:
//  - signed-in member: full experience on any card they can reach.
//  - anon + featured (on the public wall already): static public preview.
//  - anon + unfeatured (back-room): send to login.
export function shareView(post: Post | null, signedIn: boolean): ShareView {
  if (!post) return { kind: 'notfound' };
  if (signedIn) return { kind: 'member' };
  if (post.featured) return { kind: 'public' };
  return { kind: 'login' };
}

export function shareOgDescription(post: Post): string {
  const head = [post.date, post.where].filter(Boolean).join(' · ');
  const body = (post.body ?? '').trim();
  const out = [head, body].filter(Boolean).join(' — ').slice(0, 200);
  return out || 'A card on pinboard.';
}
