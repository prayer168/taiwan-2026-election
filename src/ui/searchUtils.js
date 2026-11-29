// Shared search normalization, multi-token matching, and safe HTML highlighting utilities

export function normalizeSearchText(str) {
  return String(str ?? '')
    .toLowerCase()
    .replace(/臺/g, '台')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeQuery(query) {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean);
}

export function matchesTokens(haystackNormalized, tokens) {
  if (!tokens || tokens.length === 0) return true;
  for (let i = 0; i < tokens.length; i++) {
    if (!haystackNormalized.includes(tokens[i])) return false;
  }
  return true;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Highlight all query tokens inside rawText safely (supports 台/臺 equivalence).
 */
export function highlightText(rawText, tokens) {
  const text = String(rawText ?? '');
  if (!text || !tokens || tokens.length === 0) return escapeHtml(text);

  const normText = text.toLowerCase().replace(/臺/g, '台');
  const ranges = [];

  for (const tok of tokens) {
    if (!tok) continue;
    let idx = 0;
    while ((idx = normText.indexOf(tok, idx)) !== -1) {
      ranges.push([idx, idx + tok.length]);
      idx += tok.length;
    }
  }

  if (ranges.length === 0) return escapeHtml(text);

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = ranges[i];
    if (cur[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push(cur);
    }
  }

  let out = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) out += escapeHtml(text.slice(cursor, start));
    out += `<mark class="gs-hl">${escapeHtml(text.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < text.length) out += escapeHtml(text.slice(cursor));
  return out;
}
