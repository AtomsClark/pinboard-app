/**
 * @-mention autocomplete. Attaches to any <textarea data-mentions> via
 * document-level delegation (so dynamically-inserted comment boxes work).
 * Detects the @token at the caret, queries /api/users/search, shows a dropdown,
 * inserts "@username " on pick.
 */
import { activeMentionToken, mentionMenuOccluded } from '../lib/mentions.ts';

interface UserHit { username: string; display_name: string | null }

let menu: HTMLDivElement | null = null;
let menuFor: HTMLTextAreaElement | null = null;
let debounce: number | undefined;

function close() { menu?.remove(); menu = null; menuFor = null; }

function place(ta: HTMLTextAreaElement) {
  const r = ta.getBoundingClientRect();
  const m = menu!;
  m.style.position = 'fixed';
  m.style.left = `${r.left}px`;
  m.style.top = `${r.bottom + 2}px`;
  m.style.width = `${Math.max(180, r.width)}px`;
}

function render(ta: HTMLTextAreaElement, start: number, q: string, hits: UserHit[]) {
  close();
  menu = document.createElement('div');
  menu.className = 'mention-ac';
  menuFor = ta;
  for (const h of hits) {
    const opt = document.createElement('button');
    opt.type = 'button';
    opt.className = 'mention-ac-opt';
    opt.textContent = h.display_name ? `@${h.username} · ${h.display_name}` : `@${h.username}`;
    opt.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const before = ta.value.slice(0, start);
      const after = ta.value.slice(start + 1 + q.length);
      const insert = `@${h.username} `;
      ta.value = before + insert + after;
      const caret = before.length + insert.length;
      ta.setSelectionRange(caret, caret);
      ta.focus();
      close();
    });
    menu.appendChild(opt);
  }
  document.body.appendChild(menu);
  place(ta);

  // On touch / small viewports the dropdown can land behind the on-screen
  // keyboard. Lift the input into view by scrolling it to center. The dropdown
  // is position:fixed, so it does NOT move with that scroll — the global scroll
  // listener below re-runs place() to keep it glued to the input as it moves.
  if (window.matchMedia?.('(pointer: coarse)').matches) {
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const inputBottom = ta.getBoundingClientRect().bottom;
    const menuHeight = menu!.getBoundingClientRect().height;
    if (mentionMenuOccluded(inputBottom, menuHeight, vh)) {
      ta.scrollIntoView({ block: 'center' });
    }
  }
}

// Keep the fixed-position dropdown pinned to its input whenever anything moves
// the input: programmatic scrollIntoView (above), the on-screen keyboard
// (visualViewport resize), or the user scrolling the card overlay / share page.
// Capture-phase catches scroll from any nested scroller. No-op while closed.
function reposition() { if (menu && menuFor) place(menuFor); }
window.addEventListener('scroll', reposition, true);
window.visualViewport?.addEventListener('resize', reposition);

async function onInput(ta: HTMLTextAreaElement) {
  const tok = activeMentionToken(ta.value, ta.selectionStart ?? ta.value.length);
  if (!tok || tok.q.length < 2) { close(); return; }
  clearTimeout(debounce);
  debounce = window.setTimeout(async () => {
    try {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(tok.q)}`);
      if (!res.ok) { close(); return; }
      const hits: UserHit[] = await res.json();
      if (!hits.length) { close(); return; }
      render(ta, tok.start, tok.q, hits);
    } catch { close(); }
  }, 150);
}

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t instanceof HTMLTextAreaElement && t.hasAttribute('data-mentions')) onInput(t);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
document.addEventListener('click', (e) => {
  if (menu && e.target instanceof Node && !menu.contains(e.target) && e.target !== menuFor) close();
});
