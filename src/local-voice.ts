import { createAudioPlayer } from './audio-player';
import { request } from './api';
import { takeSpeechPhrase } from './speech-phrases';
import { normalizeSpeechPhrase } from './rich-text';

interface Dependencies {
  synthesize(text: string, signal: AbortSignal): Promise<Uint8Array>;
  player: Pick<ReturnType<typeof createAudioPlayer>, 'unlock' | 'play' | 'stop' | 'dispose' | 'level'>;
  changed(state: 'loading' | 'speaking' | 'idle'): void;
  failed(message: string): void;
}

/** Connects the configured loopback speech provider to the shared audio player. */
export function createGatewayVoice(changed: Dependencies['changed'], failed: Dependencies['failed']) {
  return createVoicePlayback({ changed, failed, player: createAudioPlayer(),
    async synthesize(text, signal) {
      const result = await request<{ wav: string }>('/api/speech', JSON.stringify({ text }), signal);
      return Uint8Array.from(atob(result.wav), (character) => character.charCodeAt(0));
    } });
}

/** Owns voice identity so cancellation cannot allow an old synthesis result to start speaking. */
export function createVoicePlayback(dependencies: Dependencies) {
  let active: AbortController | undefined;
  let consumed = 0;
  let pending = '';
  let first = true;
  let synthesis = Promise.resolve();
  let playback = Promise.resolve();
  let sealed = false;
  function stop() {
    active?.abort(); active = undefined; dependencies.player.stop();
    consumed = 0; pending = ''; first = true; sealed = false;
    synthesis = Promise.resolve(); playback = Promise.resolve();
  }
  function update(text: string, complete = false) {
    if (sealed) return;
    if (!active) { active = new AbortController(); dependencies.changed('loading'); }
    const current = active;
    // Model output is bounded by the gateway; also bound queued audio at the UI boundary.
    pending += text.slice(consumed, 4000); consumed = text.length;
    while (pending) {
      const { phrase, rest } = takeSpeechPhrase(pending, complete, first);
      if (!phrase) break;
      pending = rest; first = false;
      const spoken = normalizeSpeechPhrase(phrase);
      if (!spoken) continue;
      const prepared = synthesis.then(() => {
        current.signal.throwIfAborted();
        return dependencies.synthesize(spoken, current.signal);
      });
      // One synthesis at a time, prefetched while the preceding clip is playing.
      synthesis = prepared.then(() => {});
      void synthesis.catch(() => {});
      playback = playback.then(async () => {
        const wav = await prepared;
        if (active !== current) return;
        await dependencies.player.play(wav, current.signal, () => {
          if (active === current) dependencies.changed('speaking');
        });
      });
      void playback.catch(() => {});
    }
    sealed = complete;
    const tail = playback;
    void tail.then(() => {
      if (active === current && sealed && playback === tail) {
        active = undefined; dependencies.changed('idle');
      }
    }, (error) => {
      if (active !== current) return;
      stop(); dependencies.changed('idle');
      dependencies.failed(error instanceof Error ? error.message : 'Local voice failed.');
    });
  }
  async function speak(text: string) { stop(); update(text, true); await playback.catch(() => {}); }
  return { speak, update, finished: () => playback.catch(() => {}), stop, level: dependencies.player.level,
    unlock: dependencies.player.unlock, dispose() { stop(); return dependencies.player.dispose(); } };
}
