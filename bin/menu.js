'use strict';
// Lays out the terminal version's menu: one line that scrolls sideways, or a panel with every setting.

const GAP = '   ';

function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

/**
 * One line of at most `width` characters, starting from item number `at`. ‹ and › show that there is more.
 * Returns the text, and `at` kept within range.
 */
function line(items, width, at) {
  const all = ' ' + items.join(GAP);
  if (all.length <= width) return { text: all, at: 0 };
  const room = Math.max(1, width - 4);                  // two characters at each end for the markers
  let last = items.length - 1;                          // the furthest it is worth scrolling to
  while (last > 0 && items.slice(last - 1).join(GAP).length <= room) last--;
  at = clamp(at, 0, last);
  let n = 1;
  while (at + n < items.length && items.slice(at, at + n + 1).join(GAP).length <= room) n++;
  const text = items.slice(at, at + n).join(GAP).slice(0, room);
  return { text: ((at > 0 ? '‹ ' : '  ') + text.padEnd(room) + (at + n < items.length ? ' ›' : '')).slice(0, width), at };
}

/**
 * Every item in aligned columns, in rows of at most `width` characters. If they need more than `maxRows` rows,
 * those from row number `at` on. Returns the rows, `at` kept within range, and whether there are more rows
 * before and after.
 */
function panel(items, width, maxRows, at) {
  const room = Math.max(1, width - 1), widest = Math.min(room, Math.max(...items.map((s) => s.length)));
  const columns = Math.max(1, Math.floor((room + GAP.length) / (widest + GAP.length))), rows = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push((' ' + items.slice(i, i + columns).map((s) => s.slice(0, widest).padEnd(widest)).join(GAP)).trimEnd().slice(0, width));
  }
  at = clamp(at, 0, Math.max(0, rows.length - maxRows));
  return { rows: rows.slice(at, at + maxRows), at, before: at > 0, after: at + maxRows < rows.length };
}

module.exports = { line, panel };
