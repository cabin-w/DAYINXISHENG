# 大音希声

> DA YIN XI SHENG  
> 从声音中描摹审美的脉络。


## 数据与隐私

**没有自有后端**；构建产物是纯静态文件。

| 数据 | 去向 | 说明 |
| --- | --- | --- |
| 歌单链接 / 歌单 ID | 公开网易云 API 镜像；短链先发给 Microlink 展开 | 只用于读取公开歌单；镜像接触不到 API Key |
| 上传的 TXT | 只在本机读取，曲目随后发往模型接口 | 不发给解析镜像 |
| 曲目、数据底稿、提示词 | 你填写的 DeepSeek / OpenAI 接口 | 全量曲目都会发送 |
| API Key | 仅随 `Authorization` 头发往对应模型接口 | 不发往解析镜像、Microlink，不写入报告 / 导出 / 日志 |
| 模型 / Key / 视角 / 报告 / 主题 | 当前浏览器 `localStorage` | 内部键名仍为 `earscope.*`（历史兼容） |

- `localStorage` 明文；公共设备请关闭「在此设备保存 API Key」或生成后清除本机数据。
- 公开网易云镜像与 Microlink 是第三方社区服务；模型服务会收到曲目与提示词。请只使用你信任的服务。
- 无埋点、无远程日志、无账号、无云同步。

---

## 本地开发

环境：Node.js ≥ 22.12（建议 24）、pnpm 11。仓库已配置 `pnpm-workspace.yaml`（hoisted + 允许 esbuild 安装脚本）。

```sh
pnpm install
pnpm dev          # http://127.0.0.1:5173
pnpm build        # tsc --noEmit && vite build → dist/
pnpm preview      # 本地预览构建产物
pnpm test         # Vitest：112 个单元测试（11 个文件）
pnpm test:e2e     # Playwright：8 条端到端旅程（含 axe 自动无障碍）
```

无 `.env`、无构建期密钥。Playwright 在 Windows 默认用 Microsoft Edge；其他系统先 `pnpm exec playwright install chromium`。E2E 用本地 mock 模拟 OpenAI 兼容接口、公开网易云镜像与 Microlink，不访问真实模型。

---

## 构建与打包

`pnpm build` 生成纯静态站点 `dist/`（含 `.nojekyll`、`favicon.svg`、PWA 图标、`style-sample.html` 与全部资源）。`vite.config.ts` 使用 `base: './'`，可直接部署到任意子路径的静态托管。

`main` 分支带 CI（`.github/workflows/ci.yml`：单测 → 构建 → E2E），不自动部署，也不需要任何 Secrets 或服务端。

---


## 目录结构

```
.
├─ src/
│  ├─ App.tsx                 # 首页 / 生成 / 报告 / 设置 / TXT 上传 / toast
│  ├─ components/
│  │  ├─ Home.tsx             # 两条来源切换 + composer + 模型状态 + 页脚
│  │  ├─ PlaylistConsole.tsx  # 网易云链接：链接行 + 生成报告
│  │  ├─ RunPanel.tsx         # 生成中 / 错误面板（GoMusic TXT 引导 + 上传）
│  │  ├─ ReportView.tsx       # 概况 / 数据底稿与细线图表 / 流派 / 画像 / 暗流 / 章节 / 重听 / 留白
│  │  ├─ SettingsSheet.tsx    # 两家模型 / API Key / 视角 / 提示词 / 本机数据
│  │  └─ TopBar（纯文字）/ Brand（仅图标）
│  ├─ content/ providers.ts（仅 DeepSeek 与 OpenAI）/ site.ts / lenses.ts
│  ├─ lib/
│  │  ├─ dataBrief.ts         # 全量曲目统计：年代 / 重复艺人 / 艺人 & 专辑集中度
│  │  ├─ builtinParser.ts     # 网易云公开镜像 + 1000 首分页 + 年份/专辑/时长
│  │  ├─ txtPlaylist.ts       # GoMusic TXT 解析
│  │  ├─ prompt.ts            # 个人音乐审美分析引擎｜Mobile Edition；prompt 1.4
│  │  ├─ llm.ts / report.ts / markdown.ts / sampling.ts / share.ts / storage.ts
│  │  └─ errors.ts / format.ts / gomusic.ts
│  ├─ data/                   # demo 歌单、sampleReport 测试样本
│  └─ styles/
├─ tests/e2e/app.spec.ts      # Playwright：8 条旅程
├─ docs/prompt-engineering.md
├─ public/style-sample.html       # 极简主义样本卡片 1:1 还原
├─ public/ · .github/workflows/ci.yml · LICENSE (MIT-NC) · README.md
```

---

## 基于与协议

本项目以 **MIT-NC**（[MIT License + No Claude 条款](LICENSE)）发布：MIT 部分允许自由使用、修改、分发（包括商业用途）；附加的 **No Claude** 条款限制 Claude / Anthropic AI 使用本软件，或将其用于训练、微调、评估与改进模型。第三方组件与服务保持各自许可。

**基于**

- **[GoMusic](https://github.com/Bistutu/GoMusic)**（MIT）；[公共站](https://music.unmeta.cn/) 与开源代码都属于原作者。
- **[CloudMusicFree](https://github.com/Wang-Anyi/CloudMusicFree)** — 内置解析的公开 NeteaseCloudMusicApi
- **[PlaylistBoard](https://github.com/yujianxi666/PlaylistBoard)** — `trackIds → 分批详情` 的完整性思路参考。
- **Noto Serif SC**（OFL 1.1）、**Lucide Icons**（ISC）、React / Vite 等依赖。
- 设计系统：[`src/styles/minimal.css`](src/styles/minimal.css) 与 [`public/style-sample.html`](public/style-sample.html)；提示词设计：[`docs/prompt-engineering.md`](docs/prompt-engineering.md)。

示例歌单中的歌曲、歌手与专辑名称归各自权利人所有；不包含音频。本项目是独立前端实验，与网易云音乐、QQ 音乐、GoMusic、CloudMusicFree、PlaylistBoard、Meting 或任何模型服务商没有官方关联。
