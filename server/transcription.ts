import { mkdtemp, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './process.ts';
import { timedOut } from './local-transcription.ts';
import { MAX_TRANSCRIPT_CHARACTERS, MAX_WAV_BYTES } from '../src/audio-limits.ts';

/** Accepts only our bounded mono PCM format before handing data to a native parser. */
export function validateWav(wav: Uint8Array): void {
  const data = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  if (data.length < 46 || data.length > MAX_WAV_BYTES || data.toString('ascii', 0, 4) !== 'RIFF'
    || data.readUInt32LE(4) !== data.length - 8 || data.toString('ascii', 8, 16) !== 'WAVEfmt '
    || data.readUInt32LE(16) !== 16 || data.readUInt16LE(20) !== 1 || data.readUInt16LE(22) !== 1
    || data.readUInt32LE(24) !== 16000 || data.readUInt32LE(28) !== 32000
    || data.readUInt16LE(32) !== 2 || data.readUInt16LE(34) !== 16
    || data.toString('ascii', 36, 40) !== 'data' || data.readUInt32LE(40) !== data.length - 44
    || data.length % 2 !== 0) throw new Error('Expected up to five minutes of mono 16 kHz PCM audio.');
}

/** Uses a temporary local WAV; removes both audio and transcription even when the engine fails. */
export async function transcribe(wav: Uint8Array, config: { binary: string; model?: string },
  signal: AbortSignal): Promise<string> {
  validateWav(wav);
  if (!config.model) throw new Error('Set DUCKIE_WHISPER_MODEL to an installed whisper.cpp model.');
  const directory = await mkdtemp(join(tmpdir(), 'rubber-duckie-'));
  const source = join(directory, 'recording.wav');
  const output = join(directory, 'transcript');
  try {
    await writeFile(source, wav, { mode: 0o600 });
    const deadline = AbortSignal.timeout(120000);
    await run(config.binary, ['-m', config.model, '-f', source, '-otxt', '-of', output, '-l', 'en'],
      AbortSignal.any([signal, deadline])).catch((error: unknown) => {
      throw deadline.aborted && !signal.aborted ? timedOut() : error;
    });
    if ((await stat(`${output}.txt`)).size > MAX_TRANSCRIPT_CHARACTERS * 4) throw new Error('Transcript exceeded the size limit.');
    const text = (await readFile(`${output}.txt`, 'utf8')).trim();
    if (text.length > MAX_TRANSCRIPT_CHARACTERS) throw new Error('Transcript exceeded the size limit.');
    return text;
  } finally { await rm(directory, { recursive: true, force: true }); }
}
