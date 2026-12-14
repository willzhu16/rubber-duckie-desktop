import { mkdir, writeFile } from 'node:fs/promises';
import { loadProviders, stopProviders } from '../server/providers.ts';
import { recognitionInput } from './evaluation-audio.ts';
import { conversationCases, speechCases } from '../tests/fixtures/evaluation-cases.ts';
import { passesConversationCheck, wordErrorRate } from './evaluation-metrics.ts';

const providers = await loadProviders(process.env);
const { chat: model, voice, transcription } = providers;
if (!model.configured || !voice.configured || !transcription.configured) {
  throw new Error('Local evaluation requires configured chat, voice and transcription providers.');
}
const report: { conversations: unknown[]; speech: unknown[]; passed: boolean } = {
  conversations: [], speech: [], passed: true,
};
try {
  for (const item of conversationCases) {
    const started = performance.now(); let firstTextMs: number | undefined; let answer = '';
    for await (const text of model.stream([{ role: 'user', content: item.prompt }], item.mode,
      AbortSignal.timeout(120000))) {
      firstTextMs ??= Math.round(performance.now() - started); answer += text;
    }
    const passed = passesConversationCheck(item.id, answer);
    report.passed &&= passed;
    report.conversations.push({ id: item.id, firstTextMs, totalMs: Math.round(performance.now() - started),
      passed, answer, semanticReviewRequired: true });
    console.log(`${item.id}: first text ${firstTextMs} ms`);
  }
  model.stop?.();
  for (const text of speechCases) {
    const started = performance.now(); const audio = await voice.synthesize(text, AbortSignal.timeout(120000));
    const synthesisMs = Math.round(performance.now() - started); const recognitionStarted = performance.now();
    const transcript = await transcription.transcribe(recognitionInput(audio),
      AbortSignal.timeout(120000));
    const errorRate = wordErrorRate(text, transcript); report.passed &&= errorRate <= .35;
    report.speech.push({ text, transcript, synthesisMs,
      recognitionMs: Math.round(performance.now() - recognitionStarted), wordErrorRate: errorRate });
    console.log(`speech: ${synthesisMs} ms synthesis; ${Math.round(errorRate * 100)}% word error`);
  }
} catch (error) {
  report.passed = false; throw error;
} finally {
  stopProviders(providers);
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/local-evaluation.json', JSON.stringify(report, null, 2));
}
if (!report.passed) process.exitCode = 1;
