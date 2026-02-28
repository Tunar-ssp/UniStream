"use strict";

(() => {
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
        app: document.getElementById('app')
    };

    const urlParams = new URLSearchParams(window.location.search);
    const isTeacher = urlParams.get('role') === 'teacher';
    const wsScheme = (location.protocol === 'https:') ? 'wss' : 'ws';
    const signaling = new SignalingChannel(`${wsScheme}://${location.host}/ws`);
    let rtc = null;

    const getOrCreateClientId = () => {
        const key = 'unistream_tab_id';
        let id = sessionStorage.getItem(key);
        if (!id) {
            id = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
            sessionStorage.setItem(key, id);
        }
        return id;
    };

    const clientId = getOrCreateClientId();

    const state = {
        myId: null,
        myRole: isTeacher ? "teacher" : "student",
        presenterId: null,
        participants: new Map(),
        videoWidth: 0,
        videoHeight: 0,
        targetFps: (UI.fpsSelector && UI.fpsSelector.value) ? UI.fpsSelector.value : '60',
        targetRes: (UI.resSelector && UI.resSelector.value) ? UI.resSelector.value : '1080p',
        isPresenting: false
    };

    const log = (msg, level = "info") => {
        const line = document.createElement('div');
        line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
        if (level === "error") line.style.color = "#f44";
        UI.logOverlay.appendChild(line);
        UI.logOverlay.scrollTop = UI.logOverlay.scrollHeight;
        console.log(`[App] ${msg}`);
    };

    const isSmallScreen = window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
    if (isSmallScreen) {
        UI.sidebar.classList.add('hidden');
        UI.btnSidebar.classList.remove('active');
    }

    const tapOverlay = document.getElementById('tapToPlayOverlay');
    const tapBtn = document.getElementById('tapToPlayBtn');

    const showTapToPlay = () => {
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
    };

    function setStatus(clz, text) {
        UI.statusDot.className = "status-dot " + clz;
        UI.statusText.textContent = text;
    }

    signaling.onConnect = () => {
        log("WebSocket connected.");
        setStatus("connecting", "Handshaking...");
    };

    signaling.onMessage = async (msg) => {
        switch (msg.type) {
            case "welcome":
                state.myId = msg.peer_id;
                state.presenterId = msg.presenter;
                log(`Welcome! I am ${state.myId}, role: ${state.myRole}`);

                if (!isTeacher) UI.btnShareScreen.style.display = 'none';
                if (isTeacher && UI.fpsSelectorWrap) UI.fpsSelectorWrap.style.display = 'flex';

                rtc = new WebRTCManager(signaling, state.myId);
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
                rtc.onData = (label, data) => handleDataChannelMsg(label, data);
                rtc.onShareStopped = () => {
                    setPresentingUi(false);
                    if (state.presenterId === state.myId) {
                        setStatus("connected", "Streaming");
                    }
                };

                if (msg.peers) {
                    for (let pid in msg.peers) state.participants.set(pid, { role: msg.peers[pid] });
                }
                state.participants.set(state.myId, { role: state.myRole });
                renderParticipants();
                UI.statRole.textContent = state.myRole.toUpperCase();
                UI.statPresenter.textContent = state.presenterId || "None";
                break;

            case "peer_joined":
                state.participants.set(msg.peer_id, { role: msg.role });
                renderParticipants();
                addChatNotice(`${msg.peer_id} joined`);
                if (state.presenterId === state.myId && rtc.localStream) {
                    rtc.createSenderPC(msg.peer_id, rtc.localStream);
                }
                break;

            case "peer_left":
                state.participants.delete(msg.peer_id);
                const leftPeerId = msg.peer_id;
                state.presenterId = msg.new_presenter;
                renderParticipants();
                addChatNotice(`${msg.peer_id} left`);
                UI.statPresenter.textContent = state.presenterId || "None";
                // If the leaving peer was the presenter, we should teardown (stream ended).
                if (leftPeerId && leftPeerId === state.presenterId) teardownStream();
                break;

            case "presenter_changed":
                state.presenterId = msg.presenter;
                UI.statPresenter.textContent = state.presenterId;
                addChatNotice(`${state.presenterId} is now presenting`);
                if (state.presenterId === state.myId) {
                    if (rtc.localStream) {
                        state.participants.forEach((_, id) => {
                            if (id !== state.myId) rtc.createSenderPC(id, rtc.localStream);
                        });
                    }
                } else {
                    teardownStream();
                }
                break;

            case "offer":
                if (msg.source === state.presenterId || state.myRole === 'teacher') {
                    await rtc.handleOffer(msg.source, msg.data);
                }
                break;
            case "answer": await rtc.handleAnswer(msg.source, msg.data); break;
            case "ice": await rtc.handleIce(msg.source, msg.data); break;

            case "chat": addChatMsg(msg.name, msg.text, false); break;
            case "request_share": handleShareRequest(msg.source); break;
            case "grant_share": startSharing(msg.mode); break;
            case "deny_share": alert("Share request denied."); break;
        }
    };

    function teardownStream() {
        if (rtc) rtc.cleanupInbound();
        UI.video.srcObject = null;
        UI.cursor.classList.remove("visible");
        UI.loader.classList.remove("hidden");
        setStatus("connecting", "Waiting...");
    }

    function handleDataChannelMsg(label, data) {
        if (label === "control") {
            try {
                const msg = JSON.parse(data);
                if (msg.type === "cursor") updateCursorUI(msg.x, msg.y);
            } catch (e) { }
        }
    }

    const updateResPill = () => {
        if (!UI.pillRes || !UI.resSelector) return;
        const v = UI.resSelector.value;
        UI.pillRes.textContent = v === 'native' ? 'Native' : v;
    };

    const updateFpsPill = () => {
        if (!UI.pillFps || !UI.fpsSelector) return;
        const v = UI.fpsSelector.value;
        UI.pillFps.textContent = v === 'native' ? 'Native FPS' : `${v} FPS`;
    };

    const setPresentingUi = (on) => {
        state.isPresenting = on;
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
    };

    async function startSharing(mode) {
        try {
            if (UI.btnShareScreen) UI.btnShareScreen.style.display = '';
            const stream = await rtc.startScreenShare(mode, state.participants, state.targetFps, state.targetRes);
            UI.video.srcObject = stream;
            UI.video.muted = true;
            UI.loader.classList.add("hidden");
            setStatus("connected", "You are Presenting");
            setPresentingUi(true);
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
        if (!isTeacher) return;
        const dialog = document.getElementById('dialogOverlay');
        document.getElementById('dialogTitle').textContent = 'Share Request';
        document.getElementById('dialogDesc').textContent = `${source} wants to share.`;
        document.getElementById('dialogActions').innerHTML = `
            <button class="btn active" onclick="resolveShare('${source}', 'show_all')">Allow Everyone</button>
            <button class="btn" onclick="resolveShare('${source}', 'show_teacher')">Only Me</button>
            <button class="btn" style="background:var(--danger)" onclick="resolveShare('${source}', 'deny')">Deny</button>
        `;
        dialog.style.display = 'flex';
    }

    window.resolveShare = (target, mode) => {
        document.getElementById('dialogOverlay').style.display = 'none';
        if (mode === 'deny') signaling.send({ type: "deny_share", target });
        else signaling.send({ type: "grant_share", target, mode });
    };

    function updateCursorUI(x, y) {
        const rect = UI.video.getBoundingClientRect();
        if (state.videoWidth === 0) return;
        const ratio = state.videoWidth / state.videoHeight;
        const sRatio = rect.width / rect.height;
        let dw, dh, dx = 0, dy = 0;
        if (sRatio > ratio) { dh = rect.height; dw = dh * ratio; dx = (rect.width - dw) / 2; }
        else { dw = rect.width; dh = dw / ratio; dy = (rect.height - dh) / 2; }
        const sx = dx + rect.left + (x / state.videoWidth) * dw;
        const sy = dy + rect.top + (y / state.videoHeight) * dh;
        UI.cursor.style.transform = `translate(${sx}px, ${sy}px)`;
        UI.cursor.classList.add("visible");
    }

    UI.btnSend.onclick = () => {
        const val = UI.chatInput.value.trim();
        if (!val) return;
        signaling.send({ type: "chat_broadcast", text: val, name: state.myId });
        addChatMsg("You", val, true);
        UI.chatInput.value = "";
    };

    UI.btnShareScreen.onclick = () => {
        if (state.isPresenting) stopPresentation();
        else startSharing('show_all');
    };

    if (isTeacher && UI.btnStopService) {
        UI.btnStopService.style.display = '';
        UI.btnStopService.onclick = async () => {
            if (!confirm('Stop UniStream server?')) return;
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

    UI.btnFullscreen.onclick = () => {
        const app = UI.app;
        if (!document.fullscreenElement) {
            const el = document.documentElement;
            const req = (el && el.requestFullscreen) ? el.requestFullscreen.bind(el)
                : (app && app.requestFullscreen) ? app.requestFullscreen.bind(app)
                : null;
            if (!req) return;
            Promise.resolve(req()).then(() => app.classList.add('theater-mode')).catch(() => {
                // ignore
            });
        } else {
            document.exitFullscreen().then(() => app.classList.remove('theater-mode')).catch(() => {
                // ignore
            });
        }
    };

    document.addEventListener('fullscreenchange', () => {
        if (!document.fullscreenElement) UI.app.classList.remove('theater-mode');
    });

    UI.btnSidebar.onclick = () => {
        UI.sidebar.classList.toggle('hidden');
        UI.btnSidebar.classList.toggle('active', !UI.sidebar.classList.contains('hidden'));
    };

    UI.video.addEventListener('click', () => {
        if (!window.matchMedia || !window.matchMedia('(max-width: 820px)').matches) return;
        if (!UI.sidebar.classList.contains('hidden')) {
            UI.sidebar.classList.add('hidden');
            UI.btnSidebar.classList.remove('active');
        }
    });

    UI.tabs.forEach(t => t.onclick = () => {
        UI.tabs.forEach(x => x.classList.remove('active'));
        UI.panels.forEach(p => p.classList.remove('active'));
        t.classList.add('active');
        document.getElementById(t.dataset.target).classList.add('active');
    });

    UI.resSelector.onchange = () => {
        const res = UI.resSelector.value;
        state.targetRes = res;
        updateResPill();
        log(`Resolution changed to: ${res}`);
        signaling.send({ type: 'set_resolution', target: 'teacher', res: res });
    };

    if (UI.fpsSelector) {
        UI.fpsSelector.onchange = () => {
            if (!isTeacher) return;
            state.targetFps = UI.fpsSelector.value;
            updateFpsPill();
            if (state.targetFps === 'native') {
                log('FPS changed to: native');
                return;
            }

            const fps = parseInt(state.targetFps, 10);
            if (!Number.isFinite(fps)) return;
            log(`FPS changed to: ${fps}`);
            signaling.send({ type: 'set_fps', target: 'teacher', fps });
        };
    }

    function addChatMsg(sender, text, self) {
        const m = document.createElement('div');
        m.className = `msg ${self ? 'self' : ''}`;
        m.innerHTML = `<div class="msg-sender">${sender}</div><div class="msg-bubble">${text}</div>`;
        UI.chatMessages.appendChild(m);
        UI.chatMessages.scrollTop = UI.chatMessages.scrollHeight;
    }

    function addChatNotice(text) {
        const n = document.createElement('div');
        n.style.cssText = "text-align:center;color:var(--text-dim);font-size:0.7rem;margin:4px;";
        n.textContent = text;
        UI.chatMessages.appendChild(n);
    }

    function renderParticipants() {
        UI.participantList.innerHTML = "";

        const items = [];
        state.participants.forEach((data, id) => items.push([id, data]));

        const rank = (id, role) => {
            if (id === state.presenterId) return 0;
            if (id === 'teacher') return 1;
            if (role === 'teacher') return 2;
            return 3;
        };

        items.sort((a, b) => {
            const ra = rank(a[0], a[1].role);
            const rb = rank(b[0], b[1].role);
            if (ra !== rb) return ra - rb;
            return a[0].localeCompare(b[0]);
        });

        items.forEach(([id, data]) => {
            const el = document.createElement('div');
            el.className = 'participant';
            const isSelf = id === state.myId;
            const isPres = id === state.presenterId;

            let ctrls = "";
            let btnClass = "";
            let btnText = "";
            let btnAction = null;

            if (isTeacher && !isSelf) {
                btnText = "Make Presenter";
                btnClass = "p-btn";
                btnAction = () => signaling.send({ type: 'make_presenter', peer_id: id });
            }

            const shortName = (() => {
                if (id === 'teacher') return 'Streamer';
                if (id.startsWith('teacher_ui-')) return `Teacher UI #${id.split('-').pop()}`;
                if (id.startsWith('student-')) {
                    const parts = id.split('-');
                    const last = parts[parts.length - 1];
                    return `Student #${last}`;
                }
                return id;
            })();

            el.innerHTML = `<div class="p-info">
                <div class="p-avatar" style="background:${isPres ? 'var(--primary)' : 'var(--glass-border)'}">${shortName[0].toUpperCase()}</div>
                <div><div class="p-name">${shortName} ${isPres ? '🎬' : ''} ${isSelf ? '(You)' : ''}</div><div class="p-role ${data.role}">${data.role}</div></div>
            </div>`;

            if (btnAction) {
                const btn = document.createElement('button');
                btn.className = "btn " + (btnClass || "p-btn");
                if (btnClass) btn.style.cssText = "padding:4px 8px;font-size:0.7rem";
                btn.textContent = btnText;
                btn.onclick = btnAction;
                el.appendChild(btn);
            }

            UI.participantList.appendChild(el);
        });
        UI.partCount.textContent = state.participants.size;
    }

    let lastBytes = 0;
    setInterval(async () => {
        if (!rtc) return;

        if (state.isPresenting && rtc.localStream) {
            const vt = rtc.localStream.getVideoTracks ? rtc.localStream.getVideoTracks()[0] : null;
            if (vt && typeof vt.getSettings === 'function') {
                const s = vt.getSettings();
                if (s && s.width && s.height) UI.statRes.textContent = `${s.width}x${s.height}`;
                if (s && s.frameRate) UI.statFps.textContent = Math.round(s.frameRate);
            }
        }

        // If presenting, we have outbound PCs (not rtc.pc). Use the first one.
        if (state.isPresenting && rtc.outboundPCs && rtc.outboundPCs.size > 0) {
            const pc = rtc.outboundPCs.values().next().value;
            if (!pc) return;
            const s = await pc.getStats();
            s.forEach(r => {
                if (r.type === 'outbound-rtp' && r.kind === 'video') {
                    if (r.frameWidth && r.frameHeight) UI.statRes.textContent = `${r.frameWidth}x${r.frameHeight}`;
                    UI.statFps.textContent = Math.round(r.framesPerSecond || 0);
                }
            });
            return;
        }

        if (!rtc.pc) return;
        const s = await rtc.pc.getStats();
        s.forEach(r => {
            if (r.type === 'inbound-rtp' && r.kind === 'video' && r.frameWidth) {
                state.videoWidth = r.frameWidth;
                state.videoHeight = r.frameHeight;
                UI.statRes.textContent = `${r.frameWidth}x${r.frameHeight}`;
                UI.statFps.textContent = Math.round(r.framesPerSecond || 0);

                const bytes = r.bytesReceived || 0;
                if (lastBytes > 0) {
                    const bw = ((bytes - lastBytes) * 8) / 2000; // kbps
                    UI.statBw.textContent = (bw / 1000).toFixed(2) + " Mbps";
                }
                lastBytes = bytes;
            }
        });
    }, 2000);

    // Bootstrap
    signaling.connect({ role: state.myRole, client_id: clientId });
    log("App initialized.");

    updateResPill();
    updateFpsPill();

})();
