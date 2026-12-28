/** Splits what has arrived of an NDJSON body into whole lines; `rest` is the unfinished last line. Blank lines (heartbeats) are dropped. */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  return { lines: parts.map((l) => l.trim()).filter(Boolean), rest };
}

/** One line as JSON, or null when it is not (a cut-off line is dropped, the next view replaces it). */
export function parseLine<T>(line: string): T | null {
  try {
    return JSON.parse(line) as T;
  } catch {
    return null;
  }
}

/** Reads a streamed body as one parsed value per line until it ends. */
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>, onChunk?: () => void): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      onChunk?.();
      const { lines, rest } = splitLines(buffer + decoder.decode(value, { stream: true }));
      buffer = rest;
      for (const line of lines) {
        const v = parseLine<T>(line);
        if (v !== null) yield v;
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}
