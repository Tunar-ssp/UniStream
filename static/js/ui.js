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
    statRole: document.getElementById('statRole'),
    statPresenter: document.getElementById('statPresenter'),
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
    pillRes: document.getElementById('pillRes'),
    pillFps: document.getElementById('pillFps'),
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
    if (UI.statusDot) UI.statusDot.className = "status-dot " + clz;
    if (UI.statusText) UI.statusText.textContent = text;
}

// ── Pill selectors ──────────────────────────────────────────────
function updateResPill() {
    if (!UI.pillRes || !UI.resSelector) return;
    const v = UI.resSelector.value;
    UI.pillRes.textContent = v === 'native' ? 'Native' : v;
}

function updateFpsPill() {
    if (!UI.pillFps || !UI.fpsSelector) return;
    const v = UI.fpsSelector.value;
    UI.pillFps.textContent = v === 'native' ? 'Native FPS' : `${v} FPS`;
}

// ── Presenting UI toggle ────────────────────────────────────────
function setPresentingUi(on) {
    UniState.isPresenting = on;
    if (!UI.btnShareScreen) return;
    UI.btnShareScreen.classList.toggle('active', !on);
    UI.btnShareScreen.style.background = on ? 'rgba(239, 68, 68, 0.15)' : '';
    UI.btnShareScreen.style.borderColor = on ? 'rgba(239, 68, 68, 0.35)' : '';
    const icon = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
            <line x1="8" y1="21" x2="16" y2="21"></line>
            <line x1="12" y1="17" x2="12" y2="21"></line>
        </svg>
    `;
    UI.btnShareScreen.innerHTML = `${icon}${on ? 'Stop Presentation' : 'Share Screen'}`;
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
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
        toast.classList.remove('show');
        toast.classList.add('fade-out');
        setTimeout(() => toast.remove(), 400);
    }, 3000);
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
window.updateResPill = updateResPill;
window.updateFpsPill = updateFpsPill;
window.setPresentingUi = setPresentingUi;
window.showTapToPlay = showTapToPlay;
window.showToast = showToast;
window.updateCursorUI = updateCursorUI;
