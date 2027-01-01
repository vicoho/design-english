import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import words from "./data/library.json";

const topics = [
  ["work", "界面与基础操作"],
  ["city", "布局与间距"],
  ["technology", "组件与设计系统"],
  ["arts", "颜色与视觉"],
  ["education", "文字与排版"],
  ["daily", "原型与交互"],
  ["travel", "动效与状态"],
  ["media", "协作与交付"],
  ["science", "前端与代码"],
  ["thinking", "AI与提示词"],
];

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    {
      name: "design-english-atlas",
      generateBundle() {
        const emit = (fileName: string, source: string | Buffer) =>
          this.emitFile({ type: "asset", fileName: "atlas/" + fileName, source });
        const ids = new Set<string>();
        const sorted = [...words].sort((a, b) => Number(!!b.core) - Number(!!a.core));
        const rows = sorted.map((w) => {
          const topic = topics.findIndex((t) => t[1] === w.scene);
          if (topic < 0 || ids.has(w.id) || !/^w-[a-zA-Z0-9_-]+$/.test(w.id)) throw Error(w.id);
          ids.add(w.id);
          const has = (folder: string, ext = "mp3") =>
            existsSync("public/atlas/" + folder + "/" + w.id + "." + ext);
          const cloze =
            w.example && w.example.toLowerCase().includes(w.term.toLowerCase()) ? 16 : 0;
          const media =
            (has("audio/uk") ? 2 : 0) |
            (has("audio/ex") ? 8 : 0) |
            cloze;
          return [
            w.id,
            w.term,
            w.meaning,
            (w as { uk?: string }).uk || w.phonetic,
            topic,
            media,
            w.core ? 1 : 0,
          ] as const;
        });
        const chunk = 100;
        const updatedAt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(
          new Date(),
        );
        emit(
          "index.json",
          JSON.stringify({
            id: "design-ui",
            name: "设计英语",
            count: sorted.length,
            examples: sorted.length,
            updatedAt,
            chunk,
            topics,
            words: rows,
          }),
        );
        const entries = sorted.map((w, i) => ({
          id: w.id,
          w: w.term,
          uk: (w as { uk?: string }).uk ?? "",
          us: w.phonetic,
          senses: [{ pos: "", zh: w.meaning, en: "" }],
          ex: [{ en: w.example, zh: w.exampleZh }],
          col: [],
          fam: [],
          syn: [],
          ant: [],
          tip: w.tip,
          topic: topics[rows[i][4]][0],
          core: !!w.core,
          m: rows[i][5],
        }));
        for (let n = 0; n * chunk < entries.length; n++) {
          emit(`entries/${n}.json`, JSON.stringify(entries.slice(n * chunk, (n + 1) * chunk)));
        }
        if (existsSync("data/glossary.json")) {
          const raw = JSON.parse(readFileSync("data/glossary.json", "utf8")) as Record<
            string,
            { uk: string; zh: string }
          >;
          const compact: Record<string, [string, string, number]> = {};
          for (const key of Object.keys(raw).sort()) {
            const item = raw[key];
            if (!item || !item.uk || !item.zh) throw Error(`invalid glossary entry: ${key}`);
            const hasGlAudio = existsSync(`public/atlas/audio/gl/${key}.mp3`) ? 1 : 0;
            compact[key] = [item.uk, item.zh, hasGlAudio];
          }
          emit("glossary.json", JSON.stringify(compact));
        }
      },
    },
  ],
});
