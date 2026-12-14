import workletUrl from './pcm-preview.worklet.js?url';
import { encodeWav } from './wav';
import { PREVIEW_SECONDS } from './audio-limits';
import { createPreviewBuffer } from './preview-buffer';

/** Takes bounded snapshots while the normal recorder retains the final, complete utterance. */
export function capturePreview(stream: MediaStream, partial: (wav: ArrayBuffer) => void, failed?: () => void) {
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    return openPreview(context, context.createMediaStreamSource(stream), partial, failed);
  } catch {
    void context?.close().catch(() => { /* An unavailable preview must not interrupt final capture. */ });
    failed?.();
    return () => {};
  }
}

function openPreview(context: AudioContext, source: MediaStreamAudioSourceNode,
  partial: (wav: ArrayBuffer) => void, failed?: () => void) {
  const samples = createPreviewBuffer(context.sampleRate * PREVIEW_SECONDS);
  let node: AudioWorkletNode | undefined;
  let closed = false;
  let length = 0;
  let lastPreview = 0;
  const close = () => {
    if (closed) return;
    closed = true;
    source.disconnect();
    if (node) { node.port.onmessage = null; node.port.close(); node.disconnect(); }
    void context.close().catch(() => { /* Capture may already have been released. */ });
  };
  void context.audioWorklet.addModule(workletUrl).then(async () => {
    if (closed) return;
    node = new AudioWorkletNode(context, 'duckie-pcm-preview');
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (closed) return;
      samples.append(event.data); length += event.data.length;
      if (length - lastPreview < context.sampleRate * 1.5) return;
      lastPreview = length;
      partial(encodeWav(samples.snapshot(), context.sampleRate));
    };
    source.connect(node);
    // The worklet emits silence. Connecting it keeps processing active without microphone echo.
    node.connect(context.destination);
    await context.resume();
  }).catch(() => { if (!closed) { close(); failed?.(); } });
  return close;
}
