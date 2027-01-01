import type { Atlas, Entry, IndexRow, WordRef } from "./types";
import { MEDIA } from "./types";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const ATLAS_BASE = (import.meta.env.VITE_ATLAS_BASE_URL || `${BASE}/atlas`).replace(/\/$/, "");
const url = (p: string) => `${ATLAS_BASE}/${p}`;

function indexByWord(words: WordRef[]) {
  const map = new Map<string, WordRef>();
  for (const w of words) {
    const key = w.word.toLowerCase();
    if (!map.has(key)) map.set(key, w);
  }
  return map;
}

interface IndexFile {
  id: string;
  name: string;
  count: number;
  examples: number;
  updatedAt?: string;
  chunk: number;
  topics: [string, string][];
  words: IndexRow[];
}

export async function loadOpenAtlas(): Promise<Atlas> {
  const res = await fetch(url("index.json"));
  if (!res.ok) throw new Error(`词库索引加载失败（${res.status}）`);
  const idx = (await res.json()) as IndexFile;
  const words: WordRef[] = idx.words.map((r, order) => ({
    id: r[0],
    word: r[1],
    zh: r[2],
    ipa: r[3],
    topic: r[4],
    media: r[5],
    core: Boolean(r[6]),
    more: r[7] || undefined,
    order,
  }));
  const byId = new Map(words.map((w) => [w.id, w]));
  const byWord = indexByWord(words);
  const cache = new Map<string, Entry>();
  const pending = new Map<number, Promise<void>>();

  const loadChunk = (n: number) => {
    let p = pending.get(n);
    if (!p) {
      p = fetch(url(`entries/${n}.json`))
        .then((r) => {
          if (!r.ok) throw new Error(`词条加载失败（${r.status}）`);
          return r.json() as Promise<Entry[]>;
        })
        .then((list) => list.forEach((e) => cache.set(e.id, e)))
        .catch((e) => {
          pending.delete(n);
          throw e;
        });
      pending.set(n, p);
    }
    return p;
  };

  return {
    id: idx.id,
    name: idx.name,
    count: idx.count,
    examples: idx.examples,
    updatedAt: idx.updatedAt,
    topics: idx.topics,
    words,
    byId,
    byWord,
    peek: (id) => cache.get(id),
    async entry(id) {
      const hit = cache.get(id);
      if (hit) return hit;
      const ref = byId.get(id);
      if (!ref) throw new Error(`没有找到词条 ${id}`);
      await loadChunk(Math.floor(ref.order / idx.chunk));
      const e = cache.get(id);
      if (!e) throw new Error(`没有找到词条 ${id}`);
      return e;
    },
    audio(ref, kind) {
      const m = "media" in ref && typeof ref.media === "number" ? ref.media : (ref as Entry).m;
      const bit = MEDIA[kind];
      return m & bit ? url(`audio/${kind}/${ref.id}.mp3`) : null;
    },
  };
}
