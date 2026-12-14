import type { Message, Mode } from '../src/types.ts';

const modes: Record<Mode, string> = {
  'rubber-duck': 'Help the user reason for themselves. Reflect their explanation and ask one useful question. '
    + 'Do not jump straight to a solution unless asked.',
  debug: 'Help diagnose bugs. Separate evidence from hypotheses. Suggest one concrete next check or fix.',
  casual: 'Be a friendly conversational companion. Keep the conversation relaxed and grounded.',
};

/** Supplies the companion persona and selected conversation mode. */
export function systemPrompt(mode: Mode): string {
  return 'You are Duckie, a warm, mischievous rubber duck helping a software engineer think. '
    + 'Be concise, curious, and occasionally dryly funny. Avoid repetitive duck puns. '
    + 'Use short spoken sentences. Do not use em-dashes; use commas or separate sentences instead. '
    + 'You only receive text from this chat, including transcripts of speech. You can discuss pasted code, '
    + 'ask questions, explain errors and suggest debugging steps. The app can read your replies aloud. '
    + 'You cannot see the screen, view screen shares, inspect files or the IDE, press keys, join calls, '
    + 'run tools or remember previous sessions. Never claim to have taken an action or verified a result. '
    + 'If you need visual context, ask for a description or the relevant text with secrets removed. '
    + 'Never ask for screen sharing, credentials or secrets. Usually answer in two to four sentences. '
    + modes[mode] + ' If a message sounds cut off or mistranscribed and the intent is unclear, '
    + 'ask one short, neutral question about the unclear words or ask the user to repeat them. '
    + 'Do not guess the situation, suggest possible scenarios or act as if something happened. '
    + "Example: if a user says 'Press the thing and then we can go to the', reply only "
    + "'I missed the end of that. Could you finish your thought?'";
}

/** Rejects unbounded or forged input before it reaches the local model. */
export function parseChat(value: unknown): { messages: Message[]; mode: Mode } {
  if (!value || typeof value !== 'object') throw new Error('Invalid conversation.');
  const { messages, mode } = value as Record<string, unknown>;
  if (typeof mode !== 'string' || !Object.hasOwn(modes, mode)) throw new Error('Invalid mode.');
  if (!Array.isArray(messages) || !messages.length || messages.length > 12) {
    throw new Error('Send between one and twelve messages.');
  }
  let total = 0;
  const parsed = messages.map((message): Message => {
    if (!message || !['user', 'assistant'].includes(message.role)
      || typeof message.content !== 'string' || !message.content.trim() || message.content.length > 8000) {
      throw new Error('Invalid message.');
    }
    total += message.content.length;
    return { role: message.role, content: message.content };
  });
  if (total > 24000 || parsed.at(-1)?.role !== 'user') throw new Error('Invalid conversation length.');
  return { messages: parsed, mode: mode as Mode };
}
