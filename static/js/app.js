"use strict";

/**
 * UniStream — App Orchestrator
 * Thin bootstrap that wires all modules together.
 */
(() => {
    const signaling = new SignalingChannel(UniConfig.WS_URL);
    let rtc = null;

    const getRtc = () => rtc;

    // ── Signaling callbacks ─────────────────────────────────────
    signaling.onConnect = () => {
        log("WebSocket connected.");
        setStatus("connecting", "Handshaking...");
    };

    signaling.onDisconnect = () => {
        setStatus("connecting", "Reconnecting...");
    };

    signaling.onReconnect = () => {
        log("WebSocket reconnected.");
        setStatus("connecting", "Handshaking...");
    };

    signaling.onMessage = async (msg) => {
        switch (msg.type) {
            case "welcome":
                UniState.myId = msg.peer_id;
                UniState.presenterId = msg.presenter;
                log(`Welcome! I am ${UniState.myId}, role: ${UniState.myRole}`);

                if (!UniConfig.IS_TEACHER && UI.btnShareScreen) UI.btnShareScreen.style.display = 'none';
                if (UniConfig.IS_TEACHER && UI.fpsSelectorWrap) UI.fpsSelectorWrap.style.display = 'flex';

                rtc = new WebRTCManager(signaling, UniState.myId);
                rtc.onStream = (stream) => {
                    UI.video.srcObject = stream;
                    UI.video.muted = true;
                    UI.video.play().catch(e => {
                        log(`Play error: ${e}`, "error");
                        showTapToPlay();
                    });
                    UI.loader.classList.add("hidden");
                    setStatus("connected", "Streaming");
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
                    if (UniState.presenterId === UniState.myId) {
                        setStatus("connected", "Streaming");
                    }
                };
                rtc.onConnectionStateChange = (state) => {
                    log(`Connection: ${state}`);
                };

                if (msg.peers) {
                    for (let pid in msg.peers) UniState.participants.set(pid, { role: msg.peers[pid] });
                }
                UniState.participants.set(UniState.myId, { role: UniState.myRole });
                renderParticipants(signaling);
                if (UI.statRole) UI.statRole.textContent = UniState.myRole.toUpperCase();
                if (UI.statPresenter) UI.statPresenter.textContent = UniState.presenterId || "None";

                // Initialise modules that need signaling
                initChat(signaling);
                initControls(signaling, getRtc, startSharing, stopPresentation);
                startStatsPoller(getRtc);
                break;

            case "peer_joined":
                UniState.participants.set(msg.peer_id, { role: msg.role });
                renderParticipants(signaling);
                addChatNotice(`${msg.peer_id} joined`);
                showToast(`${msg.peer_id} joined`, "info");
                if (UniState.presenterId === UniState.myId && rtc && rtc.localStream) {
                    rtc.createSenderPC(msg.peer_id, rtc.localStream);
                }
                break;

            case "peer_left":
                UniState.participants.delete(msg.peer_id);
                const leftPeerId = msg.peer_id;
                UniState.presenterId = msg.new_presenter;
                renderParticipants(signaling);
                addChatNotice(`${msg.peer_id} left`);
                showToast(`${msg.peer_id} left`, "warning");
                if (UI.statPresenter) UI.statPresenter.textContent = UniState.presenterId || "None";
                if (leftPeerId && leftPeerId === UniState.presenterId) teardownStream();
                break;

            case "presenter_changed":
                UniState.presenterId = msg.presenter;
                if (UI.statPresenter) UI.statPresenter.textContent = UniState.presenterId;
                addChatNotice(`${UniState.presenterId} is now presenting`);
                showToast(`${UniState.presenterId} is presenting`, "info");
                if (UniState.presenterId === UniState.myId) {
                    if (rtc && rtc.localStream) {
                        UniState.participants.forEach((_, id) => {
                            if (id !== UniState.myId) rtc.createSenderPC(id, rtc.localStream);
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

            case "chat": addChatMsg(msg.name, msg.text, false); break;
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
        if (UI.video) UI.video.srcObject = null;
        if (UI.cursor) UI.cursor.classList.remove("visible");
        if (UI.loader) UI.loader.classList.remove("hidden");
        setStatus("connecting", "Waiting...");
    }

    async function startSharing(mode) {
        try {
            if (UI.btnShareScreen) UI.btnShareScreen.style.display = '';
            const stream = await rtc.startScreenShare(mode, UniState.participants, UniState.targetFps, UniState.targetRes);
            UI.video.srcObject = stream;
            UI.video.muted = true;
            UI.loader.classList.add("hidden");
            setStatus("connected", "You are Presenting");
            setPresentingUi(true);
            showToast("You started presenting", "info");
        } catch (e) {
            const msg = (e && e.message) ? e.message : String(e);
            log(`Share failed: ${msg}`, "error");
            setPresentingUi(false);
        }
    }

    function stopPresentation() {
        if (rtc) rtc.stopAllSharing();
        setPresentingUi(false);
        setStatus("connected", "Streaming");
    }

    function handleShareRequest(source) {
        if (!UniConfig.IS_TEACHER) return;
        const dialog = document.getElementById('dialogOverlay');
        document.getElementById('dialogTitle').textContent = 'Share Request';
        document.getElementById('dialogDesc').textContent = `${source} wants to share their screen.`;
        document.getElementById('dialogActions').innerHTML = `
            <button class="btn active" onclick="resolveShare('${escapeHtml(source)}', 'show_all')">Allow Everyone</button>
            <button class="btn" onclick="resolveShare('${escapeHtml(source)}', 'show_teacher')">Only Me</button>
            <button class="btn btn-danger" onclick="resolveShare('${escapeHtml(source)}', 'deny')">Deny</button>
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
    updateResPill();
    updateFpsPill();

})();
