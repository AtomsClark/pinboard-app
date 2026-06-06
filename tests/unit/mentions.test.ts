import { describe, it, expect } from 'vitest';
import { extractMentions, linkifyMentions, activeMentionToken } from '../../src/lib/mentions.ts';

describe('extractMentions', () => {
  it('pulls unique lowercased usernames', () => {
    expect(extractMentions('hi @Alice and @bob and @alice')).toEqual(['alice', 'bob']);
  });
  it('ignores emails and bare @', () => {
    expect(extractMentions('mail me a@b.com or @ nothing')).toEqual([]);
  });
  it('respects length bounds (2..30) and the username charset', () => {
    expect(extractMentions('@a @ok_one @with-dash @toolong________________________________end'))
      .toEqual(['ok_one', 'with-dash']);
  });
  it('returns [] for empty/undefined', () => {
    expect(extractMentions('')).toEqual([]);
  });
});

describe('linkifyMentions', () => {
  it('wraps a mention in an anchor to the board, preserving the leading char', () => {
    expect(linkifyMentions('hey @bob!')).toBe('hey <a href="/b/bob" class="mention">@bob</a>!');
  });
  it('leaves non-mentions and emails alone', () => {
    expect(linkifyMentions('a@b.com plain text')).toBe('a@b.com plain text');
  });
  it('is safe on already-escaped text (no double-processing of entities)', () => {
    expect(linkifyMentions('&amp;@bob')).toBe('&amp;<a href="/b/bob" class="mention">@bob</a>');
  });
  it('handles multiple mentions', () => {
    expect(linkifyMentions('@a2 and @b2')).toBe(
      '<a href="/b/a2" class="mention">@a2</a> and <a href="/b/b2" class="mention">@b2</a>');
  });
});

describe('activeMentionToken', () => {
  it('returns the token + start index when caret is in an @token', () => {
    const text = 'hi @bo';
    expect(activeMentionToken(text, text.length)).toEqual({ q: 'bo', start: 3 });
  });
  it('returns null when not in a token', () => {
    expect(activeMentionToken('hi @bob ', 8)).toBeNull();
    expect(activeMentionToken('plain', 5)).toBeNull();
  });
});

import { mentionMenuOccluded } from '../../src/lib/mentions.ts';

describe('mentionMenuOccluded', () => {
  it('is false when the menu fits above the viewport bottom', () => {
    // input bottom at 100, 200px menu, 800px viewport → 308 < 800
    expect(mentionMenuOccluded(100, 200, 800)).toBe(false);
  });
  it('is true when the menu would fall past the (keyboard-shrunk) viewport', () => {
    // input bottom at 600, 220px menu, 700px viewport → 828 > 700
    expect(mentionMenuOccluded(600, 220, 700)).toBe(true);
  });
  it('respects the bottom margin (default 8px)', () => {
    // 700 + 92 = 792; +8 margin = 800; not > 800 → false
    expect(mentionMenuOccluded(700, 92, 800)).toBe(false);
    // one more px of menu tips it over
    expect(mentionMenuOccluded(700, 93, 800)).toBe(true);
  });
});
