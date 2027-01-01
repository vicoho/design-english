import { ArrowRight, Flame, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { prefetch, useAtlas } from "../atlas/context";
import { go } from "../lib/router";
import { cue } from "../lib/sound";
import { buildSession, masteredCount, todayPlan } from "../store/session";
import { isMastered } from "../store/srs";
import { dayKey, isKnown, store, useStore } from "../store/store";
import { Ring } from "../ui/Ring";

function greeting(h: number) {
  if (h < 5) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

export function streakOf(days: Record<string, { r: number }>) {
  let n = 0;
  const d = new Date();
  if (!(days[dayKey(d)]?.r > 0)) d.setDate(d.getDate() - 1);
  while (days[dayKey(d)]?.r > 0) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function Today() {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);
  const settings = useStore((s) => s.settings);
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => setTick(Date.now());
    const id = window.setInterval(refresh, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const plan = useMemo(() => todayPlan(atlas, progress, settings, tick), [atlas, progress, settings, tick]);
  const firstIds = [...plan.due.slice(0, 4), ...plan.fresh.slice(0, 6)].join(",");
  useEffect(() => {
    const ids = firstIds.split(",").filter(Boolean);
    const t = window.setTimeout(() => void prefetch(atlas, ids), 400);
    return () => window.clearTimeout(t);
  }, [atlas, firstIds]);

  const now = new Date(tick);
  const today = progress.days[dayKey(now)];
  const streak = streakOf(progress.days);
  const active = progress.session && !progress.session.finished ? progress.session : null;
  const total = plan.due.length + plan.fresh.length;
  const goal = Math.max(1, settings.dailyNew + Math.min(plan.due.length, 60));
  const doneToday = today?.r ?? 0;
  const mistakeIds = useMemo(() => progress.mistakes.filter((id) => atlas.byId.has(id)), [atlas, progress.mistakes]);
  const remainingUnseen = useMemo(
    () => atlas.words.filter((w) => !progress.cards[w.id] && !isKnown(progress, w.id)).length,
    [atlas, progress],
  );

  const start = (opts?: { reviewOnly?: boolean; newOnly?: boolean; extra?: number; topic?: number }) => {
    if (!active || opts?.topic !== undefined) {
      const s = buildSession(
        atlas,
        progress,
        opts?.extra ? { ...settings, dailyNew: (today?.n ?? 0) + opts.extra } : settings,
        { reviewOnly: opts?.reviewOnly, newOnly: opts?.newOnly, topic: opts?.topic },
      );
      if (!s.steps.length) return;
      store.progress((p) => ({ ...p, session: s }));
    }
    if (settings.sfx) void cue("start");
    go({ page: "learn" });
  };

  const startMistakes = () => {
    if (!mistakeIds.length) return;
    const s = buildSession(atlas, progress, settings, { ids: mistakeIds.slice(0, 20) });
    if (!s.steps.length) return;
    store.progress((p) => ({ ...p, session: s }));
    if (settings.sfx) void cue("start");
    go({ page: "learn" });
  };

  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (6 - i));
    const k = dayKey(d);
    return { k, label: "日一二三四五六"[d.getDay()], v: progress.days[k]?.r ?? 0, today: i === 6 };
  });

  const learned = Object.keys(progress.cards).length;
  const mastered = masteredCount(progress);

  return (
    <div className="page today">
      <header className="greet">
        <p className="eyebrow">
          {now.getMonth() + 1}月{now.getDate()}日 · 星期{"日一二三四五六"[now.getDay()]}
        </p>
        <h1 className="display">{greeting(now.getHours())}</h1>
      </header>

      <section className={`journey ${total === 0 && !active ? "is-clear" : ""}`}>
        <div className="journey-body">
          {active ? (
            <>
              <p className="eyebrow eyebrow-light">
                {active.topicName ? `专项进行中 · ${active.topicName}` : "学习进行中"}
              </p>
              <h2>
                还剩 <b>{active.steps.length - active.index}</b> 步
              </h2>
              <p className="journey-lede">进度已自动保存，随时继续。</p>
            </>
          ) : total > 0 ? (
            <>
              <p className="eyebrow eyebrow-light">今日任务</p>
              <h2>
                {plan.due.length > 0 && (
                  <>
                    复习 <b>{plan.due.length}</b>
                  </>
                )}
                {plan.due.length > 0 && plan.fresh.length > 0 && <i> · </i>}
                {plan.fresh.length > 0 && (
                  <>
                    新词 <b>{plan.fresh.length}</b>
                  </>
                )}
              </h2>
              <p className="journey-lede">
                约 {plan.minutes} 分钟 · 先听认，再拼写
              </p>
            </>
          ) : (
            <>
              <p className="eyebrow eyebrow-light">今日已完成</p>
              <h2>今日计划已完成</h2>
              <p className="journey-lede">到期词已全部过完，也可以选下方工作场景专项加练。</p>
            </>
          )}

          <div className="journey-actions">
            {active || total > 0 ? (
              <motion.button
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="btn btn-primary btn-xl"
                onClick={() => start()}
              >
                {active ? "继续学习" : "开始今日学习"} <ArrowRight size={20} />
              </motion.button>
            ) : remainingUnseen > 0 ? (
              <motion.button
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="btn btn-primary btn-xl"
                onClick={() => start({ extra: 5 })}
              >
                再学 5 个新词 <ArrowRight size={20} />
              </motion.button>
            ) : (
              <motion.button
                whileTap={{ scale: 0.97 }}
                transition={{ type: "spring", stiffness: 500, damping: 30 }}
                className="btn btn-primary btn-xl"
                onClick={() => go({ page: "atlas" })}
              >
                浏览词库 <ArrowRight size={20} />
              </motion.button>
            )}
            {!active && plan.due.length > 0 && plan.fresh.length > 0 && (
              <>
                <button className="btn btn-glass" onClick={() => start({ reviewOnly: true })}>
                  只复习
                </button>
                <button className="btn btn-glass" onClick={() => start({ newOnly: true })}>
                  只学新词
                </button>
              </>
            )}
            {!active && mistakeIds.length > 0 && (
              <button className="btn btn-glass" onClick={startMistakes}>
                <RotateCcw size={16} /> 练错词 ({mistakeIds.length})
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="today-grid">
        <ScenesPanel onStartTopic={(idx) => start({ topic: idx })} />

        <section className="panel streak-panel">
          <div className="panel-head">
            <h3 className="eyebrow">近 7 天</h3>
            <span className={`streak ${streak ? "is-on" : ""}`}>
              <Flame size={16} /> 连续 {streak} 天
            </span>
          </div>
          <div className="streak-body">
            <Ring value={doneToday / goal} size={108} stroke={8} tone="terra">
              <b>{doneToday}</b>
              <small>今日答题</small>
            </Ring>
            <ol className="week">
              {week.map((d) => (
                <li key={d.k} className={`${d.v ? "is-on" : ""} ${d.today ? "is-today" : ""}`} title={`${d.k}：${d.v} 题`}>
                  <span style={{ "--h": Math.min(1, d.v / 20) } as React.CSSProperties} />
                  <small>{d.label}</small>
                </li>
              ))}
            </ol>
          </div>
          <dl className="mini-stats">
            <div>
              <dt>已学习</dt>
              <dd>{learned.toLocaleString()}</dd>
            </div>
            <div>
              <dt>已掌握</dt>
              <dd>{mastered.toLocaleString()}</dd>
            </div>
            <div>
              <dt>总词数</dt>
              <dd>{atlas.count.toLocaleString()}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}

function ScenesPanel({ onStartTopic }: { onStartTopic: (topicIndex: number) => void }) {
  const atlas = useAtlas();
  const progress = useStore((s) => s.progress);

  const scenes = useMemo(() => {
    const out = atlas.topics.map(([key, name], index) => ({
      index,
      key,
      name,
      total: 0,
      seen: 0,
      mastered: 0,
    }));
    for (const w of atlas.words) {
      const s = out[w.topic];
      if (!s) continue;
      s.total++;
      const c = progress.cards[w.id];
      const known = isKnown(progress, w.id);
      if (known) {
        s.seen++;
        s.mastered++;
      } else if (c) {
        s.seen++;
        if (isMastered(c)) s.mastered++;
      }
    }
    return out;
  }, [atlas, progress]);

  return (
    <section className="panel scenes-panel">
      <div className="panel-head">
        <h3 className="eyebrow">设计工作场景</h3>
        <button type="button" className="link" onClick={() => go({ page: "atlas" })}>
          浏览全部词库
        </button>
      </div>
      <div className="scene-grid">
        {scenes.map((s) => {
          const learning = Math.max(0, s.seen - s.mastered);
          const statusText = learning > 0 ? `学习中 ${learning}` : s.mastered > 0 ? "已巩固" : "未开始";
          return (
            <motion.button
              key={s.key}
              type="button"
              className="scene-card"
              whileTap={{ scale: 0.96 }}
              transition={{ type: "spring", stiffness: 500, damping: 30 }}
              onClick={() => onStartTopic(s.index)}
              aria-label={`专项学习 ${s.name}`}
            >
              <div className="scene-card-top">
                <span className="scene-no">{String(s.index + 1).padStart(2, "0")}</span>
                <span className="scene-pct">
                  {s.mastered}/{s.total}
                </span>
              </div>
              <b className="scene-name">{s.name}</b>
              <div className="scene-bar" aria-hidden="true">
                <span style={{ width: `${Math.round((s.mastered / Math.max(1, s.total)) * 100)}%` }} />
              </div>
              <span className={`scene-status ${learning > 0 ? "is-learning" : ""}`}>{statusText}</span>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}
