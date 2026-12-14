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

/** Analyses only the explicitly acquired microphone; never connects it to speakers. */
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
