import { defineConfig } from 'vitest/config';

export default defineConfig({ test: {
  include: ['tests/character.rig.ts'],
  // These evaluate every deformed mesh vertex at 60 Hz; they are not timing/latency assertions.
  testTimeout: 30000, hookTimeout: 30000,
} });
