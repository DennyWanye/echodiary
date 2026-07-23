<!-- last-calibrated: 8150cf7 -->

# 回声日记（EchoDiary）架构基线

> 状态：greenfield 设计基线（尚无代码，本文档是实现的依据而非事后描述）。
> 对应验收标准：`../acceptance.md`（唯一真相来源）。

## 1. 系统总览

方式 A：Web 软件模拟一台"语音树洞"设备。单仓库、前后端分离开发、演示时后端可托管前端构建产物，一条命令起服务。

```
浏览器（Chrome 桌面）
│
├── client/  Vite + React + TypeScript        —— 设备模拟前端
│     │  Web Speech API（浏览器内语音转写，文字输入兜底）
│     ▼
└── server/  Node + Express + TypeScript       —— 后端 API 层
      ├── services/llm.ts    OpenAI 兼容客户端 → 用户中转站（BASE_URL/API_KEY/MODEL 环境变量）
      └── services/store.ts  better-sqlite3 → data/echodiary.db（持久化）
```

关键原则：
- **密钥只在后端**（AC-10）：前端永不接触中转站 key；所有 AI 调用经 `server`。
- **设备状态机是前端核心（五态）**：`idle / listening / thinking / responding / error`，状态灯与小屏由同一状态机驱动（AC-1/AC-11）。转移规则：
  - `idle → listening`（按下按钮）；`listening → thinking`（松开提交）；`thinking → responding`（收到首 token）；`responding → idle`（流结束）。
  - 任一请求失败/超时/流中断 → `error`（状态灯红色慢闪，小屏显示友好提示+重试按钮）；`error → thinking`（点重试）；`error → idle`（放弃）。
  - AC-1 验收的"四态随流程切换"是五态机的正常路径子集，error 为 AC-11 的异常路径态。
- **AI 回应走 SSE 流式**：小屏逐字显示（AC-3 "逐步显示"）。**超时锚点=首 token 15s**：15s 内无首 token 即报错；流中途断开（已进入 responding）同样进入 `error`，重试走"重新生成"语义（见 §3）。
- **SSE over POST 的实现约束**：原生 `EventSource` 仅支持 GET，前端必须用 `fetch` + `ReadableStream` 手工解析 SSE（`api/client.ts` 的既定职责，写 plan 时不得改用 EventSource）。

## 2. 前端模块（client/）

| 模块 | 职责 |
|------|------|
| `src/machine/deviceState.ts` | 设备状态机（五态 + 转移规则，见 §1；含文字提交的 `idle → thinking` 直达转移），唯一状态来源 |
| `src/components/DeviceShell.tsx` | 设备外壳：拟物布局，容纳按钮/状态灯/小屏 |
| `src/components/StatusLight.tsx` | 状态灯：五态颜色/呼吸动画（error 为红色慢闪，见 §1） |
| `src/components/DeviceScreen.tsx` | 小屏：引子展示、转写回显、AI 回应打字机效果、错误态；屏幕 max-height 400px，超长内容在 `.screen-primary` 内滚动（TC-16 修复） |
| `src/components/TalkButton.tsx` | 按住说话按钮（pointerdown/up），不支持语音时切换为开始/结束点击 |
| `src/hooks/useSpeech.ts` | Web Speech API 封装：兼容检测、interim 结果、失败回调（AC-2） |
| `src/components/TextInputFallback.tsx` | 文字输入兜底组件：语音不可用/失败/用户主动切换时，在 Home 设备屏下方渲染输入框，走与语音相同的提交链路（AC-2） |
| `src/api/client.ts` | 后端 API 封装（fetch + ReadableStream 手工解析 SSE） |
| `src/pages/Home.tsx` | 设备主页（核心闭环：说→回应→续说→保存）；**超时收尾**：会话 open 且空闲 3 分钟，前端自动调用 finish（AC-5） |
| `src/pages/History.tsx` | 日记回顾列表 + 详情（AC-6）；空态引导文案由本页承载；详情内含 `CardPreviewModal` 组件（非独立路由）：生成/预览/确认发布/放弃匿名卡片（AC-8） |
| `src/pages/Share.tsx` | 公开分享页 `/share/:shareId`，无登录（AC-9），独立轻样式；API 返回 404 时渲染友好"卡片不存在"页 |

路由：React Router。`/`（设备）、`/history`、`/share/:shareId`。卡片预览是 History 详情内的弹层组件，无独立路由。

## 3. 后端模块（server/）

| 模块 | 职责 |
|------|------|
| `src/index.ts` | Express 装配、静态托管 client 构建产物、错误中间件 |
| `src/routes/diaries.ts` | 日记会话 CRUD + 消息追加 + AI 回应（SSE） |
| `src/routes/cards.ts` | 匿名卡片生成/发布 |
| `src/routes/share.ts` | 公开分享读取（只回卡片字段，绝不回原文，AC-9/隐私） |
| `src/routes/misc.ts` | `/api/daily-prompt`（当日引子，按日缓存 AC-7）、`/api/health` |
| `src/services/llm.ts` | OpenAI 兼容 chat：`respond()`（倾听回应+追问，流式）、`anonymize()`（去标识化改写，JSON 输出）、`dailyPrompt()` |
| `src/services/store.ts` | better-sqlite3 数据层（同步 API，演示规模足够） |
| `src/prompts.ts` | 三类系统提示词集中管理（倾听者人设 / 匿名改写规则 / 引子生成） |

### REST API 一览

| 方法 & 路径 | 用途 | 对应 AC |
|---|---|---|
| `POST /api/diaries` | 开启一次日记会话 | AC-3/4 |
| `POST /api/diaries/:id/messages` | 追加用户内容，返回 SSE 流式 AI 回应；user 消息先落库，assistant 回应**流完成后**落库 | AC-3/4/5/11 |
| `POST /api/diaries/:id/retry` | **重新生成**：不追加任何 user 消息，基于已落库消息重跑最后一轮 AI 回应（SSE）；若上次已存下 assistant 消息则覆盖之。错误重试一律走此端点，杜绝重复落库 | AC-11 |
| `POST /api/diaries/:id/finish` | 结束会话（幂等；由"存好了"按钮或前端 3 分钟空闲计时触发） | AC-5 |
| `GET /api/diaries` / `GET /api/diaries/:id` | 列表（倒序）/ 详情 | AC-6 |
| `POST /api/diaries/:id/card` | 生成匿名卡片（同一日记重复调用覆盖其未发布卡片记录——UPSERT，不累积）；"放弃"= 前端丢弃预览，未发布卡片无 share_id、对外不可见，无需删除端点 | AC-8 |
| `POST /api/cards/:id/publish` | 发布卡片 → 生成 `share_id`（nanoid） | AC-9 |
| `GET /api/share/:shareId` | 公开读取卡片（标题+匿名文本，无原文/无日记 id 反查）；不存在返回 404 JSON | AC-9 |
| `GET /api/daily-prompt` | 当日开口引子（同日缓存于 DB） | AC-7 |

### 数据模型（SQLite）

```sql
diaries(id TEXT PK, status TEXT open|finished, created_at TEXT)
messages(id TEXT PK, diary_id FK, role TEXT user|assistant, content TEXT, created_at TEXT)
cards(id TEXT PK, diary_id FK, title TEXT, content TEXT, share_id TEXT UNIQUE NULL, published_at TEXT NULL, created_at TEXT)
daily_prompts(date TEXT PK, content TEXT)
```

## 4. AI 集成

- 客户端库：`openai` npm SDK，`baseURL` 指向用户中转站（OpenAI 兼容），`OPENAI_API_KEY`/`OPENAI_BASE_URL`/`LLM_MODEL` 环境变量注入（`.env`，示例 `.env.example`）。
- 三个 AI 能力共用一个客户端、不同系统提示词：
  1. **倾听回应**（流式）：人设=温和的倾听者；约束=贴合细节、不说教、不诊断、结尾恰好一个开放追问；极短/无意义输入时诚实引导（场景 S-5）。
  2. **匿名改写**（非流式，要求纯 JSON `{title, content}`）：去除/泛化人名、公司、地点等，保留情绪与故事内核（场景 S-4）。**解析兜底**：先剥离 markdown 围栏/前后杂文再 `JSON.parse`；仍失败则自动重试一次（提示词追加"只输出 JSON"）；再失败返回 502，前端弹错误提示可重新生成。
  3. **每日引子**（非流式）：一句开口引子，落库当日缓存。
- 失败与超时：**首 token 15s 超时**；失败/超时/流中断 → SSE 发 `error` 事件 → 前端进入 `error` 态（小屏错误提示 + 重试按钮），重试调用 `/retry` 端点（重新生成语义），已录入内容留在会话中（AC-11）。
- **思考型模型适配**（实现期新增，验收于 TC-C0）：qwen 系模型按模型名下发 `enable_thinking:false`；流式路径带 `<think>…</think>` 状态化过滤器、非流式路径 `stripThink`，双保险防思维链上屏。模型经 `.env` 的 `LLM_MODEL` 配置（当前 ali-qwen3.5-flash），可随时更换。
- STT 探测：开发期用 `GET {BASE_URL}/v1/models` 探测中转站有无 whisper 类模型；有则加 `POST /api/stt`（前端录音上传兜底），无则文字输入兜底即达 AC-2。**该决策在 phase-1 plan 中以探测结果落定。**

## 4b. v2 增量（AC-12~16，2026-07-22）

| 能力 | 承载 |
|------|------|
| 双表盘（AC-12） | `client/src/components/themes/{OrbDevice,TapeDevice}.tsx` + `themes.css` + `DeviceThemeProps.ts`；选择存 localStorage `echodiary-theme`。原 DeviceShell/DeviceScreen/StatusLight/TalkButton 四件套已删除（原型择优转正，决策留档 `plans/voice-diary/prototype-verdict.md`） |
| 设备开口说话（AC-13） | `client/src/hooks/useTts.ts`（speechSynthesis，中文 voice 优选，开关存 `echodiary-tts`）；流结束即开口，speaking 状态驱动表盘动效 |
| 打字机节奏（Task 12 补齐） | `client/src/hooks/useTypewriter.ts`：到达与显示解耦，~30ms/字、积压自动加速；`responding` 保持到铺完才转 idle |
| 每周回声（AC-14） | 表 `weekly_echoes(week_start PK, content, diary_count, created_at)`；`GET/POST /api/weekly-echo`（同周 UPSERT，无日记 409）；`WEEKLY_PROMPT`；UI `pages/WeeklyEchoModal.tsx` |
| 情绪光谱（AC-15） | `diaries` 增列 `mood_color/mood_label`（启动迁移）；`services/mood.ts` 在 finish 与惰性收尾后 fire-and-forget 分类（幂等、吞错）；`GET /api/mood-today`；UI `client/src/mood.ts` 调色板 + 历史色条 + 光球 idle 染色 |
| 倾听人格（AC-16） | `prompts.ts` 的 `listenerPrompt(persona)`（friend/roast/quiet）；`/messages` 与 `/retry` 接受 `persona`；选择存 `echodiary-persona`。roast 含【最高优先级】低落输入自动收敛规则与人身标签禁例 |

## 4c. v3 增量（AC-17~20，2026-07-22）

| 能力 | 承载 |
|------|------|
| 三引擎语音（AC-17） | `client/src/tts/{types,relayProvider,speechProvider,webSpeechProvider,index}.ts`——TTS 抽象为 `TtsProvider`，`index.ts` 为组合器 + 引擎选择存储（`echodiary-tts-engine`，realtime/speech/browser，选中引擎不可用时按 realtime→speech→browser 回退）。**① 实时神经**：后端网关 `server/src/services/realtimeTts.ts` `POST /v1/realtime/client_secrets` 取临时票→WSS `session.update`(GA-schema `type:'realtime'`)→**等 `session.updated` ack 再发 `response.create`**（消除首音频竞态，6/6 稳定 4–7s）→PCM16 24k base64 帧；`routes/tts.ts` 的 `GET /tts` 以 SSE 下发，前端 `relayProvider` Web Audio 逐帧无缝排程播放。她→Serena、他→Harvey（中转站 2026-07-23 放出 11 音色 + `GET /v1/realtime/voices` 发现接口；服务端直连已免 Origin 头）。**② 一次性神经**：`services/speechTts.ts` 代理 `POST /v1/audio/speech`(CosyVoice，按字符计费)，`GET /tts/speak` 回整段 mp3，前端 `speechProvider` 用 `<audio>` 一次播放，她→longanwen_v3、他→longcheng_v3。**③ 浏览器** speechSynthesis（她=美嘉、他=Reed）。`GET /tts/status` 报 `{realtime,speech,voices}` 供前端探测。见 `docs/relay-handoff-tts.md` |
| 自定义人格（AC-18） | `prompts.ts` 的 `customListenerPrompt(desc)`：用户描述设定风格，包裹在**优先级更高的护栏**内（低落必先温和承接、不诊断、不辱骂、长度与单一问号约束）；`sanitizePersonaDescription` 拒绝注入句式（→400）。`respond` 第三参传描述；`/messages`、`/retry` 接受 `personaDescription` |
| 塔罗画像（AC-19/20） | 表 `tarot_readings(drawn_date PK, payload, ...)` 同日 UPSERT；`TAROT_PROMPT`（14 固定原型键、第二人称、必引日记）+ `drawTarot`（3 张校验、archetype 合法不重复、重试）；`GET/POST /api/tarot`（<2 篇 409）。前端 `pages/Tarot.tsx` 五阶段仪式 + `components/TarotCardFace.tsx` 14 手绘 SVG + `tarotArchetypes.ts` 前后端共享契约 |

## 5. 关键取舍（面试文档素材）

- **better-sqlite3 而非 JSON 文件**：真实数据层更有说服力，同步 API 免去演示规模下的异步复杂度；风险=原生模块安装，兜底=lowdb（接口在 store.ts 内收敛，可替换）。
- **浏览器 Web Speech 优先而非后端 Whisper**：零额外依赖、延迟低；风险=依赖 Google 服务在国内不稳，兜底=文字输入（+可选后端 STT）。
- **SSE 而非 WebSocket**：单向流足够，实现/调试成本低。
- **单用户无账号**：作业范围明确排除，分享页以不可枚举的 nanoid share_id 保护。
- **前端状态机集中管理**：设备感的核心是"状态灯/小屏/按钮联动"，集中状态机避免 UI 状态错乱。

## 6. 已知约束与技术债（设计期声明）

- 无鉴权：`/api/*` 本地演示假设单用户，公网部署需加最小鉴权（明确不在范围）。
- Web Speech API 在非 Chrome/离线环境不可用——已用文字输入兜底覆盖验收。
- SQLite 单文件并发写入弱——演示规模无碍。
