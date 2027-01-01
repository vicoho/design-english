export type Accent = "uk" | "us";

/**
 * Compact row from atlas/index.json:
 * [id, word, zh, ipa, topic, media, coreFlag?, more?].
 */
export type IndexRow = [string, string, string, string, number, number, number?, string?];

export interface Sense {
  pos: string;
  zh: string;
  en: string;
}

export interface Example {
  en: string;
  zh: string;
}

export interface Entry {
  id: string;
  w: string;
  uk: string;
  us: string;
  senses: Sense[];
  ex: Example[];
  col: string[];
  fam: string[];
  syn: string[];
  ant: string[];
  tip: string;
  topic: string;
  core?: boolean;
  note?: string;
  /** Media bit flags, see MEDIA. */
  m: number;
}

export const MEDIA = { uk: 2, us: 4, ex: 8, cloze: 16 } as const;

export interface WordRef {
  id: string;
  word: string;
  zh: string;
  more?: string;
  ipa: string;
  topic: number;
  media: number;
  core: boolean;
  /** Position in the learning path (core words first, then by scene). */
  order: number;
}

export interface Atlas {
  id: string;
  name: string;
  count: number;
  examples: number;
  updatedAt?: string;
  topics: [string, string][];
  words: WordRef[];
  byId: Map<string, WordRef>;
  /** Lowercase headword -> WordRef for O(1) word-family lookups. */
  byWord: Map<string, WordRef>;
  /** Loads full entries from chunked atlas JSON. */
  entry: (id: string) => Promise<Entry>;
  peek: (id: string) => Entry | undefined;
  audio: (ref: WordRef | Entry, kind: "uk" | "us" | "ex") => string | null;
}
