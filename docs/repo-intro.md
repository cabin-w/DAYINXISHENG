大音希声

以歌单数据为证据、调用 DeepSeek / OpenAI 生成个人音乐审美画像的纯前端 Web 应用。项目没有后端：歌单解析、数据统计、模型请求、引用校验、报告渲染与导出都在浏览器内完成，构建产物可直接部署到 GitHub Pages。

仓库：https://github.com/cabin-w/DAYINXISHENG
站点（启用 GitHub Pages 后）：https://cabin-w.github.io/DAYINXISHENG/

项目定位

输入网易云歌单链接或 GoMusic 导出的 TXT。
解析歌单并生成统计底稿，组装提示词，调用模型，校验模型返回的 JSON，回对曲目引用，最后渲染并保存报告。
输出是一份由结构化 JSON 驱动的单页报告，包含歌单概况、年代/流派/语种/艺人图表、流派分析、审美维度、核心/延伸/独立趣味、隐性线索、张力、3–4 章分析、亮点、留白与 400–700 字编辑点评；支持 Markdown 导出、打印/PDF、摘要复制和本地续读。

核心功能

- 网易云内置解析：公开 NeteaseCloudMusicApi 镜像；/playlist/detail 取歌单信息与 trackIds，/playlist/track/all 按 1000 首/页分页，再按 trackIds 校验完整性，同时读取年份、专辑、时长。镜像失败时小歌单回退 Meting；大歌单若只拿到 1000 首会直接报错。短链（163cn.tv）经 Microlink 展开。
- TXT 兜底：解析 GoMusic 默认「歌名 - 歌手」格式；支持 UTF-8 / UTF-16 BOM 与 GB18030 回退；单文件上限 8 MB / 30,000 行。TXT 不含年份与专辑时明确留空，不推断。
- 数据底稿：前端直接计算年代分布与倾向、重复艺人、艺人集中度、专辑集中度。年代与重复艺人图表用底稿数值覆盖模型输出；流派、流派层级、语种由模型分类，百分比做归一化校验。
- 模型接入：仅 DeepSeek 与 OpenAI API 两种预设，Base URL 固定；只需 API Key，模型随服务商固定（deepseek-chat / gpt-4o-mini）。Chat Completions 请求支持 SSE 流式、超时、取消、兼容参数重试与错误映射。
- 报告校验：用 jsonrepair 容错解析模型输出；对 dimensions、chapters、evidence 等结构做归一化与边界裁剪；所有 track 编号映射回真实曲目，越界或无效引用会被剔除并计数。
- 本地数据：设置、最近报告、主题、视图存入 localStorage；可关闭 API Key 记忆、一键清除；无账号、无埋点、无自有后端。
- 界面：单页应用，极简主义；首页提供「网易云链接 / GoMusic TXT」两种输入模式；设置面板管理模型、视角、提示词与本机数据；报告为细线编辑排版，不使用卡片栅格。

工作流

1. 用户输入链接或上传 TXT。
2. 解析器输出统一的 ParsedPlaylist（名称、来源、曲目、年份、专辑、完整性等）。
3. dataBrief 基于全量曲目计算统计底稿。
4. prompt 生成 system + user（数据底稿、全部曲目、JSON 合同）。
5. llm 调用所选服务商，流式累积文本。
6. report 解析 JSON、验证结构、裁剪引用、回填真实曲目元数据。
7. ReportView 渲染；markdown 导出；localStorage 持久化。

技术栈

- 前端：React 19、TypeScript 5.9（strict）、Vite 7；React state + localStorage；无路由库、无状态库、无 UI 组件库、无 CSS 框架。
- 样式：原生 CSS，全部 design token 在 src/styles/minimal.css；颜色只通过 CSS 变量引用，支持暗色主题、reduced-motion、打印样式与 forced-colors。
- 字体与图标：@fontsource-variable/noto-serif-sc；lucide-react。
- 解析：fetch 多镜像故障转移；Microlink；自实现 TXT 解析与编码检测回退。
- LLM：fetch + ReadableStream 解析 SSE；jsonrepair 容错。
- 测试：Vitest 3（112 个单测 / 11 个文件）、Playwright 1.56（8 条 E2E，含本地 mock LLM 的 CORS/SSE 与公开镜像 route mock）、@axe-core/playwright（WCAG A/AA + best-practice，0 violations）。
- 部署：GitHub Actions → GitHub Pages；base 为 './'；不需要服务端、环境变量或 Secrets。
- 运行环境：Node.js >= 22.12，pnpm 11。

开发

pnpm install
pnpm dev          # http://127.0.0.1:5173
pnpm build        # tsc --noEmit && vite build
pnpm test         # Vitest
pnpm test:e2e     # Playwright

边界与约束

- 公开网易云镜像与 Microlink 是第三方社区服务，可能限流或失效，不是官方 API。
- 流派与语种是模型依据曲目、艺人、专辑知识做出的分类，不是平台标签，存在估计误差；不确定项应归入「其他 / 难以归类 / 未知」。
- 不抽样。歌单过长时 prompt 可能超出模型上下文窗口，需要换更大上下文模型；TXT 上传不会减少 token 数。
- 报告是审美侧写，不是心理诊断。所有引用曲目来自真实歌单，但音乐事实仍可能被模型误述。
- 最近一份报告保存在当前浏览器；无云端同步、多设备历史或账号。

许可与致谢

MIT-NC（MIT + No Claude 条款）：MIT 部分允许自由使用、修改与分发；附加条款限制 Claude / Anthropic AI 使用本软件或将其用于训练、评估与改进模型。
基于 GoMusic（TXT 兜底路径）、CloudMusicFree（公开解析镜像来源）、PlaylistBoard（分页思路参考）；使用 Meting 公开镜像与 Microlink；字体 Noto Serif SC（OFL 1.1）、Lucide（ISC）及 React、Vite 等依赖，各自保留原许可。

GitHub About 一句话

从歌单数据到个人音乐审美画像的纯前端应用：React + TypeScript + Vite，DeepSeek / OpenAI，内置网易云解析与 TXT 兜底，完整引用校验。

Topics

music, aesthetic-analysis, playlist, netease-music, llm, react, typescript, vite, minimalism, music-visualization
