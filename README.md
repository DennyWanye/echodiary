# 回声日记 EchoDiary — AI 语音日记设备原型

> 面试作业（主题：Make Humans Talk Again）｜方式 A：软件模拟设备体验。
> 一台床头/桌面的"语音树洞"设备：按住按钮开口说话，AI 温和倾听、回应、追问；日记自动保存；可把一篇日记提炼成去标识化的匿名卡片分享出去。

**项目文档导航**

- [acceptance.md](./acceptance.md) — 验收标准（唯一真相来源）
- [ARCHITECTURE/index.md](./ARCHITECTURE/index.md) — 架构基线文档目录
- `plans/` — 实现计划（生成中）
- `testcase/` — 测试用例（生成中）

## 运行方式

```bash
npm install && (cd server && npm install) && (cd client && npm install)

# 配置：复制 .env.example 为 .env，填入 OpenAI 兼容中转站的 BASE_URL / API_KEY / 模型名
#（无凭据想先跑通体验：在 .env 里设 LLM_MOCK=1）

npm run dev      # 开发：server :3001 + client :5173（Vite 代理 /api）
npm run build    # 构建前端到 client/dist
npm run start    # 生产演示：server :3001 同时托管前端构建产物
```

演示入口：开发时打开 http://localhost:5173（生产模式打开 http://localhost:3001）。需要 Chrome 桌面版（语音输入用浏览器内置识别，不可用时自动落文字输入）。

（README 的完整版：目标用户、技术说明、关键取舍等，将在实现完成后的收尾阶段补全。）
