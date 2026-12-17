# 新片场 4K/超清视频直链下载助手 (Tampermonkey Script)

免登录解析新片场（xinpianchang.com）作品的视频直链，支持 720P / 360P 一键下载与直链提取。

> **2026-12 起**：新片场关闭了无签名 CDN 路径，并对匿名用户不再返回 1080P / 4K 的 `url` 与 `s3Url`，因此本脚本目前只能解析到 **720P / 360P**；1080P 及以上需登录账号。

## 🚀 一键安装

[![Install](https://img.shields.io/badge/GreasyFork-一键安装-e50914?style=for-the-badge)](https://greasyfork.org/zh-CN/scripts/592015-%E6%96%B0%E7%89%87%E5%9C%BA-4k-%E8%B6%85%E6%B8%85%E8%A7%86%E9%A2%91%E6%97%A0%E6%8D%9F%E7%9B%B4%E9%93%BE%E4%B8%8B%E8%BD%BD%E5%8A%A9%E6%89%8B)

安装地址（点开即装，也可直接访问短链 <https://greasyfork.org/zh-CN/scripts/592015>）：

<https://greasyfork.org/zh-CN/scripts/592015-%E6%96%B0%E7%89%87%E5%9C%BA-4k-%E8%B6%85%E6%B8%85%E8%A7%86%E9%A2%91%E6%97%A0%E6%8D%9F%E7%9B%B4%E9%93%BE%E4%B8%8B%E8%BD%BD%E5%8A%A9%E6%89%8B>

安装后打开任意新片场视频页即可使用；从 GreasyFork 安装可自动接收版本更新。

---

## ✨ 功能特性

- 🚀 **免登录**：无需 VIP 账号即可解析作品的公开清晰度资源（720P / 360P）。
- ⚡ **带签名直链**：自动带上页面里的 `media_play_token` 调媒体接口，探测可用后给出直链。
- ✅ **直链可用性自检**：每个清晰度都会实际探测（状态码 + `ftyp` 文件头 + 总大小比对），面板上直接标注「签名直链可用 / 无直链（需登录） / 未获取到直链」。
- 📋 **一键复制直链**：可导入 IDM / Aria2 / 迅雷 / wget 等外部下载工具。
- 🎨 **悬浮面板**：自适应 SPA 无刷新跳转，可拖动、可收起。

---

## 📦 安装使用

1. 安装浏览器脚本管理器插件：[Tampermonkey（油猴）](https://www.tampermonkey.net/)（Violentmonkey 亦可）。
2. 打开 [GreasyFork 安装页](https://greasyfork.org/zh-CN/scripts/592015)，点击「安装此脚本」。
3. 打开任意新片场视频播放页（如 `https://www.xinpianchang.com/a13557604`），右上角会自动弹出下载面板。

> 也可手动安装：新建脚本，粘贴 [`xinpianchang-downloader.user.js`](xinpianchang-downloader.user.js) 全文并保存。

---

## 🔧 工作原理（v2.1）

### 2026-12 的变化

1. **媒体接口要 token**：只带 `appKey` 会返回 `403 {"status":10031,"message":"invalid play token"}`。必须再带页面 `#__NEXT_DATA__` 里的 `detail.media_play_token` 和 `detail.media_play_expired_at`（约 2 小时过期）。
2. **无签名 CDN 路径已封**：v2.0 依赖的 `https://us-xpc5-a.xpccdn.com/<key>` 现在返回 `403`，响应头 `x-exception-info: deny by request block rule`；`us-xpc5` / `us-xpc5-l2` 无签名访问返回 `remote auth failed, err: auth server response code 403`。
3. **1080P / 4K 对匿名用户不再给地址**：媒体接口 `resource.progressive[]` 里 1080P 的 `url` 和 `s3Url` 都是空字符串，只有 720P / 360P 带签名 `url`。

### 现在的解析流程

1. 从页面 `#__NEXT_DATA__` 取 `detail.video_library_id`、`detail.media_play_token`、`detail.media_play_expired_at`。
2. 调媒体接口：

```
GET https://mod-api.xinpianchang.com/mod/api/v2/media/<mid>?appKey=61a2f329348b3bf77&extend=userInfo%2CuserStatus&token=<media_play_token>&expiredAt=<media_play_expired_at>
```

3. 取 `data.resource.progressive[]`，对每个带 `url` 的清晰度做探测：`Range: bytes=0-1023` → 期望 `200/206` + 前 1KB 内 `ftyp` 魔数 + `Content-Range` 总长与 `filesize` 一致。
4. 边缘节点偶发 `403 remote auth failed`，脚本对 401/403 自动重试（4 次）；签名 URL 含 `e`/`s`/`sv` 时效参数且绑定请求 IP，过期或换 IP 后需重新解析。

---

## ⚖️ 免责声明

本脚本仅用于个人学习交流及媒体技术研究，请勿用于商业用途或侵犯他人版权。音视频资源版权归原作者及新片场官方所有。

## 📄 开源协议

MIT License
