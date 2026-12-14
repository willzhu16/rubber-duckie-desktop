/** Streams natural phrases, with a bounded fallback for unusually long unpunctuated prose. */
export function takeSpeechPhrase(text: string, complete: boolean, first: boolean) {
  const limit = 400;
  let boundary = 0;
  for (const match of text.matchAll(/[.!?]["\u201d')\]]*(?=\s|$)/g)) {
    const end = match.index + match[0].length;
    if (end > limit) break;
    if (!complete && end === text.length) continue;
    if (text[match.index] === '.' && /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc)|\b[A-Za-z]|\b(?:[A-Za-z]\.)+[A-Za-z])\.$/i
      .test(text.slice(0, match.index + 1))) continue;
    boundary = end; break;
  }
  if (!boundary) {
    for (const match of text.matchAll(/[,;:](?=\s)/g)) {
      if (match.index >= limit) break;
      if (match.index >= (first ? 40 : 100)) { boundary = match.index + 1; break; }
    }
  }
  if (!boundary && text.length >= limit) {
    const space = text.lastIndexOf(' ', limit);
    boundary = space > 0 ? space : limit;
  }
  if (!boundary && complete) boundary = Math.min(limit, text.length);
  if (boundary < 1) return { phrase: '', rest: text };
  return { phrase: text.slice(0, boundary).trim(), rest: text.slice(boundary).trimStart() };
}
