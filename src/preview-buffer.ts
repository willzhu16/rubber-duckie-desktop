/** Retains a fixed-size recent-audio window regardless of recording duration. */
export function createPreviewBuffer(capacity: number) {
  const samples = new Float32Array(capacity);
  let cursor = 0;
  let length = 0;
  return {
    append(chunk: Float32Array) {
      const incoming = chunk.subarray(Math.max(0, chunk.length - capacity));
      const first = Math.min(incoming.length, capacity - cursor);
      samples.set(incoming.subarray(0, first), cursor);
      samples.set(incoming.subarray(first), 0);
      cursor = (cursor + incoming.length) % capacity;
      length = Math.min(capacity, length + incoming.length);
    },
    snapshot() {
      const result = new Float32Array(length);
      const start = length === capacity ? cursor : 0;
      const first = Math.min(length, capacity - start);
      result.set(samples.subarray(start, start + first));
      result.set(samples.subarray(0, length - first), first);
      return result;
    },
  };
}
