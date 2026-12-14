import { describe, expect, it } from 'vitest';
import { createConversation } from '../src/conversation';
import type { Message, Snapshot } from '../src/types';

describe('ephemeral conversations', () => {
  it('streams a real provider response and retains context for the next turn', async () => {
    const snapshots: Snapshot[] = [];
    const lengths: number[] = [];
    const conversation = createConversation({ stopSpeech() {}, changed: (state) => snapshots.push(state),
      async *stream(messages) { lengths.push(messages.length); yield 'What '; yield 'did you expect?'; } });
    await conversation.send('A loop hangs', 'rubber-duck');
    expect(snapshots.at(-1)?.messages.at(-1)?.content).toBe('What did you expect?');
    await conversation.send('It should stop', 'rubber-duck');
    expect(lengths).toEqual([1, 3]);
  });
  it('does not allow a late reply to repopulate cleared history', async () => {
    let release: () => void = () => {};
    const wait = new Promise<void>((resolve) => { release = resolve; });
    let snapshot: Snapshot | undefined;
    const conversation = createConversation({ stopSpeech() {}, changed: (state) => { snapshot = state; },
      async *stream() { await wait; yield 'Stale answer'; } });
    const pending = conversation.send('Hello', 'casual');
    conversation.clear(); release(); await pending;
    expect(snapshot?.messages).toEqual([]);
  });
  it('reports provider failure without fabricating a reply', async () => {
    let snapshot: Snapshot | undefined;
    const conversation = createConversation({ stopSpeech() {}, changed: (state) => { snapshot = state; },
      async *stream() { throw new Error('Model unavailable'); } });
    await conversation.send('Hello', 'casual');
    expect(snapshot?.error).toBe('Model unavailable');
    expect(snapshot?.messages).toEqual([{ role: 'user', content: 'Hello' }]);
  });
  it('bounds conversation history', async () => {
    let maximum = 0;
    const conversation = createConversation({ stopSpeech() {}, changed() {},
      async *stream(messages) { maximum = Math.max(maximum, messages.length); yield 'Hello'; } });
    for (let turn = 0; turn < 30; turn++) await conversation.send('Hello', 'casual');
    expect(maximum).toBe(11);
  });
  it('retries a failed turn once with the same context and mode, even after a double click', async () => {
    const requests: { messages: Message[]; mode: string }[] = [];
    const snapshots: Snapshot[] = [];
    const conversation = createConversation({ stopSpeech() {}, changed: (next) => snapshots.push(next),
      async *stream(messages, mode) {
        requests.push({ messages, mode });
        if (requests.length === 2) { yield 'Unfinished'; throw new Error('Interrupted'); }
        yield 'Answer';
      } });
    await conversation.send('First', 'casual');
    await conversation.send('Next', 'debug');
    await Promise.all([conversation.retry(), conversation.retry()]);
    await conversation.retry();
    expect(requests).toHaveLength(3);
    expect(requests[2]).toEqual(requests[1]);
    expect(snapshots.at(-1)?.messages.map(({ content }) => content)).toEqual(['First', 'Answer', 'Next', 'Answer']);
  });
  it.each(['cancel', 'clear'] as const)('discards a pending retry on %s', async (action) => {
    let calls = 0;
    const conversation = createConversation({ changed() {}, stopSpeech() {},
      async *stream() { calls++; throw new Error('Unavailable'); } });
    await conversation.send('First', 'debug');
    conversation[action]();
    await conversation.retry();
    expect(calls).toBe(1);
  });
  it('trims older context before long messages exceed the gateway budget', async () => {
    const requests: Message[][] = [];
    const conversation = createConversation({ stopSpeech() {}, changed() {},
      async *stream(messages) {
        requests.push(messages);
        yield 'Question?';
      } });
    for (const letter of ['a', 'b', 'c']) await conversation.send(letter.repeat(8000), 'debug');
    expect(requests[2]).toEqual([
      { role: 'user', content: 'b'.repeat(8000) }, { role: 'assistant', content: 'Question?' },
      { role: 'user', content: 'c'.repeat(8000) },
    ]);
  });
  it.each(['failure', 'cancellation'])('retains only answered exchanges in model context after %s', async (reason) => {
    const requests: Message[][] = [];
    let snapshot: Snapshot | undefined;
    const conversation = createConversation({ stopSpeech() {}, changed: (next) => { snapshot = next; },
      async *stream(messages, _mode, signal) {
        requests.push(messages);
        if (messages.at(-1)?.content === 'Interrupted') {
          if (reason === 'failure') throw new Error('Model unavailable');
          await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
          return;
        }
        yield 'Answer';
      } });
    await conversation.send('First', 'debug');
    const interrupted = conversation.send('Interrupted', 'debug');
    if (reason === 'cancellation') conversation.cancel();
    await interrupted;
    await conversation.send('Next', 'debug');
    expect(requests.at(-1)).toEqual([
      { role: 'user', content: 'First' }, { role: 'assistant', content: 'Answer' },
      { role: 'user', content: 'Next' },
    ]);
    expect(snapshot?.messages.map((message) => message.content)).toEqual(['First', 'Answer', 'Interrupted', 'Next', 'Answer']);
  });
  it('removes an interrupted partial reply instead of treating it as a completed answer', async () => {
    let release: () => void = () => {};
    const wait = new Promise<void>((resolve) => { release = resolve; });
    let snapshot: Snapshot | undefined;
    const conversation = createConversation({ stopSpeech() {}, changed: (state) => { snapshot = state; },
      async *stream() { yield 'Partial'; await wait; yield ' answer'; } });
    const pending = conversation.send('Hello', 'casual');
    await Promise.resolve(); await Promise.resolve();
    conversation.cancel(); release(); await pending;
    expect(snapshot?.messages).toEqual([{ role: 'user', content: 'Hello' }]);
    expect(snapshot?.completed).toBe(false);
  });
});
