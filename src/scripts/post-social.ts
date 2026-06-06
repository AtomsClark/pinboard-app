// Share-page social layer. Reactions (members-only toggle bar) + comments —
// talking to the same APIs the board overlay uses. Anonymous visitors see
// counts via the server-rendered Flyer badge; /api/reactions is auth-gated so
// the interactive bar is members-only (the empty host is hidden via CSS).
import { linkifyMentions } from '../lib/mentions.ts';
import './mention-autocomplete.ts';

const REACTION_EMOJI = ['🔥', '❤️', '😂', '👀', '🎉', '👍'];

function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

async function renderReactions(host: HTMLElement) {
  const postId = host.getAttribute('data-post-id')!;
  let mine = new Set<string>();
  let tallies: { emoji: string; count: number }[] = [];
  try {
    const res = await fetch(`/api/reactions/${encodeURIComponent(postId)}`);
    const data = await res.json();
    tallies = data.tallies ?? [];
    mine = new Set((data.mine ?? []).map((em: string) => em));
  } catch { /* ignore */ }
  const countOf = (em: string) => tallies.find((t) => t.emoji === em)?.count ?? 0;
  host.innerHTML = REACTION_EMOJI.map((em) => {
    const on = mine.has(em) ? ' on' : '';
    const n = countOf(em);
    return `<button class="reaction-btn${on}" data-emoji="${esc(em)}">${em}<span class="reaction-n">${n || ''}</span></button>`;
  }).join('');
  host.addEventListener('click', async (e) => {
    const btn = (e.target as HTMLElement).closest('.reaction-btn') as HTMLElement | null;
    if (!btn) return;
    const emoji = btn.getAttribute('data-emoji')!;
    if (btn.hasAttribute('data-busy')) return;
    btn.setAttribute('data-busy', '1');
    try {
      const res = await fetch(`/api/reactions/${encodeURIComponent(postId)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emoji }),
      });
      if (!res.ok) return;
      const { reacted } = await res.json();
      btn.classList.toggle('on', reacted);
      const span = btn.querySelector('.reaction-n')!;
      const cur = parseInt(span.textContent || '0', 10) || 0;
      const next = cur + (reacted ? 1 : -1);
      span.textContent = next > 0 ? String(next) : '';
    } catch { /* ignore */ } finally {
      btn.removeAttribute('data-busy');
    }
  });
}

async function renderComments(host: HTMLElement) {
  const postId = host.getAttribute('data-post-id')!;
  const viewerId = host.getAttribute('data-user-id') || '';
  host.innerHTML = `<div class="back-comments" data-post-id="${esc(postId)}">
    <div class="back-comments-list">loading…</div>
    <form class="back-comment-form">
      <textarea class="back-comment-input" data-mentions rows="2" maxlength="600" placeholder="say something…"></textarea>
      <button type="submit" class="back-btn">post comment</button>
    </form>
  </div>`;
  const listEl = host.querySelector('.back-comments-list') as HTMLElement;
  const form = host.querySelector('.back-comment-form') as HTMLFormElement;
  const input = host.querySelector('.back-comment-input') as HTMLTextAreaElement;

  async function load() {
    try {
      const res = await fetch(`/api/comments/${encodeURIComponent(postId)}`);
      const comments = await res.json();
      if (!comments.length) { listEl.innerHTML = `<div class="back-comments-empty">no comments yet · be first</div>`; return; }
      listEl.innerHTML = comments.map((c: any) => {
        const name = c.display_name || `@${c.username}`;
        const when = new Date(c.posted_at).toLocaleDateString();
        const isAuthor = !!viewerId && viewerId === c.user_id;
        const edited = c.edited_at ? ` <span class="back-comment-edited">(edited)</span>` : '';
        const editBtn = isAuthor ? `<button class="back-comment-edit" data-cid="${esc(c.id)}" title="edit">edit</button>` : '';
        const delBtn = isAuthor ? `<button class="back-comment-del" data-cid="${esc(c.id)}" title="delete">×</button>` : '';
        return `<div class="back-comment" data-cid="${esc(c.id)}"><div class="back-comment-head"><span class="back-comment-author">${esc(name)}</span><span class="back-comment-when">${esc(when)}${edited}</span>${editBtn}${delBtn}</div><div class="back-comment-body" data-raw="${esc(c.body)}">${linkifyMentions(esc(c.body))}</div></div>`;
      }).join('');
    } catch { listEl.innerHTML = `<div class="back-comments-empty">couldn't load comments</div>`; }
  }

  listEl.addEventListener('click', async (e) => {
    const target = e.target as HTMLElement;

    const delBtn = target.closest('.back-comment-del') as HTMLElement | null;
    if (delBtn) {
      const cid = delBtn.getAttribute('data-cid')!;
      if (!confirm('delete this comment?')) return;
      delBtn.setAttribute('disabled', '1');
      try {
        const res = await fetch(`/api/comments/${encodeURIComponent(postId)}?cid=${encodeURIComponent(cid)}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(String(res.status));
        load();
      } catch { delBtn.removeAttribute('disabled'); }
      return;
    }

    const editBtn = target.closest('.back-comment-edit') as HTMLElement | null;
    if (editBtn) {
      const wrap = editBtn.closest('.back-comment') as HTMLElement;
      const bodyEl = wrap.querySelector('.back-comment-body') as HTMLElement;
      const cid = editBtn.getAttribute('data-cid')!;
      const raw = bodyEl.getAttribute('data-raw') || '';
      const ta = document.createElement('textarea');
      ta.className = 'back-comment-input';
      ta.setAttribute('data-mentions', '');
      ta.rows = 2;
      ta.maxLength = 600;
      ta.value = raw;
      bodyEl.innerHTML = '';
      bodyEl.appendChild(ta);
      const save = document.createElement('button');
      save.className = 'back-btn back-comment-edit-save';
      save.textContent = 'save';
      save.setAttribute('data-cid', cid);
      const cancel = document.createElement('button');
      cancel.className = 'back-btn back-comment-edit-cancel';
      cancel.textContent = 'cancel';
      bodyEl.appendChild(save);
      bodyEl.appendChild(cancel);
      ta.focus();
      return;
    }

    const saveBtn = target.closest('.back-comment-edit-save') as HTMLElement | null;
    if (saveBtn) {
      const wrap = saveBtn.closest('.back-comment') as HTMLElement;
      const ta = wrap.querySelector('textarea.back-comment-input') as HTMLTextAreaElement;
      const cid = saveBtn.getAttribute('data-cid')!;
      const body = ta.value.trim();
      if (!body) return;
      saveBtn.setAttribute('disabled', '1');
      try {
        const res = await fetch(`/api/comments/${encodeURIComponent(postId)}?cid=${encodeURIComponent(cid)}`, {
          method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body }),
        });
        if (!res.ok) throw new Error(String(res.status));
        load();
      } catch { saveBtn.removeAttribute('disabled'); }
      return;
    }

    if (target.closest('.back-comment-edit-cancel')) { load(); return; }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    try {
      const res = await fetch(`/api/comments/${encodeURIComponent(postId)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body }),
      });
      if (res.ok) { input.value = ''; load(); }
    } catch { /* ignore */ }
  });
  load();
}

export function initSharePage() {
  const member = !!(window as any).__SHARE_IS_MEMBER__;
  const reactionHost = document.querySelector('.share-reactions') as HTMLElement | null;
  // Anon sees counts via the server-rendered Flyer badge; the interactive bar is members-only.
  if (reactionHost && member) renderReactions(reactionHost);
  const socialHost = document.querySelector('.share-social') as HTMLElement | null;
  if (socialHost && member) renderComments(socialHost);
}
