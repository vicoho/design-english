import { Volume2, X } from "lucide-react";
import { motion } from "motion/react";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useAtlas } from "../atlas/context";
import type { Atlas, WordRef } from "../atlas/types";
import { play } from "../lib/audio";
import { openWord } from "../lib/router";
import { BASE_FORM, splitHighlight } from "../lib/text";
import "../styles/lookup.css";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const ATLAS_BASE = (import.meta.env.VITE_ATLAS_BASE_URL || `${BASE}/atlas`).replace(/\/$/, "");

export interface GlossaryRef {
  word: string;
  ipa: string;
  zh: string;
  hasAudio: boolean;
}

type CompactGlossary = Record<string, [string, string, number]>;
type GlossaryMap = Map<string, GlossaryRef>;

let glossaryCache: GlossaryMap | null = null;
let glossaryPromise: Promise<GlossaryMap> | null = null;

function loadGlossary(): Promise<GlossaryMap> {
  if (glossaryCache) return Promise.resolve(glossaryCache);
  if (!glossaryPromise) {
    glossaryPromise = fetch(`${ATLAS_BASE}/glossary.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`glossary load failed (${res.status})`);
        return res.json() as Promise<CompactGlossary>;
      })
      .then((raw) => {
        const map: GlossaryMap = new Map();
        for (const [word, [ipa, zh, hasAudio]] of Object.entries(raw)) {
          map.set(word.toLowerCase(), {
            word,
            ipa,
            zh,
            hasAudio: Boolean(hasAudio),
          });
        }
        glossaryCache = map;
        return map;
      })
      .catch(() => {
        glossaryPromise = null;
        return new Map<string, GlossaryRef>();
      });
  }
  return glossaryPromise;
}

function useGlossary(): GlossaryMap | null {
  const [map, setMap] = useState<GlossaryMap | null>(glossaryCache);
  useEffect(() => {
    if (glossaryCache) {
      setMap(glossaryCache);
      return;
    }
    let live = true;
    void loadGlossary().then((loaded) => {
      if (live && loaded.size > 0) setMap(loaded);
    });
    return () => {
      live = false;
    };
  }, []);
  return map;
}

/** Module-level registry so at most one WordLookup popover is open at a time across sentences. */
const dismissRegistry = new Set<() => void>();
function dismissOtherLookups(except?: () => void) {
  dismissRegistry.forEach((fn) => {
    if (fn !== except) fn();
  });
}

function stripDoubleFinal(stem: string): string | null {
  if (stem.length < 3) return null;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  if (last === prev && /[bcdfghjklmnpqrstvwxyz]/.test(last)) {
    return stem.slice(0, -1);
  }
  return null;
}

function lookupCandidates(token: string): string[] {
  const lower = token.trim().toLowerCase();
  if (!lower) return [];
  const out = [lower];
  const irregular = BASE_FORM.get(lower);
  if (irregular) out.push(irregular);
  if (lower.length < 3) return out;

  if (lower.length >= 4 && lower.endsWith("ies")) {
    out.push(`${lower.slice(0, -3)}y`);
  }
  if (lower.length >= 4 && lower.endsWith("ied")) {
    out.push(`${lower.slice(0, -3)}y`);
  }
  if (lower.length >= 5 && lower.endsWith("ing")) {
    const stem = lower.slice(0, -3);
    out.push(stem, `${stem}e`);
    const undoubled = stripDoubleFinal(stem);
    if (undoubled) out.push(undoubled);
  }
  if (lower.length >= 4 && lower.endsWith("ed")) {
    const stemD = lower.slice(0, -1); // e.g. lived -> live
    const stemEd = lower.slice(0, -2); // e.g. played -> play
    out.push(stemD, stemEd);
    const undoubled = stripDoubleFinal(stemEd);
    if (undoubled) out.push(undoubled);
  } else if (lower.length >= 4 && lower.endsWith("d")) {
    out.push(lower.slice(0, -1));
  }
  if (lower.length >= 4 && lower.endsWith("er")) {
    const stemR = lower.slice(0, -1); // e.g. closer -> close
    const stemEr = lower.slice(0, -2); // e.g. brighter -> bright
    out.push(stemR, stemEr);
    const undoubled = stripDoubleFinal(stemEr);
    if (undoubled) out.push(undoubled);
  }
  if (lower.length >= 4 && lower.endsWith("es")) {
    out.push(lower.slice(0, -1), lower.slice(0, -2));
  } else if (lower.endsWith("s") && !lower.endsWith("ss")) {
    out.push(lower.slice(0, -1));
  }
  return out;
}

/**
 * Look up an English surface token in `atlas.byWord`, trying exact lowercase,
 * irregular base forms, and common English inflection stems.
 */
export function lookupWordInAtlas(
  atlas: Pick<Atlas, "byWord">,
  token: string,
  excludeId?: string,
): WordRef | null {
  for (const candidate of lookupCandidates(token)) {
    const hit = atlas.byWord.get(candidate);
    if (hit && hit.id !== excludeId) return hit;
  }
  return null;
}

function lookupWordInGlossary(glossary: GlossaryMap | null, token: string): GlossaryRef | null {
  if (!glossary) return null;
  for (const candidate of lookupCandidates(token)) {
    const hit = glossary.get(candidate);
    if (hit) return hit;
  }
  return null;
}

type LookupTarget =
  | { kind: "atlas"; ref: WordRef }
  | { kind: "glossary"; ref: GlossaryRef };

type Segment =
  | { kind: "text"; text: string }
  | { kind: "mark"; text: string }
  | { kind: "word"; text: string; target: LookupTarget; key: string };

const TOKEN_RE = /(#[0-9a-fA-F]{3,8}|\bh1\b|[A-Za-z]+(?:-[A-Za-z]+)*)/g;

function tokenizeSegment(
  text: string,
  atlas: Pick<Atlas, "byWord">,
  glossary: GlossaryMap | null,
  excludeId: string,
  prefix: string,
): Segment[] {
  const out: Segment[] = [];
  const parts = text.split(TOKEN_RE);
  let idx = 0;

  const resolve = (tok: string): LookupTarget | null => {
    const inAtlas = lookupWordInAtlas(atlas, tok, excludeId);
    if (inAtlas) return { kind: "atlas", ref: inAtlas };
    const inGlossary = lookupWordInGlossary(glossary, tok);
    if (inGlossary) return { kind: "glossary", ref: inGlossary };
    return null;
  };

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("#")) {
      out.push({ kind: "text", text: part });
      continue;
    }
    if (/^[A-Za-z]/.test(part)) {
      const whole = resolve(part);
      if (whole) {
        out.push({
          kind: "word",
          text: part,
          target: whole,
          key: `${prefix}-${idx++}`,
        });
        continue;
      }
      if (part.includes("-")) {
        const subParts = part.split(/(-)/g);
        for (const sub of subParts) {
          if (!sub) continue;
          if (/^[A-Za-z]/.test(sub)) {
            const subHit = resolve(sub);
            if (subHit) {
              out.push({
                kind: "word",
                text: sub,
                target: subHit,
                key: `${prefix}-${idx++}`,
              });
              continue;
            }
          }
          out.push({ kind: "text", text: sub });
        }
        continue;
      }
    }
    out.push({ kind: "text", text: part });
  }
  return out;
}

function audioUrlForTarget(atlas: Atlas, target: LookupTarget): string | null {
  if (target.kind === "atlas") return atlas.audio(target.ref, "uk");
  return target.ref.hasAudio ? `${ATLAS_BASE}/audio/gl/${target.ref.word}.mp3` : null;
}

interface ActiveLookup {
  key: string;
  target: LookupTarget;
  anchor: HTMLElement;
}

function WordLookupPopover({
  target,
  targetKey,
  anchor,
  onClose,
}: {
  target: LookupTarget;
  targetKey: string;
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const atlas = useAtlas();
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const word = target.ref.word;
  const ipa = target.ref.ipa;
  const zh = target.ref.zh;
  const sceneName = target.kind === "atlas" ? atlas.topics[target.ref.topic]?.[1] : undefined;
  const audioUrl = audioUrlForTarget(atlas, target);

  const replay = useCallback(async () => {
    setPlaying(true);
    try {
      await play(audioUrl, word, "uk");
    } finally {
      setPlaying(false);
    }
  }, [audioUrl, word]);

  const updatePos = useCallback(() => {
    const pop = popRef.current;
    if (!anchor.isConnected) {
      onClose();
      return;
    }
    const r = anchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) {
      onClose();
      return;
    }
    const pw = pop?.offsetWidth || Math.min(304, window.innerWidth - 24);
    const ph = pop?.offsetHeight || 168;
    const margin = 12;
    const gap = 8;

    let left = r.left + r.width / 2 - pw / 2;
    left = Math.max(margin, Math.min(window.innerWidth - pw - margin, left));

    const spaceBelow = window.innerHeight - r.bottom - margin;
    const spaceAbove = r.top - margin;
    const top =
      spaceBelow >= ph + gap || spaceBelow >= spaceAbove
        ? Math.min(window.innerHeight - ph - margin, r.bottom + gap)
        : Math.max(margin, r.top - ph - gap);

    setPos({ top: Math.round(top), left: Math.round(left) });
  }, [anchor, onClose]);

  useLayoutEffect(() => {
    updatePos();
  }, [updatePos, targetKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as Node | null;
      if (!el) return;
      if (popRef.current?.contains(el) || anchor.contains(el)) return;
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", updatePos, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", updatePos, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [anchor, onClose, updatePos]);

  const card = (
    <motion.div
      key={targetKey}
      ref={popRef}
      className="lookup-pop"
      role="dialog"
      aria-label={`${word} 速查`}
      initial={{ opacity: 0, y: 5, scale: 0.96 }}
      animate={pos ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      style={
        pos
          ? { top: pos.top, left: pos.left }
          : { top: -9999, left: -9999, visibility: "hidden" }
      }
    >
      <div className="lookup-pop-head">
        <span className="lookup-pop-word" lang="en">
          {word}
        </span>
        {sceneName ? (
          <span className="chip">{sceneName}</span>
        ) : (
          <span className="chip is-glossary">例句速查</span>
        )}
        <button
          type="button"
          className="lookup-pop-close"
          onClick={onClose}
          aria-label="关闭速查"
          title="关闭"
        >
          <X size={15} />
        </button>
      </div>
      <button
        type="button"
        className={`lookup-pop-phonetic ${playing ? "is-playing" : ""}`}
        onClick={replay}
        aria-label={`朗读 ${word}`}
        title="点击重播英式发音"
      >
        <Volume2 size={15} strokeWidth={1.8} />
        {ipa && <span className="lookup-pop-ipa ipa">{ipa}</span>}
      </button>
      <p className="lookup-pop-zh">{zh}</p>
      {target.kind === "atlas" && (
        <div className="lookup-pop-foot">
          <button
            type="button"
            className="lookup-pop-open"
            onClick={() => {
              onClose();
              openWord(target.ref.id);
            }}
          >
            打开完整词卡 →
          </button>
        </div>
      )}
    </motion.div>
  );

  return typeof document !== "undefined" ? createPortal(card, document.body) : null;
}

/**
 * Renders an English example sentence with `<mark>` preserved on the entry's own headword
 * and inline lookup triggers for every word across the main deck and the example glossary.
 */
export function InteractiveSentence({
  text,
  word,
  entryId,
}: {
  text: string;
  word: string;
  entryId: string;
}) {
  const atlas = useAtlas();
  const glossary = useGlossary();
  const [active, setActive] = useState<ActiveLookup | null>(null);

  const close = useCallback(() => setActive(null), []);

  useEffect(() => {
    dismissRegistry.add(close);
    return () => {
      dismissRegistry.delete(close);
    };
  }, [close]);

  // Close popover if the entry changes.
  useEffect(() => {
    setActive(null);
  }, [entryId, text]);

  const segments = useMemo<Segment[]>(() => {
    const parts = splitHighlight(text, word);
    if (!parts) return tokenizeSegment(text, atlas, glossary, entryId, "s");
    return [
      ...tokenizeSegment(parts[0], atlas, glossary, entryId, "a"),
      { kind: "mark", text: parts[1] },
      ...tokenizeSegment(parts[2], atlas, glossary, entryId, "b"),
    ];
  }, [text, word, atlas, glossary, entryId]);

  const handleClick = (seg: Extract<Segment, { kind: "word" }>, el: HTMLElement) => {
    if (active?.key === seg.key) {
      setActive(null);
      return;
    }
    dismissOtherLookups(close);
    setActive({ key: seg.key, target: seg.target, anchor: el });
    // Trigger immediately inside the click gesture so mobile browsers allow autoplay.
    void play(audioUrlForTarget(atlas, seg.target), seg.target.ref.word, "uk");
  };

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === "text") return <Fragment key={i}>{seg.text}</Fragment>;
        if (seg.kind === "mark") return <mark key={i}>{seg.text}</mark>;
        const isOpen = active?.key === seg.key;
        const isGlossary = seg.target.kind === "glossary";
        return (
          <button
            key={seg.key}
            type="button"
            className={`lookup-word ${isGlossary ? "is-glossary" : ""} ${isOpen ? "is-open" : ""}`}
            aria-expanded={isOpen}
            aria-haspopup="dialog"
            onClick={(e) => handleClick(seg, e.currentTarget)}
          >
            {seg.text}
          </button>
        );
      })}
      {active && (
        <WordLookupPopover
          target={active.target}
          targetKey={active.key}
          anchor={active.anchor}
          onClose={close}
        />
      )}
    </>
  );
}
