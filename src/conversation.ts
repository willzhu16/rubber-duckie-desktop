import type { Message, Mode, Snapshot } from './types';

interface Dependencies {
  stream(messages: Message[], mode: Mode, signal: AbortSignal): AsyncIterable<string>;
  changed(snapshot: Snapshot): void;
  stopSpeech(): void;
}

/** Owns ephemeral turns; cancellation prevents stale replies from entering a new conversation. */
export function createConversation(dependencies: Dependencies) {
  let messages: Message[] = [];
  let active: AbortController | undefined;
  let pendingReply: Message | undefined;
  let failedMode: Mode | undefined;
  let phase: Snapshot['phase'] = 'idle';
  const emit = (error?: string, completed = false) => dependencies.changed({ phase,
    messages: messages.map((message) => ({ ...message })), error, completed });
  function cancel() {
    active?.abort();
    active = undefined;
    messages = messages.filter((message) => message !== pendingReply);
    pendingReply = undefined;
    failedMode = undefined;
    dependencies.stopSpeech();
    phase = 'idle';
    emit();
  }
  async function send(input: string, mode: Mode) {
    const text = input.trim();
    if (!text || text.length > 8000) return;
    cancel();
    messages.push({ role: 'user', content: text });
    let characters = messages.reduce((length, message) => length + message.content.length, 0);
    while (messages.length > 11 || characters > 24000) {
      const oldestTurnSize = messages[1]?.role === 'assistant' ? 2 : 1;
      for (const removed of messages.splice(0, oldestTurnSize)) characters -= removed.content.length;
    }
    await answer(mode);
  }
  async function answer(mode: Mode) {
    const controller = new AbortController();
    active = controller;
    failedMode = undefined;
    // Unanswered prompts stay visible after cancellation or failure. Model templates expect alternating roles.
    const context = messages.filter((message, index) => message.role === 'assistant'
      || index === messages.length - 1 || messages[index + 1].role === 'assistant')
      .map((message) => ({ ...message }));
    const reply: Message = { role: 'assistant', content: '' };
    pendingReply = reply;
    messages.push(reply);
    phase = 'thinking'; emit();
    try {
      for await (const chunk of dependencies.stream(context, mode, controller.signal)) {
        if (active !== controller) return;
        reply.content += chunk;
        emit();
      }
      if (active !== controller) return;
      if (!reply.content.trim()) throw new Error('Duckie returned an empty answer. Try again.');
      phase = 'idle'; active = undefined; pendingReply = undefined; emit(undefined, true);
    } catch (error) {
      if (active !== controller) return;
      dependencies.stopSpeech();
      messages = messages.filter((message) => message !== reply);
      phase = 'idle'; active = undefined; pendingReply = undefined;
      failedMode = mode;
      emit(error instanceof Error ? error.message : 'The local model could not answer.');
    }
  }
  return { send, cancel, async retry() { if (failedMode) await answer(failedMode); },
    clear() { cancel(); messages = []; emit(); } };
}
