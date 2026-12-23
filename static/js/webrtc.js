"use strict";

/**
 * UniStream — WebRTC Manager
 * Handles peer connections, screen sharing, data channels.
 */
class WebRTCManager {
    constructor(signaling, myId) {
        this.signaling = signaling;
        this.myId = myId;
        this.pc = null;
        this.inboundIceQueue = [];
        this.outboundPCs = new Map();
        this.outboundIceQueues = new Map();
        this.localStream = null;
        this.onStream = null;
        this.onData = null;
        this.onShareStopped = null;
        this.onConnectionStateChange = null;

        this.rtcConfig = {
            iceServers: UniConfig.ICE_SERVERS,
        };
    }

    async handleOffer(sourceId, offerSdp) {
        console.log(`[WebRTC] Received offer from ${sourceId}`);
        this.cleanupInbound();

        this.pc = new RTCPeerConnection(this.rtcConfig);

        this.pc.ontrack = (evt) => {
            if (this.onStream) this.onStream(evt.streams[0] || new MediaStream([evt.track]));
        };

        this.pc.onicecandidate = (evt) => {
            if (evt.candidate) {
                this.signaling.send({ type: "ice", target: sourceId, data: evt.candidate.toJSON() });
            }
        };

        this.pc.ondatachannel = (evt) => {
            this._setupDataChannel(evt.channel);
        };

        this.pc.onconnectionstatechange = () => {
            if (this.onConnectionStateChange) this.onConnectionStateChange(this.pc.connectionState);
        };

        await this.pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: offerSdp }));

        while (this.inboundIceQueue.length > 0) {
            const cand = this.inboundIceQueue.shift();
            await this.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(e =>
                console.error("[WebRTC] Error adding queued ICE:", e)
            );
        }

        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.signaling.send({ type: "answer", target: sourceId, data: answer.sdp });
    }

    async handleAnswer(sourceId, answerSdp) {
        console.log(`[WebRTC] Received answer from ${sourceId}`);
        if (this.pc && this.pc.signalingState !== 'stable') {
            await this.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: answerSdp }));
        } else if (this.outboundPCs.has(sourceId)) {
            const pc = this.outboundPCs.get(sourceId);
            await pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: answerSdp }));

            const q = this.outboundIceQueues.get(sourceId) || [];
            while (q.length > 0) {
                const cand = q.shift();
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(e =>
                    console.error("[WebRTC] Error adding queued ICE:", e)
                );
            }
        }
    }

    async handleIce(sourceId, candidate) {
        if (!candidate) return;

        if (this.outboundPCs.has(sourceId)) {
            const pc = this.outboundPCs.get(sourceId);
            if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e =>
                    console.error("[WebRTC] ICE error (Outbound):", e)
                );
            } else {
                if (!this.outboundIceQueues.has(sourceId)) this.outboundIceQueues.set(sourceId, []);
                this.outboundIceQueues.get(sourceId).push(candidate);
            }
        } else {
            if (this.pc && this.pc.remoteDescription) {
                await this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e =>
                    console.error("[WebRTC] ICE error (Inbound):", e)
                );
            } else {
                this.inboundIceQueue.push(candidate);
            }
        }
    }

    _setupDataChannel(channel) {
        console.log(`[WebRTC] DataChannel opened: ${channel.label}`);
        channel.onmessage = (e) => {
            if (this.onData) this.onData(channel.label, e.data);
        };
    }

    async startScreenShare(mode, participants, targetFps = null, targetRes = null) {
        try {
            console.log(`[WebRTC] Starting screen share (Mode: ${mode})`);
            const constraints = { video: this._buildVideoConstraints(targetFps, targetRes), audio: false };

            const md = (navigator && navigator.mediaDevices) ? navigator.mediaDevices : null;
            const getDM = md && typeof md.getDisplayMedia === 'function' ? md.getDisplayMedia.bind(md) : null;
            const legacyGetDM = (navigator && typeof navigator.getDisplayMedia === 'function')
                ? navigator.getDisplayMedia.bind(navigator) : null;

            if (!getDM && !legacyGetDM) {
                const isSecure = (window.isSecureContext === true) || (location.hostname === 'localhost') || (location.hostname === '127.0.0.1');
                const hint = isSecure
                    ? 'Your browser does not support screen capture.'
                    : 'Screen capture requires HTTPS (or localhost).';
                throw new Error(`Screen share not available. ${hint}`);
            }

            this.localStream = getDM ? await getDM(constraints) : await new Promise((resolve, reject) => {
                legacyGetDM(constraints, resolve, reject);
            });

            // Slides and code: keep text sharp, drop frames instead when the network is busy.
            this.localStream.getVideoTracks()[0].contentHint = 'text';

            if (mode === 'show_all') {
                this.signaling.send({ type: "make_presenter", peer_id: this.myId });
            }

            participants.forEach((data, id) => {
                if (id === this.myId || id === 'teacher') return;
                if (mode === 'show_teacher' && data.role !== 'teacher') return;
                this.createSenderPC(id, this.localStream);
            });

            this.localStream.getVideoTracks()[0].onended = () => {
                this.stopAllSharing();
            };

            return this.localStream;
        } catch (e) {
            console.error("[WebRTC] Share failed:", e);
            throw e;
        }
    }

    _buildVideoConstraints(targetFps = null, targetRes = null) {
        const pickRes = (r) => {
            switch (r) {
                case '4k': return { w: 3840, h: 2160 };
                case '2k': return { w: 2560, h: 1440 };
                case '1080p': return { w: 1920, h: 1080 };
                case '720p': return { w: 1280, h: 720 };
                case '480p': return { w: 854, h: 480 };
                default: return null;
            }
        };

        const res = (targetRes && targetRes !== 'native') ? pickRes(targetRes) : null;
        const video = res
            ? { width: { ideal: res.w }, height: { ideal: res.h } }
            : {};

        if (targetFps && targetFps !== 'native') {
            const fps = Number(targetFps);
            if (Number.isFinite(fps) && fps > 0) {
                video.frameRate = { ideal: fps, max: fps };
            }
        }

        return Object.keys(video).length ? video : true;
    }

    async updateLocalCapture(targetFps = null, targetRes = null) {
        if (!this.localStream) return false;
        const vt = this.localStream.getVideoTracks ? this.localStream.getVideoTracks()[0] : null;
        if (!vt) return false;
        if (typeof vt.applyConstraints !== 'function') return false;

        const videoConstraints = this._buildVideoConstraints(targetFps, targetRes);
        try {
            await vt.applyConstraints(videoConstraints === true ? {} : videoConstraints);
            return true;
        } catch (e) {
            console.warn('[WebRTC] applyConstraints failed:', e);
            return false;
        }
    }

    async createSenderPC(targetId, stream) {
        console.log(`[WebRTC] Creating sender PC for ${targetId}`);
        if (this.outboundPCs.has(targetId)) return;

        const pc = new RTCPeerConnection(this.rtcConfig);
        this.outboundPCs.set(targetId, pc);
        this.outboundIceQueues.set(targetId, []);

        stream.getTracks().forEach(t => pc.addTrack(t, stream));

        pc.onicecandidate = (evt) => {
            if (evt.candidate) {
                this.signaling.send({ type: "ice", target: targetId, data: evt.candidate.toJSON() });
            }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.signaling.send({ type: "offer", target: targetId, data: offer.sdp });
    }

    closeSender(targetId) {
        const pc = this.outboundPCs.get(targetId);
        if (pc) pc.close();
        this.outboundPCs.delete(targetId);
        this.outboundIceQueues.delete(targetId);
    }

    stopAllSharing() {
        console.log("[WebRTC] Stopping all sharing.");
        if (this.localStream) {
            this.localStream.getTracks().forEach(t => t.stop());
            this.localStream = null;
        }
        this.outboundPCs.forEach(pc => pc.close());
        this.outboundPCs.clear();
        this.outboundIceQueues.clear();
        try { if (this.onShareStopped) this.onShareStopped(); } catch (e) { /* ignore */ }
    }

    cleanupInbound() {
        if (this.pc) {
            this.pc.close();
            this.pc = null;
        }
        this.inboundIceQueue = [];
    }
}

window.WebRTCManager = WebRTCManager;
