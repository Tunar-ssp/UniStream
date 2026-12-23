"use strict";

/**
 * UniStream — App Orchestrator
 * Thin bootstrap that wires all modules together.
 */
(() => {
    const signaling = new SignalingChannel(UniConfig.WS_URL);
    let rtc = null;
    let modulesReady = false;

    const getRtc = () => rtc;

    // ── Signaling callbacks ─────────────────────────────────────
    signaling.onConnect = () => {
        log("WebSocket connected.");
        setStatus("connecting", "Connecting");
    };

    signaling.onDisconnect = () => {
        setStatus("connecting", "Reconnecting");
    };

    signaling.onReconnect = () => {
        log("WebSocket reconnected.");
        setStatus("connecting", "Connecting");
    };

    signaling.onMessage = async (msg) => {
        switch (msg.type) {
            case "welcome":
                UniState.myId = msg.peer_id;
                UniState.presenterId = msg.presenter;
                log(`Welcome! I am ${UniState.myId}, role: ${UniState.myRole}`);

                for (const el of [UI.btnShareScreen, UI.fpsSelectorWrap, UI.resSelectorWrap]) {
                    el.hidden = !UniConfig.IS_TEACHER;
                }

                // After a reconnect the old connections are useless; start clean.
                if (rtc) {
                    rtc.onShareStopped = null;
                    rtc.stopAllSharing();
                    rtc.cleanupInbound();
                    setPresentingUi(false);
                    UniState.participants.clear();
                }

                rtc = new WebRTCManager(signaling, UniState.myId);
                rtc.onStream = (stream) => {
                    UI.video.srcObject = stream;
                    UI.video.muted = true;
                    UI.video.play().catch(e => {
                        log(`Play error: ${e}`, "error");
                        showTapToPlay();
                    });
                    UI.loader.classList.add("hidden");
                    setStatus("connected", "Live");
                };
                rtc.onData = (label, data) => {
                    if (label === "control") {
                        try {
                            const m = JSON.parse(data);
                            if (m.type === "cursor") updateCursorUI(m.x, m.y);
                        } catch (e) { /* ignore */ }
                    }
                };
                rtc.onShareStopped = () => {
                    setPresentingUi(false);
                    signaling.send({ type: 'stop_presenting' });
                };
                rtc.onConnectionStateChange = (state) => {
                    log(`Connection: ${state}`);
                };

                if (msg.peers) {
                    for (let pid in msg.peers) UniState.participants.set(pid, { role: msg.peers[pid] });
                }
                UniState.participants.set(UniState.myId, { role: UniState.myRole });
                renderParticipants(signaling);

                showWaiting();
                if (!modulesReady) {
                    modulesReady = true;
                    initChat(signaling);
                    initControls(signaling, getRtc, startSharing, stopPresentation);
                    startStatsPoller(getRtc);
                    showJoinLink();
                }
                break;

            case "peer_joined":
                UniState.participants.set(msg.peer_id, { role: msg.role });
                renderParticipants(signaling);
                break;

            case "viewer-joined":
                // Sent to the presenter for new viewers and for refreshed pages.
                if (rtc && rtc.localStream) {
                    rtc.closeSender(msg.viewerId);
                    await rtc.createSenderPC(msg.viewerId, rtc.localStream);
                }
                break;

            case "peer_left":
                UniState.participants.delete(msg.peer_id);
                if (rtc) rtc.closeSender(msg.peer_id);
                // If the presenter left, a presenter_changed message follows.
                renderParticipants(signaling);
                break;

            case "presenter_changed":
                UniState.presenterId = msg.presenter;
                renderParticipants(signaling);
                if (UniState.presenterId === UniState.myId) {
                    if (rtc) rtc.cleanupInbound();
                    if (rtc && rtc.localStream) {
                        UniState.participants.forEach((_, id) => {
                            if (id !== UniState.myId && id !== 'teacher') rtc.createSenderPC(id, rtc.localStream);
                        });
                    }
                } else {
                    teardownStream();
                }
                break;

            case "offer":
                if (msg.source === UniState.presenterId || UniState.myRole === 'teacher') {
                    await rtc.handleOffer(msg.source, msg.data);
                }
                break;
            case "answer": await rtc.handleAnswer(msg.source, msg.data); break;
            case "ice": await rtc.handleIce(msg.source, msg.data); break;

            case "chat": addChatMsg(displayName(msg.name), msg.text, false); break;
            case "request_share": handleShareRequest(msg.source); break;
            case "grant_share": startSharing(msg.mode); break;
            case "deny_share":
                showToast("Share request denied", "warning");
                break;
        }
    };

    // ── Helpers ─────────────────────────────────────────────────
    function teardownStream() {
        if (rtc) rtc.cleanupInbound();
        showWaiting();
    }

    async function startSharing(mode) {
        try {
            const stream = await rtc.startScreenShare(mode, UniState.participants, UniState.targetFps, UniState.targetRes);
            UI.video.srcObject = stream;
            UI.video.muted = true;
            UI.loader.classList.add("hidden");
            setStatus("connected", "Sharing your window");
            setPresentingUi(true);
        } catch (e) {
            const msg = (e && e.message) ? e.message : String(e);
            log(`Share failed: ${msg}`, "error");
            if (e && e.name !== "NotAllowedError") showToast(msg, "error");
            setPresentingUi(false);
        }
    }

    function stopPresentation() {
        if (rtc) rtc.stopAllSharing();
    }

    function handleShareRequest(source) {
        if (!UniConfig.IS_TEACHER) return;
        const dialog = document.getElementById('dialogOverlay');
        document.getElementById('dialogTitle').textContent = 'Share request';
        document.getElementById('dialogDesc').textContent = `${displayName(source)} wants to share their screen.`;
        document.getElementById('dialogActions').innerHTML = `
            <button class="btn primary" onclick="resolveShare('${escapeHtml(source)}', 'show_all')">Show everyone</button>
            <button class="btn" onclick="resolveShare('${escapeHtml(source)}', 'show_teacher')">Only me</button>
            <button class="btn danger" onclick="resolveShare('${escapeHtml(source)}', 'deny')">Deny</button>
        `;
        dialog.style.display = 'flex';
    }

    window.resolveShare = (target, mode) => {
        document.getElementById('dialogOverlay').style.display = 'none';
        if (mode === 'deny') signaling.send({ type: "deny_share", target });
        else signaling.send({ type: "grant_share", target, mode });
    };

    // ── Bootstrap ───────────────────────────────────────────────
    signaling.connect({ role: UniState.myRole, client_id: UniState.clientId });
    log("UniStream v" + UniConfig.VERSION + " initialized.");

})();
