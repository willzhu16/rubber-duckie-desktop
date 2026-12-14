import { defineConfig } from 'vitest/config';

export const config = defineConfig({ test: { include: ['tests/**/*.test.ts'],
  coverage: { provider: 'v8', reporter: ['text', 'html', 'json-summary'],
    thresholds: { statements: 85, branches: 75, functions: 75, lines: 90 },
    include: ['src/api.ts', 'src/conversation.ts', 'src/engine-readiness.ts', 'src/audio-input.ts', 'src/character-input.ts',
      'src/talk-session.ts', 'src/microphone.ts', 'src/wav.ts', 'server/policy.ts',
      'server/gateway.ts', 'server/local-model.ts', 'server/completions.ts', 'server/providers.ts', 'server/compatible-providers.ts', 'server/local-transcription.ts', 'server/engine-lease.ts', 'server/local-voice.ts', 'src/rich-text.ts'],
  },
} });
export { config as default };
