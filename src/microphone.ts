import { encodeWav } from './wav';
import { monitorVoice } from './voice-activity';
import { capturePreview } from './pcm-preview';
import { MAX_RECORDING_SECONDS } from './audio-limits';

interface Dependencies {
  acquire(): Promise<MediaStream>;
  recorder(stream: MediaStream): MediaRecorder;
  decode(blob: Blob): Promise<{ samples: Float32Array; sampleRate: number }>;
  monitor?: typeof monitorVoice;
  preview?: typeof capturePreview;
}

const browser: Dependencies = {
  acquire: () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is unavailable here. Open Duckie in Chrome or Edge on this computer.');
    }
    return navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true,
    } });
  },
  monitor: monitorVoice,
  preview: capturePreview,
  recorder: (stream) => new MediaRecorder(stream),
  async decode(blob) {
    // A tap shorter than one encoded frame yields an empty or header-only clip the browser cannot decode.
    if (!blob.size) return { samples: new Float32Array(0), sampleRate: 16000 };
    const context = new AudioContext();
    try {
      const audio = await context.decodeAudioData(await blob.arrayBuffer())
        .catch(() => { throw noSpeech(); });
      return { samples: audio.getChannelData(0), sampleRate: audio.sampleRate };
    } finally { await context.close(); }
  },
};

const noSpeech = () => new DOMException('No speech was captured. Hold the recording a little longer.', 'NoSpeechError');
const disconnected = () => new Error('Microphone disconnected. Reconnect it, then start recording again.');

function watchTracks(stream: MediaStream, ended: () => void) {
  const tracks = stream.getTracks();
  tracks.forEach((track) => { track.onended = ended; });
  return () => tracks.forEach((track) => { if (track.onended === ended) track.onended = null; });
}

/** Captures only on explicit start and releases even a late permission grant after cancellation. */
export function createMicrophone(dependencies: Dependencies = browser) {
  let generation = 0;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectRecording: ((reason: Error) => void) | undefined;
  let releaseMonitor: (() => void) | undefined;
  let releasePreview: (() => void) | undefined;
  let releaseTracks: (() => void) | undefined;
  function cancel() {
    generation += 1;
    clearTimeout(timer);
    releaseTracks?.(); releaseTracks = undefined;
    releaseMonitor?.(); releaseMonitor = undefined;
    releasePreview?.(); releasePreview = undefined;
    stream?.getTracks().forEach((track) => track.stop());
    if (recorder?.state === 'recording') recorder.stop();
    stream = undefined; recorder = undefined;
    rejectRecording?.(new DOMException('Recording cancelled.', 'AbortError'));
    rejectRecording = undefined;
  }
  async function start(options: {
    automatic?: boolean; started?(): void; partial?(wav: ArrayBuffer): void; previewFailed?(): void;
  } = {}): Promise<ArrayBuffer> {
    cancel();
    const current = generation;
    const acquisition = dependencies.acquire();
    let releasedLate = false;
    const releaseLate = (value: MediaStream) => {
      if (releasedLate) return;
      releasedLate = true; value.getTracks().forEach((track) => track.stop());
    };
    // getUserMedia itself cannot be aborted. Release a grant that arrives after timeout/cancel.
    void acquisition.then((value) => {
      if (current !== generation) releaseLate(value);
    }, () => {});
    let permissionTimer: ReturnType<typeof setTimeout> | undefined;
    let acquired: MediaStream;
    try {
      acquired = await Promise.race([acquisition, new Promise<never>((_resolve, reject) => {
        rejectRecording = reject;
        permissionTimer = setTimeout(() => reject(new Error(
          'Microphone access did not complete. Allow microphone access, or open http://127.0.0.1:5180 in Chrome or Edge.')),
        12000);
      })]);
    } catch (error) {
      if (current === generation) cancel();
      throw error;
    } finally { clearTimeout(permissionTimer); }
    if (generation !== current) {
      releaseLate(acquired);
      throw new DOMException('Recording cancelled.', 'AbortError');
    }
    stream = acquired;
    try { recorder = dependencies.recorder(acquired); }
    catch (error) { cancel(); throw error; }
    const active = recorder;
    let recordingTimer: ReturnType<typeof setTimeout> | undefined;
    let recordingMonitor: (() => void) | undefined;
    let recordingPreview: (() => void) | undefined;
    let recordingTracks: (() => void) | undefined;
    const chunks: Blob[] = [];
    const blob = await new Promise<Blob>((resolve, reject) => {
      rejectRecording = reject;
      active.ondataavailable = (event) => chunks.push(event.data);
      active.onerror = () => { reject(new Error('Microphone recording failed.')); };
      active.onstop = () => {
        clearTimeout(recordingTimer);
        recordingTracks?.();
        recordingMonitor?.();
        recordingPreview?.();
        // Device loss can stop MediaRecorder before the track's ended event is delivered.
        const deviceLost = acquired.getTracks().some((track) => track.readyState === 'ended');
        acquired.getTracks().forEach((track) => track.stop());
        if (current === generation) {
          releaseTracks = undefined;
          releaseMonitor = undefined;
          releasePreview = undefined;
          stream = undefined; recorder = undefined; rejectRecording = undefined;
          if (deviceLost) reject(disconnected());
          else resolve(new Blob(chunks, { type: active.mimeType }));
        }
      };
      recordingTracks = watchTracks(acquired, () => {
        if (current === generation) reject(disconnected());
      });
      releaseTracks = recordingTracks;
      if (acquired.getTracks().some((track) => track.readyState === 'ended')) {
        reject(disconnected()); return;
      }
      active.start();
      const isRecording = () => current === generation && active.state === 'recording';
      const finish = (reason: 'speech' | 'silence' | Error) => {
        if (!isRecording()) return;
        if (reason === 'speech') active.stop();
        else reject(reason instanceof Error ? reason : new DOMException('No speech heard. Talk mode stopped.', 'NoSpeechError'));
      };
      const startFallback = () => {
        if (!options.automatic || recordingMonitor || !isRecording()) return;
        try {
          recordingMonitor = (dependencies.monitor ?? monitorVoice)(acquired, finish);
          releaseMonitor = recordingMonitor;
        } catch (error) { reject(error); }
      };
      if (options.partial && dependencies.preview) {
        recordingPreview = dependencies.preview(acquired, (wav) => {
          if (isRecording()) options.partial?.(wav);
        }, () => {
          if (!isRecording()) return;
          options.previewFailed?.();
          startFallback();
        }, options.automatic ? finish : undefined);
        releasePreview = recordingPreview;
      } else startFallback();
      options.started?.();
      recordingTimer = setTimeout(() => { if (active.state === 'recording') active.stop(); }, MAX_RECORDING_SECONDS * 1000);
      timer = recordingTimer;
    }).catch((error) => { if (generation === current) cancel(); throw error; });
    const decoded = await dependencies.decode(blob);
    if (current !== generation) throw new DOMException('Recording cancelled.', 'AbortError');
    if (!decoded.samples.length) throw noSpeech();
    return encodeWav(decoded.samples, decoded.sampleRate);
  }
  return { start, cancel, stop() { if (recorder?.state === 'recording') recorder.stop(); } };
}
