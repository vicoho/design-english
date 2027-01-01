import { BookOpen, ChevronLeft, ChevronRight, Compass, Moon, Search, Sun, User } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AtlasContext, useAtlas, useEntry } from "./atlas/context";
import { loadOpenAtlas } from "./atlas/data";
import type { Atlas } from "./atlas/types";
import { closeWord, currentLocation, go, openWord, useLocation, type Route } from "./lib/router";
import { cue } from "./lib/sound";
import { Today } from "./pages/Today";
import { store, useStore } from "./store/store";
import { EntryView } from "./ui/EntryView";
import { Logo } from "./ui/Logo";
import { Palette } from "./ui/Palette";
import { PullToRefresh } from "./ui/PullToRefresh";
import { Sheet } from "./ui/Sheet";
import { Toasts } from "./ui/Toast";

const AtlasPage = lazy(() => import("./pages/Atlas").then((m) => ({ default: m.AtlasPage })));
const Learn = lazy(() => import("./pages/Learn").then((m) => ({ default: m.Learn })));
const Me = lazy(() => import("./pages/Me").then((m) => ({ default: m.Me })));

const NAV: { page: Route["page"]; label: string; icon: typeof Compass }[] = [
  { page: "today", label: "今日", icon: Compass },
  { page: "atlas", label: "词库", icon: BookOpen },
  { page: "me", label: "我的", icon: User },
];

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0D1120" : "#F6F1E7");
  }, [theme]);
  return theme;
}

export default function App() {
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [error, setError] = useState<string | null>(null);
  useTheme();

  useEffect(() => {
    loadOpenAtlas().then(
      (a) => {
        store.useDataset(a.id);
        setAtlas(a);
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  if (error)
    return (
      <div className="boot">
        <Logo />
        <p>{error}</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          重新加载
        </button>
      </div>
    );
  if (!atlas)
    return (
      <div className="boot" aria-busy="true">
        <Logo />
        <span className="spinner" />
      </div>
    );
  return (
    <MotionConfig reducedMotion="user">
      <AtlasContext.Provider value={atlas}>
        <Shell />
      </AtlasContext.Provider>
    </MotionConfig>
  );
}

function Shell() {
  const { route, word } = useLocation();
  const theme = useStore((s) => s.settings.theme);
  const [palette, setPalette] = useState(false);
  const focus = route.page === "learn";

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.tagName === "INPUT" || t.tagName === "TEXTAREA";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.key === "/" && !typing && !focus) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [focus]);

  useEffect(() => {
    if (!word) window.scrollTo({ top: 0 });
  }, [route.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <div className={`app ${focus ? "is-focus" : ""}`}>
      {!focus && (
        <header className="topbar">
          <a className="topbar-logo" href="#/" aria-label="设计英语 首页">
            <Logo />
          </a>
          <nav className="topnav" aria-label="主导航">
            {NAV.map(({ page, label }) => (
              <a
                key={page}
                href={page === "today" ? "#/" : `#/${page}`}
                className={route.page === page ? "is-on" : ""}
                aria-current={route.page === page ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="topbar-tools">
            <button className="search-pill" onClick={() => setPalette(true)} aria-label="搜索单词">
              <Search size={17} />
              <span>搜索单词</span>
              <kbd>⌘K</kbd>
            </button>
            <button
              className="icon-btn"
              onClick={() => store.settings({ theme: dark ? "light" : "dark" })}
              aria-label={dark ? "切换到浅色" : "切换到深色"}
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
          </div>
        </header>
      )}

      <main className="main" id="main">
        <Suspense
          fallback={
            <div className="boot" aria-busy="true">
              <span className="spinner" />
            </div>
          }
        >
          {route.page === "today" && <Today />}
          {route.page === "atlas" && <AtlasPage route={route} />}
          {route.page === "learn" && <Learn />}
          {route.page === "me" && <Me />}
        </Suspense>
      </main>

      {!focus && (
        <nav className="tabbar" aria-label="主导航">
          {NAV.map(({ page, label, icon: Icon }) => {
            const active = route.page === page;
            return (
              <a
                key={page}
                href={page === "today" ? "#/" : `#/${page}`}
                className={active ? "is-on" : ""}
                aria-current={active ? "page" : undefined}
              >
                {active && (
                  <motion.span
                    layoutId="tabbar-indicator"
                    className="tabbar-pill"
                    aria-hidden="true"
                    transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  />
                )}
                <Icon size={22} strokeWidth={active ? 2.1 : 1.7} />
                <span>{label}</span>
              </a>
            );
          })}
        </nav>
      )}

      <PullToRefresh enabled={!focus && !palette} />
      <WordSheet id={word} />
      <Palette open={palette} onClose={() => setPalette(false)} />
      <Toasts />
    </div>
  );
}

function WordSheet({ id }: { id: string | null }) {
  const atlas = useAtlas();
  const opened = id !== null;
  useEffect(() => {
    if (opened && store.get().settings.sfx) void cue("page");
  }, [opened]);
  const { entry, error } = useEntry(id);
  const ref = id ? atlas.byId.get(id) : undefined;
  const neighbor = useCallback(
    (d: number) => {
      if (!ref) return;
      const n = atlas.words[ref.order + d];
      if (n) go(currentLocation().route, n.id, true);
    },
    [atlas, ref],
  );
  useEffect(() => {
    if (!id) return;
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowLeft") neighbor(-1);
      if (e.key === "ArrowRight") neighbor(1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [id, neighbor]);
  return (
    <Sheet open={!!id} onClose={closeWord} label={ref ? `${ref.word} 词条` : "词条"}>
      {entry ? (
        <EntryView key={entry.id} entry={entry} />
      ) : error ? (
        <p className="sheet-error">{error}</p>
      ) : (
        <span className="spinner" />
      )}
      {ref && (
        <nav className="sheet-nav" aria-label="切换词条">
          <button className="icon-btn" onClick={() => neighbor(-1)} disabled={ref.order === 0} aria-label="上一个">
            <ChevronLeft size={20} />
          </button>
          <span>
            {(ref.order + 1).toLocaleString()} / {atlas.count.toLocaleString()}
          </span>
          <button className="icon-btn" onClick={() => neighbor(1)} disabled={ref.order >= atlas.count - 1} aria-label="下一个">
            <ChevronRight size={20} />
          </button>
        </nav>
      )}
    </Sheet>
  );
}

export { openWord };
