// ==UserScript==
// @name         新片场 4K/超清视频无损直链下载助手
// @namespace    https://github.com/Druadach/xinpianchang-downloader
// @version      1.0.0
// @description  免登录解析新片场底层对象存储直链，支持 4K/1080P/720P 无水印/最高码率一键下载与直链复制
// @author       Druadach
// @match        *://www.xinpianchang.com/a*
// @match        *://www.xinpianchang.com/article/*
// @grant        GM_download
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @connect      mod-api.xinpianchang.com
// @connect      ufileos.com
// @connect      xpccdn.com
// @license      MIT
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // 注入样式
    GM_addStyle(`
        #xpc-downloader-box {
            position: fixed;
            top: 100px;
            right: 20px;
            z-index: 999999;
            background: rgba(24, 26, 32, 0.95);
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.15);
            border-radius: 12px;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
            color: #fff;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif;
            font-size: 13px;
            width: 280px;
            overflow: hidden;
            transition: all 0.3s ease;
        }
        #xpc-downloader-header {
            padding: 12px 16px;
            background: rgba(255, 255, 255, 0.05);
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 1px solid rgba(255, 255, 255, 0.1);
            font-weight: 600;
        }
        #xpc-downloader-header .title {
            color: #ff3c69;
            font-weight: bold;
            display: flex;
            align-items: center;
            gap: 6px;
        }
        #xpc-downloader-content {
            padding: 12px 16px;
            max-height: 380px;
            overflow-y: auto;
        }
        .xpc-video-title {
            font-size: 12px;
            color: #aaa;
            margin-bottom: 12px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .xpc-stream-item {
            background: rgba(255, 255, 255, 0.06);
            border-radius: 8px;
            padding: 10px;
            margin-bottom: 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .xpc-stream-info {
            display: flex;
            flex-direction: column;
            gap: 2px;
        }
        .xpc-stream-quality {
            font-weight: bold;
            font-size: 14px;
            color: #fff;
        }
        .xpc-stream-quality.q4k { color: #f5a623; }
        .xpc-stream-quality.q1080p { color: #50e3c2; }
        .xpc-stream-size {
            font-size: 11px;
            color: #888;
        }
        .xpc-btn-group {
            display: flex;
            gap: 6px;
        }
        .xpc-btn {
            padding: 5px 9px;
            border-radius: 6px;
            cursor: pointer;
            border: none;
            font-size: 11px;
            font-weight: 500;
            transition: all 0.2s;
        }
        .xpc-btn-dl {
            background: #e50914;
            color: white;
        }
        .xpc-btn-dl:hover { background: #ff2a38; }
        .xpc-btn-copy {
            background: rgba(255, 255, 255, 0.15);
            color: #ddd;
        }
        .xpc-btn-copy:hover { background: rgba(255, 255, 255, 0.25); color: #fff; }
        .xpc-loading {
            text-align: center;
            padding: 20px;
            color: #999;
        }
    `);

    let currentVid = null;

    function getOrCreateUI() {
        let box = document.getElementById('xpc-downloader-box');
        if (!box) {
            box = document.createElement('div');
            box.id = 'xpc-downloader-box';
            box.innerHTML = `
                <div id="xpc-downloader-header">
                    <span class="title">🎬 4K/超清下载助手</span>
                    <span style="font-size:11px; color:#777; cursor:pointer;" id="xpc-min-btn">收起</span>
                </div>
                <div id="xpc-downloader-content">
                    <div class="xpc-loading">正在解析页面数据...</div>
                </div>
            `;
            document.body.appendChild(box);

            const minBtn = box.querySelector('#xpc-min-btn');
            const content = box.querySelector('#xpc-downloader-content');
            minBtn.onclick = () => {
                if (content.style.display === 'none') {
                    content.style.display = 'block';
                    minBtn.innerText = '收起';
                } else {
                    content.style.display = 'none';
                    minBtn.innerText = '展开';
                }
            };
        }
        return box.querySelector('#xpc-downloader-content');
    }

    function parseAndRender() {
        const contentDiv = getOrCreateUI();

        const nextDataEl = document.getElementById('__NEXT_DATA__');
        if (!nextDataEl) {
            contentDiv.innerHTML = `<div class="xpc-loading">未检测到视频数据，请等待页面加载...</div>`;
            return;
        }

        let detail = null;
        try {
            const nextData = JSON.parse(nextDataEl.textContent);
            detail = nextData?.props?.pageProps?.detail;
        } catch (e) {
            console.error('解析 __NEXT_DATA__ 失败', e);
        }

        if (!detail) {
            contentDiv.innerHTML = `<div class="xpc-loading">暂未找到视频信息</div>`;
            return;
        }

        const vid = detail.video_library_id || detail.vid;
        const title = (detail.title || 'video').replace(/[\\/:*?"<>|]/g, '_');

        if (vid === currentVid) return;
        currentVid = vid;

        contentDiv.innerHTML = `<div class="xpc-loading">正在拉取全清晰度资源...</div>`;

        const apiUrl = `https://mod-api.xinpianchang.com/mod/api/v2/media/${vid}?appKey=61a2f329348b3bf77&extend=userInfo%2CuserStatus`;

        GM_xmlhttpRequest({
            method: 'GET',
            url: apiUrl,
            onload: function (res) {
                try {
                    const data = JSON.parse(res.responseText);
                    const progressive = data?.data?.resource?.progressive || [];

                    if (progressive.length === 0) {
                        contentDiv.innerHTML = `<div class="xpc-loading">未获取到底层视频流</div>`;
                        return;
                    }

                    let html = `<div class="xpc-video-title" title="${title}">${title}</div>`;

                    progressive.forEach((item) => {
                        let directUrl = '';
                        if (item.s3Url && item.s3Url.startsWith('s3://')) {
                            directUrl = item.s3Url.replace(/^s3:\/\/[^/]+\/([^/]+)\//, 'https://$1.cn-bj.ufileos.com/');
                        } else {
                            directUrl = item.url;
                        }

                        const sizeMB = (item.filesize / (1024 * 1024)).toFixed(1);
                        const qualityClass = item.quality === '4k' ? 'q4k' : (item.quality === '1080p' ? 'q1080p' : '');
                        const qUpper = item.quality.toUpperCase();

                        html += `
                            <div class="xpc-stream-item">
                                <div class="xpc-stream-info">
                                    <div class="xpc-stream-quality ${qualityClass}">${qUpper} (${item.width}x${item.height})</div>
                                    <div class="xpc-stream-size">${sizeMB} MB · ${item.fps || '25'} fps</div>
                                </div>
                                <div class="xpc-btn-group">
                                    <button class="xpc-btn xpc-btn-copy" data-url="${directUrl}">复制</button>
                                    <button class="xpc-btn xpc-btn-dl" data-url="${directUrl}" data-name="${title}_${qUpper}.mp4">下载</button>
                                </div>
                            </div>
                        `;
                    });

                    contentDiv.innerHTML = html;

                    contentDiv.querySelectorAll('.xpc-btn-copy').forEach(btn => {
                        btn.onclick = () => {
                            GM_setClipboard(btn.dataset.url);
                            const oldText = btn.innerText;
                            btn.innerText = '已复制!';
                            setTimeout(() => btn.innerText = oldText, 1500);
                        };
                    });

                    contentDiv.querySelectorAll('.xpc-btn-dl').forEach(btn => {
                        btn.onclick = () => {
                            const url = btn.dataset.url;
                            const name = btn.dataset.name;
                            btn.innerText = '拉取中...';
                            btn.disabled = true;

                            GM_download({
                                url: url,
                                name: name,
                                saveAs: false,
                                onload: () => {
                                    btn.innerText = '完成!';
                                    btn.disabled = false;
                                    setTimeout(() => btn.innerText = '下载', 2000);
                                },
                                onerror: () => {
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = name;
                                    a.target = '_blank';
                                    document.body.appendChild(a);
                                    a.click();
                                    a.remove();
                                    btn.innerText = '已调起';
                                    btn.disabled = false;
                                }
                            });
                        };
                    });

                } catch (err) {
                    contentDiv.innerHTML = `<div class="xpc-loading">解析错误: ${err.message}</div>`;
                }
            },
            onerror: function () {
                contentDiv.innerHTML = `<div class="xpc-loading">请求媒体接口失败</div>`;
            }
        });
    }

    let lastUrl = location.href;
    setInterval(() => {
        if (location.href !== lastUrl) {
            lastUrl = location.href;
            currentVid = null;
            parseAndRender();
        }
    }, 800);

    window.addEventListener('load', parseAndRender);
    setTimeout(parseAndRender, 1000);

})();
