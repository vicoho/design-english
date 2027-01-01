import {
  Bookmark,
  BookmarkCheck,
  Check,
  Lightbulb,
} from "lucide-react";
import { useEffect } from "react";
import type { Entry, WordRef } from "../atlas/types";
import { useAtlas } from "../atlas/context";
import { hasEnglishVoice, play } from "../lib/audio";
import { splitHighlight, splitPair } from "../lib/text";
import { formatInterval, isMastered } from "../store/srs";
import { isKnown, toggleBookmark, toggleKnown, useStore } from "../store/store";
import { Speak } from "./Speak";
import { toast } from "./Toast";
import { openWord } from "../lib/router";
import { InteractiveSentence } from "./WordLookup";

const DEFAULT_TITLE = "设计英语 · Design English";

export function Highlight({ text, word }: { text: string; word: string }) {
  const parts = splitHighlight(text, word);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts[0]}
      <mark>{parts[1]}</mark>
      {parts[2]}
    </>
  );
}

export function Pronounce({
  entry,
  refw,
}: {
  entry: Entry;
  refw: WordRef | Entry;
}) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const showIpa = useStore((s) => s.settings.showIpa);
  const both = entry.uk && entry.us && entry.uk !== entry.us;
  const items: ["uk" | "us", string, string][] = both
    ? [
        ["uk", "英", entry.uk],
        ["us", "美", entry.us],
      ]
    : [[accent, accent === "uk" ? "英" : "美", entry.uk || entry.us]];
  const ordered = accent === "us" ? [...items].reverse() : items;

  const handlePlay = (url: string | null) => {
    if (!url && !hasEnglishVoice()) {
      toast("当前浏览器暂无离线英文语音，可直接对照释义与例句学习", "info");
    }
  };

  return (
    <div className="pron">
      {ordered.map(([acc, label, ipa]) => {
        const audioUrl = atlas.audio(refw, acc);
        return (
          <Speak
            key={acc}
            url={audioUrl}
            text={entry.w}
            accent={acc}
            size="sm"
            onPlay={() => handlePlay(audioUrl)}
            label={
              <>
                <em>{label}</em>
                {showIpa && ipa && <span className="ipa">{ipa}</span>}
              </>
            }
          />
        );
      })}
    </div>
  );
}

export function EntryView({
  entry,
  mode = "detail",
}: {
  entry: Entry;
  mode?: "detail" | "intro" | "reveal";
}) {
  const atlas = useAtlas();
  const ref = atlas.byId.get(entry.id);
  const card = useStore((s) => s.progress.cards[entry.id]);
  const saved = useStore((s) => s.progress.bookmarks.includes(entry.id));
  const known = useStore((s) => isKnown(s.progress, entry.id));
  const accent = useStore((s) => s.settings.accent);
  const firstZh = entry.senses[0]?.zh ?? "";

  useEffect(() => {
    if (mode !== "detail" || typeof document === "undefined") return;
    document.title = firstZh
      ? `${entry.w} (${firstZh}) · 设计英语`
      : `${entry.w} · 设计英语`;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [mode, entry.w, firstZh]);

  const topicIdx = atlas.topics.findIndex((t) => t[0] === entry.topic);
  const topic = atlas.topics[topicIdx];
  const exUrl = atlas.audio(entry, "ex");
  const lookupRelation = (raw: string) => {
    const clean = raw.trim().toLowerCase();
    const hit =
      atlas.byWord.get(clean) ??
      atlas.byWord.get(
        raw
          .replace(/\s*\(.*\)\s*$/, "")
          .trim()
          .toLowerCase(),
      );
    return { label: raw, id: hit && hit.id !== entry.id ? hit.id : undefined };
  };
  const famLinks = entry.fam.map(lookupRelation);
  const synLinks = entry.syn.map(lookupRelation);
  const antLinks = entry.ant.map(lookupRelation);
  const status = known
    ? "已标熟"
    : card
      ? isMastered(card)
        ? "已掌握"
        : "学习中"
      : null;

  const handleToggleKnown = () => {
    const next = !known;
    toggleKnown(entry.id);
    toast(
      next
        ? `已标熟「${entry.w}」，后续学习将跳过`
        : `已取消「${entry.w}」标熟`,
      next ? "ok" : "info",
    );
  };

  const playWord = () => {
    const audioUrl = atlas.audio(ref ?? entry, accent);
    if (!audioUrl && !hasEnglishVoice()) {
      toast("当前浏览器暂无离线英文语音，可直接对照释义与例句学习", "info");
    }
    void play(audioUrl, entry.w, accent);
  };

  const playExample = (url: string | null, text: string) => {
    if (!url && !hasEnglishVoice()) {
      toast("当前浏览器暂无离线英文语音，可直接对照释义与例句学习", "info");
    }
    void play(url, text, accent);
  };

  return (
    <article className={`entry entry-${mode}`}>
      <div className="entry-body">
        <header className="entry-head">
          <div className="entry-tags">
            {entry.core && <span className="chip chip-level lv-B2">核心词</span>}
            {topic && <span className="chip">{topic[1]}</span>}
            {status && (
              <span
                className={`chip chip-status ${
                  status === "已标熟"
                    ? "is-known"
                    : status === "已掌握"
                      ? "is-done"
                      : ""
                }`}
              >
                {status}
              </span>
            )}
          </div>
          {(mode === "detail" || mode === "intro") && (
            <div className="entry-actions">
              {mode === "detail" && (
                <button
                  type="button"
                  className={`entry-action-btn known-btn ${known ? "is-on" : ""}`}
                  onClick={handleToggleKnown}
                  aria-pressed={known}
                  title={known ? "点击取消标熟" : "标记为早就认识（跳过学习）"}
                >
                  <Check size={14} strokeWidth={2.2} />
                  <span>{known ? "已熟" : "标熟"}</span>
                </button>
              )}
              <button
                type="button"
                className={`entry-action-btn ${saved ? "is-saved" : ""}`}
                onClick={() => toggleBookmark(entry.id)}
                aria-pressed={saved}
                title={saved ? "取消收藏" : "加入收藏"}
              >
                {saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                <span>{saved ? "已收藏" : "收藏"}</span>
              </button>
            </div>
          )}
        </header>

        <div
          className="entry-core is-hotspot"
          role="button"
          tabIndex={0}
          aria-label={`朗读 ${entry.w}`}
          onClick={playWord}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              playWord();
            }
          }}
        >
          <h2 className="headword" lang="en">
            {entry.w}
          </h2>
          <ol className="senses">
            {entry.senses.map((s, i) => (
              <li key={i}>
                {s.pos && <span className="pos">{s.pos}</span>}
                <span className="zh">{s.zh}</span>
                {s.en && (
                  <span className="en" lang="en">
                    {s.en}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <Pronounce entry={entry} refw={ref ?? entry} />
        </div>

        {(entry.ex.length > 0 || entry.tip) && (
          <div className="entry-ex-box">
            {entry.ex.length > 0 && (
              <section className="entry-ex-block">
                <h3 className="eyebrow">工作例句</h3>
                <ul className="examples">
                  {entry.ex.map((x, i) => {
                    const url = i === 0 ? exUrl : null;
                    const isIntro = mode === "intro";
                    return (
                      <li
                        key={i}
                        className={`ex-row ${isIntro ? "is-hotspot" : ""}`}
                        role={isIntro ? "button" : undefined}
                        tabIndex={isIntro ? 0 : undefined}
                        aria-label={isIntro ? `朗读例句：${x.en}` : undefined}
                        onClick={isIntro ? () => playExample(url, x.en) : undefined}
                        onKeyDown={
                          isIntro
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  playExample(url, x.en);
                                }
                              }
                            : undefined
                        }
                      >
                        <div className="ex-copy">
                          <p className="ex-en" lang="en">
                            {mode === "detail" ? (
                              <InteractiveSentence
                                text={x.en}
                                word={entry.w}
                                entryId={entry.id}
                              />
                            ) : (
                              <Highlight text={x.en} word={entry.w} />
                            )}
                          </p>
                          <p className="ex-zh">{x.zh}</p>
                        </div>
                        <Speak
                          url={url}
                          text={x.en}
                          accent={accent}
                          size="sm"
                          className="ex-speak"
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {entry.tip && (
              <aside className="tip">
                <Lightbulb size={16} strokeWidth={1.8} />
                <p>{entry.tip}</p>
              </aside>
            )}
          </div>
        )}

        {entry.col.length > 0 && (
          <section className="block">
            <h3 className="eyebrow">常用搭配</h3>
            <ul className="collocations">
              {entry.col.map((c) => {
                const { en, zh } = splitPair(c);
                return (
                  <li key={c}>
                    <span lang="en">{en}</span>
                    {zh && <small>{zh}</small>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {(famLinks.length > 0 || synLinks.length > 0 || antLinks.length > 0) && (
          <section className="block relations">
            {famLinks.length > 0 && (
              <div>
                <h3 className="eyebrow">词族</h3>
                <p>
                  {famLinks.map((f) =>
                    f.id && mode === "detail" ? (
                      <button
                        type="button"
                        key={f.label}
                        className="link"
                        onClick={() => openWord(f.id!)}
                      >
                        {f.label}
                      </button>
                    ) : (
                      <span key={f.label}>{f.label}</span>
                    ),
                  )}
                </p>
              </div>
            )}
            {synLinks.length > 0 && (
              <div>
                <h3 className="eyebrow">近义</h3>
                <p>
                  {synLinks.map((s) =>
                    s.id && mode === "detail" ? (
                      <button
                        type="button"
                        key={s.label}
                        className="link"
                        onClick={() => openWord(s.id!)}
                      >
                        {s.label}
                      </button>
                    ) : (
                      <span key={s.label}>{s.label}</span>
                    ),
                  )}
                </p>
              </div>
            )}
            {antLinks.length > 0 && (
              <div>
                <h3 className="eyebrow">反义</h3>
                <p>
                  {antLinks.map((a) =>
                    a.id && mode === "detail" ? (
                      <button
                        type="button"
                        key={a.label}
                        className="link"
                        onClick={() => openWord(a.id!)}
                      >
                        {a.label}
                      </button>
                    ) : (
                      <span key={a.label}>{a.label}</span>
                    ),
                  )}
                </p>
              </div>
            )}
          </section>
        )}

        {entry.note && <p className="usage-note">用法提醒：{entry.note}</p>}

        {mode === "detail" && card && (
          <p className="memory-note">
            {card.due <= Date.now()
              ? "现在可以复习"
              : `下次复习 ${formatInterval(card.due - Date.now())}后`}{" "}
            · 记忆稳定度 {card.s < 1 ? "<1" : Math.round(card.s)} 天 · 已复习{" "}
            {card.reps} 次
          </p>
        )}
      </div>
    </article>
  );
}
