# PROTOTYPE NOTES — 设备主页视觉变体（留档）

> 原文件：`client/src/pages/prototype/NOTES.md`。原型目录已在 v2（AC-12 双表盘转正）中删除，此处留档结论。

**问题**：回声日记的设备形态还能不能更惊艳？（面试 demo 前的视觉方向探索）

**方案**：`/?variant=` 四变体，浮动切换条循环（← → 键也可切）：

| key | 名称 | 结构差异 |
|-----|------|----------|
| classic | 现行 · 拟物床头设备 | 矩形机身 + 状态灯 + 小屏 + 圆形按钮（当时的生产代码） |
| eink | 纸页 · 墨水屏 | 亮色纸质、衬线排版、墨点状态、圆环按钮——"写在纸上"的隐喻 |
| tape | 答录机 · 复古磁带机 | 磁带卷轴 + VU 表 + 荧光 LCD + REC 键——"给今天留言"的隐喻 |
| orb | 光球 · 无屏氛围 | 无屏无机身，光球即按钮，文字浮在球下——"对着光说话"的隐喻 |

约束：状态机/数据流/交互闭环完全复用生产逻辑，变体只换渲染子树；切换条与变体均 DEV-only，生产构建不可达。

**结论（2026-07-22 用户拍板）**：
- 胜出方案：orb + tape 双表盘转正（AC-12），classic / eink 淘汰下线。
- 理由：光球的"对着光说话"氛围感与答录机的"给今天留言"叙事感各有拥趸，双表盘可切换、选择持久化；classic 拟物感平庸、eink 亮色纸页与产品夜晚场景气质不合。
- 落地方式：orb / tape 按生产标准重写为 `client/src/components/themes/{OrbDevice,TapeDevice}.tsx` + `themes.css`（类名前缀 th-orb-/th-tape-），props 契约迁移为 `themes/DeviceThemeProps.ts`；主题选择存 localStorage `echodiary-theme`（orb 默认）；删除 `pages/prototype/` 全目录与 classic 渲染链路（DeviceShell/DeviceScreen/StatusLight/TalkButton/device.css）。
