# 给中转站（chinzy.com）管理员的接口需求 —— 语音合成 TTS

> 提出方：回声日记（EchoDiary）项目，一个 AI 语音日记设备原型。
> 现状：已用 `POST /v1/realtime/client_secrets` + `wss://chinzy.com/v1/realtime` 成功跑通"文字进 → 语音出"，音质很好。以下是**为了在自己的应用里正常使用**需要你们支持的三件事，按优先级排列。

---

## 一、【最高优先级】WebSocket Origin 白名单放行

**问题**：`wss://chinzy.com/v1/realtime` 对连接做了 Origin 校验，非白名单一律拒绝：

```
{"type":"error","error":{"code":"origin_not_allowed","message":"WSS Origin is not in the allowlist.","recoverable":false}}
（随后 close code 1008）
```

实测结果：

| 请求头 Origin | 结果 |
|---|---|
| `https://chinzy.com` | ✅ 可建立会话 |
| `http://localhost:5173` | ❌ origin_not_allowed |
| `http://localhost:3001` | ❌ origin_not_allowed |
| 不带 Origin 头（服务端直连） | ❌ origin_not_allowed |

**需求**：希望满足以下任一条（任选其一即可，**推荐第 1 条**）：

1. **服务端调用豁免**：当请求带的是有效的正式 API Key（`Authorization: Bearer tsk_...`）、或由 `client_secrets` 换来的短期 ephemeral token，且**不带 Origin 头**（典型的服务端直连场景）时，跳过 Origin 校验。这是最合理的做法——Origin 白名单本意是防浏览器端盗用，服务端直连本来就没有 Origin。
2. **把我的开发/部署域名加入白名单**：
   - `http://localhost:5173`
   - `http://localhost:3001`
   - （如后续部署，会再提供正式域名）
3. **在控制台开放"允许的 Origin"自助配置项**，让 API Key 持有者自行维护白名单。

---

## 二、【强需求】开放更多音色，尤其是低沉磁性男声

**现状**：`session.update` 里设 `audio.output.voice`，实测只有 4 个音色被接受，其余一律 `voice_not_supported`：

- ✅ 可用：`Serena`、`Ethan`、`Dylan`、`Sunny`（`Tina` 为默认值）
- ❌ 被拒：`Cherry`、`Chelsie`、`Jada`、`Nofish`、`Marcus`、`Roy`、`Peter`、`Eric`、`Rocky`、`Kiki`、`Elias`，以及 OpenAI 系的 `alloy/echo/shimmer/coral/verse/ballad/ash/sage` 等

**需求**：希望开放上游模型（qwen3.5-omni-realtime 及其他 omni 系列）支持的**完整音色列表**，特别是：

- **低沉、磁性的成年男声**（现有 Ethan 偏少年感、Dylan 偏市井口语，都不够沉稳）
- **成熟知性的成年女声**（Serena 方向对，如果还有更成熟的档位希望一并开放）

另外希望提供一个**音色查询接口**（如 `GET /v1/realtime/voices` 或在 `GET /v1/models` 的模型详情里带 `supported_voices` 字段），避免使用方只能靠穷举试错来发现可用音色。

---

## 三、【很想要】增加一个简单的 TTS 端点 `/v1/audio/speech`

**现状**：`POST /v1/audio/speech` 返回 404（`Cannot POST /v1/audio/speech`）。

**需求**：希望增加 OpenAI 兼容的一次性语音合成端点。因为我的场景是**纯文本转语音**（把已经生成好的文字念出来），用 Realtime WebSocket 属于大炮打蚊子——要建 WS 会话、走对话轮次、还得处理 PCM 流拼接；而这个端点一次 HTTP 请求就能拿到音频文件，实现和运维成本低一个数量级。

期望的接口形态（与 OpenAI 一致即可）：

```http
POST /v1/audio/speech
Authorization: Bearer <API_KEY>
Content-Type: application/json

{
  "model": "<任意可用 TTS 模型>",
  "voice": "Serena",
  "input": "今天辛苦了，好好休息。",
  "response_format": "mp3",     // 或 wav / pcm
  "speed": 1.0
}

→ 200，body 为音频二进制
```

---

## 附：我这边已验证可用的调用方式（供你们排查参考）

```
1) POST https://chinzy.com/v1/realtime/client_secrets
   Header: Authorization: Bearer <API_KEY>
   Body:   {}
   → 201 {"value":"eph_...","session":{"model":"qwen3.5-omni-realtime","voice":"Tina",...}}
   备注：此接口里传 session.voice 无效，返回值恒为 Tina，音色只能在 WS 内设置。

2) WSS wss://chinzy.com/v1/realtime?model=qwen3.5-omni-realtime
   Header: Authorization: Bearer <ephemeral token>
   Header: Origin: https://chinzy.com   ← 目前只有这个 Origin 能过

3) 事件必须走 GA 版协议（旧 beta 版事件会被静默丢弃、无任何回包）：
   {"type":"session.update","session":{"type":"realtime","audio":{"output":{"voice":"Serena","format":{"type":"audio/pcm","rate":24000}}},"instructions":"..."}}
   {"type":"conversation.item.create","item":{"type":"message","role":"user","content":[{"type":"input_text","text":"..."}]}}
   {"type":"response.create"}

   → 回包事件：response.created / response.output_audio_transcript.delta /
     response.output_audio.delta（base64 PCM16）/ response.output_audio.done / response.done

   实测：Serena 合成 36 字中文 → 7.8 秒音频，首个音频包 925ms 到达，质量良好。

   ⚠️ 提示：旧版 beta 事件结构（`session:{modalities:[...],voice:"..."}`）在你们网关上**既不生效也不报错**，
   直接被静默忽略，只能收到 session.created。建议在文档里注明只支持 GA 协议，或对无法识别的事件回一个 error，
   否则接入方很难排查。
