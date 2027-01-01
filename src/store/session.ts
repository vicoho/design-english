import type { Atlas, WordRef } from "../atlas/types";
import { MEDIA } from "../atlas/types";
import { hashSeed, normalize, shuffle } from "../lib/text";
import { isMastered, review, Rating, type Grade } from "./srs";
import { bumpDay, dayKey, REVLOG_MAX, store, type ActiveSession, type Progress, type QuizKind, type Settings, type Step } from "./store";

export function dueIds(p: Progress, now = Date.now()) {
  const known = p.known?.length ? new Set(p.known) : null;
  return Object.entries(p.cards)
    .filter(([id, c]) => c.due <= now && !known?.has(id))
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

export function newToday(p: Progress, now = Date.now()) {
  return p.days[dayKey(new Date(now))]?.n ?? 0;
}

/** Next unseen words along the learning path (core words first, then by scene). */
export function nextNew(atlas: Atlas, p: Progress, _settings: Settings, count: number, topic?: number) {
  const out: string[] = [];
  const known = p.known?.length ? new Set(p.known) : null;
  for (const w of atlas.words) {
    if (out.length >= count) break;
    if (topic !== undefined && w.topic !== topic) continue;
    if (p.cards[w.id] || known?.has(w.id)) continue;
    out.push(w.id);
  }
  return out;
}

export function todayPlan(atlas: Atlas, p: Progress, s: Settings, now = Date.now()) {
  const due = dueIds(p, now).filter((id) => atlas.byId.has(id));
  const newLeft = Math.max(0, s.dailyNew - newToday(p, now));
  const fresh = nextNew(atlas, p, s, newLeft);
  const perFresh = s.spell ? 1.2 : 0.9;
  return { due, fresh, minutes: Math.max(1, Math.round(due.length * 0.3 + fresh.length * perFresh)) };
}

/**
 * Objective choice question type for a word:
 * Never assign "listen" unless the word ships with real offline audio MP3.
 */
export function choiceKind(ref: WordRef, salt: number): QuizKind {
  const hasAudio = !!(ref.media & (MEDIA.uk | MEDIA.us));
  const hasCloze = !!(ref.media & MEDIA.cloze);
  const roll = hashSeed(ref.id + salt) % 100;
  if (hasAudio && hasCloze) {
    if (roll < 40) return "listen";
    if (roll < 75) return "meaning";
    return "cloze";
  }
  if (hasAudio) {
    return roll < 50 ? "listen" : "meaning";
  }
  if (hasCloze) {
    return roll < 60 ? "meaning" : "cloze";
  }
  return "meaning";
}

function reviewQuizKind(ref: WordRef, p: Progress, s: Settings, salt: number): QuizKind {
  if (s.spell) {
    const c = p.cards[ref.id];
    const roll = hashSeed(ref.id + "rev" + salt) % 100;
    const spellChance = c && c.s >= 2 ? 55 : 45;
    if (roll < spellChance) return "spell";
  }
  return choiceKind(ref, salt);
}

/** Distinct meaning segments of a zh gloss (senses and sub-meanings), with pos tags stripped. */
function senses(zh: string): Set<string> {
  return new Set(zh.split(/[｜|；;，,]/).map((s) => normalize(s.trim().replace(/^[a-z.]+\s*/, ""))).filter(Boolean));
}

/** Distractors that look plausible: same scene, similar spelling or length, different meaning. */
export function distractors(atlas: Atlas, ref: WordRef, kind: QuizKind, seed: number) {
  const target = normalize(ref.word);
  const refSenses = senses(ref.zh);
  const scored: [number, WordRef][] = [];
  const pool = atlas.words;
  for (let i = 0; i < pool.length; i++) {
    const w = pool[i];
    if (w.id === ref.id || normalize(w.word) === target) continue;
    if ([...senses(w.zh)].some((s) => refSenses.has(s))) continue;
    let score = hashSeed(w.id + seed) % 100;
    if (w.topic === ref.topic) score += 45;
    if (kind === "listen" || kind === "cloze") {
      if (w.word[0]?.toLowerCase() === target[0]) score += 100;
      score += Math.max(0, 60 - Math.abs(w.word.length - target.length) * 18);
    }
    scored.push([score, w]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const seen = new Set<string>();
  const picks: string[] = [];
  for (const [, w] of scored) {
    const keys = kind === "meaning" ? [...senses(w.zh)] : [normalize(w.word)];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    picks.push(w.id);
    if (picks.length === 3) break;
  }
  return shuffle([ref.id, ...picks], seed);
}

export function buildSession(
  atlas: Atlas,
  p: Progress,
  s: Settings,
  opts?: { ids?: string[]; reviewOnly?: boolean; newOnly?: boolean; topic?: number },
): ActiveSession {
  const seed = Date.now();
  const plan = todayPlan(atlas, p, s, seed);
  let reviewIds: string[] = [];
  let newIds: string[] = [];
  let topicName: string | undefined;

  if (opts?.topic !== undefined) {
    topicName = atlas.topics[opts.topic]?.[1];
    const known = p.known?.length ? new Set(p.known) : null;
    const topicWords = atlas.words.filter((w) => w.topic === opts.topic && !known?.has(w.id));
    const topicSet = new Set(topicWords.map((w) => w.id));
    reviewIds = dueIds(p, seed).filter((id) => topicSet.has(id)).slice(0, 15);
    const freshCap = Math.max(5, s.dailyNew);
    newIds = topicWords.filter((w) => !p.cards[w.id]).slice(0, freshCap).map((w) => w.id);
    if (!reviewIds.length && !newIds.length) {
      reviewIds = topicWords
        .filter((w) => !!p.cards[w.id])
        .sort((a, b) => p.cards[a.id].due - p.cards[b.id].due)
        .slice(0, 10)
        .map((w) => w.id);
    }
  } else {
    const validIds = opts?.ids?.filter((id) => atlas.byId.has(id));
    reviewIds = validIds ? validIds.filter((id) => p.cards[id]) : opts?.newOnly ? [] : plan.due.slice(0, 120);
    newIds = validIds ? validIds.filter((id) => !p.cards[id]) : opts?.reviewOnly ? [] : plan.fresh;
  }

  const steps: Step[] = [];
  const makeQuiz = (id: string, kind: QuizKind, salt: number): Step => {
    const ref = atlas.byId.get(id)!;
    return { id, kind, options: kind === "spell" ? undefined : distractors(atlas, ref, kind, seed + salt) };
  };

  // Reviews first while attention is fresh.
  reviewIds.forEach((id, i) => {
    const ref = atlas.byId.get(id)!;
    steps.push(makeQuiz(id, reviewQuizKind(ref, p, s, seed + i), i));
  });

  // New words: learn in small groups of up to 5.
  // Each word goes through: intro (listen + read) -> objective choice -> spell (when enabled).
  for (let g = 0; g < newIds.length; g += 5) {
    const group = newIds.slice(g, g + 5);
    group.forEach((id) => steps.push({ id, kind: "intro" }));
    shuffle(group, seed + g).forEach((id, i) => {
      const ref = atlas.byId.get(id)!;
      steps.push(makeQuiz(id, choiceKind(ref, seed + 1000 + g + i), 1000 + g + i));
    });
    if (s.spell) {
      shuffle(group, seed + 2000 + g).forEach((id) => {
        steps.push({ id, kind: "spell" });
      });
    }
  }

  return { id: `s${seed}`, started: seed, steps, index: 0, graded: {}, newIds, reviewIds, topicName };
}

/**
 * When spelling quizzes are disabled, rewrite remaining un-answered "spell" steps
 * in an active session into objective choice quizzes so the toggle takes effect live.
 */
export function applySpellSetting(atlas: Atlas, p: Progress, s: Settings): Progress {
  if (s.spell || !p.session || p.session.finished) return p;
  const sess = p.session;
  const startIdx = sess.pending ? sess.index + 1 : sess.index;
  let changed = false;
  const steps = sess.steps.map((step, i): Step => {
    if (i < startIdx || step.kind !== "spell") return step;
    const ref = atlas.byId.get(step.id);
    if (!ref) return step;
    changed = true;
    const seed = sess.started + i + 7919;
    const kind = choiceKind(ref, seed);
    return step.retry
      ? { id: step.id, kind, retry: true, options: distractors(atlas, ref, kind, seed) }
      : { id: step.id, kind, options: distractors(atlas, ref, kind, seed) };
  });
  return changed ? { ...p, session: { ...sess, steps } } : p;
}

/**
 * Drop steps referencing words removed from the atlas and keep session indices valid.
 * Returns null when no valid steps remain.
 */
export function sanitizeSession(atlas: Atlas, sess: ActiveSession): ActiveSession | null {
  if (!sess.steps.length) return null;
  const origIndex = Math.max(0, Math.min(sess.index, sess.steps.length));
  const hasInvalidStep = sess.steps.some((step) => !atlas.byId.has(step.id));
  const hasInvalidOption = sess.steps.some((step) => step.kind !== "intro" && step.options?.some((id) => !atlas.byId.has(id)));
  if (!hasInvalidStep && !hasInvalidOption) {
    return origIndex === sess.index ? sess : { ...sess, index: origIndex };
  }

  const currentStepDropped = origIndex < sess.steps.length && !atlas.byId.has(sess.steps[origIndex].id);
  const steps: Step[] = [];
  let index = 0;
  for (let i = 0; i < sess.steps.length; i++) {
    const step = sess.steps[i];
    const ref = atlas.byId.get(step.id);
    if (!ref) continue;
    if (i < origIndex) index++;
    if (step.kind !== "intro" && step.options && step.options.some((id) => !atlas.byId.has(id))) {
      steps.push({ ...step, options: distractors(atlas, ref, step.kind, sess.started + i) });
    } else {
      steps.push(step);
    }
  }
  if (!steps.length) return null;

  const finished = index >= steps.length ? (sess.finished ?? Date.now()) : sess.finished;
  const pending = currentStepDropped || index >= steps.length ? undefined : sess.pending;
  const newIds = sess.newIds.filter((id) => atlas.byId.has(id));
  const reviewIds = sess.reviewIds.filter((id) => atlas.byId.has(id));
  return { ...sess, steps, index, pending, finished, newIds, reviewIds };
}

export function gradeFor(kind: QuizKind, correct: boolean, ms: number, hinted: boolean): Grade {
  if (!correct) return Rating.Again;
  if (hinted) return Rating.Hard;
  const slow = kind === "spell" ? 20000 : 9000;
  const fast = kind === "spell" ? 6000 : 2500;
  if (ms > slow) return Rating.Hard;
  if (ms < fast && kind === "spell") return Rating.Easy;
  return Rating.Good;
}

/**
 * Apply an answer.
 * - First attempt records FSRS card state, revlog, and daily stats.
 * - If a word passed its choice question but fails its same-round non-retry spell question,
 *   downgrade the session grade to Again so accuracy and FSRS interval remain honest.
 */
export function answer(atlas: Atlas, step: Step & { kind: QuizKind }, correct: boolean, grade: Grade, value: string) {
  const { settings } = store.get();
  store.progress((p) => {
    const sess = p.session;
    if (!sess) return p;
    let next: Progress = { ...p, session: { ...sess, pending: { correct, value } } };
    const first = !(step.id in sess.graded) && !step.retry;
    const failedSameRoundSpell =
      !correct &&
      !step.retry &&
      step.kind === "spell" &&
      step.id in sess.graded &&
      sess.graded[step.id] !== Rating.Again;

    if (first) {
      const now = Date.now();
      const revlog = [...(next.revlog ?? []), { id: step.id, g: grade, at: now }].slice(-REVLOG_MAX);
      next = {
        ...next,
        cards: { ...next.cards, [step.id]: review(p.cards[step.id], grade, now, settings.retention) },
        session: { ...next.session!, graded: { ...sess.graded, [step.id]: grade } },
        mistakes: correct ? next.mistakes : [step.id, ...next.mistakes.filter((x) => x !== step.id)].slice(0, 300),
        revlog,
      };
      next = bumpDay(next, { r: 1, c: correct ? 1 : 0, n: sess.newIds.includes(step.id) ? 1 : 0 });
    } else if (failedSameRoundSpell) {
      const now = Date.now();
      const againGrade: Grade = Rating.Again;
      const revlog = [...(next.revlog ?? []), { id: step.id, g: againGrade, at: now }].slice(-REVLOG_MAX);
      next = {
        ...next,
        cards: { ...next.cards, [step.id]: review(p.cards[step.id], againGrade, now, settings.retention) },
        session: { ...next.session!, graded: { ...sess.graded, [step.id]: againGrade } },
        mistakes: [step.id, ...next.mistakes.filter((x) => x !== step.id)].slice(0, 300),
        revlog,
      };
      next = bumpDay(next, { c: -1 });
    }

    if (!correct) {
      const steps = [...next.session!.steps];
      const retries = steps.filter((x) => x.id === step.id && "retry" in x && x.retry).length;
      if (retries < 2) {
        const ref = atlas.byId.get(step.id)!;
        const kind: QuizKind = step.kind === "meaning" ? choiceKind(ref, Date.now()) : "meaning";
        const at = Math.min(steps.length, sess.index + 4);
        steps.splice(at, 0, { id: step.id, kind, retry: true, options: distractors(atlas, ref, kind, Date.now()) });
        next = { ...next, session: { ...next.session!, steps } };
      }
    }
    return next;
  });
}

/**
 * Mark a word as already known and remove its remaining steps from the current session.
 * Returns an undo callback to restore the previous known list and session steps.
 */
export function skipWordInSession(id: string): () => void {
  const snap = store.get().progress;
  const prevKnown = snap.known ? [...snap.known] : undefined;
  const prevMistakes = [...snap.mistakes];
  const prevSession = snap.session
    ? {
        ...snap.session,
        steps: [...snap.session.steps],
        newIds: [...snap.session.newIds],
        reviewIds: [...snap.session.reviewIds],
      }
    : null;

  store.progress((p) => {
    const cur = p.known ?? [];
    const nextKnown = cur.includes(id) ? cur : [id, ...cur];
    const base: Progress = {
      ...p,
      known: nextKnown,
      mistakes: p.mistakes.filter((x) => x !== id),
    };
    const sess = p.session;
    if (!sess) return base;
    const before = sess.steps.slice(0, sess.index);
    const after = sess.steps.slice(sess.index + 1).filter((st) => st.id !== id);
    const steps = [...before, ...after];
    const index = before.length;
    const finished = index >= steps.length ? Date.now() : undefined;
    return {
      ...base,
      session: {
        ...sess,
        steps,
        index,
        pending: undefined,
        finished,
        newIds: sess.newIds.filter((x) => x !== id),
        reviewIds: sess.reviewIds.filter((x) => x !== id),
      },
    };
  });

  return () => {
    store.progress((p) => {
      const out: Progress = {
        ...p,
        mistakes: prevMistakes,
        session: prevSession,
      };
      if (prevKnown && prevKnown.length) out.known = prevKnown;
      else delete out.known;
      return out;
    });
  };
}

/** Move to the next step; `seconds` is time spent on this step, capped so idle tabs don't inflate stats. */
export function advance(seconds: number) {
  store.progress((p) => {
    const s = p.session;
    if (!s) return p;
    const index = s.index + 1;
    const finished = index >= s.steps.length ? Date.now() : undefined;
    const stepSec = Math.max(0, Math.min(90, Math.round(seconds)));
    const next = bumpDay(p, { t: stepSec });
    return {
      ...next,
      session: { ...s, index, pending: undefined, finished, elapsedSec: (s.elapsedSec ?? 0) + stepSec },
    };
  });
}

export function sessionStats(s: ActiveSession) {
  const graded = Object.values(s.graded);
  const correct = graded.filter((g) => g !== Rating.Again).length;
  return { total: graded.length, correct, accuracy: graded.length ? Math.round((correct / graded.length) * 100) : 0 };
}

export const masteredCount = (p: Progress) => Object.values(p.cards).filter(isMastered).length;
