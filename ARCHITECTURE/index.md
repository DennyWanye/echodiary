# ARCHITECTURE/ 目录说明

本目录存放项目架构基线文档，是写实现 plan 与审计完成度的依据（配合根目录 `acceptance.md` 使用）。

| 文档 | 作用 |
|------|------|
| `ARCHITECTURE.md` | 系统架构基线：前后端模块划分、REST API、数据模型、AI 集成、关键取舍。头部有 `last-calibrated` 校准锚点。 |

维护规则：代码结构性变更后需增量更新对应章节，并刷新校准锚点为当前 commit hash。
