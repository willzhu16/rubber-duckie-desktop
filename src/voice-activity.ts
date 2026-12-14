/** Energy endpointing for explicit Talk sessions, not a speech recognizer. */
export function createVoiceActivity(started: number) {
  let candidate: number | undefined;
  let lastVoice = started;
  let heard = false;
  return (rms: number, now: number): 'listening' | 'speech' | 'silence' => {
    if (rms >= .015) {
      candidate ??= now;
      if (now - candidate >= 180) heard = true;
      lastVoice = now;
    } else candidate = undefined;
    if (heard && now - lastVoice >= 2500) return 'speech';
    if (!heard && now - started >= 15000) return 'silence';
    return 'listening';
  };
}

/** Measure speech and pauses in the audio itself, even when several blocks arrive together. */
export function createPcmVoiceActivity(sampleRate: number) {
  const decide = createVoiceActivity(0);
  const frameSize = Math.max(1, Math.round(sampleRate * .02));
  let elapsed = 0;
  let count = 0;
  let energy = 0;
  return (samples: Float32Array) => {
    for (const sample of samples) {
      energy += sample * sample;
      if (++count < frameSize) continue;
      elapsed += frameSize;
      const result = decide(Math.sqrt(energy / frameSize), elapsed * 1000 / sampleRate);
      count = 0;
      energy = 0;
      if (result !== 'listening') return result;
    }
    return 'listening';
  };
}

/** Fallback for microphones without a working audio worklet. */
export function monitorVoice(stream: MediaStream, finish: (reason: 'speech' | 'silence' | Error) => void) {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser(); analyser.fftSize = 2048; source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const decide = createVoiceActivity(performance.now());
  let closed = false;
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
    const result = decide(rms, performance.now());
    if (result !== 'listening') finish(result);
  }, 50);
  void context.resume().catch(() => {
    if (!closed) finish(new Error('Audio capture could not start. Open Duckie in Chrome or Edge and try again.'));
  });
  return () => {
    closed = true; clearInterval(timer); source.disconnect(); analyser.disconnect();
    void context.close().catch(() => {});
  };
}
