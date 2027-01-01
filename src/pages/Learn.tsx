import { ArrowRight, Check, Delete, Lightbulb, RotateCcw, Volume2, X } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { prefetch, useAtlas, useEntry } from "../atlas/context";
import type { Entry, WordRef } from "../atlas/types";
import { play, stopAudio } from "../lib/audio";
import { burst } from "../lib/burst";
import { diffSpelling } from "../lib/diff";
import { cue } from "../lib/sound";
import { go } from "../lib/router";
import { accepts, spellingsOf } from "../lib/spelling";
import { gap, normalize } from "../lib/text";
import { clampSpellInput } from "../lib/typing";
import {
  answer,
  advance,
  applySpellSetting,
  buildSession,
  gradeFor,
  sanitizeSession,
  sessionStats,
  skipWordInSession,
} from "../store/session";
import { Rating } from "../store/srs";
import { store, useStore, type ActiveSession, type QuizKind, type Step } from "../store/store";
import { EntryView, Highlight } from "../ui/EntryView";
import { Ring } from "../ui/Ring";
import { Speak } from "../ui/Speak";
import { toast } from "../ui/Toast";

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="learn-error panel" role="alert">
      <p className="eyebrow">加载失败</p>
      <h2>词条暂时没加载出来</h2>
      <p className="muted">请检查网络连接后重试，当前学习进度已安全保存。</p>
      <div className="learn-error-actions">
        <button className="btn btn-primary" onClick={onRetry}>
          <RotateCcw size={17} /> 重试
        </button>
        <button className="btn btn-ghost" onClick={() => go({ page: "today" })}>
          返回今日
        </button>
      </div>
    </div>
  );
}

export function Learn() {
  const atlas = useAtlas();
  const session = useStore((s) => s.progress.session);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const { progress, settings } = store.get();
    if (progress.session) {
      const clean = sanitizeSession(atlas, progress.session);
      if (!clean) {
        const s = buildSession(atlas, { ...progress, session: null }, settings);
        if (!s.steps.length) {
          store.progress((p) => ({ ...p, session: null }));
          go({ page: "today" }, null, true);
          return;
        }
        store.progress((p) => ({ ...p, session: s }));
        return;
      }
      const nextProgress = applySpellSetting(atlas, { ...progress, session: clean }, settings);
      if (nextProgress.session !== progress.session) {
        store.progress((p) => ({ ...p, session: nextProgress.session }));
      }
      return;
    }
    const s = buildSession(atlas, progress, settings);
    if (!s.steps.length) {
      go({ page: "today" }, null, true);
      return;
    }
    store.progress((p) => ({ ...p, session: s }));
  }, [atlas]);

  const ids = useMemo(() => {
    if (!session) return [];
    const fromCurrent = session.steps.slice(Math.max(0, session.index)).map((s) => s.id);
    const all = session.steps.map((s) => s.id);
    return [...new Set([...fromCurrent, ...all])].filter((id) => atlas.byId.has(id));
  }, [atlas, session?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ids.length) return;
    let live = true;
    setReady(false);
    setLoadError(false);
    prefetch(atlas, ids.slice(0, 6))
      .then((loaded) => {
        if (!live) return;
        if (!loaded[0]) {
          setLoadError(true);
          return;
        }
        setReady(true);
        void prefetch(atlas, ids.slice(6));
      })
      .catch(() => {
        if (live) setLoadError(true);
      });
    return () => {
      live = false;
    };
  }, [atlas, ids, attempt]);

  useEffect(() => () => stopAudio(), []);

  if (session && (session.finished || session.index >= session.steps.length)) return <Summary session={session} />;
  if (loadError) {
    return (
      <div className="learn learn-loading">
        <LoadError
          onRetry={() => {
            setLoadError(false);
            setAttempt((a) => a + 1);
          }}
        />
      </div>
    );
  }
  if (!session || !ready || !atlas.byId.has(session.steps[session.index].id)) {
    return (
      <div className="learn learn-loading">
        <span className="spinner" />
      </div>
    );
  }
  return <Runner session={session} />;
}

function Runner({ session }: { session: ActiveSession }) {
  const [stepRetry, setStepRetry] = useState(0);
  const step = session.steps[session.index];
  const total = session.steps.length;
  const exit = () => {
    stopAudio();
    go({ page: "today" });
  };
  const retryStep = () => setStepRetry((k) => k + 1);
  return (
    <div className="learn">
      <header className="learn-top">
        <button className="icon-btn" onClick={exit} aria-label="暂停并返回">
          <X size={22} />
        </button>
        <div className="learn-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={session.index}>
          <span style={{ width: `${(session.index / total) * 100}%` }} />
        </div>
        <span className="learn-count">
          {session.index + 1}
          <small>/{total}</small>
        </span>
      </header>
      <motion.main
        className="learn-stage"
        key={`${session.id}-${session.index}-${stepRetry}`}
        initial={{ opacity: 0, x: 24 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ type: "spring", stiffness: 400, damping: 32 }}
      >
        {step.kind === "intro" ? (
          <Intro step={step} onRetry={retryStep} />
        ) : (
          <Quiz step={step as Step & { kind: QuizKind }} session={session} onRetry={retryStep} />
        )}
      </motion.main>
    </div>
  );
}

function useStepTimer() {
  const t = useRef(performance.now());
  return () => (performance.now() - t.current) / 1000;
}

function Intro({ step, onRetry }: { step: Step; onRetry: () => void }) {
  const atlas = useAtlas();
  const { entry, error } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const elapsed = useStepTimer();
  useEffect(() => {
    if (entry && settings.autoplay) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
  }, [entry, atlas, settings.autoplay, settings.accent]);
  const next = useCallback(() => {
    stopAudio();
    if (store.get().settings.sfx) void cue("flip");
    advance(elapsed());
  }, [elapsed]);
  const skipKnown = useCallback(() => {
    stopAudio();
    const undo = skipWordInSession(step.id);
    if (entry) {
      toast(`已标熟「${entry.w}」，跳过本词`, "ok", { label: "撤销", onClick: undo });
    }
  }, [step.id, entry]);
  useKeys(entry ? { Enter: next, " ": next } : {});
  if (error) return <LoadError onRetry={onRetry} />;
  if (!entry) return <span className="spinner" />;
  return (
    <div className="intro">
      <EntryView entry={entry} mode="intro" />
      <footer className="learn-actions">
        <motion.button
          whileTap={{ scale: 0.97 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
          className="btn btn-primary btn-xl"
          onClick={next}
        >
          记住了，继续 <ArrowRight size={20} />
        </motion.button>
        <button type="button" className="intro-skip-btn" onClick={skipKnown}>
          已认识，跳过
        </button>
      </footer>
    </div>
  );
}

function Quiz({ step, session, onRetry }: { step: Step & { kind: QuizKind }; session: ActiveSession; onRetry: () => void }) {
  const atlas = useAtlas();
  const ref = atlas.byId.get(step.id)!;
  const { entry, error } = useEntry(step.id);
  const settings = useStore((s) => s.settings);
  const pending = session.pending;
  const elapsed = useStepTimer();
  const [hints, setHints] = useState(0);
  const spellInputRef = useRef<HTMLInputElement>(null);
  const focusSpellInput = useCallback(() => {
    if (!pending) spellInputRef.current?.focus({ preventScroll: true });
  }, [pending]);
  const options = useMemo(() => (step.options ?? []).map((id) => atlas.byId.get(id)!).filter(Boolean), [atlas, step.options]);

  const submit = useCallback(
    (value: string, correct: boolean) => {
      if (pending) return;
      const ms = elapsed() * 1000;
      if (correct) {
        const el = document.querySelector<HTMLElement>(step.kind === "spell" ? ".slots" : `[data-option="${value}"]`);
        const r = el?.getBoundingClientRect();
        if (r) burst(r.left + r.width / 2, r.top + r.height / 2);
      }
      if (settings.sfx) void cue(correct ? "correct" : "wrong");
      answer(atlas, step, correct, gradeFor(step.kind, correct, ms, hints > 0), value);
      if (entry) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
    },
    [pending, elapsed, settings, atlas, step, hints, entry],
  );

  const next = useCallback(() => {
    stopAudio();
    advance(elapsed());
  }, [elapsed]);

  useEffect(() => {
    if (!entry || pending) return;
    if (step.kind === "listen" || (step.kind === "spell" && settings.autoplay)) {
      void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
    }
  }, [step.kind, entry, atlas, settings.accent, settings.autoplay, pending]);

  const playWord = useCallback(() => {
    if (entry) void play(atlas.audio(entry, settings.accent), entry.w, settings.accent);
  }, [atlas, entry, settings.accent]);

  const keys: Record<string, () => void> = {};
  if (entry) {
    if (pending) {
      keys.Enter = next;
      keys[" "] = next;
    } else if (step.kind !== "spell") {
      options.forEach((o, i) => (keys[String(i + 1)] = () => submit(o.id, o.id === ref.id)));
    }
  }
  useKeys(keys);

  if (error) return <LoadError onRetry={onRetry} />;
  if (!entry) return <span className="spinner" />;

  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;
  const ipaText = entry.uk || entry.us;

  return (
    <div className={`quiz quiz-${step.kind} ${pending ? (pending.correct ? "is-right" : "is-wrong") : ""}`}>
      <section className="prompt">
        {step.kind === "meaning" && (
          <div
            className="prompt-word is-hotspot"
            role="button"
            tabIndex={0}
            aria-label={`播放 ${entry.w} 发音`}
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
            <span className="speak speak-md" aria-hidden="true">
              <Volume2 size={16} strokeWidth={1.9} />
              {settings.showIpa && ipaText ? <span className="ipa">{ipaText}</span> : <span>听发音</span>}
            </span>
          </div>
        )}
        {step.kind === "cloze" && (
          <div className="prompt-cloze">
            <p className="cloze" lang="en">
              {sentence ? (
                <>
                  {sentence.before}
                  <span className="blank">{pending ? sentence.hidden : "　　　"}</span>
                  {sentence.after}
                </>
              ) : (
                entry.senses[0].zh
              )}
            </p>
            {entry.ex[0]?.zh && <p className="cloze-zh">{entry.ex[0].zh}</p>}
          </div>
        )}
        {step.kind === "listen" && (
          <div className="prompt-listen">
            <motion.button
              whileTap={{ scale: 0.93 }}
              transition={{ type: "spring", stiffness: 500, damping: 28 }}
              className="listen-orb"
              onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent)}
              aria-label="再听一遍"
            >
              <Volume2 size={40} strokeWidth={1.6} />
              <span />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 500, damping: 28 }}
              className="listen-slow-btn"
              onClick={() => play(atlas.audio(entry, settings.accent), entry.w, settings.accent, 0.7)}
            >
              慢速再听
            </motion.button>
          </div>
        )}
        {step.kind === "spell" && <SpellPrompt entry={entry} hints={hints} onSpeak={focusSpellInput} />}
      </section>

      {step.kind === "spell" ? (
        <SpellInput
          entry={entry}
          pending={pending}
          hints={hints}
          inputRef={spellInputRef}
          onHint={() => setHints((h) => Math.min(entry.w.length - 1, h + 1))}
          onSubmit={(v) => submit(v, accepts(v, entry.w))}
        />
      ) : (
        <ul className={`options ${step.kind === "meaning" ? "options-zh" : "options-en"}`}>
          {options.map((o, i) => {
            const isAnswer = o.id === ref.id;
            const chosen = pending?.value === o.id;
            const cls = pending ? (isAnswer ? "is-answer" : chosen ? "is-chosen" : "is-dim") : "";
            return (
              <li key={o.id}>
                <motion.button
                  whileTap={!pending ? { scale: 0.97 } : undefined}
                  transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  className={`option ${cls}`}
                  data-option={o.id}
                  onClick={() => submit(o.id, isAnswer)}
                  disabled={!!pending}
                >
                  <kbd>{i + 1}</kbd>
                  <span lang={step.kind === "meaning" ? "zh" : "en"}>{step.kind === "meaning" ? o.zh : o.word}</span>
                  {pending && isAnswer && <Check size={20} className="option-mark" />}
                  {pending && chosen && !isAnswer && <X size={20} className="option-mark" />}
                </motion.button>
              </li>
            );
          })}
        </ul>
      )}

      {pending && <Feedback entry={entry} refw={ref} correct={pending.correct} onNext={next} />}
    </div>
  );
}

function SpellPrompt({ entry, hints, onSpeak }: { entry: Entry; hints: number; onSpeak?: () => void }) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  const sentence = entry.ex[0] ? gap(entry.ex[0].en, entry.w) : null;
  void hints;
  return (
    <div className="prompt-spell">
      <p className="spell-zh">
        {entry.senses[0].pos && <span className="pos">{entry.senses[0].pos}</span>}
        {entry.senses[0].zh}
      </p>
      {sentence && (
        <p className="cloze cloze-sm" lang="en">
          {sentence.before}
          <span className="blank">　　　</span>
          {sentence.after}
        </p>
      )}
      <Speak url={atlas.audio(entry, accent)} text={entry.w} accent={accent} size="sm" label="听发音" onPlay={onSpeak} />
    </div>
  );
}

function SpellDiffView({ typed, expected }: { typed: string; expected: string }) {
  const diff = useMemo(() => diffSpelling(typed, expected), [typed, expected]);
  return (
    <div className="spell-diff" aria-label="拼写对比">
      <div className="spell-diff-row">
        <span className="spell-diff-label">你的拼写</span>
        <span className="spell-diff-word" lang="en">
          {diff.typed.length ? (
            diff.typed.map((tok, i) => (
              <span key={i} className={`diff-ch diff-${tok.kind}`}>
                {tok.ch}
              </span>
            ))
          ) : (
            <span className="muted">（未输入）</span>
          )}
        </span>
      </div>
      <div className="spell-diff-row">
        <span className="spell-diff-label">正确拼写</span>
        <span className="spell-diff-word" lang="en">
          {diff.expected.map((tok, i) => (
            <span key={i} className={`diff-ch diff-${tok.kind}`}>
              {tok.ch}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

const SOFT_KBD_QUERY = "(pointer: coarse), (max-width: 640px)";
const KBD_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
] as const;

function useSoftKeyboard() {
  const [soft, setSoft] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(SOFT_KBD_QUERY).matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia(SOFT_KBD_QUERY);
    const onChange = () => setSoft(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return soft;
}

function SpellInput({
  entry,
  pending,
  hints,
  inputRef,
  onHint,
  onSubmit,
}: {
  entry: Entry;
  pending?: { correct: boolean; value: string };
  hints: number;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onHint: () => void;
  onSubmit: (v: string) => void;
}) {
  const [value, setValue] = useState("");
  const fallbackRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? fallbackRef;
  const softKeyboard = useSoftKeyboard();
  const target = entry.w;
  const maxTarget = useMemo(
    () =>
      spellingsOf(normalize(target)).reduce(
        (longest, alt) => (Array.from(alt).length > Array.from(longest).length ? alt : longest),
        target,
      ),
    [target],
  );
  const prefix = target.slice(0, hints);
  const autoTimerRef = useRef<number | null>(null);
  const clearAutoSubmit = useCallback(() => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);
  const targetLen = useMemo(() => Array.from(target).length, [target]);
  const scheduleAutoSubmit = useCallback(
    (nextVal: string) => {
      clearAutoSubmit();
      if (pending) return;
      if (Array.from(nextVal).length === targetLen && nextVal.trim()) {
        autoTimerRef.current = window.setTimeout(() => {
          autoTimerRef.current = null;
          onSubmit(nextVal);
        }, 180);
      }
    },
    [clearAutoSubmit, pending, targetLen, onSubmit],
  );
  useEffect(() => () => clearAutoSubmit(), [clearAutoSubmit]);
  useEffect(() => {
    if (pending) clearAutoSubmit();
  }, [pending, clearAutoSubmit]);
  useEffect(() => {
    if (hints && !normalize(value).startsWith(normalize(prefix))) setValue(prefix);
    if (!softKeyboard) input.current?.focus();
  }, [hints, softKeyboard]); // eslint-disable-line react-hooks/exhaustive-deps

  const appendChar = useCallback(
    (ch: string) => {
      if (pending) return;
      setValue((v) => {
        const nextVal = clampSpellInput(v + ch, maxTarget);
        if (nextVal !== v) scheduleAutoSubmit(nextVal);
        return nextVal;
      });
    },
    [pending, maxTarget, scheduleAutoSubmit],
  );
  const backspace = useCallback(() => {
    if (pending) return;
    clearAutoSubmit();
    setValue((v) => Array.from(v).slice(0, -1).join(""));
  }, [pending, clearAutoSubmit]);

  useEffect(() => {
    if (!softKeyboard || pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Backspace") {
        e.preventDefault();
        backspace();
      } else if (e.key === "Enter") {
        if (value.trim()) {
          e.preventDefault();
          clearAutoSubmit();
          onSubmit(value);
        }
      } else if (e.key.length === 1 && /[a-zA-Z -]/.test(e.key)) {
        e.preventDefault();
        appendChar(e.key.toLowerCase());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [softKeyboard, pending, backspace, clearAutoSubmit, appendChar, value, onSubmit]);

  const shown = pending ? pending.value : value;
  const shownChars = Array.from(shown);
  const targetChars = Array.from(target);
  const slotCount = pending?.correct ? Math.max(1, shownChars.length) : Math.max(targetChars.length, shownChars.length);
  const slotLenClass = slotCount <= 7 ? "short" : slotCount <= 10 ? "medium" : "long";
  const hasHyphen = target.includes("-");

  return (
    <form
      className={`spell ${softKeyboard ? "is-soft-kbd" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        clearAutoSubmit();
        if (!pending && value.trim()) onSubmit(value);
      }}
    >
      {pending && !pending.correct ? (
        <SpellDiffView typed={pending.value} expected={target} />
      ) : (
        <div
          className="slots"
          data-len={slotLenClass}
          aria-hidden="true"
          onClick={() => {
            if (!softKeyboard) input.current?.focus();
          }}
        >
          {Array.from({ length: slotCount }, (_, i) => {
            const ch = pending?.correct ? shownChars[i] : targetChars[i] ?? shownChars[i] ?? "";
            const typed = shownChars[i];
            return (
              <span
                key={i}
                className={`slot ${ch === " " ? "slot-space" : ""} ${typed !== undefined ? (pending ? "is-ok" : "is-filled") : ""} ${!pending && i === shownChars.length ? "is-caret" : ""}`}
              >
                {typed !== undefined ? (
                  <motion.span
                    key={`${i}-${typed}`}
                    className="slot-ch"
                    initial={{ scale: 0.65, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 580, damping: 24 }}
                  >
                    {typed}
                  </motion.span>
                ) : (
                  ""
                )}
              </span>
            );
          })}
        </div>
      )}
      {!softKeyboard && (
        <input
          ref={input}
          className="spell-input"
          value={shown}
          onChange={(e) => {
            if (pending) return;
            const nextVal = clampSpellInput(e.target.value, maxTarget);
            setValue(nextVal);
            scheduleAutoSubmit(nextVal);
          }}
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-label={`拼写，${target.length} 个字符`}
          readOnly={!!pending}
        />
      )}
      {!pending &&
        (softKeyboard ? (
          <div className="spell-kbd" role="group" aria-label="英文软键盘">
            <div className="spell-kbd-row">
              {KBD_ROWS[0].map((ch) => (
                <motion.button
                  key={ch}
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  transition={{ type: "spring", stiffness: 600, damping: 28 }}
                  className="spell-kbd-key"
                  onClick={() => appendChar(ch)}
                >
                  {ch}
                </motion.button>
              ))}
            </div>
            <div className="spell-kbd-row is-row2">
              {KBD_ROWS[1].map((ch) => (
                <motion.button
                  key={ch}
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  transition={{ type: "spring", stiffness: 600, damping: 28 }}
                  className="spell-kbd-key"
                  onClick={() => appendChar(ch)}
                >
                  {ch}
                </motion.button>
              ))}
            </div>
            <div className="spell-kbd-row">
              {KBD_ROWS[2].map((ch) => (
                <motion.button
                  key={ch}
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  transition={{ type: "spring", stiffness: 600, damping: 28 }}
                  className="spell-kbd-key"
                  onClick={() => appendChar(ch)}
                >
                  {ch}
                </motion.button>
              ))}
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={{ type: "spring", stiffness: 600, damping: 28 }}
                className="spell-kbd-key is-back"
                aria-label="删除"
                onClick={backspace}
              >
                <Delete size={20} strokeWidth={1.9} />
              </motion.button>
            </div>
            <div className="spell-kbd-row is-actions">
              <motion.button
                type="button"
                whileTap={hints < target.length - 1 ? { scale: 0.95 } : undefined}
                transition={{ type: "spring", stiffness: 550, damping: 28 }}
                className="spell-kbd-key spell-kbd-act"
                onClick={onHint}
                disabled={hints >= target.length - 1}
              >
                <Lightbulb size={16} /> 提示
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={{ type: "spring", stiffness: 550, damping: 28 }}
                className="spell-kbd-key spell-kbd-space"
                onClick={() => appendChar(hasHyphen ? "-" : " ")}
                aria-label={hasHyphen ? "连字符" : "空格"}
              >
                {hasHyphen ? "-" : "空格"}
              </motion.button>
              <motion.button
                type="submit"
                whileTap={value.trim() ? { scale: 0.95 } : undefined}
                transition={{ type: "spring", stiffness: 550, damping: 28 }}
                className="spell-kbd-key spell-kbd-submit"
                disabled={!value.trim()}
              >
                确认
              </motion.button>
            </div>
          </div>
        ) : (
          <div className="spell-actions">
            <button type="button" className="btn btn-ghost" onClick={onHint} disabled={hints >= target.length - 1}>
              <Lightbulb size={17} /> 提示字母
            </button>
            <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
              确认 <kbd>Enter</kbd>
            </button>
          </div>
        ))}
    </form>
  );
}

function Feedback({ entry, refw, correct, onNext }: { entry: Entry; refw: WordRef; correct: boolean; onNext: () => void }) {
  const atlas = useAtlas();
  const showIpa = useStore((s) => s.settings.showIpa);
  const accent = useStore((s) => s.settings.accent);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus({ preventScroll: true }), []);
  const ipaText = entry.uk || entry.us;
  const playWord = () => void play(atlas.audio(entry, accent), entry.w, accent);
  void refw;
  const panel = (
    <motion.div
      className={`feedback ${correct ? "is-right" : "is-wrong"}`}
      role="status"
      initial={{ y: 56, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
    >
      <div className="feedback-inner">
        <div
          className="feedback-text is-hotspot"
          role="button"
          tabIndex={0}
          aria-label={`播放 ${entry.w} 发音`}
          onClick={playWord}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              playWord();
            }
          }}
        >
          <div className="feedback-copy">
            <p className="feedback-verdict">{correct ? "答对了" : "记下它，稍后再练"}</p>
            <p className="feedback-word">
              <b lang="en">{entry.w}</b>
            </p>
            <p className="feedback-zh">
              {showIpa && ipaText && (
                <>
                  <span className="ipa">{ipaText}</span>
                  <span className="feedback-sep" aria-hidden="true">
                    ·
                  </span>
                </>
              )}
              <span>
                {entry.senses
                  .slice(0, 2)
                  .map((s) => (s.pos ? `${s.pos} ${s.zh}` : s.zh))
                  .join("　")}
              </span>
            </p>
            {entry.ex[0] && (
              <p className="feedback-ex" lang="en">
                <Highlight text={entry.ex[0].en} word={entry.w} />
              </p>
            )}
          </div>
          <span className="feedback-speak-badge" aria-hidden="true">
            <Volume2 size={18} strokeWidth={1.9} />
          </span>
        </div>
        <motion.button
          ref={btn}
          whileTap={{ scale: 0.97 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
          className={`btn btn-xl ${correct ? "btn-sage" : "btn-terra"}`}
          onClick={onNext}
        >
          继续 <ArrowRight size={20} />
        </motion.button>
      </div>
    </motion.div>
  );
  return typeof document !== "undefined" ? createPortal(panel, document.body) : null;
}

function useCountUp(target: number, durationMs = 550) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - t) ** 3;
      setVal(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return val;
}

function Summary({ session }: { session: ActiveSession }) {
  const atlas = useAtlas();
  const accent = useStore((s) => s.settings.accent);
  useEffect(() => {
    if (store.get().settings.sfx) void cue("complete");
  }, []);
  const stats = sessionStats(session);
  const shownAcc = useCountUp(stats.accuracy);
  const words = [...new Set(session.steps.map((s) => s.id))].map((id) => atlas.byId.get(id)!).filter(Boolean);
  const wrong = words.filter((w) => session.graded[w.id] === Rating.Again);
  const activeSec =
    session.elapsedSec !== undefined
      ? session.elapsedSec
      : Math.max(0, Math.round(((session.finished ?? Date.now()) - session.started) / 1000));
  const durationLabel = activeSec < 60 ? "<1" : String(Math.round(activeSec / 60));
  const done = () => {
    store.progress((p) => ({ ...p, session: null }));
    go({ page: "today" });
  };
  const again = () => {
    const { progress, settings } = store.get();
    store.progress((p) => ({ ...p, session: buildSession(atlas, progress, settings, { ids: wrong.map((w) => w.id) }) }));
  };
  return (
    <div className="learn summary">
      <div className="summary-card">
        <div className="summary-head">
          <p className="eyebrow">{session.topicName ? `专项完成 · ${session.topicName}` : "本轮完成"}</p>
          <h1 className="display">
            {stats.accuracy >= 90 ? "掌握很扎实" : stats.accuracy >= 60 ? "稳步推进中" : "错词已安排重练"}
          </h1>
        </div>
        <motion.div
          className="summary-stats"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          <Ring value={stats.accuracy / 100} size={96} stroke={8} tone={stats.accuracy >= 60 ? "sage" : "terra"}>
            <b>{shownAcc}%</b>
            <small>首次正确</small>
          </Ring>
          <dl>
            <div>
              <dt>新词</dt>
              <dd>{session.newIds.length}</dd>
            </div>
            <div>
              <dt>复习</dt>
              <dd>{session.reviewIds.length}</dd>
            </div>
            <div>
              <dt>用时</dt>
              <dd>
                {durationLabel}
                <small>分钟</small>
              </dd>
            </div>
          </dl>
        </motion.div>
        <ul className="summary-words">
          {words.map((w, i) => {
            const isWrong = session.graded[w.id] === Rating.Again;
            return (
              <motion.li
                key={w.id}
                className={isWrong ? "is-wrong" : ""}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.08 + Math.min(i, 10) * 0.035, type: "spring", stiffness: 420, damping: 32 }}
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  className="summary-word-btn"
                  aria-label={`播放 ${w.word} 发音`}
                  onClick={() => void play(atlas.audio(w, accent), w.word, accent)}
                >
                  <div className="summary-word-main">
                    <span lang="en">{w.word}</span>
                    <Volume2 size={15} className="summary-word-ico" aria-hidden="true" />
                    <small>{w.zh}</small>
                  </div>
                  <em className={`summary-word-tag ${isWrong ? "is-wrong" : ""}`}>
                    {isWrong ? "需重练" : "已记住"}
                  </em>
                </motion.button>
              </motion.li>
            );
          })}
        </ul>
        <div className="summary-footer">
          <p className="summary-note">FSRS 已排好下次复习，错词会更早出现。</p>
          <div className="summary-actions">
            {wrong.length > 0 && (
              <motion.button
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="btn btn-ghost"
                onClick={again}
              >
                <RotateCcw size={18} /> 再练 {wrong.length} 个错词
              </motion.button>
            )}
            <motion.button
              whileTap={{ scale: 0.97 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
              className="btn btn-primary btn-xl"
              onClick={done}
            >
              完成 <ArrowRight size={20} />
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Page-level shortcuts that ignore typing in inputs (except Enter, which forms handle). */
export function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if (typing && !(e.key === "Enter" && (t as HTMLInputElement).readOnly)) return;
      if (t.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      const fn = ref.current[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}
