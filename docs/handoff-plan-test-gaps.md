# Handoff：plan-test 为什么没抓到这些 bug（实际情况 + skill 改进建议）

> 面向对象：优化 `~/.claude/skills/plan-test` 的人。
> 作者视角：EchoDiary（回声日记）项目的实际执行者。
> 结论先行：**这些 bug 不是"边界情况没测到"，是"验证通过的代码没提交、被 git 回退，只剩半截状态"；plan-test 的严格性用错了地方——它严格验证"当前工作树"，但从不验证"当前工作树 == 已提交的 HEAD"，也没有跨会话/提交后的全表面复验。**

---

## 一、先诚实回答：这些 v3 功能有没有走 plan-test 全流程？

**没有。**

- plan-test 全流程（phase-0 架构 → phase-1 plan → phase-2 对抗迭代 → phase-3 并行执行 → phase-4 门禁 → phase-5 testcase → phase-final DoD）**只完整跑过 v1（AC-1~11）**。
- v2（AC-12~16）、v3（AC-17~20）是在后续多个会话里**增量式**加的：模式是"建一个功能 → 在浏览器里验一个 → 提交"，**没有把新 AC 纳入 acceptance 唯一真相 → 对抗审查 → 逐条 MCP 兑现表 → 覆盖账本 → DoD** 这套。
- 所以：plan-test 那些严格的门（兑现表、真人硬门、覆盖账本）**根本没在 AC-17~20 上运行过**。这是第一层原因，且是流程**没被调用**，不是流程本身的锅。

但即使当时严格跑了 plan-test，也**未必**能抓到——因为这些 bug 的形态是 plan-test 现有门的盲区。见第三节。

---

## 二、四个 bug 的真实根因（同构，都是"半截提交"）

| # | 现象 | 服务层（已提交） | 路由/接线层（丢失） | 修复 commit |
|---|------|----------------|--------------------|-------------|
| 1 | realtime 语音无声 | —（全新） | `services/realtimeTts.ts` + `routes/tts.ts` 从没提交 | `2a709dc` 重建 |
| 2 | 一次性 TTS / 三引擎 | 同上顺带 | 同上 | `5245cc8` |
| 3 | 塔罗「牌面没有显现」| `prompts.TAROT_PROMPT`/`llm.drawTarot`/`store.tarot_readings`（`f8e5187` 已提交）| `routes/tarot.ts` + index 挂载**从没提交** → `POST /api/tarot` 404 | `fe701bf` 重建 |
| 4 | 自定义人格「描述没被接受」| `prompts.sanitizePersonaDescription`/`customListenerPrompt`、`llm.respond(customDescription)`、`Persona` 含 `'custom'`（`f8e5187` 已提交）| `routes/diaries.ts`：`PERSONAS` 数组仍是 `['friend','roast','quiet']` **缺 `'custom'`**；路由**不取 `personaDescription`、不传 `streamReply`** → `persona:'custom'` → 400 → 前端降级提示 | `6510238` 重建接线 |

**共同点**：某功能的"服务层/纯函数"被提交了，但把它接到 HTTP 端点上的"路由接线"没进同一个 commit，随后被回退。git 里留下的是一个**能编译、能类型检查、甚至单测能过**的"半截健康"状态——只是这条用户路径根本没接通。

**最可能的机制**（结合本机 `~/.claude/CLAUDE.md` 的多代理 + git worktree 工作法）：
- Expert 代理在各自 worktree 里实现了服务层 + 路由；
- Lead 合并/提交时只 `git add` 了一部分文件（或只提交了服务层那几个文件），路由文件留作未跟踪/未暂存；
- 之后 worktree 清理 / `git clean` / `git checkout .` / 硬 reset 把未提交的路由文件抹掉。
- 佐证：`git show --stat f8e5187` 只含 `prompts.ts / llm.ts / store.ts`，**完全没有任何 `routes/` 文件**——服务层和它的路由从一开始就没进同一个提交。

---

## 三、为什么 plan-test 没抓到——它现有门的三个盲区

plan-test 的 phase-4 门禁和 phase-final DoD 其实很强（逐条 AC 兑现表、含 UI 必须真机 MCP、覆盖账本、核心价值 smoke、真实 provider 契约门）。但它们全部**默认"被测的就是将要交付/已提交的代码"**，而这个前提在多代理 + worktree 工作法下**不成立**。三个结构性缺口：

### 盲区 A：没有"提交态一致性"门（最致命）
- DoD 有「无回归：构建/测试/lint/类型检查不低于绿色基线」，但**这可以在一棵脏工作树上全绿**——而那棵脏工作树里的关键文件是未提交的，一旦回退就没了。
- **plan-test 全程没有一句**："验证必须在 `git status --porcelain` 为空的状态上进行"或"宣布完成前，代码必须已提交，且在干净 checkout / 重启服务后复验一遍"。
- 后果：**验证通过 ≠ 交付物通过**。当时"验证通过"是真的，但通过的是随后消失的代码。

### 盲区 B：没有"全表面冒烟 / 跨会话复验"门
- DoD 是**单次 run 内**的闭环。v2/v3 跨了多个会话增量加，而 skill 没有"续接/压缩恢复后，先重跑一遍全部用户可达端点的最小冒烟"这一步。
- 现有 phase-4 ②-4「核心价值 smoke」只跑 2–5 个正向问题验**主要矛盾**，覆盖的是"这次改的那条链路"，**不是每一个历史端点**。塔罗 404、custom 400 这种"别的功能被静默弄坏/从没接通"的问题，只有**对每个端点各打一枪**才照得出来。

### 盲区 C：没有"服务层 ↔ 路由接线"一致性检查
- 可追溯矩阵是 `AC ↔ 任务 ↔ 代码 ↔ testcase ↔ 场景`，**它不检查"某个已导出的服务层能力，有没有被任何路由真正调用"**。
- bug #4 尤其阴：`PERSONAS` 是个**运行时白名单数组**，`Persona` 类型含 `'custom'`——两者漂移（数组少一个枚举值）**tsc 完全不报错**。类型检查绿 ≠ 运行时白名单同步。

---

## 四、给 plan-test 的具体改进建议（可直接落到 phase 文件）

按"改哪个文件 / 加什么门 / 怎么判 FAIL"给。

### 建议 1（对应盲区 A）——在 `phase-final-dod.md` 加「提交态硬门」
- 新增 DoD 勾选项：**「工作树干净且已提交」—— 证据：`git status --porcelain` 输出为空 + `git log -1` 的 hash**。非空即 **DoD FAIL**，不许宣布完成。
- 更强一档（推荐给多代理/worktree 场景）：**「干净态复验」**——提交后执行 `git stash -u`（或在临时 `git worktree add` 的干净 checkout 上）重启服务，重跑 phase-4 ②-4 的核心价值 smoke。目的：证明"通过的代码 == HEAD 的代码"。
- 一句话原则写进 DoD 抬头：**"验证必须针对 `git` 已提交状态；对未提交工作树的任何 PASS 一律不作数。"**

### 建议 2（对应盲区 B）——在 `phase-4-stage-gate.md` 的 ② 门序里加「全表面冒烟」
- 在「核心价值 smoke」之后加一档 **「端点/功能全表面冒烟（`FULL_SURFACE_SMOKE = required`）」**：对**每一个用户可达的端点/入口**打最小一枪（一条 curl 或一次 MCP 点击），断言"非 404/非 500/非'未接通'的降级码"。
  - 本项目正例：`GET /api/tts/status`、`GET /api/tts?...`、`GET /api/tts/speak?...`、`POST /api/tarot`、`POST /api/diaries/:id/messages`（persona=friend/roast/quiet/**custom**）、`.../retry`。**custom 这一档正是被漏接的那个。**
  - 判 FAIL 规则：任一历史端点返回 404 / 未接通降级 → Gate FAIL（"这次没动它"不是借口——它可能被别的改动或半截提交弄坏/从没接通）。
- 在 `phase-0` 或续接入口加一句：**会话被压缩 / 跨会话续接 / 交给别的 agent 接手时，第一步先跑一遍全表面冒烟脚本**，专抓"上一段未提交工作丢失"。

### 建议 3（对应盲区 C）——在 `phase-4` 或可追溯矩阵加「服务层-路由接线断言」
- 加一条机检：**凡 `services/`、`prompts.ts` 里新 `export` 的函数/枚举/新入参，`routes/` 下必须有引用**。
  - 轻量实现：`grep -rL "<新导出名>" server/src/routes` 若命中"无任何路由引用" → 人工确认是否漏接。
- 针对"运行时白名单 vs 类型"漂移（bug #4 的 `PERSONAS`）：要求这类白名单用 `satisfies readonly Persona[]` **且**加一条断言测试 `PERSONAS 覆盖 Persona 全部取值`（用 exhaustiveness 检查或一行单测），让"数组少一个枚举值"变成红。

### 建议 4（流程层）——把"增量 AC"强制拉回 plan-test
- 现状 v2/v3 是"顺手加、顺手验"，绕过了 skill。建议 skill 描述/触发条件里明确：**任何新增 AC（即使只是一个功能点）都要进 `acceptance.md` 唯一真相，并至少过 phase-4 兑现表 + phase-final DoD 的对应行**，不允许"小功能就不走流程"。
- config 里可加开关：`INCREMENTAL_AC_MODE`——增量模式下允许只跑受影响 AC 的兑现表，但**全表面冒烟 + 提交态硬门仍强制**。

---

## 五、现成可复用资产（做冒烟脚本的基底）

- `client/.../verify-v2.sh`（历史遗留在 scratchpad，v2 时期的冒烟脚本雏形）——可扩成 `FULL_SURFACE_SMOKE` 脚本。
- 本次排查用过的一行断言，可直接固化进冒烟脚本：
  ```bash
  # 每个端点各打一枪，非 2xx/预期码即 FAIL
  curl -s -o /dev/null -w '%{http_code}' http://localhost:3001/api/tts/status      # 期望 200
  curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:3001/api/tarot   # 期望 200/409/502，绝不能 404
  # persona=custom 必须能过（不能 400 invalid_persona）
  curl -s -X POST .../messages -d '{"content":"x","persona":"custom","personaDescription":"你是哲学家"}'
  ```
- 排查口诀（写进 skill 的 troubleshooting）：**"功能点了没反应 / 报错" → 先 `grep -rn <端点或路由名> server/src/routes` 看路由文件在不在、`index.ts` 挂没挂、路由有没有真的取用服务层的新入参。**

---

## 六、一句话总结给 skill 作者

plan-test 把力气全花在"**这棵工作树测得够不够严**"，却默认"**这棵工作树就是要交付的东西**"。在多代理 + git worktree 工作法下，这个默认前提会破——需要补三道门：**提交态一致性门**（测的必须是 HEAD）、**全表面冒烟/跨会话复验门**（每个端点各打一枪、续接先复验）、**服务层-路由接线断言**（导出了就必须被接、运行时白名单必须与类型同步）。这三道门，任何一道当时在，这四个 bug 都会在提交前就变红。
