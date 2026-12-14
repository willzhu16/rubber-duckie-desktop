const repertoire = ['preening', 'pecking', 'sneezing', 'flying'] as const;
type IdleGag = typeof repertoire[number];

function shuffled(random: () => number) {
  const remaining: IdleGag[] = [...repertoire];
  const ordered: IdleGag[] = [];
  while (remaining.length) {
    const index = Math.min(remaining.length - 1, Math.max(0, Math.floor(random() * remaining.length)));
    ordered.push(remaining.splice(index, 1)[0]);
  }
  return ordered;
}

/** Spaces idle performances between walks and gives attention a fresh quiet interval. */
export function createIdleGags(random: () => number = Math.random) {
  let elapsed = 0;
  let delay = 24 + random() * 18;
  let queue = shuffled(random);
  let previous: IdleGag | undefined;
  return {
    tick(delta: number, eligible: boolean, atHome: boolean): IdleGag | undefined {
      if (!eligible) { elapsed = 0; return; }
      elapsed += Math.max(0, Math.min(.05, delta));
      if (elapsed < delay || !atHome) return;
      if (!queue.length) {
        queue = shuffled(random);
        if (queue[0] === previous) [queue[0], queue[1]] = [queue[1], queue[0]];
      }
      const action = queue.shift()!;
      previous = action;
      elapsed = 0;
      delay = 24 + random() * 18;
      return action;
    },
  };
}
