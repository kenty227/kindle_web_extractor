// ==UserScript==
// @name         Kindle杂志图片提取下载器
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  提取Kindle杂志当前页面的图片
// @author       Kenty
// @match        https://read.amazon.co.jp/*
// @grant        GM_download
// @grant        GM_log
// ==/UserScript==

(function() {
    'use strict';

    function getVisibleIframes() {
        const iframes = document.querySelectorAll('iframe');
        const visible = [];
        iframes.forEach((iframe, i) => {
            const style = window.getComputedStyle(iframe);
            if (style.visibility === 'visible' && style.display !== 'none') {
                visible.push({index: i, iframe: iframe});
            }
        });
        // 按iframe index排序，index大的在后面（后面的才是当前页）
        visible.sort((a, b) => a.index - b.index);
        return visible;
    }

    function extractImagesFromIframe(iframe, iframeIndex) {
        try {
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            const imgs = doc.querySelectorAll('img');
            const images = [];
            for (let img of imgs) {
                if (img.src.startsWith('data:image') && img.width > 1000) {
                    const rect = img.getBoundingClientRect();
                    images.push({
                        src: img.src,
                        iframeIndex: iframeIndex,
                        x: Math.round(rect.x),
                        y: Math.round(rect.y),
                        w: Math.round(rect.width),
                        h: Math.round(rect.height),
                        naturalW: img.naturalWidth,
                        naturalH: img.naturalHeight
                    });
                }
            }
            return images;
        } catch(e) {
            return [];
        }
    }

    function getCurrentPage() {
        const re = /Location (\d+) of (\d+)/;
        function findInDoc(doc) {
            if (!doc || !doc.body) return null;
            const text = doc.body.innerText || doc.body.textContent || '';
            const match = text.match(re);
            return match ? { current: parseInt(match[1]), total: parseInt(match[2]) } : null;
        }
        let info = findInDoc(document);
        if (info) return info;
        const visible = getVisibleIframes();
        for (const v of visible) {
            try {
                const doc = v.iframe.contentDocument || v.iframe.contentWindow?.document;
                info = findInDoc(doc);
                if (info) return info;
            } catch (e) {}
        }
        return null;
    }

    // 页码条在鼠标悬浮到页面下方时才显示，需要先模拟悬浮再读取
    function revealLocationUI() {
        document.body.dispatchEvent(new MouseEvent('mousemove', {
            clientX: window.innerWidth / 2,
            clientY: window.innerHeight - 30,
            bubbles: true
        }));
        const visible = getVisibleIframes();
        for (const v of visible) {
            try {
                const doc = v.iframe.contentDocument || v.iframe.contentWindow?.document;
                if (doc && doc.body) {
                    const w = doc.documentElement.clientWidth || doc.body.clientWidth || 0;
                    const h = doc.documentElement.clientHeight || doc.body.clientHeight || 0;
                    if (w && h) {
                        doc.body.dispatchEvent(new MouseEvent('mousemove', {
                            clientX: w / 2,
                            clientY: h - 30,
                            bubbles: true
                        }));
                    }
                }
            } catch (e) {}
        }
    }

    function downloadBase64(src, filename) {
        const m = src.match(/^data:([^;]+);/);
        const mime = (m && m[1]) || 'image/jpeg';
        const base64 = src.split(',')[1];
        const byteCharacters = atob(base64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        
        // 使用 GM_download 直接下载
        GM_download({
            url: blobUrl,
            name: filename,
            saveAs: false,
            onerror: function(e) {
                console.error('下载失败:', e);
            }
        });
        
        // 清理
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    }

    // 将 data URL 转为 Blob（供写入目录用），根据 data URL 的 MIME 使用正确类型
    function base64DataUrlToBlob(src) {
        const m = src.match(/^data:([^;]+);/);
        const mime = (m && m[1]) || 'image/jpeg';
        const base64 = src.split(',')[1];
        const byteCharacters = atob(base64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        return new Blob([byteArray], { type: mime });
    }

    // 已选择的下载目录句柄（File System Access API），选后直接写入此处，不再弹窗
    let chosenDirHandle = null;
    let chosenDirName = '';

    async function writeBlobToDir(dirHandle, blob, filename) {
        const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
    }

    async function saveImage(src, filename) {
        if (chosenDirHandle) {
            const blob = base64DataUrlToBlob(src);
            await writeBlobToDir(chosenDirHandle, blob, filename);
        } else {
            downloadBase64(src, filename);
        }
    }

    // 合并并下载（无损：按原始像素尺寸上下堆叠，不缩放，输出 PNG）
    async function mergeAndDownload(images, pageNum) {
        const status = document.getElementById('status');
        
        if (images.length === 1) {
            const filename = `page_${String(pageNum).padStart(3, '0')}.jpg`;
            await saveImage(images[0].src, filename);
            status.textContent = '已下载 1 张图片';
            return;
        }
        
        const loadedImages = [];
        for (let i = 0; i < images.length; i++) {
            const imgInfo = images[i];
            const img = new Image();
            await new Promise((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('图片加载失败'));
                img.src = imgInfo.src;
            });
            loadedImages.push({ img, info: imgInfo });
            status.textContent = `处理中 ${i + 1}/${images.length}...`;
        }

        const totalH = loadedImages.reduce((s, item) => s + item.img.naturalHeight, 0);
        const maxW = Math.max(...loadedImages.map(item => item.img.naturalWidth));
        const canvas = document.createElement('canvas');
        canvas.width = maxW;
        canvas.height = totalH;
        const ctx = canvas.getContext('2d');
        let y = 0;
        for (const item of loadedImages) {
            const nw = item.img.naturalWidth;
            const nh = item.img.naturalHeight;
            ctx.drawImage(item.img, 0, 0, nw, nh, 0, y, nw, nh);
            y += nh;
        }
        const dataUrl = canvas.toDataURL('image/png');
        const filename = `page_${String(pageNum).padStart(3, '0')}.png`;
        await saveImage(dataUrl, filename);
        status.textContent = `已下载合并后的图片(无损): ${filename}`;
    }

    async function extractCurrentPage() {
        const pageInfo = getCurrentPage();
        if (!pageInfo) {
            console.log('无法获取页码');
            return null;
        }

        const visibleIframes = getVisibleIframes();
        
        let allImages = [];
        for (let v of visibleIframes) {
            const imgs = extractImagesFromIframe(v.iframe, v.index);
            allImages = allImages.concat(imgs);
        }

        console.log(`页码: ${pageInfo.current}, 图片数: ${allImages.length}`);
        
        if (allImages.length === 0) {
            console.log('没有找到图片');
            return null;
        }

        // 按iframe index排序，index大的在后面（后面的才是当前页）
        allImages.sort((a, b) => b.iframeIndex - a.iframeIndex);

        // 计算当前页实际图片
        // 如果有4张，前2张是当前页+1（左边），后2张是当前页（右边）
        // 如果有2张，都是当前页
        let currentPageImages = allImages;
        let actualPageNum = pageInfo.current;

        if (allImages.length >= 4) {
            currentPageImages = allImages.slice(2, 4); // 取后2张（右边=当前页）
            actualPageNum = pageInfo.current;
        }

        // 直接合并成1张图下载
        await mergeAndDownload(currentPageImages, actualPageNum);
        
        return pageInfo.current;
    }

    // 翻页 - PageDown 向后翻页
    function goToNextPage() {
        document.activeElement?.blur();
        
        const eventInit = { 
            key: 'PageDown', 
            code: 'PageDown', 
            keyCode: 34, 
            which: 34, 
            bubbles: true,
            cancelable: true 
        };
        
        document.dispatchEvent(new KeyboardEvent('keydown', eventInit));
        setTimeout(() => document.dispatchEvent(new KeyboardEvent('keyup', eventInit)), 50);
        
        console.log('已发送 PageDown 翻页事件');
    }

    // 可见内容的简单指纹，用于判断翻页后内容是否变化（当页码读不到时）
    function getContentFingerprint() {
        const visible = getVisibleIframes();
        let parts = [];
        for (const v of visible) {
            try {
                const imgs = extractImagesFromIframe(v.iframe, v.index);
                imgs.forEach(img => {
                    parts.push(img.src.length + '-' + (img.src.substring(0, 80) || ''));
                });
            } catch (e) {}
        }
        return parts.length ? parts.join('|') : 'empty';
    }

    // 创建控制面板
    function createPanel() {
        const panel = document.createElement('div');
        panel.style.cssText = `
            position: fixed;
            top: 60px;
            left: 10px;
            background: white;
            padding: 15px;
            border-radius: 8px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.3);
            z-index: 99999;
            font-family: Arial, sans-serif;
            min-width: 250px;
        `;

        panel.innerHTML = `
            <h3 style="margin:0 0 10px 0">Kindle 图片提取器</h3>
            <p>当前: <span id="page-num" style="font-weight:bold;color:#0066cc">-</span></p>
            <p>图片: <span id="img-count" style="color:#666">-</span></p>
            <p style="margin:8px 0 4px 0;font-size:12px;color:#666">下载目录: <span id="chosen-dir" style="color:#0066cc">未选择（将使用浏览器默认）</span></p>
            <button id="choose-dir-btn" style="padding:6px 12px;margin:0 0 8px 0;cursor:pointer">选择下载目录</button>
            <p style="margin:0 0 8px 0;font-size:11px;color:#888">选后自动保存到该目录，无需每次确认</p>
            <div style="margin:8px 0">
                <label style="margin-right:12px"><input type="radio" name="download-mode" value="raw" checked> 下载原图</label>
                <label><input type="radio" name="download-mode" value="merge"> 下载合并图</label>
            </div>
            <button id="extract-btn" style="padding:8px 15px;margin:5px 0;cursor:pointer">下载</button>
            <br>
            <button id="next-btn" style="padding:8px 15px;margin:5px 0 5px 0;cursor:pointer">下一页</button>
            <hr style="margin:10px 0">
            <div style="margin:5px 0">
                <label>起始: <input type="number" id="start-page" value="1" min="1" style="width:50px"></label>
                <label>结束: <input type="number" id="end-page" value="10" min="1" style="width:50px"></label>
            </div>
            <div style="margin:5px 0">
                <label>间隔(秒): <input type="number" id="interval" value="3" min="1" style="width:40px"></label>
            </div>
            <button id="auto-btn" style="padding:8px 15px;cursor:pointer;background:#4CAF50;color:white;border:none;border-radius:4px">自动提取</button>
            <button id="stop-btn" style="padding:8px 15px;cursor:pointer;background:#f44336;color:white;border:none;border-radius:4px">停止</button>
            <p id="status" style="color:gray;font-size:12px;margin:10px 0 0 0"></p>
        `;

        document.body.appendChild(panel);

        let autoRunning = false;
        let autoStopped = false;
        let lastRevealForPanel = 0;
        let lastTrackedPage = null;
        let lastTotalPages = null;

        function updateInfo() {
            let info = getCurrentPage();
            if (!info && Date.now() - lastRevealForPanel > 2000) {
                lastRevealForPanel = Date.now();
                revealLocationUI();
            } else if (info) {
                lastRevealForPanel = 0;
            }
            info = getCurrentPage();
            if (info) {
                lastTrackedPage = info.current;
                lastTotalPages = info.total;
                document.getElementById('page-num').textContent = `${info.current} / ${info.total}`;
            } else if (lastTrackedPage != null) {
                document.getElementById('page-num').textContent = `${lastTrackedPage} / ${lastTotalPages || '?'}`;
            }
            
            const iframes = getVisibleIframes();
            let count = 0;
            for (let v of iframes) {
                try {
                    const doc = v.iframe.contentDocument || v.iframe.contentWindow?.document;
                    if (doc) {
                        const imgs = doc.querySelectorAll('img');
                        imgs.forEach(img => {
                            if (img.src.startsWith('data:image') && img.width > 1000) count++;
                        });
                    }
                } catch(e) {}
            }
            document.getElementById('img-count').textContent = count + '张';
        }

        setInterval(updateInfo, 300);

        function updateChosenDirDisplay() {
            const el = document.getElementById('chosen-dir');
            if (el) el.textContent = chosenDirName || '未选择（将使用浏览器默认）';
        }

        document.getElementById('choose-dir-btn').addEventListener('click', async () => {
            if (typeof showDirectoryPicker !== 'function') {
                document.getElementById('status').textContent = '当前浏览器不支持选择目录（请用 Chrome/Edge）';
                return;
            }
            try {
                const handle = await showDirectoryPicker({ mode: 'readwrite' });
                chosenDirHandle = handle;
                chosenDirName = handle.name;
                updateChosenDirDisplay();
                document.getElementById('status').textContent = '已选择: ' + handle.name;
            } catch (e) {
                if (e.name !== 'AbortError') {
                    document.getElementById('status').textContent = '选择失败: ' + (e.message || e.name);
                }
            }
        });

        // 下载：根据单选框选择执行合并或原图
        function getDownloadMergeMode() {
            return document.querySelector('input[name="download-mode"]:checked')?.value === 'merge';
        }

        async function downloadCurrentPageRaw(pageInfo, allImages) {
            const status = document.getElementById('status');
            for (let i = 0; i < allImages.length; i++) {
                const img = allImages[i];
                let actualPage = pageInfo.current;
                if (allImages.length >= 4 && i < 2) actualPage = pageInfo.current + 1; // 前2张=左边=当前页+1
                const partNum = allImages.length >= 4 ? (i % 2) + 1 : i + 1; // 4张时每页从 part1 开始
                const filename = `page_${String(actualPage).padStart(3, '0')}_part${partNum}_${img.naturalW}x${img.naturalH}.jpg`;
                await saveImage(img.src, filename);
                status.textContent = `下载 ${i + 1}/${allImages.length}: page_${actualPage}_part${partNum}...`;
                await new Promise(r => setTimeout(r, 500));
            }
            status.textContent = `已下载 ${allImages.length} 张原图`;
        }

        document.getElementById('extract-btn').addEventListener('click', async () => {
            const pageInfo = getCurrentPage();
            if (!pageInfo) {
                document.getElementById('status').textContent = '无法获取页码';
                return;
            }
            const visibleIframes = getVisibleIframes();
            let allImages = [];
            for (const v of visibleIframes) {
                const imgs = extractImagesFromIframe(v.iframe, v.index);
                allImages = allImages.concat(imgs);
            }
            if (allImages.length === 0) {
                document.getElementById('status').textContent = '没有找到图片';
                return;
            }
            allImages.sort((a, b) => b.iframeIndex - a.iframeIndex);
            if (getDownloadMergeMode()) {
                await extractCurrentPage();
            } else {
                await downloadCurrentPageRaw(pageInfo, allImages);
            }
        });

        document.getElementById('next-btn').addEventListener('click', async () => {
            const status = document.getElementById('status');
            status.textContent = '翻页中...';
            
            revealLocationUI();
            await new Promise(r => setTimeout(r, 300));
            const before = getCurrentPage();
            
            goToNextPage();
            
            await new Promise(r => setTimeout(r, 2000));
            revealLocationUI();
            await new Promise(r => setTimeout(r, 400));
            
            const after = getCurrentPage();
            if (after && after.current !== before?.current) {
                status.textContent = `已翻到 ${after.current} 页`;
            } else {
                status.textContent = '翻页无反应，请手动翻页';
            }
        });

        document.getElementById('auto-btn').addEventListener('click', async () => {
            const start = parseInt(document.getElementById('start-page').value);
            const end = parseInt(document.getElementById('end-page').value);
            const interval = parseInt(document.getElementById('interval').value) * 1000;
            const status = document.getElementById('status');

            if (!chosenDirHandle) {
                if (typeof showDirectoryPicker !== 'function') {
                    status.textContent = '请先点击「选择下载目录」；当前浏览器不支持则使用默认下载';
                    return;
                }
                try {
                    const handle = await showDirectoryPicker({ mode: 'readwrite' });
                    chosenDirHandle = handle;
                    chosenDirName = handle.name;
                    updateChosenDirDisplay();
                } catch (e) {
                    if (e.name === 'AbortError') {
                        status.textContent = '已取消';
                        return;
                    }
                    status.textContent = '选择目录失败: ' + (e.message || e.name);
                    return;
                }
            }

            autoRunning = true;
            autoStopped = false;
            status.textContent = `开始提取 ${start}-${end} 页...`;

            let lastPage = 0;
            let consecutiveSame = 0;
            let trackedPage = null;
            let totalPages = null;
            
            async function waitForPageChange(fromPage, fingerprintBefore, timeout = 6000, pageStep = 1) {
                revealLocationUI();
                await new Promise(r => setTimeout(r, 400));
                const start = Date.now();
                while (Date.now() - start < timeout) {
                    revealLocationUI();
                    const info = getCurrentPage();
                    if (info && info.current !== fromPage) {
                        return info.current;
                    }
                    await new Promise(r => setTimeout(r, 300));
                }
                await new Promise(r => setTimeout(r, 800));
                revealLocationUI();
                await new Promise(r => setTimeout(r, 300));
                const info = getCurrentPage();
                if (info && info.current !== fromPage) {
                    return info.current;
                }
                if (fingerprintBefore != null) {
                    const after = getContentFingerprint();
                    if (after !== fingerprintBefore && after !== 'empty') {
                        return fromPage + pageStep; // 4张图时翻页实际进了2页，传 pageStep=2
                    }
                }
                return null;
            }
            
            while (autoRunning && !autoStopped) {
                revealLocationUI();
                await new Promise(r => setTimeout(r, 350));
                let pageInfo = getCurrentPage();
                if (pageInfo) {
                    trackedPage = pageInfo.current;
                    totalPages = pageInfo.total;
                    lastTrackedPage = pageInfo.current;
                    lastTotalPages = pageInfo.total;
                }
                const currentPage = pageInfo ? pageInfo.current : trackedPage;
                if (currentPage == null) {
                    trackedPage = start;
                    lastTrackedPage = start;
                    await new Promise(r => setTimeout(r, 500));
                    continue;
                }
                
                // 检查是否重复抓同一页（翻页失败）
                if (currentPage === lastPage && lastPage !== 0) {
                    consecutiveSame++;
                    status.textContent = `页码未变 (${currentPage})，重试 ${consecutiveSame}/3...`;
                    
                    if (consecutiveSame >= 3) {
                        status.textContent = `翻页失败，已停止在第 ${currentPage} 页`;
                        break;
                    }
                    
                    const fingerprintBefore = getContentFingerprint();
                    goToNextPage();
                    const imageCount = getVisibleIframes().reduce((n, v) => n + extractImagesFromIframe(v.iframe, v.index).length, 0);
                    const newPage = await waitForPageChange(currentPage, fingerprintBefore, 6000, imageCount >= 4 ? 2 : 1);
                    if (!newPage) {
                        status.textContent = `翻页无反应，已停止在第 ${currentPage} 页`;
                        break;
                    }
                    trackedPage = newPage;
                    lastTrackedPage = newPage;
                    await new Promise(r => setTimeout(r, interval));
                    continue;
                }
                
                consecutiveSame = 0;
                lastPage = currentPage;
                
                // 检查是否已抓完（先提取当前页，再判断）
                if (currentPage > end) {
                    status.textContent = `已完成！已抓到第 ${currentPage} 页，超过目标 ${end} 页`;
                    break;
                }

                // 提取当前页
                const visibleIframes = getVisibleIframes();
                let allImages = [];
                for (let v of visibleIframes) {
                    const imgs = extractImagesFromIframe(v.iframe, v.index);
                    allImages = allImages.concat(imgs);
                }

                if (allImages.length > 0) {
                    allImages.sort((a, b) => b.iframeIndex - a.iframeIndex);
                    if (getDownloadMergeMode()) {
                        let currentPageImages = allImages;
                        let actualPageNum = currentPage;
                        if (allImages.length >= 4) {
                            // 左边=当前页，右边=当前页+1，两页都要合并下载
                            await mergeAndDownload(allImages.slice(0, 2), currentPage + 1);
                            await mergeAndDownload(allImages.slice(2, 4), currentPage);
                        } else {
                            await mergeAndDownload(currentPageImages, actualPageNum);
                        }
                    } else {
                        for (let j = 0; j < allImages.length; j++) {
                            const img = allImages[j];
                            let actualPage = currentPage;
                            if (allImages.length >= 4 && j < 2) actualPage = currentPage + 1; // 前2张=左边=当前页+1
                            const partNum = allImages.length >= 4 ? (j % 2) + 1 : j + 1; // 4张时每页从 part1 开始
                            const filename = `page_${String(actualPage).padStart(3, '0')}_part${partNum}_${img.naturalW}x${img.naturalH}.jpg`;
                            await saveImage(img.src, filename);
                            status.textContent = `第${actualPage}页 part${partNum}: 下载中...`;
                            await new Promise(r => setTimeout(r, 300));
                        }
                        status.textContent = `已提取第 ${currentPage} 页 (${allImages.length}张)`;
                    }
                }

                // 翻到下一页
                if (currentPage < end) {
                    const fingerprintBefore = getContentFingerprint();
                    goToNextPage();
                    const newPage = await waitForPageChange(currentPage, fingerprintBefore, 6000, allImages.length >= 4 ? 2 : 1);
                    if (!newPage) {
                        status.textContent = `翻页无反应，已停止在第 ${currentPage} 页`;
                        break;
                    }
                    trackedPage = newPage;
                    lastTrackedPage = newPage;
                    status.textContent = `已翻到第 ${newPage} 页`;
                    await new Promise(r => setTimeout(r, interval));
                } else {
                    status.textContent = `完成! 共提取 ${currentPage - start + 1} 页`;
                    break;
                }
            }

            if (!autoStopped) {
                status.textContent = getDownloadMergeMode() ? '完成!' : '完成! 请运行 Python 脚本合并';
            }
            autoRunning = false;
        });

        document.getElementById('stop-btn').addEventListener('click', () => {
            autoStopped = true;
            autoRunning = false;
            document.getElementById('status').textContent = '已停止';
        });
    }

    // E 键提取
    document.addEventListener('keydown', (e) => {
        if (e.key === 'e' || e.key === 'E') {
            document.getElementById('extract-btn')?.click();
        }
    });

    setTimeout(createPanel, 2000);

    console.log('Kindle 图片提取器已加载. 按 E 提取, 点击按钮翻页');
})();
