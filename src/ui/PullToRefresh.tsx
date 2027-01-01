import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { refreshApp } from "../lib/pwa";

const MAX_PULL = 84;
const TRIGGER_PULL = 56;
const SHOW_PULL = 14;

/** Custom pull-to-refresh gesture for standalone mobile PWAs where browser pull-to-refresh is disabled. */
export function PullToRefresh({ enabled }: { enabled: boolean }) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      startRef.current = null;
      pullRef.current = 0;
      setPull(0);
      return;
    }

    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      if (document.documentElement.classList.contains("is-locked")) return;
      startRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };

    const onMove = (e: TouchEvent) => {
      const start = startRef.current;
      if (!start || refreshingRef.current) return;
      if (e.touches.length !== 1 || window.scrollY > 0) {
        startRef.current = null;
        if (pullRef.current) {
          pullRef.current = 0;
          setPull(0);
        }
        return;
      }
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (dy <= 0 || Math.abs(dx) > dy * 0.8) {
        startRef.current = null;
        if (pullRef.current) {
          pullRef.current = 0;
          setPull(0);
        }
        return;
      }
      const next = Math.min(MAX_PULL, Math.round(dy * 0.45));
      pullRef.current = next;
      setPull(next);
    };

    const onEnd = () => {
      startRef.current = null;
      if (refreshingRef.current) return;
      if (pullRef.current >= TRIGGER_PULL) {
        refreshingRef.current = true;
        setRefreshing(true);
        setPull(TRIGGER_PULL);
        void refreshApp();
        return;
      }
      if (pullRef.current) {
        pullRef.current = 0;
        setPull(0);
      }
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);

  if (!enabled || (!refreshing && pull < SHOW_PULL)) return null;

  const ready = pull >= TRIGGER_PULL;
  const label = refreshing ? "正在刷新…" : ready ? "松手刷新" : "下拉刷新";
  const offsetY = Math.max(0, pull - 24);

  return (
    <div className="ptr-wrap" aria-live="polite">
      <div
        className={`ptr-pill ${ready || refreshing ? "is-ready" : ""}`}
        style={{ transform: `translateY(${offsetY}px)` }}
      >
        <RefreshCw
          size={14}
          strokeWidth={2.2}
          className={refreshing ? "is-spin" : ""}
          style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }}
        />
        <span>{label}</span>
      </div>
    </div>
  );
}
