# testcase/ 目录说明

本目录是"回声日记"验收测试的定义与执行记录，配合根目录 `acceptance.md`（唯一真相来源）使用。

| 文件 | 作用 |
|------|------|
| `testcases.md` | 冻结测试用例集（经 3 轮独立 challenger 挑战定稿）：A 组确定性 UI（MCP 真人点击）/ B 组后端脚本 / C 组真模型层（契约门、VALUE_SMOKE、S-1~S-5 场景矩阵）。冻结后只回写结果、不改判据。 |
| `RESULTS.md` | 执行结果账本：逐条状态/时间/观察值证据 + 场景计数账本（root/retry/continuation 分列）+ 阻塞记录。 |

## 回归套件（下次改动后必跑）

| 脚本 | 覆盖 | 运行 |
|------|------|------|
| `server/scripts/verify-store.ts` | 数据层全 DAO + 幂等/排序/惰性收尾/持久化断言 | `cd server && npx tsx scripts/verify-store.ts` → 末行 `VERIFY_STORE_ALL_OK` |
| `server/scripts/verify-api.sh` | 9 端点全链 + SSE 帧 + 故障注入（mock 下可跑） | `bash server/scripts/verify-api.sh` → 末行 `VERIFY_API_ALL_OK` |
| `server/scripts/verify-llm-real.ts` | 真模型契约门（respond 流式/anonymize 解析/dailyPrompt；需有效凭据） | `cd server && npx tsx scripts/verify-llm-real.ts` → 末行 `VERIFY_LLM_REAL_ALL_OK` |

UI 层回归：按 `testcases.md` A 组用例在浏览器复测（重点 TC-02/04/11/12 核心闭环与错误路径）。

## 幂等性审查结论（checklists/idempotency-review 逐条过，2026-07-22）

命中"重复触发 + 写副作用"的场景逐一核查，全部有防护且有测试：

| 场景 | 防护 | 持久化 | 误杀重试? | 幂等测试 |
|------|------|--------|-----------|----------|
| 重复提交同一条消息（双击/重发） | `diaries.ts` 防重：同 content 且其后无 assistant 不重插 | DB 判定 | 否——有 assistant 后同文可再发（新一轮） | TC-15、TC-B2 |
| retry 重新生成 | `replaceLastAssistant` 仅当尾条为 assistant 才覆盖，否则纯追加 | DB | 否 | TC-12、TC-B1 锚点断言 |
| finish 重复调用 | 幂等（已 finished 直接 200） | DB status | 否 | TC-B2 |
| 卡片重复生成 | `upsertCard` 同日记覆盖未发布卡（share_id IS NULL 判定） | DB | 否——发布后再生成为新预览 | TC-08、TC-B2 |
| publish 重复调用 | 已发布返回现有 share_id | DB | 否 | TC-B2 |
| 每日引子重复请求 | 按日期 PK 缓存，同日仅一次模型调用 | DB daily_prompts | 否——次日自然重新生成 | TC-13 |
| 惰性收尾重复执行 | 幂等清理（已 finished/已删除不重复处置） | DB | 否 | TC-B1 |

风险点：无未防护项。

## 语义等价与状态一致性（phase-5 3b/3c，经 full-audit 复核）

- 场景账本 distinct=5/5，retry/replay/continuation=0，无改写充数。
- README / testcases.md / RESULTS.md / 终审可追溯矩阵四处口径一致；TC-16 如实记录 FAIL→修复→复测 PASS。
