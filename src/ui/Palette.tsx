import { CornerDownLeft, Search, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { WordRef } from "../atlas/types";
import { useAtlas } from "../atlas/context";
import { isChinese, matchSense, searchAtlas } from "../lib/search";
import { openWord } from "../lib/router";

export function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const atlas = useAtlas();
  const [q, setQ] = useState("");
  const deferredQ = useDeferredValue(q);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchAtlas(atlas, deferredQ, 30), [atlas, deferredQ]);
  const term = deferredQ.trim();
  const gloss = (w: WordRef) => (isChinese(term) ? (matchSense(w, term)?.sense ?? w.zh) : w.zh);
  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);
  useEffect(() => setSel(0), [deferredQ]);
  const pick = (w: WordRef) => {
    onClose();
    openWord(w.id);
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="palette-root"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="搜索单词"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
          >
            <label className="palette-input">
              <Search size={20} />
              <input
                ref={input}
                value={q}
                placeholder="搜索英文术语或中文释义"
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onClose();
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSel((s) => (results.length ? Math.min(results.length - 1, s + 1) : 0));
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSel((s) => Math.max(0, s - 1));
                  }
                  if (e.key === "Enter" && results[sel]) pick(results[sel]);
                }}
                aria-controls="palette-list"
                aria-activedescendant={results[sel] ? `pal-${results[sel].id}` : undefined}
                autoComplete="off"
                spellCheck={false}
              />
              <kbd>Esc</kbd>
              <button type="button" className="palette-close" onClick={onClose} aria-label="关闭搜索">
                <X size={18} />
              </button>
            </label>
            <ul id="palette-list" className="palette-list" role="listbox">
              {results.map((w, i) => (
                <li
                  key={w.id}
                  id={`pal-${w.id}`}
                  role="option"
                  aria-selected={i === sel}
                  className={i === sel ? "is-sel" : ""}
                  onMouseEnter={() => setSel(i)}
                  onClick={() => pick(w)}
                >
                  <span className="palette-word" lang="en">
                    {w.word}
                  </span>
                  <span className="palette-zh">{gloss(w)}</span>
                  {i === sel && <CornerDownLeft size={15} className="palette-enter" />}
                </li>
              ))}
              {deferredQ && !results.length && <li className="palette-empty">没有找到「{deferredQ}」</li>}
              {!q && (
                <li className="palette-hint">
                  {atlas.count.toLocaleString()} 个设计词条 · 支持中英文搜索与拼写容错
                  <span className="hide-sm">
                    {" "}
                    · <kbd>↑</kbd>
                    <kbd>↓</kbd> 选择 <kbd>↵</kbd> 打开
                  </span>
                </li>
              )}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
