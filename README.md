# 设计英语 · Design English

面向 UI 设计师的个人设计英语学习工具（PWA），基于 [Word Atlas](https://github.com/designfuchen/word-atlas) 框架精简构建。

## 线上地址

- **Web / PWA（HTTPS）**：https://vicoho.github.io/design-english/
- 手机浏览器打开后选择「安装应用 / 添加到主屏幕」，即可作为全屏独立 App 使用（支持离线缓存）。
- 学习进度、错词与收藏保存在设备本地，可在「我的 → 导出备份 / 导入恢复」手动备份 JSON。

## 当前结构

- **统一手机版布局**：手机端全屏铺满，电脑宽屏下居中显示为 `430px` 竖屏画布。
- **今日**：今日任务主卡（复习 + 新词，默认每日 5 词）、10 大设计场景进度（点击直达专项学习）。
- **学习**：先听再认、音标可隐藏；新词单轮打穿（`认词 → 听音/选义/例句填空 → 拼写`），手机端内置 26 键英文软键盘，由 FSRS 自动安排复习时间。
- **词库**：**386** 个设计英语词条（**58** 个高频核心词优先，覆盖 **10** 大设计场景），支持筛选、中英文容错搜索、随身连播、收藏与标熟跳过。
- **我的**：核心统计、未来 7 天复习量、学习设置与 JSON 备份导出/导入。

## 开发与自动部署

- 本地构建：`npm ci` / `npm run build`（`vite.config.ts` 自动生成 `atlas/index.json` 与分片 `entries/0..3.json`）
- 自动部署：推送至 `main` 分支后，GitHub Actions（`.github/workflows/deploy.yml`）会自动构建并发布到 GitHub Pages。

## 许可

代码许可详见 `LICENSE`，来自 Word Atlas 的音频与音效遵循 CC BY 4.0，详见 `CONTENT_LICENSE.md`。
