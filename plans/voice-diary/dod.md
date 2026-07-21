# DoD 清单（Phase Final，2026-07-22 全绿）

每条附证据位置，无口头打勾。

- [x] **主要矛盾 AC 真达成**（AI 倾听体验业务可用）— 证据：full-audit"主要矛盾判定"（TC-C1 + S-1~S-3 真模型真 UI 达 quality_bar）；`testcase/RESULTS.md` 场景账本
- [x] **整体可用性实测通过**（说→回应→保存→回顾→卡片→分享整机走通）— 证据：full-audit"整体可用性"栏；S-4 全链路 run
- [x] **plan 层回炉零遗留** — 证据：两轮 auditor"plan 层缺陷清单"均为"无"；执行期三代理 PLAN_DEFECT 上报均为"无"
- [x] **全部必须 AC 有测试证据**（10/10）— 证据：full-audit 逐条核对表（全链）；`testcase/RESULTS.md` A/B/C 三组
- [x] **无回归**（基线为 greenfield 空仓，双端 tsc strict 零错误 + build 成功 + B 组脚本全绿不低于基线）— 证据：`plans/voice-diary/baseline.md` + Phase 4 门 1-3 记录
- [x] **测试按策略路由完成**（UI=MCP 真人 17 条、逻辑=脚本 2 条、真模型层 7 项）— 证据：兑现即 RESULTS 全表；无 ❌；唯一 DEFERRED-USER（TC-03b 真麦）为 acceptance 验收兜底允许项，非降级
- [x] **幂等性审查逐条过** — 证据：`testcase/index.md` 幂等审查结论表（7 场景全防护全有测试）
- [x] **可追溯矩阵无断点** — 证据：full-audit VERDICT: PASS（含场景计数摘要）
- [x] **testcase 存盘 + index/README 同步 + 回归套件登记** — 证据：`testcase/index.md`、README 文档导航节

**正向价值硬门**：
- [x] ≥1 正向场景达质量线（实际 4/4：S-1~S-4）— 证据：场景账本业务终态列（人工 review 记录在证据摘要内）
- [x] 无"负向安全行为证正向 AC"（S-5 独立记账）— 证据：full-audit 场景计数摘要
- [x] engine/业务双终态分别核对 — 证据：账本双列
- [x] 人工 review 对真实生成内容执行（回应文本与卡片全文均记录在案）— 证据：RESULTS C 组证据摘要

**真人测试广度硬门**：
- [x] required 场景 5/5 执行、各 ≥1 次真实 UI root run — 证据：账本
- [x] distinct=5 ≥ 3（MANUAL_MIN_DISTINCT_CLASSES）— 证据：账本汇总行
- [x] retry/continuation=0 未充数 — 证据：账本分列
- [x] required 行无 PENDING — 证据：账本状态列全 ✅
- [x] 五处状态口径一致 — 证据：full-audit"状态一致性"栏
- [x] 未执行项合法性：TC-03b 为 acceptance AC-2 兜底条款预许（"浏览器不支持或转写失败时文字输入完成同一流程即通过"），非范围缩减 — 证据：acceptance.md AC-2 原文

**末尾自检**：无 required UI 测试被替换为代码审计（TC-06② 的 3 分钟等待由冻结判据显式规定 B 组脚本兜底，challenger 判"合规"）；无未升级的等价替代；无重跑充数（retry=0）。

## 文档回写

- ARCHITECTURE.md：补思考型模型适配、屏幕 max-height 约束（本次收尾提交后锚点更新至最新 commit）。
- README：完整版已含运行/技术/取舍/AI 作用。
