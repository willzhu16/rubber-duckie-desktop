import './style.css';
import { createCharacterSlot, type CharacterProvider } from './character';
import { characters, lazyGlbCharacter } from './character-library';
import { createConversation } from './conversation';
import { loadClientServices } from './client-services';
import { parseRichText, speechText } from './rich-text';
import { createLiveTranscript } from './live-transcript';
import { installDesktopControls } from './desktop';
import { createEngineReadiness } from './engine-readiness';
import { createTalkSession } from './talk-session';
import type { Mode, Phase, Snapshot } from './types';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = element<HTMLTextAreaElement>('input');
const record = element<HTMLButtonElement>('record');
const talk = element<HTMLButtonElement>('talk');
const send = element<HTMLButtonElement>('send');
const cancel = element<HTMLButtonElement>('cancel');
const voice = element<HTMLInputElement>('voice');
const attach = element<HTMLButtonElement>('attach');
const audioFile = element<HTMLInputElement>('audio-file');
const previewVoice = element<HTMLButtonElement>('preview-voice');
const panel = element('conversation-panel');
const toggle = element<HTMLButtonElement>('duckie-toggle');
installDesktopControls(toggle);
const status = element('status');
const errors = element('error');
const retry = element<HTMLButtonElement>('retry');
const lifetime = new AbortController();
const services = await loadClientServices();
const microphone = services.createMicrophone();
const character = createCharacterSlot(element('character'), lifetime.signal);
function showPhase(phase: Phase) {
  panel.dataset.phase = phase;
  character.act(phase);
  if (panel.hidden) element('duckie-hint').textContent = phase === 'speaking' ? 'Speaking · Click for chat'
    : phase === 'thinking' ? 'Thinking · Click for chat' : 'Click to talk · Drag to move';
}

const characterSelect = element<HTMLSelectElement>('character-select');
const characterFile = element<HTMLInputElement>('character-file');
let selectedCharacter = 'duckie';
let selection = 0;
let voiceLabel = 'Local voice';
let recording = false;
let microphoneActive = false;
let shortcutHeld = false;
let push: 'waiting' | 'held' | 'released' | undefined;
const pushEnabled = element<HTMLInputElement>('push-enabled');
const pushHelp = element('push-help');
const hint = element('duckie-hint');
let recordingGeneration = 0;
let transcription: AbortController | undefined;
let liveTranscript: ReturnType<typeof createLiveTranscript> | undefined;
function previewUnavailable() {
  element('live-transcript-text').textContent =
    'Live preview unavailable. Your final recording will still be transcribed.';
}
function startLiveTranscript() {
  liveTranscript?.stop();
  const preview = element('live-transcript');
  const text = element('live-transcript-text');
  preview.hidden = false; text.textContent = 'Your words will appear here as you speak…';
  liveTranscript = createLiveTranscript({
    transcribe: (wav, signal) => services.transcribe(wav, signal),
    changed(value) { if (value.trim()) text.textContent = value; },
    failed: previewUnavailable,
  });
  return liveTranscript.offer;
}
let modelReady = false;
let microphoneReady = false;
let thinking = false;
let voiceReady = false;
let talking = false;
let speechState: 'loading' | 'speaking' | 'idle' = 'idle';
let turnFailed = false;
let voiceFailure = '';
const readiness = createEngineReadiness({ prepare: (signal) => services.prepare(signal),
  signal: lifetime.signal, changed: showSetup });
const speech = services.createPlayback((state) => {
  speechState = state;
  if (recording || transcription) return;
  status.textContent = state === 'loading' ? 'Finding my voice…'
    : state === 'speaking' ? `Speaking · ${voiceLabel}` : thinking ? 'Thinking with you…' : 'Microphone off · Ready when you are';
  cancel.hidden = state === 'idle' && !thinking && !talking;
  showPhase(state === 'speaking' ? 'speaking' : state === 'loading' ? 'thinking' : 'idle');
}, (message) => { voiceFailure = message; errors.textContent = message; turnFailed = true; });

function stopSpeech() {
  speech.stop();
  speechState = 'idle';
  voiceFailure = '';
}

const log = element('messages');
const rendered = new WeakMap<Element, string>();

/** Builds message content from parsed segments using text nodes only; model output is never HTML. */
function messageContent(text: string): Node[] {
  return parseRichText(text).map((segment) => {
    if (segment.kind === 'text') return document.createTextNode(segment.text);
    const code = document.createElement('code'); code.textContent = segment.text;
    if (segment.kind === 'code') return code;
    const block = document.createElement('pre');
    if (segment.language) block.dataset.language = segment.language;
    block.append(code); return block;
  });
}

/**
 * Updates only messages whose text changed, so streaming does not rebuild the whole log. Follows new
 * text only while the reader is at the bottom; a reader scrolled up to an earlier answer stays there.
 */
function renderMessages(messages: Snapshot['messages']) {
  const following = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  const grew = messages.length > log.childElementCount;
  messages.forEach((message, index) => {
    let block = log.children[index] as HTMLElement | undefined;
    if (!block || block.dataset.role !== message.role) {
      const fresh = document.createElement('div');
      fresh.className = `message ${message.role}`; fresh.dataset.role = message.role;
      const label = document.createElement('strong'); label.textContent = message.role === 'user' ? 'You' : 'Duckie';
      const content = document.createElement('div'); content.className = 'content';
      fresh.append(label, content);
      if (block) block.replaceWith(fresh); else log.append(fresh);
      block = fresh;
    }
    const text = message.content || '…';
    if (rendered.get(block) !== text) {
      rendered.set(block, text);
      block.querySelector('.content')!.replaceChildren(...messageContent(text));
    }
  });
  while (log.childElementCount > messages.length) log.lastElementChild!.remove();
  if (following || grew) log.scrollTop = log.scrollHeight;
}

function render(snapshot: Snapshot) {
  thinking = snapshot.phase === 'thinking';
  errors.textContent = snapshot.error ?? voiceFailure;
  retry.hidden = !snapshot.error;
  status.textContent = speechState === 'speaking' ? `Speaking · ${voiceLabel}`
    : thinking ? 'Thinking with you…' : speechState === 'loading' ? 'Finding my voice…' : 'Microphone off · Ready when you are';
  cancel.hidden = !thinking && !talking && speechState === 'idle';
  send.disabled = !modelReady || thinking || recording || talking || Boolean(transcription);
  record.disabled = !microphoneReady || thinking || talking || (recording && (!microphoneActive || !!push)) || Boolean(transcription);
  attach.disabled = record.disabled || recording;
  previewVoice.disabled = !voiceReady || thinking || recording || talking || Boolean(transcription);
  talk.disabled = !talking && (!modelReady || !microphoneReady || thinking || recording || Boolean(transcription));
  renderMessages(snapshot.messages);
  // Screen readers announce the finished reply once instead of after every streamed chunk.
  log.setAttribute('aria-busy', String(thinking));
  showPhase(speechState === 'speaking' ? 'speaking' : snapshot.phase);
}

const conversation = createConversation({ stream: (messages, mode, signal) => services.stream(messages, mode, signal), stopSpeech,
  changed(snapshot) {
    render(snapshot);
    if (snapshot.error) turnFailed = true;
    const reply = snapshot.messages.at(-1);
    if ((snapshot.phase === 'thinking' || snapshot.completed) && reply?.role === 'assistant'
      && reply.content && voice.checked && voiceReady && !voiceFailure) {
      speech.update(speechText(reply.content), snapshot.completed);
    }
  } });

function cancelInput() {
  if (push) {
    push = undefined;
    delete toggle.dataset.push;
    toggle.setAttribute('aria-label', panel.hidden ? 'Talk to Duckie' : 'Minimize Duckie conversation');
    hint.textContent = panel.hidden ? 'Click to talk · Drag to move' : 'Here with you';
  }
  liveTranscript?.stop(); liveTranscript = undefined;
  element('live-transcript').hidden = true;
  recordingGeneration += 1;
  shortcutHeld = false;
  recording = false; microphoneActive = false; microphone.cancel(); transcription?.abort(); transcription = undefined;
  record.textContent = 'Record'; record.setAttribute('aria-pressed', 'false');
}

const draftTooLong = () => input.value.trim().length > input.maxLength;
const shortenDraft = `Shorten your message to ${input.maxLength.toLocaleString()} characters before sending.`;

function reviewTranscript(text: string, emptyMessage: string) {
  const transcript = text.trim();
  if (transcript) {
    const separator = input.value && !input.value.endsWith('\n') ? '\n' : '';
    input.value += separator + transcript;
    input.setSelectionRange(input.value.length, input.value.length);
  }
  input.focus();
  status.textContent = !transcript ? emptyMessage : draftTooLong() ? shortenDraft : 'Review your words, then send';
}

async function recordThought(source: 'button' | 'draft' | 'push' = 'button') {
  if (recording) { microphone.stop(); return; }
  conversation.cancel();
  cancelInput();
  shortcutHeld = source === 'draft';
  if (source === 'push') {
    push = 'waiting';
    toggle.dataset.push = '';
    toggle.setAttribute('aria-label', 'Cancel push to talk');
    hint.textContent = 'Starting mic…';
  }
  let message = '';
  const generation = recordingGeneration;
  recording = true; send.disabled = true; attach.disabled = true; cancel.hidden = false;
  previewVoice.disabled = true;
  record.textContent = 'Waiting…'; record.disabled = true; record.setAttribute('aria-pressed', 'true');
  talk.disabled = true;
  status.textContent = 'Waiting for microphone permission…';
  try {
    const wav = await microphone.start({ partial: source === 'push' ? undefined : startLiveTranscript(), previewFailed: previewUnavailable, started() {
      if (generation !== recordingGeneration) return;
      microphoneActive = true;
      showPhase('listening');
      if (source === 'push') {
        push = 'held';
        hint.textContent = '● Mic on · Click to cancel';
        record.textContent = 'Recording';
        status.textContent = 'Release to send · Click Duckie to cancel';
      } else {
        record.textContent = 'Finish'; record.disabled = false;
        status.textContent = shortcutHeld ? 'Microphone active · Release to transcribe' : 'Microphone active · up to 5 minutes';
      }
    } });
    if (generation !== recordingGeneration) return;
    shortcutHeld = false; recording = false; record.disabled = true; record.textContent = 'Transcribing…';
    transcription = new AbortController();
    status.textContent = 'Transcribing locally…'; showPhase('thinking');
    if (push) hint.textContent = 'Transcribing…';
    await liveTranscript?.finish();
    if (generation !== recordingGeneration) return;
    const result = await services.transcribe(wav, transcription.signal);
    if (generation !== recordingGeneration) return;
    if (source !== 'push') reviewTranscript(result.text, 'No speech heard. Try again.');
    else if (!result.text.trim()) throw new Error('No speech heard. Try again.');
    else if (push !== 'released' || result.text.trim().length > input.maxLength || !modelReady) {
      reviewTranscript(result.text, '');
      errors.textContent = 'Recording saved in your draft. Review it before sending.';
    } else message = result.text;
  } catch (error) {
    if (generation === recordingGeneration && error instanceof Error && error.name !== 'AbortError') {
      errors.textContent = error.message;
    }
  } finally {
    if (generation === recordingGeneration) {
      cancelInput(); send.disabled = !modelReady; record.disabled = !microphoneReady;
      attach.disabled = !microphoneReady;
      previewVoice.disabled = !voiceReady;
      talk.disabled = !modelReady || !microphoneReady;
      if (errors.textContent) status.textContent = 'Microphone off · Recording did not complete';
      cancel.hidden = true; showPhase('idle');
      if (source === 'push' && errors.textContent && panel.hidden) hint.textContent = 'Check chat';
    }
  }
  if (message) void conversation.send(message, element<HTMLSelectElement>('mode').value as Mode);
}

const talkSession = createTalkSession({
  unlock: () => speech.unlock(), turn: talkTurn, cancel: cancelInput, ended: finishTalk,
  failed(error) {
    if (error instanceof Error && error.name !== 'AbortError') errors.textContent = error.message;
  },
});

function stopTalk() {
  talking = false;
  talkSession.stop();
  talk.textContent = 'Talk'; talk.setAttribute('aria-pressed', 'false');
}

function finishTalk() {
  stopTalk(); cancelInput();
  status.textContent = 'Microphone off \u00b7 Talk mode ended';
  showPhase('idle'); cancel.hidden = true;
  send.disabled = !modelReady; record.disabled = !microphoneReady; attach.disabled = !microphoneReady;
  previewVoice.disabled = !voiceReady; talk.disabled = !modelReady || !microphoneReady;
}

async function talkTurn(signal: AbortSignal) {
  recording = true; send.disabled = true; record.disabled = true; attach.disabled = true;
  previewVoice.disabled = true; cancel.hidden = false;
  status.textContent = 'Waiting for microphone permission\u2026';
  const wav = await microphone.start({ automatic: true, partial: startLiveTranscript(),
    previewFailed: previewUnavailable, started() {
      if (signal.aborted) return;
      status.textContent = 'Listening \u00b7 Pause to send automatically'; showPhase('listening');
    } });
  signal.throwIfAborted();
  recording = false; transcription = new AbortController();
  status.textContent = 'Transcribing locally\u2026'; showPhase('thinking');
  await liveTranscript?.finish();
  signal.throwIfAborted();
  const result = await services.transcribe(wav, AbortSignal.any([signal, transcription.signal]));
  signal.throwIfAborted();
  transcription = undefined;
  element('live-transcript').hidden = true;
  if (!result.text.trim()) throw new Error('No speech heard. Talk mode stopped.');
  if (result.text.trim().length > input.maxLength) {
    reviewTranscript(result.text, '');
    throw new Error('Long recording saved in your draft. Shorten it before sending; Talk mode stopped.');
  }
  await conversation.send(result.text, element<HTMLSelectElement>('mode').value as Mode);
  signal.throwIfAborted();
  await speech.finished();
  signal.throwIfAborted();
  return !turnFailed;
}

async function talkContinuously() {
  if (talking) { stopTalk(); cancelInput(); conversation.cancel(); return; }
  cancelInput(); conversation.cancel(); turnFailed = false;
  talking = true;
  talk.textContent = 'End talk'; talk.setAttribute('aria-pressed', 'true'); talk.disabled = false;
  await talkSession.start();
}

element('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!modelReady || thinking || recording || talking || transcription || !input.value.trim()) return;
  if (draftTooLong()) { status.textContent = shortenDraft; input.focus(); return; }
  const text = input.value; input.value = '';
  void speech.unlock().catch(() => { errors.textContent = 'Click Duckie again to enable audio playback.'; });
  void conversation.send(text, element<HTMLSelectElement>('mode').value as Mode);
});
record.addEventListener('click', () => { void recordThought(); });

panel.addEventListener('keydown', (event) => {
  if (event.code !== 'KeyR' || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  if (panel.hidden || (!shortcutHeld && (record.disabled || recording))) return;
  event.preventDefault();
  if (!event.repeat && !shortcutHeld) void recordThought('draft');
});

function discardHeldRecording() {
  if (!shortcutHeld) return;
  cancelInput();
  conversation.cancel();
}
window.addEventListener('keyup', (event) => {
  if (!shortcutHeld || (event.code !== 'KeyR' && event.altKey && event.shiftKey)) return;
  event.preventDefault();
  if (!microphoneActive) { discardHeldRecording(); return; }
  shortcutHeld = false;
  microphone.stop();
});
window.addEventListener('blur', discardHeldRecording);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { discardHeldRecording(); cancelPush(); }
  else if (!panel.hidden) prepareEngines();
});
retry.addEventListener('click', () => { void conversation.retry(); });
talk.addEventListener('click', () => { void talkContinuously(); });
cancel.addEventListener('click', () => { stopTalk(); cancelInput(); conversation.cancel(); });
element('clear').addEventListener('click', () => {
  stopTalk(); cancelInput(); input.value = ''; conversation.clear();
});
element('mode').addEventListener('change', () => { stopTalk(); cancelInput(); conversation.cancel(); });
voice.addEventListener('change', () => {
  if (!voice.checked) {
    stopSpeech();
    if (!recording && !thinking && !transcription) {
      showPhase('idle'); cancel.hidden = true; status.textContent = 'Microphone off · Voice muted';
    }
  } else if (!recording && !thinking && !transcription && speechState === 'idle') {
    status.textContent = 'Microphone off · Voice enabled for replies';
    void speech.unlock().catch(() => { errors.textContent = 'Audio playback could not start.'; });
  }
});

function showSetup() {
  const preparationFailure = readiness.failure instanceof Error ? readiness.failure.message
    : readiness.state === 'failed' ? 'Local engines could not start.' : '';
  element('setup').textContent = !modelReady ? 'Local conversation setup needed'
    : readiness.state === 'preparing' ? 'Warming local engines… You can already type'
      : preparationFailure ? `Warm-up failed · ${preparationFailure}`
      : !microphoneReady ? 'Text ready · Microphone setup needed'
        : !voiceReady ? 'Ready to listen · Voice setup needed' : `On your device · ${voiceLabel}`;
}

/**
 * Warms engines once per server engine lifetime. A failed warm-up is shown rather than retried on every
 * heartbeat (which would relaunch a broken model forever); reopening the panel or the next turn retries.
 */
function prepareEngines(retry = false) {
  if (document.hidden || (!modelReady && !voiceReady && !microphoneReady)) return;
  readiness.prepare(retry);
}

function setPanel(open: boolean) {
  window.duckieDesktop?.expand(open);
  panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Minimize Duckie conversation' : 'Talk to Duckie');
  element('duckie-hint').textContent = open ? 'Here with you'
    : window.duckieDesktop ? 'Click to talk · Drag to move' : 'Click to talk';
  if (open) {
    input.focus();
    prepareEngines(true);
    void speech.unlock().catch(() => { errors.textContent = 'Audio playback could not start.'; });
  } else {
    stopTalk(); cancelInput();
    if (!thinking && speechState === 'idle') conversation.cancel();
    showPhase(speechState === 'speaking' ? 'speaking' : thinking || speechState === 'loading' ? 'thinking' : 'idle');
    toggle.focus();
  }
}
function cancelPush() {
  if (!push) return;
  cancelInput();
  conversation.cancel();
}

const desktop = window.duckieDesktop;
if (desktop?.setPushToTalk) {
  element('push-option').hidden = pushHelp.hidden = false;
  hint.setAttribute('role', 'status');
  const help = pushHelp.textContent;
  const unavailable = () => {
    cancelPush();
    pushEnabled.checked = false;
    pushHelp.textContent = 'Shortcut unavailable. Check for another app using Ctrl + Alt + Space.';
  };
  pushEnabled.onchange = async () => {
    pushEnabled.disabled = true;
    if (!pushEnabled.checked) cancelPush();
    try {
      await desktop.setPushToTalk(pushEnabled.checked);
      pushHelp.textContent = help;
    } catch { unavailable(); }
    finally { pushEnabled.disabled = false; }
  };
  const unsubscribe = desktop.onPushToTalk((action) => {
    if (action === 'lost') { unavailable(); return; }
    if (!pushEnabled.checked || pushEnabled.disabled) return;
    if (action === 'release') {
      if (push === 'waiting') cancelPush();
      else if (push === 'held') { push = 'released'; microphone.stop(); }
      return;
    }
    if (action !== 'press' || push || recording || transcription || talking || thinking || document.hidden) return;
    if (!microphoneReady || !modelReady) {
      hint.textContent = 'Setup needed';
      return;
    }
    void recordThought('push');
  });
  lifetime.signal.addEventListener('abort', () => {
    unsubscribe();
    void desktop.setPushToTalk(false).catch(() => {});
  });
}
toggle.addEventListener('click', () => push ? cancelPush() : setPanel(panel.hidden !== false));
element('close-panel').addEventListener('click', () => setPanel(false));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); setPanel(false); }
});
previewVoice.addEventListener('click', () => {
  conversation.cancel(); errors.textContent = '';
  void speech.unlock().then(() => speech.speak('Hi, I’m Duckie. Tell me what’s going wrong. I promise to look thoughtful.'))
    .catch(() => { errors.textContent = 'Audio playback could not start.'; });
});
attach.addEventListener('click', () => audioFile.click());
audioFile.addEventListener('change', () => {
  const file = audioFile.files?.[0]; audioFile.value = '';
  if (file) void addAudio(file);
});

async function addAudio(file: File) {
  cancelInput(); conversation.cancel();
  const generation = recordingGeneration;
  transcription = new AbortController();
  const signal = transcription.signal;
  send.disabled = true; record.disabled = true; attach.disabled = true; cancel.hidden = false;
  previewVoice.disabled = true;
  talk.disabled = true;
  status.textContent = 'Transcribing your audio locally…'; showPhase('thinking');
  try {
    const wav = await services.decodeAudioFile(file);
    signal.throwIfAborted();
    const result = await services.transcribe(wav, signal);
    if (generation !== recordingGeneration) return;
    reviewTranscript(result.text, 'No speech heard in this clip.');
  } catch (error) {
    if (generation === recordingGeneration && error instanceof Error) {
      errors.textContent = error.message;
      status.textContent = 'Microphone off · Audio file could not be transcribed';
    }
  } finally {
    if (generation === recordingGeneration) {
      cancelInput(); send.disabled = !modelReady; record.disabled = !microphoneReady;
      attach.disabled = !microphoneReady; cancel.hidden = true; showPhase('idle');
      previewVoice.disabled = !voiceReady;
      talk.disabled = !modelReady || !microphoneReady;
    }
  }
}

async function heartbeat() {
  try {
    const ready = await services.heartbeat();
    modelReady = ready.model; microphoneReady = ready.microphone;
    voiceReady = ready.voice;
    readiness.observeEpoch(ready.epoch);
    voiceLabel = ready.labels?.voice ?? 'Local voice';
    element('voice-label').textContent = voiceLabel;
    element('engine-labels').textContent = ready.labels ? `Chat · ${ready.labels.chat} / Transcription · ${ready.labels.transcription}` : '';
    showSetup();
    if (!panel.hidden) prepareEngines();
    send.disabled = !modelReady || thinking || recording || talking || Boolean(transcription);
    record.disabled = !microphoneReady || thinking || talking || (recording && (!microphoneActive || !!push)) || Boolean(transcription);
    attach.disabled = record.disabled || recording;
    previewVoice.disabled = !voiceReady || thinking || recording || talking || Boolean(transcription);
    talk.disabled = !talking && (!modelReady || !microphoneReady || thinking || recording || Boolean(transcription));
  } catch {
    readiness.reset();
    stopTalk(); cancelInput(); conversation.cancel();
    modelReady = false; microphoneReady = false; send.disabled = true; record.disabled = true;
    attach.disabled = true; previewVoice.disabled = true; talk.disabled = true;
    element('setup').textContent = 'Local service disconnected. Restart npm run dev to reconnect.';
  }
}
send.disabled = true; record.disabled = true; attach.disabled = true; previewVoice.disabled = true; talk.disabled = true;
void heartbeat();
const pulse = setInterval(() => { void heartbeat(); }, 10000);
async function selectCharacter(id: string, provider: CharacterProvider) {
  const version = ++selection;
  const feedback = element('character-status');
  feedback.textContent = 'Loading character…';
  try {
    const animations = await character.select(provider);
    if (version !== selection || lifetime.signal.aborted) return;
    if (id === 'file:') {
      characters.set(id, provider);
      const option = Array.from(characterSelect.options).find((item) => item.value === id);
      if (option) option.text = provider.label;
      else characterSelect.add(new Option(provider.label, id));
    }
    const mapping = element('animation-mapping');
    mapping.replaceChildren();
    mapping.hidden = !animations?.names.length;
    if (animations?.names.length) {
      for (const state of ['idle', 'listening', 'thinking', 'speaking'] as const) {
        const label = document.createElement('label');
        label.textContent = state[0].toUpperCase() + state.slice(1) + ' animation';
        const clips = document.createElement('select');
        clips.add(new Option('Automatic', ''));
        for (const name of animations.names) clips.add(new Option(name, name));
        clips.value = animations.assignments[state] ?? '';
        clips.onchange = () => animations.bind(state, clips.value || undefined);
        label.append(clips); mapping.append(label);
      }
    }
    selectedCharacter = id; characterSelect.value = id;
    feedback.textContent = '';
  } catch (error) {
    if (version !== selection || lifetime.signal.aborted) return;
    characterSelect.value = selectedCharacter;
    feedback.textContent = error instanceof Error ? error.message : 'Could not load character.';
  }
}
for (const [id, provider] of characters) characterSelect.add(new Option(provider.label, id));
characterSelect.addEventListener('change', () => {
  const id = characterSelect.value;
  void selectCharacter(id, characters.get(id)!);
});
characterFile.addEventListener('change', () => {
  const file = characterFile.files?.[0]; characterFile.value = '';
  if (!file) return;
  void selectCharacter('file:', lazyGlbCharacter(file.name, file));
});
const initial = import.meta.env.VITE_DUCKIE_CHARACTER || 'duckie';
const initialId = characters.has(initial) ? initial : 'duckie';
void selectCharacter(initialId, characters.get(initialId)!);
// Page exit releases the microphone, character and engines, so a page restored from the
// back/forward cache would be inert. Start it fresh instead.
window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
const removeDesktopInterruption = window.duckieDesktop?.onInterrupt(() => {
  stopTalk(); cancelInput(); conversation.cancel(); readiness.reset();
  status.textContent = 'Microphone off · Session interrupted. Start again when you are ready.';
});
window.addEventListener('pagehide', () => {
  removeDesktopInterruption?.();
  clearInterval(pulse); stopTalk(); cancelInput(); conversation.cancel(); lifetime.abort(); void speech.dispose();
  services.close();
}, { once: true });
