// Lightweight curated emoji picker for the composer. A trigger button with
// data-emoji-for="<field-id>" opens a popover grid; clicking inserts the emoji
// at the target field's caret and fires an input event so the live preview +
// tag extraction refresh. No dependency.
const EMOJI = [
  '🔥', '❤️', '😂', '👀', '🎉', '👍', '😀', '😅', '😍', '🥳', '😎', '🤔',
  '🙌', '👏', '🙏', '💯', '✨', '⭐', '🌟', '💥', '🎶', '🎵', '🎤', '🎸',
  '🍻', '🍺', '🍷', '🍕', '🌮', '☕', '🌅', '🌉', '🏞️', '🎨', '📷', '🕺',
  '💃', '🛹', '🚲', '🏄', '⛺', '🔮', '🪩', '🎟️', '🎭', '📚', '🧠', '💌',
  '🌈', '🦋', '🌸', '🍂', '❄️', '🌊', '🎳', '🎮', '🧩', '🎆', '🎇', '🗓️',
  '📍', '⚡', '🌶️', '🍩',
];

function insertAtCaret(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;
  field.value = field.value.slice(0, start) + text + field.value.slice(end);
  const caret = start + text.length;
  field.setSelectionRange(caret, caret);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.focus();
}

export function initEmojiPickers() {
  let openPanel: HTMLElement | null = null;
  const close = () => { if (openPanel) { openPanel.remove(); openPanel = null; } };

  document.querySelectorAll<HTMLButtonElement>('.emoji-trigger').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetId = btn.getAttribute('data-emoji-for') || '';
      const field = document.getElementById(targetId) as HTMLInputElement | HTMLTextAreaElement | null;
      if (!field) return;
      if (openPanel) { close(); return; }
      const panel = document.createElement('div');
      panel.className = 'emoji-panel';
      panel.innerHTML = EMOJI.map((em) => `<button type="button" class="emoji-cell">${em}</button>`).join('');
      panel.addEventListener('click', (ev) => {
        const cell = (ev.target as HTMLElement).closest('.emoji-cell');
        if (!cell) return;
        ev.preventDefault();
        insertAtCaret(field, cell.textContent || '');
        close();
      });
      btn.parentElement?.appendChild(panel);
      openPanel = panel;
    });
  });

  document.addEventListener('click', (e) => {
    if (openPanel && !openPanel.contains(e.target as Node) && !(e.target as HTMLElement).closest('.emoji-trigger')) close();
  });
}
