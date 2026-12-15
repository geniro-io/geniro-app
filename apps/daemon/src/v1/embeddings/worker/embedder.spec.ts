import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { chunkText, Embedder, normalized, planBatches } from './embedder';

interface FakeTensor {
  data: BigInt64Array;
  dims: number[];
}

const ort = vi.hoisted(() => ({
  create: vi.fn<
    (path: string, options: unknown) => Promise<{ inputNames: string[] }>
  >(() => Promise.resolve({ inputNames: [] })),
}));

vi.mock('onnxruntime-node', () => ({
  InferenceSession: { create: ort.create },
  Tensor: class {
    constructor(
      readonly type: string,
      readonly data: unknown,
      readonly dims: number[],
    ) {}
  },
}));

vi.mock('@huggingface/tokenizers', () => ({
  Tokenizer: class {
    encode(text: string): { ids: number[] } {
      const [tag = '0', ...rest] = text
        .slice(text.indexOf('text: ') + 6)
        .split(' ');
      return { ids: [Number(tag), ...rest.map(() => 1)] };
    }
  },
}));

const words = (text: string): number =>
  text.split(/\s+/).filter((word) => word !== '').length;

const characters = (text: string): number => text.length;

describe('chunkText', () => {
  it('returns no chunks for an empty or blank text', () => {
    expect(chunkText('', 10, words)).toEqual([]);
    expect(chunkText('  \n\n  ', 10, words)).toEqual([]);
  });

  it('keeps a text that fits the limit whole and trimmed', () => {
    expect(chunkText('  one two three\n', 10, words)).toEqual([
      'one two three',
    ]);
  });

  it('packs whole paragraphs under the limit and starts a new chunk when the next one would not fit', () => {
    const text = ['a a a', 'b b b', 'c c c'].join('\n\n');

    expect(chunkText(text, 6, words)).toEqual(['a a a\n\nb b b', 'c c c']);
  });

  it('never returns a chunk over the limit and loses no word', () => {
    const paragraphs = Array.from({ length: 40 }, (_, p) =>
      Array.from({ length: 1 + (p % 5) }, (_, w) => `w${p}x${w}`).join(' '),
    );
    const text = paragraphs.join('\n\n');

    const chunks = chunkText(text, 7, words);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(words(chunk)).toBeLessThanOrEqual(7);
    }
    expect(chunks.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
  });

  it('cuts an oversized paragraph at its lines, never inside one', () => {
    const text = 'one two three\nfour five six\nseven eight nine';

    expect(chunkText(text, 4, words)).toEqual([
      'one two three',
      'four five six',
      'seven eight nine',
    ]);
  });

  it('cuts a single line too long for the limit by characters, keeping every character', () => {
    const text = 'x'.repeat(10);

    const chunks = chunkText(text, 4, characters);

    expect(chunks).toEqual(['xxx', 'xxx', 'xxxx']);
    expect(chunks.join('')).toBe(text);
  });
});

describe('Embedder.load', () => {
  it('turns off spin-waiting of the idle intra-op threads, which burned CPU between operators without doing work', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'embedder-load-'));
    writeFileSync(join(dir, 'tokenizer.json'), '{}');
    writeFileSync(join(dir, 'tokenizer_config.json'), '{}');
    try {
      await Embedder.load({ id: 'm', revision: 'rev1234', dir, dim: 768 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    expect(ort.create).toHaveBeenCalledTimes(1);
    const options = ort.create.mock.calls[0]?.[1] as {
      extra?: { session?: { intra_op?: { allow_spinning?: string } } };
    };
    expect(options.extra?.session?.intra_op?.allow_spinning).toBe('0');
  });
});

describe('planBatches', () => {
  const widthsOf = (batches: number[][], widths: number[]): number[][] =>
    batches.map((batch) => batch.map((at) => widths[at]!));

  it('runs every row once, longest first, in runs that stay inside the row and padded-token limits', () => {
    const widths = [80, 600, 90, 120, 300, 70, 85, 100, 95, 60, 110];

    const batches = planBatches(widths, 8, 1024);

    expect(batches.flat().sort((a, b) => a - b)).toEqual(
      widths.map((_, at) => at),
    );
    for (const batch of widthsOf(batches, widths)) {
      expect(batch.length).toBeLessThanOrEqual(8);
      expect(batch.length * batch[0]!).toBeLessThanOrEqual(1024);
      expect(batch).toEqual([...batch].sort((a, b) => b - a));
    }
  });

  it('runs a row wider than the token limit alone', () => {
    const batches = planBatches([2000, 10, 20], 8, 1024);

    expect(widthsOf(batches, [2000, 10, 20])).toEqual([[2000], [20, 10]]);
  });

  it('lets short rows share a run up to the row limit', () => {
    const batches = planBatches(Array(20).fill(30), 8, 1024);

    expect(batches.map((batch) => batch.length)).toEqual([8, 8, 4]);
  });

  it('plans nothing for no rows', () => {
    expect(planBatches([], 8, 1024)).toEqual([]);
  });
});

describe('Embedder.embed', () => {
  it('answers in the order the texts came in, however the runs group them, and holds every run to the padded-token limit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'embedder-embed-'));
    writeFileSync(join(dir, 'tokenizer.json'), '{}');
    writeFileSync(join(dir, 'tokenizer_config.json'), '{}');
    const runs: { rows: number; width: number }[] = [];
    ort.create.mockResolvedValueOnce({
      inputNames: [],
      run: (feeds: { input_ids: FakeTensor }) => {
        const [rows = 0, width = 0] = feeds.input_ids.dims;
        runs.push({ rows, width });
        const data = new Float32Array(rows * 2);
        for (let row = 0; row < rows; row += 1) {
          data[row * 2] = Number(feeds.input_ids.data[row * width]);
          data[row * 2 + 1] = 1;
        }
        return Promise.resolve({
          sentence_embedding: { dims: [rows, 2], data },
        });
      },
    } as unknown as { inputNames: string[] });
    const texts = [
      '1 a',
      `2 ${'a '.repeat(700)}`,
      '3 a a',
      `4 ${'a '.repeat(300)}`,
      `5 ${'a '.repeat(300)}`,
      '6',
      `7 ${'a '.repeat(400)}`,
      '8 a a a',
    ];
    let embedded: Float32Array[];
    try {
      const embedder = await Embedder.load({
        id: 'm',
        revision: 'rev1234',
        dir,
        dim: 2,
      });
      embedded = await embedder.embed(texts, 'document');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    expect(embedded).toEqual(
      texts.map((_, at) => normalized(Float32Array.from([at + 1, 1]))),
    );
    expect(runs.length).toBeGreaterThan(1);
    for (const { rows, width } of runs) {
      expect(rows === 1 || rows * width <= 1024).toBe(true);
    }
  });
});
