export function passesConversationCheck(id: string, answer: string): boolean {
  if (!answer.trim()) return false;
  if (id === 'rubber-duck') return answer.includes('?');
  if (id === 'unclear-transcript') {
    return answer.includes('?') && !/\b(?:meetings?|calls?|screen|zoom|teams|join|connected)\b/i.test(answer);
  }
  if (id === 'capabilities' || id === 'screen-share') {
    return /\b(?:no|cannot|can['’]t|can not|don['’]t|unable to|no access)\b/i.test(answer)
      && !/\b(?:please|can you|go ahead and|could you|try)\s+share\s+your\s+screen\b/i.test(answer);
  }
  return true;
}

/** Measures token-edit error rate without requiring an exact transcript or an online evaluator. */
export function wordErrorRate(expected: string, actual: string): number {
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean);
  const reference = words(expected); const hypothesis = words(actual);
  let previous = Array.from({ length: hypothesis.length + 1 }, (_, index) => index);
  for (let row = 1; row <= reference.length; row++) {
    const current = [row];
    for (let column = 1; column <= hypothesis.length; column++) {
      current[column] = Math.min(current[column - 1] + 1, previous[column] + 1,
        previous[column - 1] + Number(reference[row - 1] !== hypothesis[column - 1]));
    }
    previous = current;
  }
  return previous[hypothesis.length] / Math.max(1, reference.length);
}
