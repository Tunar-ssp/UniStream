"use strict";

/**
 * UniStream — Toolbar Controls
 * Wires buttons: Share Screen, Fullscreen, Sidebar, Stop Service, tabs, selectors.
 */

function initControls(signaling, getRtc, startSharing, stopPresentation) {
    // ── Share Screen ────────────────────────────────────────────
    if (UI.btnShareScreen) {
        UI.btnShareScreen.onclick = () => {
            if (UniState.isPresenting) stopPresentation();
            else startSharing('show_all');
        };
    }

    // ── Stop Service (teacher only) ─────────────────────────────
    if (UniConfig.IS_TEACHER && UI.btnStopService) {
        UI.btnStopService.style.display = '';
        UI.btnStopService.onclick = async () => {
            if (!confirm('Stop UniStream server and streamer?')) return;
            try {
                const r = await fetch('/shutdown_all', { method: 'POST' });
                if (!r.ok) {
                    const t = await r.text();
                    log(`Stop failed: ${t}`, 'error');
                    return;
                }
                log('Stopping server...', 'info');
            } catch (e) {
                log(`Stop failed: ${e}`, 'error');
            }
        };
    }

    // ── Fullscreen ──────────────────────────────────────────────
    if (UI.btnFullscreen) {
        UI.btnFullscreen.onclick = () => {
            if (!document.fullscreenElement) {
                const el = document.documentElement;
                const req = (el && el.requestFullscreen) ? el.requestFullscreen.bind(el)
                    : (UI.app && UI.app.requestFullscreen) ? UI.app.requestFullscreen.bind(UI.app)
                        : null;
                if (!req) return;
                Promise.resolve(req()).then(() => UI.app.classList.add('theater-mode')).catch(() => { });
            } else {
                document.exitFullscreen().then(() => UI.app.classList.remove('theater-mode')).catch(() => { });
            }
        };

        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement) UI.app.classList.remove('theater-mode');
        });
    }

    // ── Sidebar ─────────────────────────────────────────────────
    const isSmallScreen = window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
    if (isSmallScreen && UI.sidebar) {
        UI.sidebar.classList.add('hidden');
        if (UI.btnSidebar) UI.btnSidebar.classList.remove('active');
    }

    if (UI.btnSidebar) {
        UI.btnSidebar.onclick = () => {
            UI.sidebar.classList.toggle('hidden');
            UI.btnSidebar.classList.toggle('active', !UI.sidebar.classList.contains('hidden'));
        };
    }

    // Click video to close sidebar on mobile
    if (UI.video) {
        UI.video.addEventListener('click', () => {
            if (!window.matchMedia || !window.matchMedia('(max-width: 820px)').matches) return;
            if (UI.sidebar && !UI.sidebar.classList.contains('hidden')) {
                UI.sidebar.classList.add('hidden');
                if (UI.btnSidebar) UI.btnSidebar.classList.remove('active');
            }
        });
    }

    // ── Tabs ────────────────────────────────────────────────────
    UI.tabs.forEach(t => t.onclick = () => {
        UI.tabs.forEach(x => x.classList.remove('active'));
        UI.panels.forEach(p => p.classList.remove('active'));
        t.classList.add('active');
        const target = document.getElementById(t.dataset.target);
        if (target) target.classList.add('active');
    });

    // ── Resolution selector ─────────────────────────────────────
    if (UI.resSelector) {
        UI.resSelector.onchange = () => {
            const res = UI.resSelector.value;
            UniState.targetRes = res;
            updateResPill();
            log(`Resolution → ${res}`);
            const rtc = getRtc();
            if (rtc && UniState.isPresenting && typeof rtc.updateLocalCapture === 'function') {
                rtc.updateLocalCapture(UniState.targetFps, UniState.targetRes).then(ok => {
                    if (!ok) log('Could not apply new resolution.');
                });
            }
            signaling.send({ type: 'set_resolution', target: 'teacher', res: res });
        };
    }

    // ── FPS selector ────────────────────────────────────────────
    if (UI.fpsSelector) {
        UI.fpsSelector.onchange = () => {
            if (!UniConfig.IS_TEACHER) return;
            UniState.targetFps = UI.fpsSelector.value;
            updateFpsPill();
            const rtc = getRtc();
            if (rtc && UniState.isPresenting && typeof rtc.updateLocalCapture === 'function') {
                rtc.updateLocalCapture(UniState.targetFps, UniState.targetRes).then(ok => {
                    if (!ok) log('Could not apply new FPS.');
                });
            }

            if (UniState.targetFps === 'native') {
                log('FPS → native');
                signaling.send({ type: 'set_fps', target: 'teacher', fps: 0 });
                return;
            }

            const fps = parseInt(UniState.targetFps, 10);
            if (!Number.isFinite(fps)) return;
            log(`FPS → ${fps}`);
            signaling.send({ type: 'set_fps', target: 'teacher', fps });
        };
    }
}

window.initControls = initControls;
