# 大音希声

> DA YIN XI SHENG  
> 从声音中描摹审美的脉络。

**数据是手段，审美是落点：不是「你听了什么」的统计报表，也不是歌单年表，而是以数据为证据，读一个人的审美偏好画像。**

把网易云歌单链接粘进来，或上传 GoMusic 导出的 TXT；应用先算出一份**数据底稿**（年代分布与倾向、重复艺人、艺人集中度、专辑集中度），再把这份底稿和全部曲目交给 DeepSeek 或 OpenAI API，按「个人音乐审美分析引擎｜Mobile Edition」生成一份有证据、有层次的审美画像：听什么、喜欢到什么深度、哪些是核心趣味／延伸趣味／独立趣味、有没有隐性的审美暗流、审美边界在哪里。**不按时间顺序写报告，也不把歌单新旧排列当主线。**

纯前端、零配置解析、无账号、无自有后端、无埋点，可部署 GitHub Pages。  
**仓库：** [cabin-w/DAYINXISHENG](https://github.com/cabin-w/DAYINXISHENG) · **GitHub：** [github.com/cabin-w](https://github.com/cabin-w) · **协议：** [MIT-NC](LICENSE)（MIT + 非商业限制） · **基于：** [GoMusic](https://github.com/Bistutu/GoMusic)、[CloudMusicFree](https://github.com/Wang-Anyi/CloudMusicFree)

**纯文字技术向仓库简介（功能与技术栈）：** [`docs/repo-intro.md`](docs/repo-intro.md)

---

## 设计系统：极简主义（Minimalism）

- **配色**：背景 `#FAFAF9`、表面 `#FFFFFF`、文字 `#1C1917`、次要文字 `#78716C`、线条 `#E7E5E4`；**唯一强调是墨黑本身**，不出现第二种彩色。暗色主题沿用同一套单色变量。
- **字体**：标题用思源宋体 Noto Serif SC，字重 300–400，字号大；首页「大音希声」与拼音大字距，栏目标题收紧；正文用系统无衬线；英文小标签大字距、全大写。不再用 Instrument Serif，也没有装饰性斜体数字。
- **形状与层次**：圆角只有 0 / 2px；**没有阴影、渐变、光斑、颗粒、毛玻璃**；1px 细线分隔；纸张与表面靠 `#FAFAF9` / `#FFFFFF` 区分。
- **组件**：按钮只有两种——黑底白字（`#1C1917` / `#FAFAF9`）或纯文字 + 下划线；导航全部纯文字，选中用下划线；输入框 1px 线 + 2px 圆角；开关是 2px 直角矩形；设置以整页纸面展开，不用圆角抽屉。
- **布局**：大量留白、左对齐的大标题（移动端单列）、每屏只讲一件事；首页没有示例、没有卡片墙、没有装饰光球；报告也不用卡片墙——所有模块以细线、间距与行文分隔，图表是纸面上的细线条形，不是白色盒子。
- **动效**：300–500ms 淡入与颜色过渡，克制；`prefers-reduced-motion` 下全部关闭。
- **样本卡片（1:1 还原）**：[`public/style-sample.html`](public/style-sample.html) — 部署后打开 `/style-sample.html`。与参考实现相同的 250px 高、`small` 11px/.2em、`h4` 38px/300、斜体 13px 副句、12px 下划线链接。
- **Token 与全部规则**：[`src/styles/minimal.css`](src/styles/minimal.css)；颜色只通过 CSS 变量引用（含暗色主题）。

---

## 首页：只有两条路，一个动作

首页只有大字标题 **大音希声**、拼音 **DA YIN XI SHENG** 与一句话 **从声音中描摹审美的脉络**；没有旧标题、没有示例报告、没有卡片墙。标志是一枚细线方框墨字「声」——无黑色底，纸面、墨线、宋体（与 favicon / PWA 图标同款）。

- 头顶两枚小字切换：**网易云链接** / **GoMusic TXT**；下方同一张纸白输入台（1px 细线、2px 圆角、无阴影），跟着切换成对应动作：
  - 网易云链接 → 粘贴链接 → 「生成报告」；
  - GoMusic TXT → 「选择 TXT 并生成」，旁边一个「去 GoMusic 下载 TXT」。
- 两种来源与「模型 DeepSeek / 未配置」使用同一套字体、字号与字重。
- 模型未配置时，点「生成报告」或「选择 TXT 并生成」都会先打开设置；填好 API Key 即可。
- 页脚只有：**GitHub · 基于 GoMusic 与 CloudMusicFree · MIT-NC 开源**。

---

## 分析结构：以数据为证据，读一个人的审美画像

### 1）数据底稿（前端从全量曲目直接统计，不是模型编造）

| 底稿项 | 内容 |
| --- | --- |
| 曲目与年份 | 曲目数、可辨年份数、年份范围、中位年份 |
| 年代分布 | 按十年分段的数量与占比 |
| 年代倾向 | 以歌单最新年份为基准，近五年（含）内的新歌占可辨年份比例；最集中的年代及占比；年代跨度 |
| 重复艺人与谱系 | 艺人数、重复出现人数、出现最多的艺人；重复艺人覆盖多少曲目 |
| 集中度线索 | 第一艺人覆盖的曲目比例、前 5 位重复艺人合计覆盖率——用来判断「核心趣味 / 外围试探」，不是结论 |
| 专辑集中度 | 网易云来源可读取专辑；统计专辑数、重复专辑数、重复专辑覆盖率与出现最多的专辑 |

这些数字**不会**被当作结论：它们只是证据底子。**流派与语种**没有平台标签，由模型依据真实曲目、艺人、专辑、音乐史知识分类汇总（不确定归「其他／难以归类／未知」）；`charts.genres` 是互斥主流派，`genreHierarchy` 只做层级展示、不重复计数；`charts.languages` 区分演唱语言与艺人地区，不只凭国籍推断。

> **不再计算「排列走向」**，不比较开头/结尾谁新谁旧：歌单顺序只是索引，不是分析主线。报告按审美维度组织：喜欢什么 → 喜欢多深 → 核心与暗流 → 边界。
>
> TXT 默认格式没有发行年份，也没有专辑：页面会明确写出，只依据艺人、标题与曲目线索分析，不编造年代或专辑。

### 2）提示词：个人音乐审美分析引擎｜Mobile Edition（`earscope-prompt-1.4`）

模型收到的不是「统计表」，而是「数据底稿 + 全部曲目 + 完整分析引擎」。核心三层：

1. **描述音乐选择**：听什么、喜欢哪些流派与年代、反复选择哪些艺人，以及不同维度的构成。
2. **解释审美机制**：跨流派、跨年代、跨艺人寻找共同审美特征——声音空间、音色设计、密度、节奏与和声、人声表达、录音制作观念、结构展开。
3. **形成审美侧写**：在可靠事实与审美判断上，写出具有个人辨识度的画像。

- **数据与解释严格分离**：事实 → 判断 → 解释；不把第三层解释伪装成客观统计事实。
- **流派三级分类**：一级（Rock / Electronic / Jazz…）→ 二级（Shoegaze / Ambient / Free Jazz…）→ 三级（地区场景、历史分支、细分风格）；主流派互斥，交叉属性另列，不熟悉的作品不强行分类。
- **六个审美维度**：声音审美、旋律与结构审美、情绪与表达审美、艺术家与创作个性、音乐史与文化意识、审美边界。
- **审美结构**：核心趣味 / 延伸趣味 / 独立趣味；2–4 条隐性审美线索（每条含音乐事实、具体作品、跨作品共同点、审美解释、适用边界，并至少一处反例）；2–3 条真实张力，不强行统一所有作品。
- **具体到子类型与语汇**：拒绝停在「爵士 / 摇滚 / 电子」大类，要追问标准曲还是自由爵士、冷调还是热调、复古还是当代、人声还是器乐、泛听还是某支脉纵深。
- **成稿约束**：3–4 章、每章 180–260 字、每章承担一个主要任务并至少分析 2–3 首作品；3 条亮点；2 条审美留白（不把缺失等同于厌恶）；只允许引用方括号编号；前端逐条回对真实曲目，越界引用剔除。
- **最后一大段点评（`finalReview`）**：400–700 字、一整段连续文字，不分点、不写小标题；以资深乐评人／编辑口吻收束数据、流派、三个趣味层、隐性线索与边界，给整份画像一个有观点、有证据、有温度的最终判断；必须优先写完整，不能三两句话带过。

### 3）报告页面模块（细线编辑排版，不是卡片墙）

**头部画像**（标题、原型、本质句、关键词、统计）→ **歌单概况**（摘要 + 3–5 条观察）→ **数据底稿**（年代 / 重复艺人 / 集中度 / 专辑）与 **数据图表**（年代、主要流派、语种、重复艺人、流派层级，均为纸面细线条形 + 一句编辑解读）→ **流派分析** → **审美画像**（5–6 个维度证据强度 + 核心 / 延伸 / 独立趣味）→ **隐性暗流** 与 **内在张力** → **审美章节** → **值得重听** → **审美留白** → **编辑点评**（一大段 400–700 字）→ 收尾。

没有圆角白盒、没有阴影、没有卡片栅格；图表与模块用留白、细线和行文区分。不显示抽样/完整性警告。

---

## 歌单解析：两条入口

### ① 直接粘贴网易云链接（零配置）

1. `/playlist/detail?id=…` → 歌单名、`trackCount`、全量 `trackIds`。
2. `/playlist/track/all?id=…&limit=1000&offset=…` → 每页 1000 首、3 页并发。
3. 按 `trackIds` 还原顺序并逐首核对；同时读取每首歌的发行年份、专辑与时长，用于数据底稿。
4. 全部取回的曲目都进入分析，**不抽样**；超过模型上下文会明确报错并提示换大上下文模型，不会偷偷只送一部分。

公开镜像来自 [CloudMusicFree](https://github.com/Wang-Anyi/CloudMusicFree) 的故障转移列表（`zm.wwoyun.cn`、`neteaseapi.0721play.icu` 等）；分页思路参考 [PlaylistBoard](https://github.com/yujianxi666/PlaylistBoard)。它们不是网易云官方接口，可能限流或失效。

- 镜像全部失败时：小歌单回退 Meting；若 Meting 返回 1000 首，则明确报错，不拿截断结果冒充完整。
- `163cn.tv` / `163cn.com` 短链先经 Microlink 展开；直链不需要 Microlink。
- 其他平台会得到明确引导：去 GoMusic 下载 TXT，回来上传。

### ② GoMusic TXT（解析不可用或不是网易云时）

1. 打开 [GoMusic 公共站](https://music.unmeta.cn/)，粘贴同一歌单链接。
2. 保持默认格式「**歌名 - 歌手**」，下载 TXT（分批下载时可合并成一个文件，或上传其中一批）。
3. 回到应用，切到 **GoMusic TXT** → 「选择 TXT 并生成」；也可以从解析错误面板直接点「上传歌单 TXT」。
4. 文件名即歌单名；默认「歌名 - 歌手」，多位歌手用 ` / ` 分隔；也接受仅歌名的行。整段 UTF-8 / UTF-16 BOM 均可，GB18030 会自动尝试。
5. 单文件上限 8 MB / 30,000 行；TXT 只在本机读取，全部行进入分析。

TXT 不含发行年与专辑，因此**年代分布 / 年代倾向 / 专辑集中度**在这条路径上不可计算；报告会如实说明，只做基于艺人、标题与曲目线索的分析。

---

## 模型接口：只有 DeepSeek 与 OpenAI

- **DeepSeek**：固定 `https://api.deepseek.com/v1`，默认模型 `deepseek-chat`。
- **OpenAI API**：固定 `https://api.openai.com/v1`，默认模型 `gpt-4o-mini`。
- 设置里只需选服务商、填 **API Key**；**没有模型名称输入框**，模型随服务商自动确定。可点「测试模型连接」。
- 仅支持这两家；没有 API 地址输入、没有通义/硅基/OpenRouter/自定义。
- 请求：`stream: true`、`max_tokens: 8192`；不强行发送 `temperature`；`max_tokens` 不受支持时自动重试一次 `max_completion_tokens`。流式空闲 75 秒、整体 300 秒上限；可取消。
- 错误映射：401 / 403 / 404 / 429 / 上下文超限 / 截断 / 空响应 / 网络或跨域等；**不在错误中回显 API Key**。

---

## 设置里剩下什么

1. **模型接口**：DeepSeek / OpenAI 二选一、API Key、连接测试。
2. **分析视角**：均衡侧写 / 声音本体 / 情绪地理 / 文化坐标；只改重心，不放松数据与证据要求。
3. **提示词与证据规则**：可展开当前视角的完整 system prompt（`earscope-prompt-1.4`）。
4. **本机数据**：在此设备保存 API Key、清除本机数据（内联确认）。

没有「歌单解析」配置区——两种来源在首页直接选。没有「解析已内置 / 仅存本机」这类说明句。

---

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

## 部署到 GitHub Pages

仓库：`https://github.com/cabin-w/DAYINXISHENG`；启用 Pages 后地址为 `https://cabin-w.github.io/DAYINXISHENG/`。

- **`main`**：源码 + CI（`.github/workflows/ci.yml`：单测 → 构建 → E2E，不负责部署）。
- **`gh-pages`**：已经构建好的纯静态站点（`dist/` 内容 + `.nojekyll`），可直接发布，无需等待构建。

**发布步骤**：打开仓库 **Settings → Pages → Build and deployment → Source**，选 **Deploy from a branch**，Branch 选 **`gh-pages` / (root)**，点 **Save**。约 1 分钟后访问 `https://cabin-w.github.io/DAYINXISHENG/`。

`vite.config.ts` 使用 `base: './'`，项目子路径无需改配置；无需任何 Secrets。

---

## 测试与验收

- `pnpm check`：TypeScript strict，0 错误。
- `pnpm test`：**11 个文件、112 个单测**通过。`prompt.test.ts` 锁定新引擎：身份与三层任务、数据与解释分离、三级流派分类、六大审美维度、核心/延伸/独立趣味、隐性线索、新 JSON 合同、曲目引用与事实边界。`report.test.ts` 验证新合同归一化：证据回对 / 越界剔除、年代与艺人图表以数据底稿为准、主流派百分比合计 100、维度分与 confidence 归一、缺失模块回退。`dataBrief.test.ts` 验证年代倾向、艺人/专辑集中度、缺年份/缺专辑不编造；`txtPlaylist.test.ts` 覆盖 TXT 解析 / 11,000 行；`builtinParser.test.ts` 18 项覆盖分页、镜像、Meting、短链、取消。
- `pnpm test:e2e`：**8 条旅程**全部通过：
  1. 首页「大音希声 / DA YIN XI SHENG / 从声音中描摹审美的脉络」、两条入口、移除示例报告、页脚 GitHub（cabin-w）/ 基于 GoMusic 与 CloudMusicFree / MIT-NC、TXT 与模型字体统一；**极简主义样本卡片 1:1**（250px 高、38px/300 标题、11px/.2em 小字、斜体副句、12px 下划线链接，尺寸/字重/字距/颜色逐项断言）；
  2. 设置只有 DeepSeek 与 OpenAI、无模型名称字段、连接测试、Key 显隐、记住 Key、清除数据；
  3. 内置网易云：直链 26 首、短链、1205 首分页全量送模、数据底稿统计年代/艺人/专辑集中度（不按新旧排列）、完整新报告模块（概况 / 图表 / 流派 / 画像 / 暗流 / 章节 / 重听 / 留白）、QQ 链接 → GoMusic TXT 引导；
  4. 从错误面板上传 TXT（180 首完整分析）→ 数据底稿无年份说明 → 导出 / 剪贴板 → 刷新 / 续读 → 坏文件提示；
  5. 坏 JSON 重试复用缓存歌单（不重复解析）、401 不泄漏 Key；
  6. 流式取消不产生报告；
  7. 主题持久化、1440 桌面无横向溢出；
  8. axe-core：首页 / 设置 / 报告页面 WCAG 2.2 A/AA + best-practice **0 violations**。
- **真实大歌单验证**（浏览器 + 真实公开镜像 + 本地 mock LLM）：2018 首约 5.2 秒；11,000 首约 17.8 秒、11 页、0 缺失；6,759 / 6,769 首歌单取回 6,759 首，全部进入分析。
- **未用真实 API Key 调用真实模型**：模型侧由同协议 mock 覆盖（SSE / 非流式 / 重试 / 超时 / 取消 / 坏 JSON / 401）；提示词、数据底稿与引用回对由单测与 E2E 覆盖。
- **响应式 / 自动无障碍**：320–1440 px 无横向溢出；axe 0 violations。
- **构建体积**：CSS 约 202 KB（gzip 71 KB）、JS 约 388 KB（gzip 128 KB）；仅自托管 Noto Serif SC；无 Instrument Serif、无装饰斜体数字。

---

## 已知边界

- **内置解析依赖公开社区镜像**：来自 CloudMusicFree 列表，非官方接口，可能限流或下线；大歌单全失败时会明确报错。
- **其他平台需 TXT**：内置只覆盖网易云；QQ 音乐、汽水、酷狗、酷我、咪咕、千千、波点请用 GoMusic 下载 TXT 上传。
- **TXT 没有发行年与专辑**：无法做年代分布/年代倾向/专辑集中度统计；提示词与页面都会明确说明。要完整数据底稿请用网易云链接。
- **完整分析受模型上下文限制**：不抽样；曲目多时 prompt 可能超出模型窗口，请换更大上下文模型。TXT 上传不会减少 token 数。
- **短链依赖 Microlink**：配额可能用尽；失败时粘贴完整链接或改用 TXT。
- **数据底稿只覆盖可计算项**：年代、艺人与专辑来自元数据；流派分布、流派层级、语种与情绪线索是模型基于曲目、艺人与音乐史知识作出的分类判断，不是平台标签，存在估计误差；不确定项应归入「其他 / 难以归类 / 未知」。
- **模型可能出错**：报告是审美侧写，不是心理诊断、事实百科或对人的定义；前端只保证「被引用的曲目一定来自歌单」。
- **API Key 在浏览器**：适合个人设备；localStorage 不是加密。
- **只保留最近一份报告**：靠 Markdown / 摘要 / PDF 分享。
- **真机 iOS Safari 帧率未实测**：Windows Chromium / Edge 完成 E2E；Safari 关键风险按调研规避并兜底。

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
├─ public/ · .github/workflows/deploy.yml · LICENSE (MIT-NC) · README.md
```

---

## 基于与协议

本项目以 **MIT-NC**（[MIT License + 非商业限制](LICENSE)）发布：可自由用于个人、学习与非商业项目；未经版权人事先书面许可，不得商用。第三方组件与服务保持各自许可。

**基于**

- **[GoMusic](https://github.com/Bistutu/GoMusic)**（MIT）— 没有它，就没有「去 GoMusic 下载 TXT」这条兜底路径；[公共站](https://music.unmeta.cn/) 与开源代码都属于原作者。
- **[CloudMusicFree](https://github.com/Wang-Anyi/CloudMusicFree)** — 内置解析的公开 NeteaseCloudMusicApi 镜像列表来自其公开故障转移列表；另一个真正用到的解析来源。
- **[PlaylistBoard](https://github.com/yujianxi666/PlaylistBoard)** — `trackIds → 分批详情` 的完整性思路参考。
- **Meting** 公开镜像（`api.injahow.cn`、`api.i-meto.com`）与 **Microlink** — 小歌单回退与短链展开的第三方公开服务，非本项目运营。
- **Noto Serif SC**（OFL 1.1）、**Lucide Icons**（ISC）、React / Vite 等依赖。
- 设计系统：[`src/styles/minimal.css`](src/styles/minimal.css) 与 [`public/style-sample.html`](public/style-sample.html)；提示词设计：[`docs/prompt-engineering.md`](docs/prompt-engineering.md)。

示例歌单中的歌曲、歌手与专辑名称归各自权利人所有；不包含音频。本项目是独立前端实验，与网易云音乐、QQ 音乐、GoMusic、CloudMusicFree、PlaylistBoard、Meting 或任何模型服务商没有官方关联。
