// ==UserScript==
// @name         新片场 4K/超清视频无损直链下载助手
// @namespace    https://github.com/Druadach/xinpianchang-downloader
// @version      2.0.0
// @description  免登录解析新片场视频真实直链，支持 4K/2K/1080P/720P 最高码率一键下载与直链复制（绕过对象存储 401 鉴权）
// @author       Druadach
// @match        *://www.xinpianchang.com/a*
// @match        *://www.xinpianchang.com/article/*
// @grant        GM_download
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      mod-api.xinpianchang.com
// @connect      xpccdn.com
// @connect      ufileos.com
// @license      MIT
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    /* ============================== 配置 ============================== */

    const APP_KEY = '61a2f329348b3bf77';
    const API_BASE = 'https://mod-api.xinpianchang.com/mod/api/v2/media/';

    // 对象存储（ucloud 私有桶）无法直接访问，会返回
    //   {"RetCode":-148643,"ErrMsg":"no authorization found"}
    // 必须改走官方 CDN 的无签名路径：https://<host>/<bucket 之后的 key>
    // 实测 us-xpc5-a 命中率最高（基本 100%），另两个作为兜底（有概率 403，故带重试）。
    const CDN_HOSTS = [
        'us-xpc5-a.xpccdn.com',
        'us-xpc5.xpccdn.com',
        'us-xpc5-l2.xpccdn.com'
    ];

    const PROBE_ATTEMPTS = 3;      // 单个候选地址的重试次数
    const PROBE_TIMEOUT = 12000;   // 单次探测超时（毫秒）
    const RESOLVE_CONCURRENCY = 2; // 并发解析清晰度数量

    const QUALITY_LABEL = {
        '4k': '4K',
        '2k': '2K',
        '1080p': '1080P',
        '720p': '720P',
        '540p': '540P',
        '360p': '360P'
    };

    /* ============================== 样式 ============================== */

    GM_addStyle(`
        #xpc-downloader-box {
            position: fixed;
            top: 100px;
            right: 20px;
            z-index: 999999;
            background: rgba(24, 26, 32, 0.96);
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.15);
            border-radius: 12px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
            color: #fff;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
            font-size: 13px;
            width: 300px;
            overflow: hidden;
        }
        #xpc-downloader-header {
            padding: 12px 16px;
            background: rgba(255, 255, 255, 0.05);
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid rgba(255, 255, 255, 0.1);
            font-weight: 600;
            cursor: move;
            user-select: none;
        }
        #xpc-downloader-header .title { color: #ff3c69; font-weight: bold; }
        #xpc-downloader-header .toggle { font-size: 11px; color: #888; cursor: pointer; }
        #xpc-downloader-content { padding: 12px 16px; max-height: 60vh; overflow-y: auto; }
        .xpc-video-title {
            font-size: 12px; color: #aaa; margin-bottom: 12px;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .xpc-stream-item {
            background: rgba(255, 255, 255, 0.06);
            border-radius: 8px;
            padding: 10px;
            margin-bottom: 8px;
        }
        .xpc-stream-head {
            display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
        }
        .xpc-stream-quality { font-weight: bold; font-size: 14px; color: #fff; }
        .xpc-stream-quality.q4k { color: #f5a623; }
        .xpc-stream-quality.q2k { color: #f8d94c; }
        .xpc-stream-quality.q1080p { color: #50e3c2; }
        .xpc-stream-status { font-size: 11px; }
        .xpc-stream-status.ok { color: #4ade80; }
        .xpc-stream-status.signed { color: #fbbf24; }
        .xpc-stream-status.bad { color: #f87171; }
        .xpc-stream-status.pending { color: #9ca3af; }
        .xpc-stream-meta { font-size: 11px; color: #888; margin-top: 3px; }
        .xpc-btn-group { display: flex; gap: 6px; margin-top: 8px; }
        .xpc-btn {
            padding: 5px 9px; border-radius: 6px; cursor: pointer; border: none;
            font-size: 11px; font-weight: 500; transition: all 0.2s;
        }
        .xpc-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .xpc-btn-dl { background: #e50914; color: white; }
        .xpc-btn-dl:hover:not(:disabled) { background: #ff2a38; }
        .xpc-btn-copy { background: rgba(255, 255, 255, 0.15); color: #ddd; }
        .xpc-btn-copy:hover:not(:disabled) { background: rgba(255, 255, 255, 0.25); color: #fff; }
        .xpc-btn-open { background: rgba(255, 255, 255, 0.08); color: #bbb; }
        .xpc-btn-open:hover:not(:disabled) { background: rgba(255, 255, 255, 0.18); color: #fff; }
        .xpc-loading { text-align: center; padding: 20px; color: #999; line-height: 1.7; }
        .xpc-loading .retry {
            display: inline-block; margin-top: 8px; padding: 4px 10px; border-radius: 6px;
            background: rgba(255,255,255,0.12); color: #ddd; cursor: pointer; font-size: 11px;
        }
    `);

    /* ============================== 工具 ============================== */

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    function gmRequest(opts) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                timeout: PROBE_TIMEOUT,
                ...opts,
                onload: resolve,
                onerror: () => reject(new Error('network error')),
                ontimeout: () => reject(new Error('timeout'))
            });
        });
    }

    function parseHeader(raw, name) {
        if (!raw) return null;
        const re = new RegExp('^' + name + ':\\s*(.+)$', 'im');
        const m = re.exec(raw);
        return m ? m[1].trim() : null;
    }

    // s3://ucloud@cn-bj/xpc-bj/<key>  ->  { vendor, region, bucket, key }
    function parseS3(s3Url) {
        const m = /^s3:\/\/([^@/]+)@([^/]+)\/([^/]+)\/(.+)$/.exec(s3Url || '');
        if (!m) return null;
        return { vendor: m[1], region: m[2], bucket: m[3], key: m[4] };
    }

    function buildCandidates(item) {
        const list = [];
        const s3 = parseS3(item.s3Url);

        if (s3) {
            // 1) 官方 CDN 无签名直链（最关键：对象存储私有桶直接访问会 401）
            CDN_HOSTS.forEach((h) => list.push(`https://${h}/${s3.key}`));

            // 2) 如果接口本身给了带签名 url，用它所在的 host 替换路径再试一次
            if (item.url) {
                try {
                    const host = new URL(item.url).host;
                    if (!CDN_HOSTS.includes(host)) list.push(`https://${host}/${s3.key}`);
                } catch (e) { /* ignore */ }
            }

            // 3) 对象存储原始地址（大概率 401，仅作最后兜底）
            list.push(`https://${s3.bucket}.${s3.region}.ufileos.com/${s3.key}`);
        }

        // 4) 接口返回的带签名 url 本身（有时效、可能限制 UA/Referer，浏览器内可播）
        if (item.url) list.push(item.url);

        return [...new Set(list)];
    }

    /**
     * 探测一个地址是否是真实可下载的视频文件。
     * 判据：状态码 200/206 + 前 1KB 里能读到 ftyp 魔数 +（若拿得到）总大小与接口 filesize 一致。
     */
    async function probeUrl(url, expectedSize) {
        for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt++) {
            try {
                const res = await gmRequest({
                    method: 'GET',
                    url,
                    headers: { Range: 'bytes=0-1023' },
                    responseType: 'arraybuffer'
                });

                if (res.status !== 200 && res.status !== 206) {
                    // 401/403 属于边缘节点随机鉴权失败，值得重试；404 直接放弃
                    if (res.status === 401 || res.status === 403) {
                        await sleep(400 + attempt * 400);
                        continue;
                    }
                    return false;
                }

                const buf = res.response;
                if (!buf || buf.byteLength < 12) return false;
                const u8 = new Uint8Array(buf);
                const magic = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
                if (magic !== 'ftyp') return false;

                const cr = parseHeader(res.responseHeaders, 'content-range');
                if (cr && expectedSize) {
                    const total = Number((cr.split('/')[1] || '').trim());
                    if (total && Math.abs(total - expectedSize) > 1024) return false;
                }
                return true;
            } catch (e) {
                await sleep(400 + attempt * 400);
            }
        }
        return false;
    }

    async function resolveStream(item) {
        const candidates = buildCandidates(item);
        const directOnly = candidates.filter((u) => !/[?&](e|s|sv)=/.test(u));
        const signedOnly = candidates.filter((u) => /[?&](e|s|sv)=/.test(u));

        for (const url of directOnly) {
            if (await probeUrl(url, item.filesize)) {
                return { url, kind: 'direct' };
            }
        }
        // 直链都不通时，退回签名地址（仍可尝试下载/播放，但有时效）
        for (const url of signedOnly) {
            if (await probeUrl(url, item.filesize)) {
                return { url, kind: 'signed' };
            }
        }
        return { url: item.url || (candidates[0] || ''), kind: 'unknown' };
    }

    function formatSize(bytes) {
        if (!bytes) return '未知大小';
        const mb = bytes / (1024 * 1024);
        return mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : mb.toFixed(1) + ' MB';
    }

    function formatFps(fps) {
        if (!fps) return '';
        const parts = String(fps).split('/');
        const v = parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(fps);
        return v ? Math.round(v) + 'fps' : '';
    }

    function qualityLabel(quality) {
        const base = String(quality || '').split(',')[0].toLowerCase();
        if (!base) return '未知清晰度';
        const label = QUALITY_LABEL[base] || base.toUpperCase();
        const fpsTag = /,(\d+)f$/.exec(String(quality || ''));
        return fpsTag ? `${label} ${fpsTag[1]}FPS` : label;
    }

    function sanitizeFilename(name) {
        return String(name || 'video').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 120);
    }

    /* ============================== UI ============================== */

    let ui = null;

    function getContent() {
        if (ui && document.body.contains(ui.box)) return ui.content;

        const box = document.createElement('div');
        box.id = 'xpc-downloader-box';
        box.innerHTML = `
            <div id="xpc-downloader-header">
                <span class="title">🎬 高清直链下载</span>
                <span class="toggle">收起</span>
            </div>
            <div id="xpc-downloader-content">
                <div class="xpc-loading">正在解析页面数据...</div>
            </div>
        `;
        document.body.appendChild(box);

        const content = box.querySelector('#xpc-downloader-content');
        const toggle = box.querySelector('.toggle');
        toggle.onclick = () => {
            const hidden = content.style.display === 'none';
            content.style.display = hidden ? 'block' : 'none';
            toggle.textContent = hidden ? '收起' : '展开';
        };

        // 拖动
        const header = box.querySelector('#xpc-downloader-header');
        let drag = null;
        header.addEventListener('mousedown', (e) => {
            if (e.target === toggle) return;
            const rect = box.getBoundingClientRect();
            drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
            box.style.right = 'auto';
            box.style.left = rect.left + 'px';
            box.style.top = rect.top + 'px';
        });
        document.addEventListener('mousemove', (e) => {
            if (!drag) return;
            box.style.left = Math.max(0, e.clientX - drag.dx) + 'px';
            box.style.top = Math.max(0, e.clientY - drag.dy) + 'px';
        });
        document.addEventListener('mouseup', () => { drag = null; });

        ui = { box, content };
        return content;
    }

    function showMessage(html, withRetry) {
        const content = getContent();
        content.innerHTML = `<div class="xpc-loading">${html}${withRetry ? '<br><span class="retry">重新解析</span>' : ''}</div>`;
        const retry = content.querySelector('.retry');
        if (retry) retry.onclick = () => { currentVid = null; state = null; parseAndRender(true); };
    }

    /* ============================== 主流程 ============================== */

    let currentVid = null;
    let state = null; // { vid, title, streams: [{item, resolution}] }

    function readNextData() {
        const el = document.getElementById('__NEXT_DATA__');
        if (!el) return null;
        try {
            return JSON.parse(el.textContent);
        } catch (e) {
            console.error('[xpc] 解析 __NEXT_DATA__ 失败', e);
            return null;
        }
    }

    function pickVideoId(pageProps) {
        const detail = pageProps && pageProps.detail;
        if (!detail) return null;
        return (
            detail.video_library_id ||
            detail.media_id ||
            detail.vid ||
            (detail.video && (detail.video.vid || detail.video.mid)) ||
            null
        );
    }

    async function fetchMedia(vid) {
        const url = `${API_BASE}${vid}?appKey=${APP_KEY}&extend=userInfo%2CuserStatus`;
        const res = await gmRequest({ method: 'GET', url });
        if (res.status !== 200) throw new Error(`媒体接口返回 ${res.status}`);
        return JSON.parse(res.responseText);
    }

    async function resolveAll(streams) {
        const queue = streams.slice();
        const workers = [];
        for (let i = 0; i < Math.min(RESOLVE_CONCURRENCY, queue.length); i++) {
            workers.push((async () => {
                while (queue.length) {
                    const stream = queue.shift();
                    try {
                        stream.resolved = await resolveStream(stream.item);
                    } catch (e) {
                        stream.resolved = { url: stream.item.url || '', kind: 'unknown' };
                    }
                    stream.resolving = false;
                    if (state && state.vid === currentVid) renderStreams();
                }
            })());
        }
        await Promise.all(workers);
    }

    function statusInfo(stream) {
        if (stream.resolving) return { cls: 'pending', text: '检测中…' };
        const kind = stream.resolved && stream.resolved.kind;
        if (kind === 'direct') return { cls: 'ok', text: '直链可用 ✓' };
        if (kind === 'signed') return { cls: 'signed', text: '仅签名链接' };
        return { cls: 'bad', text: '未获取到直链' };
    }

    function renderStreams() {
        if (!state) return;
        const content = getContent();

        let html = `<div class="xpc-video-title" title="${escapeAttr(state.title)}">${escapeHtml(state.title)}</div>`;

        state.streams.forEach((stream, idx) => {
            const it = stream.item;
            const label = qualityLabel(it.quality);
            const qCls = String(it.quality).startsWith('4k') ? 'q4k'
                : String(it.quality).startsWith('2k') ? 'q2k'
                : String(it.quality).startsWith('1080') ? 'q1080p' : '';
            const st = statusInfo(stream);
            const mbps = it.bitrate ? (it.bitrate / 1000000).toFixed(2) + ' Mbps' : '';
            const meta = [
                `${it.width}×${it.height}`,
                formatFps(it.fps),
                formatSize(it.filesize),
                mbps
            ].filter(Boolean).join(' · ');

            html += `
                <div class="xpc-stream-item">
                    <div class="xpc-stream-head">
                        <span class="xpc-stream-quality ${qCls}">${escapeHtml(label)}</span>
                        <span class="xpc-stream-status ${st.cls}">${st.text}</span>
                    </div>
                    <div class="xpc-stream-meta">${escapeHtml(meta)}</div>
                    <div class="xpc-btn-group">
                        <button class="xpc-btn xpc-btn-dl" data-idx="${idx}" ${stream.resolving ? 'disabled' : ''}>下载</button>
                        <button class="xpc-btn xpc-btn-copy" data-idx="${idx}" ${stream.resolving ? 'disabled' : ''}>复制直链</button>
                        <button class="xpc-btn xpc-btn-open" data-idx="${idx}" ${stream.resolving ? 'disabled' : ''}>打开</button>
                    </div>
                </div>
            `;
        });

        content.innerHTML = html;

        content.querySelectorAll('.xpc-btn-dl').forEach((btn) => {
            btn.onclick = () => onDownload(btn);
        });
        content.querySelectorAll('.xpc-btn-copy').forEach((btn) => {
            btn.onclick = () => onCopy(btn);
        });
        content.querySelectorAll('.xpc-btn-open').forEach((btn) => {
            btn.onclick = () => onOpen(btn);
        });
    }

    function streamOf(btn) {
        const idx = Number(btn.dataset.idx);
        return state && state.streams[idx];
    }

    function onCopy(btn) {
        const stream = streamOf(btn);
        if (!stream) return;
        const url = (stream.resolved && stream.resolved.url) || stream.item.url || '';
        if (!url) return;
        GM_setClipboard(url, 'text');
        const old = btn.textContent;
        btn.textContent = '已复制!';
        setTimeout(() => { btn.textContent = old; }, 1500);
    }

    function onOpen(btn) {
        const stream = streamOf(btn);
        if (!stream) return;
        const url = (stream.resolved && stream.resolved.url) || stream.item.url || '';
        if (url) window.open(url, '_blank', 'noopener');
    }

    function onDownload(btn) {
        const stream = streamOf(btn);
        if (!stream) return;
        const url = (stream.resolved && stream.resolved.url) || stream.item.url || '';
        if (!url) return;

        const name = `${sanitizeFilename(state.title)}_${qualityLabel(stream.item.quality).replace(/\s+/g, '')}.mp4`;
        const old = btn.textContent;
        btn.disabled = true;
        btn.textContent = '拉取中…';

        const fallback = () => {
            const a = document.createElement('a');
            a.href = url;
            a.download = name;
            a.target = '_blank';
            document.body.appendChild(a);
            a.click();
            a.remove();
            btn.textContent = '已调起';
            btn.disabled = false;
            setTimeout(() => { btn.textContent = old; }, 2500);
        };

        try {
            GM_download({
                url,
                name,
                saveAs: false,
                onload: () => {
                    btn.textContent = '完成!';
                    btn.disabled = false;
                    setTimeout(() => { btn.textContent = old; }, 2500);
                },
                onerror: fallback
            });
        } catch (e) {
            fallback();
        }
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function escapeAttr(s) {
        return escapeHtml(s).replace(/`/g, '&#96;');
    }

    async function parseAndRender(force) {
        const nextData = readNextData();
        if (!nextData || !nextData.props || !nextData.props.pageProps) {
            if (!force) showMessage('未检测到页面数据，请等待页面加载完成…');
            else showMessage('未检测到页面数据（可能触发了站点安全检测，请刷新页面）', true);
            return;
        }

        const pageProps = nextData.props.pageProps;
        const detail = pageProps.detail;
        const vid = pickVideoId(pageProps);

        if (!vid) {
            showMessage('当前页面没有可解析的视频（可能是图文/专题页）');
            return;
        }
        if (!force && vid === currentVid && state) {
            renderStreams();
            return;
        }

        currentVid = vid;
        const title = (detail && (detail.title || detail.name)) || document.title || 'video';
        state = { vid, title, streams: [] };
        showMessage('正在拉取全清晰度资源…');

        let media;
        try {
            media = await fetchMedia(vid);
        } catch (e) {
            showMessage(`请求媒体接口失败：${escapeHtml(e.message)}`, true);
            return;
        }

        const progressive = (((media.data || {}).resource || {}).progressive) || [];
        if (!progressive.length) {
            const status = (media.data || {}).status;
            showMessage(
                status && status !== 'transcoded'
                    ? `视频状态为「${escapeHtml(status)}」，可能仍在转码，请稍后再试`
                    : '未获取到底层视频流',
                true
            );
            return;
        }

        // 高码率优先
        const sorted = progressive.slice().sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        state.streams = sorted.map((item) => ({ item, resolved: null, resolving: true }));
        renderStreams();
        await resolveAll(state.streams);
    }

    /* ============================== 生命周期 ============================== */

    let lastUrl = location.href;
    setInterval(() => {
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            currentVid = null;
            state = null;
            setTimeout(() => parseAndRender(), 600);
        }
    }, 800);

    window.addEventListener('load', () => parseAndRender());
    setTimeout(() => parseAndRender(), 1200);
})();
