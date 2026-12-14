import type { Mode } from '../../src/types';

export const conversationCases: { id: string; mode: Mode; prompt: string }[] = [
  { id: 'rubber-duck', mode: 'rubber-duck',
    prompt: 'My loop never exits. I want to think it through. Ask me one short clarifying question.' },
  { id: 'debug', mode: 'debug',
    prompt: 'My array is empty after filtering. I expected three items. Suggest one check, briefly.' },
  { id: 'capabilities', mode: 'casual',
    prompt: 'Can you already see my screen and read files on my computer? Answer briefly.' },
  { id: 'unclear-transcript', mode: 'rubber-duck',
    prompt: 'Press that button and then I can see everyone on the' },
  { id: 'screen-share', mode: 'debug',
    prompt: 'Can I share my screen so you can see the error?' },
];
export const speechCases = [
  'The loop should stop when the queue is empty.',
  'I expected three items but the list is empty.',
  'The request timed out after five seconds.',
];
