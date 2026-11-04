# 新片场 4K/超清视频直链下载助手 (Tampermonkey Script)

免登录解析新片场（xinpianchang.com）作品的真实视频直链，支持 4K / 2K / 1080P / 720P 最高码率一键下载与直链提取。

## 🚀 一键安装

[![Install](https://img.shields.io/badge/GreasyFork-一键安装-e50914?style=for-the-badge)](https://greasyfork.org/zh-CN/scripts/592015-%E6%96%B0%E7%89%87%E5%9C%BA-4k-%E8%B6%85%E6%B8%85%E8%A7%86%E9%A2%91%E6%97%A0%E6%8D%9F%E7%9B%B4%E9%93%BE%E4%B8%8B%E8%BD%BD%E5%8A%A9%E6%89%8B)

安装地址（点开即装，也可直接访问短链 <https://greasyfork.org/zh-CN/scripts/592015>）：

<https://greasyfork.org/zh-CN/scripts/592015-%E6%96%B0%E7%89%87%E5%9C%BA-4k-%E8%B6%85%E6%B8%85%E8%A7%86%E9%A2%91%E6%97%A0%E6%8D%9F%E7%9B%B4%E9%93%BE%E4%B8%8B%E8%BD%BD%E5%8A%A9%E6%89%8B>

安装后打开任意新片场视频页即可使用；从 GreasyFork 安装可自动接收版本更新。

---

## ✨ 功能特性

- 🚀 **免登录**：无需 VIP 账号即可解析作品的全部清晰度资源。
- 🎬 **真 4K 原画**：最高支持 4K（3840×2160），同时支持 2K（2560×1440）、60fps 等规格。
- ⚡ **绕过对象存储鉴权**：见下方「工作原理」——新片场的 `s3://` 私有桶直链会返回 `401 no authorization found`，脚本自动改走官方 CDN 无签名路径。
- ✅ **直链可用性自检**：每个清晰度都会实际探测（状态码 + `ftyp` 文件头 + 总大小比对），面板上直接标注「直链可用 / 仅签名链接 / 未获取到直链」。
- 📋 **一键复制直链**：可导入 IDM / Aria2 / 迅雷 / wget 等外部下载工具。
- 🎨 **悬浮面板**：自适应 SPA 无刷新跳转，可拖动、可收起。

---

## 📦 安装使用

1. 安装浏览器脚本管理器插件：[Tampermonkey（油猴）](https://www.tampermonkey.net/)（Violentmonkey 亦可）。
2. 打开 [GreasyFork 安装页](https://greasyfork.org/zh-CN/scripts/592015)，点击「安装此脚本」。
3. 打开任意新片场视频播放页（如 `https://www.xinpianchang.com/a13557604`），右上角会自动弹出下载面板。

> 也可手动安装：新建脚本，粘贴 [`xinpianchang-downloader.user.js`](xinpianchang-downloader.user.js) 全文并保存。

---

## 🔧 工作原理（v2.0）

### 问题：对象存储直链不可用

旧版本把接口返回的 `s3Url` 直接拼成 UCloud 对象存储地址：

```
s3://ucloud@cn-bj/xpc-bj/<project>/<file>.mp4
  → https://xpc-bj.cn-bj.ufileos.com/<project>/<file>.mp4
```

该桶是**私有桶**，任何不带签名的访问都会被拒绝：

```json
{"RetCode":-148643,"ErrMsg":"no authorization found"}
```

而媒体接口对高清晰度（4K / 1080P）返回的 `url` 字段是**空字符串**，只有 720P / 360P 才带（且是带 `e`/`s`/`sv` 时效签名的 CDN 地址），所以旧脚本给出的 4K 下载链接必然 401。

### 解法：改走官方 CDN 无签名路径

同一份对象在官方 CDN 上可以用「去掉 bucket 段的 key」直接访问，且**不需要签名、不限速**：

```
https://us-xpc5-a.xpccdn.com/<project>/<file>.mp4
```

脚本按以下顺序尝试，直到探测通过：

1. `us-xpc5-a.xpccdn.com` —— 实测命中率最高（基本 100%）
2. `us-xpc5.xpccdn.com` / `us-xpc5-l2.xpccdn.com` —— 兜底，边缘节点偶发 403，带重试
3. 接口返回的带签名 `url`（有时效，浏览器内可播）
4. UCloud 对象存储原始地址（最后兜底）

探测判据：`200/206` + 前 1KB 内的 `ftyp` 魔数 + `Content-Range` 总长与接口 `filesize` 一致。

### 接口

```
GET https://mod-api.xinpianchang.com/mod/api/v2/media/<mid>?appKey=61a2f329348b3bf77
```

`mid` 取自页面 `#__NEXT_DATA__` 里的 `detail.video_library_id`。响应中 `data.resource.progressive[]` 给出各清晰度的 `quality` / `bitrate` / `width`×`height` / `filesize` / `s3Url`。

---

## ⚠️ 已知限制

- 页面若被站点「安全检测」拦截（`#__NEXT_DATA__` 不存在），脚本会提示等待；稍后刷新即可。
- CDN 边缘节点偶发 403，脚本已做 3 次重试 + 多域名兜底；极端情况下面板会标注「未获取到直链」。
- 私密作品 / 需登录的作品不在支持范围内。

---

## ⚖️ 免责声明

本脚本仅用于个人学习交流及媒体技术研究，请勿用于商业用途或侵犯他人版权。音视频资源版权归原作者及新片场官方所有。

## 📄 开源协议

MIT License
