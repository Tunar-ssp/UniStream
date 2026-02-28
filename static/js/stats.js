"use strict";

/**
 * UniStream — Stats Poller
 * Periodically collects WebRTC stats and updates the status footer.
 */

function startStatsPoller(getRtc) {
    let lastBytes = 0;

    setInterval(async () => {
        const rtc = getRtc();
        if (!rtc) return;

        // ── Presenting: read local capture settings ─────────────
        if (UniState.isPresenting && rtc.localStream) {
            const vt = rtc.localStream.getVideoTracks ? rtc.localStream.getVideoTracks()[0] : null;
            if (vt && typeof vt.getSettings === 'function') {
                const s = vt.getSettings();
                if (s && s.width && s.height) UI.statRes.textContent = `${s.width}×${s.height}`;
                if (s && s.frameRate) UI.statFps.textContent = Math.round(s.frameRate);
            }
        }

        // ── Presenting: outbound stats ──────────────────────────
        if (UniState.isPresenting && rtc.outboundPCs && rtc.outboundPCs.size > 0) {
            const pc = rtc.outboundPCs.values().next().value;
            if (!pc) return;
            try {
                const s = await pc.getStats();
                s.forEach(r => {
                    if (r.type === 'outbound-rtp' && r.kind === 'video') {
                        if (r.frameWidth && r.frameHeight) UI.statRes.textContent = `${r.frameWidth}×${r.frameHeight}`;
                        UI.statFps.textContent = Math.round(r.framesPerSecond || 0);
                    }
                });
            } catch (e) { /* ignore stats failure */ }
            return;
        }

        // ── Viewing: inbound stats ──────────────────────────────
        if (!rtc.pc) return;
        try {
            const s = await rtc.pc.getStats();
            s.forEach(r => {
                if (r.type === 'inbound-rtp' && r.kind === 'video' && r.frameWidth) {
                    UniState.videoWidth = r.frameWidth;
                    UniState.videoHeight = r.frameHeight;
                    UI.statRes.textContent = `${r.frameWidth}×${r.frameHeight}`;
                    UI.statFps.textContent = Math.round(r.framesPerSecond || 0);

                    const bytes = r.bytesReceived || 0;
                    if (lastBytes > 0) {
                        const bw = ((bytes - lastBytes) * 8) / 2000; // kbps
                        const mbps = (bw / 1000).toFixed(2);
                        UI.statBw.textContent = mbps + " Mbps";

                        // Colour-code bandwidth
                        const mbpsNum = parseFloat(mbps);
                        if (mbpsNum > 3) UI.statBw.className = 'stat-val stat-good';
                        else if (mbpsNum > 1) UI.statBw.className = 'stat-val stat-mid';
                        else UI.statBw.className = 'stat-val stat-low';
                    }
                    lastBytes = bytes;
                }
            });
        } catch (e) { /* ignore stats failure */ }
    }, 2000);
}

window.startStatsPoller = startStatsPoller;
