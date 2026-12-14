export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'block'; text: string; language: string };

// A fence opens with ``` plus an optional language tag on its own line. While a reply is still
// streaming, an unclosed fence runs to the end of the text so code renders as code immediately.
const fence = /```([\w+#.-]*)[ \t]*(?:\n|$)([\s\S]*?)(?:\n?```|$)/g;
const inline = /`([^`\n]+)`/g;

function prose(text: string, segments: Segment[]) {
  let index = 0;
  for (const match of text.matchAll(inline)) {
    if (match.index > index) segments.push({ kind: 'text', text: text.slice(index, match.index) });
    segments.push({ kind: 'code', text: match[1] });
    index = match.index + match[0].length;
  }
  if (index < text.length) segments.push({ kind: 'text', text: text.slice(index) });
}

/** Splits a message into prose, inline code and fenced code blocks. Never interprets HTML. */
export function parseRichText(text: string): Segment[] {
  const segments: Segment[] = [];
  let index = 0;
  for (const match of text.matchAll(fence)) {
    prose(text.slice(index, match.index), segments);
    segments.push({ kind: 'block', language: match[1], text: match[2] });
    index = match.index + match[0].length;
  }
  prose(text.slice(index), segments);
  return segments;
}

const codeNote = ' The code is in the chat. ';

/** Cleans a complete speech phrase without changing the displayed or incrementally queued text. */
export function normalizeSpeechPhrase(text: string): string {
  return text.replace(/&(?:[mn]dash|#0*821[12]|#x0*201[34]);/gi, '\u2014')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/&(?:apos|#0*39|#x0*27);/gi, "'")
    .replace(/&(?:quot|#0*34|#x0*22);/gi, '"')
    .replace(/[‘’]/g, "'").replace(/["“”„«»]/g, '')
    .replace(/(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ').trim();
}

/**
 * Text for the voice: code blocks become a short spoken note and backticks are dropped. As a reply
 * grows, its speech text only grows at the end, which the incremental voice queue relies on.
 */
export function speechText(text: string): string {
  return text.replace(/```[\s\S]*?(?:```|$)/g, codeNote).replace(/`/g, '');
}
