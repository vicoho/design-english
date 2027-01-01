import { RotateCcw, Search, X } from "lucide-react";
import {
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAtlas } from "../atlas/context";
import type { WordRef } from "../atlas/types";
import { go, openWord, type Route } from "../lib/router";
import { isChinese, matchSense, searchAtlas } from "../lib/search";
import { cue } from "../lib/sound";
import { buildSession } from "../store/session";
import { isMastered } from "../store/srs";
import { store, useStore } from "../store/store";
import { Speak } from "../ui/Speak";
import "../styles/lookup.css";

type Status = "all" | "new" | "learning" | "mastered" | "saved" | "mistakes";
const STATUS: [Status, string][] = [
  ["all", "全部"],
  ["new", "未学"],
  ["learning", "学习中"],
  ["mastered", "已掌握"],
  ["saved", "收藏"],
  ["mistakes", "错词本"],
];

export function AtlasPage({
  route,
}: {
  route: Extract<Route, { page: "atlas" }>;
}) {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);
  const settings = useStore((s) => s.settings);
  const cards = progress.cards;
  const bookmarks = progress.bookmarks;
  const known = progress.known;
  const mistakes = progress.mistakes;
  const showIpa = settings.showIpa;
  const [q, setQ] = useState(route.q ?? "");
  const deferredQ = useDeferredValue(q);
  const [status, setStatus] = useState<Status>("all");
  const topic = route.topic;

  const savedSet = useMemo(() => {
    const out = new Set<string>();
    for (const id of bookmarks) if (atlas.byId.has(id)) out.add(id);
    return out;
  }, [bookmarks, atlas]);

  const knownSet = useMemo(() => new Set(known ?? []), [known]);

  const validMistakes = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of mistakes) {
      if (atlas.byId.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }, [mistakes, atlas]);

  const mistakeSet = useMemo(() => new Set(validMistakes), [validMistakes]);
  const mistakeBatch = useMemo(() => validMistakes.slice(0, 30), [validMistakes]);

  const isFiltered = Boolean(deferredQ.trim() || topic || status !== "all");

  const list = useMemo(() => {
    const base = deferredQ.trim()
      ? searchAtlas(atlas, deferredQ, 5000)
      : atlas.words;
    const ti = topic ? atlas.topics.findIndex((t) => t[0] === topic) : -1;
    return base.filter((w) => {
      if (ti >= 0 && w.topic !== ti) return false;
      const c = cards[w.id];
      const k = knownSet.has(w.id);
      if (status === "new") return !c && !k;
      if (status === "learning") return !!c && !isMastered(c) && !k;
      if (status === "mastered") return isMastered(c) || k;
      if (status === "saved") return savedSet.has(w.id);
      if (status === "mistakes") return mistakeSet.has(w.id);
      return true;
    });
  }, [atlas, deferredQ, topic, status, cards, knownSet, savedSet, mistakeSet]);

  const startMistakesReview = () => {
    if (mistakeBatch.length === 0) return;
    const session = buildSession(atlas, progress, settings, { ids: mistakeBatch });
    if (!session.steps.length) return;
    store.progress((p) => ({ ...p, session }));
    if (settings.sfx) void cue("start");
    go({ page: "learn" });
  };

  const setFilter = (patch: Partial<Extract<Route, { page: "atlas" }>>) =>
    go({ page: "atlas", topic, ...patch }, null, true);

  return (
    <div className="page atlas">
      <header className="atlas-head">
        <div>
          <p className="eyebrow">
            共 {atlas.count.toLocaleString()} 词
            {atlas.updatedAt ? ` · 更新于 ${atlas.updatedAt}` : ""}
          </p>
          <h1 className="display">设计英语词库</h1>
        </div>
        <label className="search">
          <Search size={19} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索单词或中文释义"
            spellCheck={false}
            autoComplete="off"
          />
          {q && (
            <button className="icon-btn" onClick={() => setQ("")} aria-label="清空搜索">
              <X size={16} />
            </button>
          )}
        </label>
      </header>

      <div className="filters">
        <div className="chips chips-scroll" role="group" aria-label="设计场景">
          <button
            className={`chip-btn ${!topic ? "is-on" : ""}`}
            onClick={() => setFilter({ topic: undefined })}
          >
            全部场景
          </button>
          {atlas.topics.map(([k, name]) => (
            <button
              key={k}
              className={`chip-btn ${topic === k ? "is-on" : ""}`}
              onClick={() => setFilter({ topic: topic === k ? undefined : k })}
            >
              {name}
            </button>
          ))}
        </div>

        <div className="filters-row">
          <div className="segmented status-segmented" role="group" aria-label="学习状态">
            {STATUS.map(([k, label]) => {
              const count =
                k === "saved"
                  ? savedSet.size
                  : k === "mistakes"
                    ? validMistakes.length
                    : null;
              return (
                <button
                  key={k}
                  type="button"
                  className={status === k ? "is-on" : ""}
                  onClick={() => setStatus(k)}
                  aria-pressed={status === k}
                >
                  <span>{label}</span>
                  {count !== null && count > 0 && (
                    <span className={`status-count ${k === "mistakes" ? "is-alert" : ""}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {isFiltered && (
            <div className="filters-meta">
              <span className="result-count">筛出 {list.length.toLocaleString()} 词</span>
            </div>
          )}
        </div>

        {status === "mistakes" && validMistakes.length > 0 && (
          <div className="mistakes-bar" role="region" aria-label="错词突击复习">
            <div className="mistakes-bar-copy">
              <strong>错词本 · {validMistakes.length} 词</strong>
              <span>
                {validMistakes.length > 30
                  ? "优先复习最近答错的 30 个词"
                  : "把容易忘的词集中过一遍"}
              </span>
            </div>
            <button type="button" className="mistakes-review-btn" onClick={startMistakesReview}>
              <RotateCcw size={15} />
              <span>复习错词 ({mistakeBatch.length} 词)</span>
            </button>
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>
            {status === "mistakes" && validMistakes.length === 0
              ? "错词本还是空的，做题答错的词会自动收录在这里。"
              : status === "saved" && savedSet.size === 0
                ? "还没有收藏词条，打开任意词卡点击收藏即可。"
                : "没有匹配的词条，换个筛选条件或关键词试试。"}
          </p>
        </div>
      ) : (
        <VirtualList
          items={list}
          cards={cards}
          knownSet={knownSet}
          query={deferredQ}
          showIpa={showIpa}
        />
      )}
    </div>
  );
}

function useWindowRange(
  container: React.RefObject<HTMLDivElement | null>,
  rowHeight: number,
  rows: number,
  overscan = 8,
) {
  const [range, setRange] = useState<[number, number]>([0, 20]);
  useLayoutEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = container.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor(-top / rowHeight) - overscan);
      const last = Math.min(rows, Math.ceil((window.innerHeight - top) / rowHeight) + overscan);
      setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [container, rowHeight, rows, overscan]);
  return range;
}

function glossFor(w: WordRef, query: string) {
  const term = query.trim();
  return term && isChinese(term) ? (matchSense(w, term)?.sense ?? w.zh) : w.zh;
}

function VirtualList({
  items,
  cards,
  knownSet,
  query,
  showIpa,
}: {
  items: WordRef[];
  cards: Record<string, { s: number; st: number }>;
  knownSet: Set<string>;
  query: string;
  showIpa: boolean;
}) {
  const atlas = useAtlas();
  const box = useRef<HTMLDivElement>(null);
  const rowH = 66;
  const [a, b] = useWindowRange(box, rowH, items.length, 8);
  return (
    <div ref={box} className="vlist" style={{ height: items.length * rowH }}>
      {items.slice(a, b).map((w, i) => {
        const card = cards[w.id];
        const isKnown = knownSet.has(w.id);
        const statusLabel = isKnown
          ? "已标熟"
          : card
            ? card.st === 2 && card.s >= 21
              ? "已掌握"
              : "学习中"
            : "";
        const statusCls = isKnown || (card && card.st === 2 && card.s >= 21) ? "is-mastered" : card ? "is-learning" : "";
        const sceneName = atlas.topics[w.topic]?.[1] ?? "";
        return (
          <div
            key={w.id}
            className="row"
            style={{ transform: `translateY(${(a + i) * rowH}px)` }}
            onClick={() => openWord(w.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && openWord(w.id)}
          >
            <span className="row-word" lang="en">
              {w.word}
            </span>
            <span className="row-ipa ipa">{showIpa ? w.ipa : ""}</span>
            <span className="row-sub">
              <span className="row-zh">{glossFor(w, query)}</span>
              {statusLabel && <span className={`row-status ${statusCls}`}>{statusLabel}</span>}
            </span>
            <span className="row-scene">{sceneName}</span>
            <Speak
              url={atlas.audio(w, "uk")}
              text={w.word}
              accent="uk"
              size="sm"
            />
          </div>
        );
      })}
    </div>
  );
}
