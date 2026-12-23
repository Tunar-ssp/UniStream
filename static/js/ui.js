"use strict";

/**
 * UniStream — UI Helpers
 * DOM refs, status updates, pills, dialog, toast notifications, XSS guard.
 */

const UI = {
    video: document.getElementById('video'),
    statusDot: document.getElementById('statusDot'),
    statusText: document.getElementById('statusText'),
    loader: document.getElementById('loadingOverlay'),
    cursor: document.getElementById('remoteCursor'),
    rcOverlay: document.getElementById('rcOverlay'),
    statRes: document.getElementById('statRes'),
    statFps: document.getElementById('statFps'),
    statBw: document.getElementById('statBw'),
    btnSidebar: document.getElementById('btnSidebar'),
    sidebar: document.getElementById('sidebar'),
    tabs: document.querySelectorAll('.tab'),
    panels: document.querySelectorAll('.panel'),
    chatInput: document.getElementById('chatInput'),
    btnSend: document.getElementById('btnSend'),
    chatMessages: document.getElementById('chatMessages'),
    participantList: document.getElementById('participantList'),
    partCount: document.getElementById('partCount'),
    btnShareScreen: document.getElementById('btnShareScreen'),
    btnFullscreen: document.getElementById('btnFullscreen'),
    btnStopService: document.getElementById('btnStopService'),
    resSelector: document.getElementById('resSelector'),
    fpsSelectorWrap: document.getElementById('fpsSelectorWrap'),
    fpsSelector: document.getElementById('fpsSelector'),
    resSelectorWrap: document.getElementById('resSelectorWrap'),
    unread: document.getElementById('unread'),
    chatEmpty: document.getElementById('chatEmpty'),
    videoWrapper: document.getElementById('videoWrapper'),
    logOverlay: document.getElementById('logOverlay'),
    toastContainer: document.getElementById('toastContainer'),
    app: document.getElementById('app'),
};

// ── XSS protection ──────────────────────────────────────────────
function escapeHtml(str) {
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
}

// ── Logging ─────────────────────────────────────────────────────
function log(msg, level = "info") {
    const line = document.createElement('div');
    line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    if (level === "error") line.style.color = "#f44";
    if (UI.logOverlay) {
        UI.logOverlay.appendChild(line);
        UI.logOverlay.scrollTop = UI.logOverlay.scrollHeight;
    }
    console.log(`[App] ${msg}`);
}

// ── Status ──────────────────────────────────────────────────────
function setStatus(clz, text) {
    UI.app.classList.toggle('waiting', clz !== 'connected');
    if (UI.statusDot) UI.statusDot.className = "status-dot " + clz;
    if (UI.statusText) UI.statusText.textContent = text;
}

// ── Empty stage ─────────────────────────────────────────────────
function showWaiting() {
    if (UI.video) UI.video.srcObject = null;
    UI.cursor.classList.remove('visible');
    UI.loader.classList.remove('hidden');
    for (const el of [UI.statRes, UI.statFps, UI.statBw]) el.textContent = '--';
    UI.app.classList.add('waiting');

    const title = document.getElementById('waitTitle');
    const hint = document.getElementById('waitHint');
    const url = document.getElementById('waitUrl');
    const hasStreamer = UniState.participants.has('teacher');
    if (UniConfig.IS_TEACHER) {
        title.textContent = hasStreamer ? 'Starting your screen' : 'The streamer is not running';
        hint.textContent = hasStreamer
            ? 'Students will see it in a moment.'
            : 'Start UniStream on this computer, or share a window from the browser.';
        url.hidden = true;
    } else {
        title.textContent = 'Waiting for the teacher';
        hint.textContent = 'The lesson will appear here by itself.';
    }
    setStatus('connecting', 'Waiting');
}

// ── Address for students (teacher only) ─────────────────────────
async function showJoinLink() {
    if (!UniConfig.IS_TEACHER) return;
    try {
        const { student_url: url } = await (await fetch('/info')).json();
        const link = document.getElementById('joinLink');
        const copy = document.getElementById('joinCopy');
        document.getElementById('joinUrl').textContent = url.replace('http://', '');
        link.hidden = false;
        link.onclick = async () => {
            try {
                await navigator.clipboard.writeText(url);
                copy.textContent = 'Copied';
            } catch (e) {
                copy.textContent = 'Press Ctrl+C';
                getSelection().selectAllChildren(document.getElementById('joinUrl'));
            }
            setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
        };
    } catch (e) { /* the page still works without it */ }
}

// ── Presenting UI toggle ────────────────────────────────────────
function setPresentingUi(on) {
    UniState.isPresenting = on;
    if (UI.btnShareScreen) UI.btnShareScreen.textContent = on ? 'Stop sharing window' : 'Share a window';
}

// ── Tap-to-play ─────────────────────────────────────────────────
function showTapToPlay() {
    const tapOverlay = document.getElementById('tapToPlayOverlay');
    const tapBtn = document.getElementById('tapToPlayBtn');
    if (!tapOverlay || !tapBtn) return;
    tapOverlay.classList.remove('hidden');
    tapBtn.onclick = async () => {
        try {
            UI.video.muted = true;
            await UI.video.play();
            tapOverlay.classList.add('hidden');
        } catch (e) {
            log(`Play error: ${e}`, 'error');
        }
    };
}

// ── Toast notifications ─────────────────────────────────────────
function showToast(message, type = "info") {
    if (!UI.toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    UI.toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ── Cursor ──────────────────────────────────────────────────────
function updateCursorUI(x, y) {
    const rect = UI.video.getBoundingClientRect();
    if (UniState.videoWidth === 0) return;
    const ratio = UniState.videoWidth / UniState.videoHeight;
    const sRatio = rect.width / rect.height;
    let dw, dh, dx = 0, dy = 0;
    if (sRatio > ratio) { dh = rect.height; dw = dh * ratio; dx = (rect.width - dw) / 2; }
    else { dw = rect.width; dh = dw / ratio; dy = (rect.height - dh) / 2; }
    const sx = dx + rect.left + (x / UniState.videoWidth) * dw;
    const sy = dy + rect.top + (y / UniState.videoHeight) * dh;
    UI.cursor.style.transform = `translate(${sx}px, ${sy}px)`;
    UI.cursor.classList.add("visible");
}

window.UI = UI;
window.escapeHtml = escapeHtml;
window.log = log;
window.setStatus = setStatus;
window.showWaiting = showWaiting;
window.showJoinLink = showJoinLink;
window.setPresentingUi = setPresentingUi;
window.showTapToPlay = showTapToPlay;
window.showToast = showToast;
window.updateCursorUI = updateCursorUI;
