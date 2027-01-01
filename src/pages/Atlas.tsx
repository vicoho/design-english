import {
  ArrowUpRight,
  Headphones,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAtlas } from "../atlas/context";
import type { WordRef } from "../atlas/types";
import {
  AudioPlaylist,
  type PlaylistState,
  type PlaylistTrack,
} from "../lib/audio";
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
  const accent = settings.accent;
  const showIpa = settings.showIpa;
  const [q, setQ] = useState(route.q ?? "");
  const deferredQ = useDeferredValue(q);
  const [status, setStatus] = useState<Status>("all");
  const playlistRef = useRef<AudioPlaylist | null>(null);
  const [listenOpen, setListenOpen] = useState(false);
  const [listenState, setListenState] = useState<PlaylistState | null>(null);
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

  const buildTracks = useCallback(
    (words: WordRef[]): PlaylistTrack[] =>
      words.map((w) => ({
        id: w.id,
        url: atlas.audio(w, accent),
        text: w.word,
        accent,
        title: w.word,
        artist: [w.zh, atlas.topics[w.topic]?.[1]].filter(Boolean).join(" · "),
      })),
    [atlas, accent],
  );

  useEffect(() => {
    return () => {
      playlistRef.current?.destroy();
      playlistRef.current = null;
    };
  }, []);

  useEffect(() => {
    const pl = playlistRef.current;
    if (!listenOpen || !pl) return;
    const st = pl.getState();
    const updated = st.tracks
      .map((t) => atlas.byId.get(t.id))
      .filter((w): w is WordRef => !!w);
    if (updated.length > 0) {
      pl.setTracks(buildTracks(updated), st.index);
    }
  }, [accent, atlas, buildTracks, listenOpen]);

  const toggleListenLoop = () => {
    if (listenOpen && playlistRef.current) {
      playlistRef.current.toggle();
      return;
    }
    if (list.length === 0) return;
    let pl = playlistRef.current;
    if (!pl) {
      pl = new AudioPlaylist([], { accent, repeat: "all", gapMs: 650 });
      pl.subscribe(() => setListenState(pl!.getState()));
      playlistRef.current = pl;
    }
    pl.setTracks(buildTracks(list), 0);
    setListenOpen(true);
    setListenState(pl.getState());
    pl.start(0);
  };

  const closeListenLoop = () => {
    playlistRef.current?.stop();
    setListenOpen(false);
  };

  const currentTrack =
    listenOpen && listenState ? (listenState.tracks[listenState.index] ?? null) : null;
  const currentRef = currentTrack ? (atlas.byId.get(currentTrack.id) ?? null) : null;

  return (
    <div className="page atlas">
      <header className="atlas-head">
        <div>
          <p className="eyebrow">词库 · {atlas.count.toLocaleString()} 词</p>
          <h1 className="display">设计英语词库</h1>
          <p className="lede">
            按 {atlas.topics.length} 个 UI 设计、前端代码与 AI 协作场景整理，支持中英文搜索与后台连播。
          </p>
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
          <div className="filters-meta">
            <span className="result-count">{list.length.toLocaleString()} 词</span>
            <button
              type="button"
              className={`listen-toggle ${listenOpen && listenState?.playing ? "is-on" : ""}`}
              onClick={toggleListenLoop}
              disabled={!listenOpen && list.length === 0}
              aria-pressed={listenOpen && !!listenState?.playing}
              title="按当前筛选词表后台连播单词发音"
            >
              {listenOpen && listenState?.playing ? (
                <span className="listen-dot" aria-hidden="true" />
              ) : (
                <Headphones size={16} />
              )}
              <span>随身连播</span>
            </button>
          </div>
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
                ? "还没有收藏词条，打开任意词卡点击右上角书签即可收藏。"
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

      {listenOpen && listenState && currentTrack && createPortal(
        <div className="listen-bar" role="region" aria-label="随身连播控制器">
          <div className="listen-progress" aria-hidden="true">
            <i
              style={{
                width: `${((listenState.index + 1) / Math.max(1, listenState.tracks.length)) * 100}%`,
              }}
            />
          </div>
          <div className="listen-info">
            <div className="listen-word-row">
              <span className="listen-word" lang="en">
                {currentTrack.title}
              </span>
              <span className="listen-idx">
                {listenState.index + 1} / {listenState.tracks.length}
              </span>
            </div>
            <span className="listen-zh">{currentRef?.zh ?? currentTrack.artist ?? ""}</span>
          </div>
          <div className="listen-controls">
            <button
              type="button"
              className="listen-btn"
              onClick={() => playlistRef.current?.prev()}
              aria-label="上一个词"
              title="上一个词"
            >
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              className="listen-btn listen-btn-play"
              onClick={() => playlistRef.current?.toggle()}
              aria-label={listenState.playing ? "暂停连播" : "继续连播"}
              title={listenState.playing ? "暂停" : "播放"}
            >
              {listenState.playing ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button
              type="button"
              className="listen-btn"
              onClick={() => playlistRef.current?.next()}
              aria-label="下一个词"
              title="下一个词"
            >
              <SkipForward size={16} />
            </button>
            <button
              type="button"
              className={`listen-btn ${listenState.repeat === "one" ? "is-on" : ""}`}
              onClick={() =>
                playlistRef.current?.setRepeat(listenState.repeat === "one" ? "all" : "one")
              }
              aria-pressed={listenState.repeat === "one"}
              aria-label={listenState.repeat === "one" ? "单曲循环" : "列表循环"}
              title={listenState.repeat === "one" ? "单曲循环" : "列表循环"}
            >
              {listenState.repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
            </button>
            <button
              type="button"
              className="listen-open"
              onClick={() => openWord(currentTrack.id)}
            >
              <span>查看词卡</span>
              <ArrowUpRight size={14} />
            </button>
            <button
              type="button"
              className="listen-btn"
              onClick={closeListenLoop}
              aria-label="关闭随身连播"
              title="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </div>,
        document.body,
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
  const accent = useStore((s) => s.settings.accent);
  const box = useRef<HTMLDivElement>(null);
  const rowH = 66;
  const [a, b] = useWindowRange(box, rowH, items.length, 8);
  return (
    <div ref={box} className="vlist" style={{ height: items.length * rowH }}>
      {items.slice(a, b).map((w, i) => {
        const card = cards[w.id];
        const dotState =
          knownSet.has(w.id) || (card && card.st === 2 && card.s >= 21)
            ? "is-mastered"
            : card
              ? "is-learning"
              : "";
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
            <span className="row-zh">{glossFor(w, query)}</span>
            <span className="row-scene">{sceneName}</span>
            <span className={`row-dot ${dotState}`} />
            <Speak
              url={atlas.audio(w, accent)}
              text={w.word}
              accent={accent}
              size="sm"
            />
          </div>
        );
      })}
    </div>
  );
}
