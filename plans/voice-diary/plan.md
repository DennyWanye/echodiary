<!-- plan-status: finalized -->
# Plan：回声日记 EchoDiary（方式 A 软件模拟设备）

> 依据：`../../acceptance.md`（AC-1~AC-11、S-1~S-5）+ `../../ARCHITECTURE/ARCHITECTURE.md`（五态状态机、REST API、数据模型均以架构文档为准，本 plan 不复述只引用）。

## 主要矛盾

**决定成败的核心问题：AI"倾听者"体验是否成立** —— 即（a）回应质量：贴合细节、温和、恰好一个追问、不说教不诊断（S-1~S-3 的 quality_bar 全押在提示词上）；（b）设备感联动：按住说话→状态灯→流式上屏的节奏是否顺滑（作业评的是"AI 硬件交互原型"，不是 CRUD）。其余（存储、路由、历史页）都是低风险标准件。因此：提示词设计与 SSE/状态机联动排最前调研、最早联调、留最多打磨时间。

**头号进度风险：中转站凭据与模型契约未验证** —— 它是当前唯一能让全盘停摆的因素（体验质量是"成败矛盾"，凭据是"停摆风险"，两者并列管理）。对策：
- **Mock-first 开发**：`LLM_MOCK=1` 时 `llm.ts` 三个函数（respond/anonymize/dailyPrompt）全部在接口层出桩（respond 桩按 50ms/token 吐固定回应流，anonymize 桩返回固定 JSON），Task 4~12 全部允许在 mock 下开发与验证，不等凭据。**故障注入**：`LLM_MOCK=stream-error` 时 respond 吐 2 个 token 后抛流中断（Task 9 stream 类错误演练用）；`LLM_MOCK=timeout` 时首 token 挂起 16s（超时路径用）。
- **真模型重验清单**（凭据到位后必须回补，勾完才算对应任务真正收口）：① Task 3 三函数真调 smoke；② Task 4 curl SSE 真流；③ S-1 输入的端到端价值 smoke；④ phase-4 的 S-1~S-5 全场景（本来就要求真模型）。
- 提示词按"弱服从模型"标准写、anonymize 解析兜底、模型名 env 可切换。
- **Plan B**：若凭据两天内不到位，升级提醒用户；mock 下完成全部开发与视觉打磨，重验清单顺延，不阻塞工期。

## 最佳实践调研结论（含本项目适配分析）

| 问题 | 业界常规 | 本项目适配分析 | 决定 |
|------|----------|----------------|------|
| LLM 流式传输 | SSE（单向）或 WebSocket（双向） | 仅需服务器→客户端单向流；原生 EventSource 不支持 POST body，需 fetch+ReadableStream 手工解析（架构 §1 已定），错误经流内 `event: error` 传递 | SSE over POST，fetch 手工解析 |
| 浏览器语音识别 | Web Speech API（Chrome 内置）或录音上传后端 STT | 免 key、零延迟启动，适配"按住说话"（continuous+interimResults，松开 stop）；风险=国内依赖 Google 服务不稳 → 已定文字兜底 + 中转站 STT 探测（执行期 Task 13 落定） | webkitSpeechRecognition + 兜底 |
| 倾听型 AI 提示词 | 人设+行为约束+格式约束+少样本 | 弱服从模型需要"硬格式约束"（字数、追问数量）而非风格描述；禁说教/禁诊断必须显式列反例；极短输入（S-5）单列规则而非依赖模型自觉 | 系统提示词含：人设、5 条行为规则、格式约束（≤120 字 + 恰好 1 个追问）、S-5 分支规则 |
| 结构化输出（匿名卡片） | JSON mode / function calling | 中转站不保证透传 response_format → 不依赖；手工约束"只输出 JSON"+剥围栏+失败重试一次（架构 §4 已定） | 提示词约束 + 解析兜底 |
| 本地持久化 | SQLite / JSON 文件 | better-sqlite3 同步 API 消除演示规模下的异步复杂度；原生模块在 Node 25 + macOS arm64 有预编译风险 → Task 2 安装失败即换 lowdb（store.ts 接口收敛，上层无感） | better-sqlite3，lowdb 兜底 |
| 前端状态机 | XState / 手写 reducer | 五态一维状态机，XState 属过度设计 | 手写 TS reducer + 类型化转移表 |
| 前后端脚手架 | Turborepo / npm workspaces / 平铺 | 7 天单人项目，monorepo 工具纯开销 | 平铺 `client/` + `server/`，根 package.json 用 concurrently 起两端 |

## 文件影响清单（全部新建）

| 文件 | 职责 |
|------|------|
| `package.json`（根） | scripts：`dev`（concurrently 双起）、`build`、`start`（server 托管 client/dist） |
| `server/package.json`, `server/tsconfig.json` | Express + TS，tsx 运行 |
| `server/src/index.ts` | 装配、静态托管、错误中间件 |
| `server/src/env.ts` | env 读取校验（OPENAI_BASE_URL/OPENAI_API_KEY/LLM_MODEL/PORT；可选 LLM_MOCK——为真时前四项不强制） |
| `server/src/services/store.ts` | SQLite 数据层（4 表 + DAO） |
| `server/src/services/llm.ts` | respond 流式 / anonymize / dailyPrompt，首 token 15s 超时 |
| `server/src/prompts.ts` | 三类系统提示词 |
| `server/src/routes/{diaries,cards,share,misc}.ts` | 架构 §3 的 9 个端点 |
| `client/`（Vite react-ts） | 见架构 §2 模块表（deviceState / DeviceShell / StatusLight / DeviceScreen / TalkButton / TextInputFallback / useSpeech / api/client / Home / History+CardPreviewModal / Share） |
| `.env.example`, `.gitignore` | 配置模板；忽略 .env、data/、node_modules、dist |
| `scripts/probe-models.mjs` | 探测中转站 /v1/models（选 STT 与默认对话模型用） |

## 任务清单（按依赖排序）

### Task 1 — 脚手架与工具链  [支撑全部 AC]
- 新建：根 `package.json`、`.gitignore`、`.env.example`；`server/`（express、openai、better-sqlite3、nanoid、tsx、typescript）；`client/`（`npm create vite@latest client -- --template react-ts`，加 react-router-dom）。
- 根 scripts：`dev` = concurrently 起 `server(tsx watch, :3001)` + `client(vite, :5173, proxy /api→3001)`；`start` = server 托管 `client/dist`。
- 验证：`npm run dev` 双端起动；`curl :3001/api/health` 返回 `{ok:true}`；client 首页可开。
- 依赖：无。

### Task 2 — store.ts 数据层  [AC-5/6/8/9]
- 按架构 §3 数据模型建 4 表（`CREATE TABLE IF NOT EXISTS`，启动时执行）。
- DAO：`createDiary/getDiary/listDiaries(倒序)/appendMessage/replaceLastAssistant/finishDiary(幂等)/upsertCard/publishCard/getCardByShareId/getDailyPrompt/setDailyPrompt`。
- `replaceLastAssistant(diaryId, content)`：支撑 /retry 覆盖语义——**仅当该日记按序最后一条消息的 role 是 assistant 时**删除它再插入新回应；若最后一条是 user（上次回应未落库的失败场景），**纯追加**、不删任何历史。多轮推演锚定：`[u1,a1,u2,a2,u3]` 上 retry 后 a2 必须原样保留。
- 消息排序规则：`created_at` 存 ISO **毫秒**字符串，读取一律 `ORDER BY created_at, rowid`（防同毫秒 user/assistant 乱序）。
- `upsertCard(diaryId, title, content)`：查 `WHERE diary_id=? AND share_id IS NULL`——有则 UPDATE，无则 INSERT（应用层保证唯一，不依赖 DB 部分索引）。
- **惰性收尾**：`listDiaries` 执行前先跑清理——status=open 且"最后一条消息时间（无消息则 created_at）距今 > 3 分钟"的日记：有消息 → 置 finished；0 消息 → 直接删除。这同时兜住"刷新丢 diaryId 的泄漏会话"，列表永不出现空日记。
- 若 better-sqlite3 安装失败：同签名换 lowdb 实现，其余任务无感。
- 验证：node 脚本调 DAO 全链路 + 重启进程数据仍在；**断言**：`[u1,a1,u2,a2,u3]` 序列上调 `replaceLastAssistant` 后 a2 仍在、新回应在 u3 后；同毫秒双插排序稳定；惰性收尾对 0 消息/有消息 open 日记的两种处置。
- 依赖：Task 1。

### Task 3 — prompts.ts + llm.ts  [AC-3/7/8，S-1~S-5 质量根基]
- `prompts.ts` 三段系统提示词（中文）：
  - **listener**：人设"温和、真诚的倾听者，像深夜愿意听你说话的老朋友"；规则：①回应必须引用用户内容里的具体细节 ②不说教、不给未经请求的建议、不用任何心理学诊断词汇 ③情绪同频（对方开心就一起高兴，不降温）④全长 ≤120 字 ⑤结尾恰好一个开放式追问，不逼问；**S-5 分支**：若输入极短/无实义（如"啊啊啊"），不要假装听懂，温和承认没听清并邀请多说一点，此时可不带追问。
  - **anonymizer**：任务=把日记改写为可公开匿名卡片；去除/泛化一切可识别信息（人名→关系称谓、公司/学校→"一家大厂/学校"、地名→"城里/家附近"）；保留情绪与故事内核；输出**只有一个 JSON 对象** `{"title": "≤12字", "content": "80-200字"}`，无任何其他文字、无 markdown 围栏。
  - **dailyPrompt**：生成一句 ≤30 字的当日开口引子，口语、具体、不鸡汤。
- `llm.ts`：`openai` SDK，`baseURL=env.OPENAI_BASE_URL`；
  - `respond(history): AsyncIterable<string>` —— `chat.completions.create({stream:true, temperature:0.7})`；用 `Promise.race` 实现**首 token 15s** 超时（超时抛 `LlmTimeoutError`）；首 token 后正常消费流。
  - `anonymize(text): {title, content}` —— 非流式；解析顺序：strip ```json 围栏→找首个 `{...}` 平衡段→`JSON.parse`；失败则追加 user 消息"只输出 JSON 对象，不要任何其他内容"重试一次；再失败抛 `LlmFormatError`（路由层转 502）。
  - `dailyPrompt(): string`。
  - **非流式调用统一超时**：`anonymize`/`dailyPrompt` 走 `AbortSignal.timeout(20_000)`，超时抛 `LlmTimeoutError`（AC-11 的"失败/超时"不限于对话流）。
  - `LLM_MOCK=1`：三函数接口层出桩（见"头号进度风险"节），下游任务开发验证不等凭据。
- 验证：mock 下三函数走通；`.env` 就绪后 node 脚本各调一次真模型（列入"真模型重验清单"①，AC 验收一律真模型）。
- 依赖：Task 1。

### Task 4 — diaries 路由  [AC-3/4/5/11]
- `POST /api/diaries` → `{id}`。
- `POST /api/diaries/:id/messages`（body `{content}`）：user 消息先落库 → SSE 响应头 → `respond()` 流式转发（`event:token` / 结束 `event:done` 带全文）→ **流完成后**落库 assistant。异常（超时/中断/上游错）→ `event:error {message}` 后关流，assistant 不落库。两个加固：①**幂等防重**：若 content 与该日记最后一条 user 消息完全相同且其后无 assistant，则不重插（封死"落库后、SSE 头前崩溃 → 前端判 connect 重发"的毫秒级竞态）；②对 status=finished 的日记放行并置回 open（续写语义，后续由收尾机制再次收口）。
- `POST /api/diaries/:id/retry`：不追加 user 消息；取该日记全部消息重跑 `respond()`（SSE 同上）；完成后 `replaceLastAssistant`。
- `POST /api/diaries/:id/finish`：置 status=finished，幂等（已 finished 直接 200）。
- `GET /api/diaries`（倒序列表：id、created_at、首条 user 消息截断 40 字摘要、status）；`GET /api/diaries/:id`（含全部消息）。
- 验证：curl 脚本走通 创建→messages(SSE 可见 token)→retry(assistant 只有一条)→finish 幂等→列表/详情。**mock 下即可跑；真流版列入重验清单②**。
- 依赖：Task 2、3。

### Task 5 — cards/share/misc 路由  [AC-7/8/9]
- `POST /api/diaries/:id/card`：拼接该日记全部 user 消息 → `anonymize()` → `upsertCard`（同日记覆盖未发布卡片）→ 返回卡片。
- `POST /api/cards/:id/publish`：生成 `share_id=nanoid(10)`，写 published_at，幂等（已发布返回现有 share_id）。
- `GET /api/share/:shareId`：只返回 `{title, content, published_at}`；不存在 → 404 JSON。**响应体白名单，绝不含 diary_id/原文**（AC-9 隐私红线）。
- `GET /api/daily-prompt`：查 `daily_prompts[today]`，无则调 `dailyPrompt()` 落库后返回。
- 验证：curl：card 两次调用只有一条未发布记录；publish 幂等；share 404 与白名单字段；daily-prompt 同日两次调用第二次不打模型（记日志断言）。
- 依赖：Task 2、3。

### Task 6 — client 基础：路由 + api/client.ts  [支撑 AC-2~AC-11]
- React Router 三路由 `/`、`/history`、`/share/:shareId`。
- `api/client.ts`：REST 封装 + `streamMessage(diaryId, content?, {retry}) `：fetch POST → `res.body.getReader()` 手工解析 SSE（按 `\n\n` 分帧、解析 `event:`/`data:`），回调 `onToken/onDone/onError`。**禁用 EventSource**（架构 §1 约束）。
- `streamMessage` 错误回调契约：`onError({phase: 'connect'|'stream', message})`——fetch reject/非 2xx = connect；SSE 帧 `event:error` 或流中断 = stream（Task 9 错误分类的基础设施）。
- 验证：`tsc --noEmit` 过；配合 Task 4（mock 流）在控制台跑通一次流式打印。**AC-10 显式验证**：`vite build` 后 `grep -ri "OPENAI\|sk-" client/dist/` 为空；浏览器 Network 面板确认所有请求仅发往本站 `/api/*`、无鉴权头外泄。
- 依赖：Task 1、4。

### Task 7 — 设备状态机 + 设备组件  [AC-1/11]
- `machine/deviceState.ts`：`type DeviceState = 'idle'|'listening'|'thinking'|'responding'|'error'`；类型化转移表按架构 §1（含 `idle→thinking` 文字直提交、`error→thinking|idle`）；非法转移在 dev 下 console.warn。**状态之外带一个正交上下文** `ctx: { sessionOpen: boolean; lastReply?: string; draft?: string }`——五态机管"设备在干嘛"，ctx 管"屏该显示什么"。
- `StatusLight`：五态样式—idle 暖白呼吸 / listening 青绿常亮微脉冲 / thinking 琥珀快呼吸 / responding 柔蓝流动 / error 红色慢闪（CSS animation）。
- `DeviceShell`：拟物设备面板（圆角矩形"机身"+ 屏幕开孔 + 底部大按钮），页面居中，暗色房间背景衬托设备感。
- `DeviceScreen`：按 状态×ctx 渲染——**idle+sessionOpen=false**：当日引子（拉取失败用静态兜底文案"今天有什么想说的吗？"，AC-7 失败不空屏）/ **idle+sessionOpen=true**：最后一条 AI 回应 + "继续说 / 存好了"引导 / **listening**：interim 转写实时回显 / **thinking**：回显刚提交的完整转写文本 + "…在听"角标（AC-2 "结束后转写文字显示在小屏"的承载点）/ **responding**：打字机上屏 / **error**：友好提示 + 重试/放弃按钮。"存好了"后屏显"已存好，明天见"3 秒 → 切回引子（sessionOpen 复位）。
- `TalkButton`：pointerdown/pointerup（含 pointerleave 视为 up）；`disabled` 于 thinking/responding。
- `TextInputFallback`：输入框+发送按钮；提交走与语音相同回调。
- 验证：Storybook 不引入；用临时 dev 页手动切五态目检灯效与屏内容；`tsc --noEmit`。
- 依赖：Task 6。

### Task 8 — useSpeech  [AC-2]
- 特性检测 `window.webkitSpeechRecognition ?? window.SpeechRecognition`；`lang='zh-CN'`, `continuous=true`, `interimResults=true`；`start/stop` 由按钮按放驱动；聚合 final transcript；`onerror/不支持` → 触发 `fallback` 回调（Home 据此显示 TextInputFallback 并 toast 提示）。**空转写防护**：松开后 final transcript 为空或全空白（含 no-speech error）→ 不发任何请求，回 idle 并屏显"没听清，再试一次或用文字输入"。
- 验证：Chrome 真机说一句中文出转写；拔网/非 Chrome 场景走兜底路径。
- 依赖：Task 7。

### Task 9 — Home 核心闭环  [AC-2/3/4/5/7/11]
- 装配：进页拉 daily-prompt（idle 屏显）；首次提交前 lazy `POST /api/diaries` 建会话；提交（语音 final 或文字）→ `thinking` → streamMessage → 首 token 转 `responding` 打字机 → done 转 `idle`（屏保留最后回应 + "继续说/存好了"引导）；再次按住即续说（AC-4 多轮同会话）。
- "存好了"按钮 → finish → 屏显"已存好，明天见"3s → 回 idle 新会话待命。
- **空闲计时**：`sessionOpen=true` 且状态为 idle **或 error** 持续 3 分钟 → 自动 finish（AC-5 超时收尾；error 下用户走开也收尾）；计时器在任何交互时重置；与 Task 2 服务端惰性收尾构成双保险。
- **error 态与重试的错误分类**（AC-11 关键，两类路径不可混）：
  - **请求未达服务端**（fetch 抛 TypeError/无响应头）：user 消息未落库 → 本地保留 `ctx.draft`，重试按钮**重发 `POST /messages`（带 draft 原文）**；
  - **SSE 已建立后失败**（收到 `event:error` 或流中断）：user 消息已落库 → 重试按钮走 **`POST /retry`**（重新生成，不追加消息）；
  - 判别实现：`streamMessage` 的 onError 回调带 `phase: 'connect' | 'stream'` 标记，Home 据此选路径；两类放弃均回 idle，内容零丢失——stream 类已在库；connect 类放弃后**展示 TextInputFallback 并预填 `ctx.draft`**（语音模式下输入框默认隐藏，此处强制显示）。
  - **404 兜底**：重发 `POST /messages/:id` 若返回 404（0 消息会话已被惰性收尾删除），静默 `POST /api/diaries` 重建会话后携 draft 再发，内容不丢。
- 验证：浏览器全闭环手测两轮对话+保存；刷新后 History 可见；**两类错误路径各演练一次**（kill server 触发 connect 类；mock 桩注入流中断触发 stream 类），断言库内消息数正确、无重复无丢失。
- 依赖：Task 7、8。

### Task 10 — History + CardPreviewModal  [AC-6/8/9]
- 列表（日期倒序、摘要）；空态引导文案"还没有日记，去跟它说说今天吧"。status=open 的日记（惰性收尾窗口内）显示"进行中"角标，不可生成卡片。详情展开完整对话（user/assistant 分侧）。
- `CardPreviewModal`：详情内"生成匿名卡片"按钮 → loading → 预览（标题+文本，卡片视觉样式）→ [重新生成 | 放弃 | 确认发布]；发布成功显示 `/share/:id` 链接 + 复制按钮；`anonymize` 返回 502/超时 → 弹层内错误提示 + "重新生成"按钮（照架构 §4）。
- 验证：含 S-4 类日记走通 生成→重新生成（覆盖）→发布→复制链接。
- 依赖：Task 6、5。

### Task 11 — Share 公开页  [AC-9]
- 拉 `GET /api/share/:shareId`；渲染匿名卡片（标题、正文、"来自一位匿名朋友的今天"页脚）；404 → 友好"这张卡片不存在或已收回"。
- 验证：有效/无效 shareId 两条路径；view-source 与 Network 面板确认响应不含原文字段。
- 依赖：Task 6、5。

### Task 12 — 视觉与动效打磨  [美观流畅硬性要求]
- 统一暗色主题+设备拟物细节（机身质感、屏幕辉光、按钮按压反馈）；状态切换 CSS 过渡；打字机节奏（~30ms/字，token 到达快于消费时批量吐出）；移动端不做适配承诺（Chrome 桌面为基准）。
- 验证：五态过渡目检无跳变；核心闭环录一遍屏自查节奏。
- 依赖：Task 9、10、11。

### Task 13 — 中转站探测 + STT 决策落地  [AC-2 收尾、技术前提]
- **前置（进入 Task 3 验证前执行）**：用户提供 `.env` 后跑 `scripts/probe-models.mjs`：GET `{BASE_URL}/v1/models` 列出模型；人工圈定 `LLM_MODEL`；grep whisper/asr/transcribe 类模型。
- **STT 定位为加分项，非验收依赖**：AC-2 的验收兜底是文字输入，探测结果只决定"要不要加分"。若命中 STT 模型且工期允许（Task 12 完成后仍有余量）才实现，规格如下（不留"到时候再看"）：前端 `MediaRecorder`（`audio/webm;codecs=opus`，上限 60 秒）→ `POST /api/stt` multipart 字段 `file` → 后端 `audio.transcriptions.create({model: 探测所得, file})`（OpenAI 兼容接口接受 webm/opus）→ 返回 `{text}` 进入与 Web Speech 相同的提交链路；任何环节失败 → 直接落文字输入，不重试。工期不允许或未命中 → 文字兜底即最终方案，README 记录取舍。
- 验证：探测脚本输出模型清单存档 `plans/voice-diary/probe-result.md`。
- 依赖：Task 1（脚本）；STT 分支依赖 Task 8/9。

### Task 14 — .env.example / 启动文档段落  [交付支撑]
- `.env.example`（OPENAI_BASE_URL/OPENAI_API_KEY/LLM_MODEL/PORT/LLM_MOCK）+ README"运行方式"章节（dev/build/start 三命令）。完整 README/PRD 留 Phase Final；README"取舍"节需记录：AC-7 引子仅保证"同日一致"，跨日不重复无机制（范围取舍）；STT 加分项的实现与否及原因。
- 验证：按文档从零 `npm i && npm run dev` 可起。
- 依赖：Task 1。

## AC 覆盖对照

| AC | 任务 |
|----|------|
| AC-1 | T7, T12 |
| AC-2 | T8, T7(TextInputFallback), T13 |
| AC-3 | T3, T4, T9 |
| AC-4 | T4, T9 |
| AC-5 | T2, T4, T9(空闲收尾) |
| AC-6 | T2, T4, T10 |
| AC-7 | T3, T5, T9 |
| AC-8 | T3, T5, T10 |
| AC-9 | T5, T10, T11 |
| AC-10 | T1(代理/env), T3(key 仅后端), T6 |
| AC-11 | T3(超时), T4(retry), T7(error 态), T9 |

## 关键技术假设 spike 证据

| 假设 | Spike | 结果 |
|------|-------|------|
| better-sqlite3 在本机（Node v25.9.0 / macOS arm64）可安装可用 | scratchpad `npm i better-sqlite3` + node 内存库读写中文 | ✅ `SPIKE_OK better-sqlite3: { a: '好' }`（安装无编译报错、0 vulnerabilities）→ lowdb 兜底大概率不需要，保留为保险 |
| SSE over POST 可用 fetch+ReadableStream 手工分帧解析（token/done 事件） | scratchpad express `/sse` POST 端点 + fetch 客户端按 `\n\n` 分帧解析 | ✅ `SPIKE_OK sse-over-post: [["token"...],["done",{"full":"今天听起来真的很不容易。"}]]` —— Task 4/6 的解析逻辑照此模式实现 |
| 中转站 LLM 契约（对话流式/JSON 服从度/可选 STT） | **待用户提供 `.env` 后立即执行**（Task 13 前置 + Task 3 验证 = 执行期第一道价值 smoke 门） | ⏳ 唯一未闭环假设，处置见"头号进度风险"节：mock-first 开发不阻塞 Task 4~12，凭据到位后按"真模型重验清单"①~④回补，Plan B 已定 |
| Web Speech API 真机可用性 | 无法脚本化验证（需真实麦克风+Google 服务连通） | ⚠️ 按"可能不可用"设计：TextInputFallback 是一等公民路径，AC-2 验收不依赖语音成功；phase-4 真人测试时在 Chrome 实测 |

## 执行注意

- 真实 smoke 尽早：开发按 mock-first 推进**不等凭据**；`.env` 一到位，当前任务收口后立即插入重验清单①+③（三函数真调 + 一次 S-1 端到端），确认提示词方向后回到原任务序列（对应 config 的 VALUE_SMOKE_GATE 精神）。
- 提示词文案与 UI 文案全中文；代码注释与标识符英文。
