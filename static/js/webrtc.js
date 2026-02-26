"use strict";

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

        const defaultIceServers = [
            { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
        ];
        this.rtcConfig = {
            iceServers: (window.UNISTREAM_ICE_SERVERS && Array.isArray(window.UNISTREAM_ICE_SERVERS))
                ? window.UNISTREAM_ICE_SERVERS
                : defaultIceServers,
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
            this.setupDataChannel(evt.channel);
        };

        await this.pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: offerSdp }));

        while (this.inboundIceQueue.length > 0) {
            const cand = this.inboundIceQueue.shift();
            console.log("[WebRTC] Adding queued incoming ICE candidate");
            await this.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(e => console.error("[WebRTC] Error adding queued ICE:", e));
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
                console.log("[WebRTC] Adding queued outbound ICE candidate");
                await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(e => console.error("[WebRTC] Error adding queued ICE:", e));
            }
        }
    }

    async handleIce(sourceId, candidate) {
        if (!candidate) return;

        if (this.outboundPCs.has(sourceId)) {
            const pc = this.outboundPCs.get(sourceId);
            if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e => console.error("[WebRTC] ICE error (Outbound):", e));
            } else {
                if (!this.outboundIceQueues.has(sourceId)) this.outboundIceQueues.set(sourceId, []);
                this.outboundIceQueues.get(sourceId).push(candidate);
                console.log("[WebRTC] Queued incoming ICE candidate for outbound connection");
            }
        } else {
            if (this.pc && this.pc.remoteDescription) {
                await this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e => console.error("[WebRTC] ICE error (Inbound):", e));
            } else {
                this.inboundIceQueue.push(candidate);
                console.log("[WebRTC] Queued incoming ICE candidate before remoteDescription");
            }
        }
    }

    setupDataChannel(channel) {
        console.log(`[WebRTC] DataChannel opened: ${channel.label}`);
        channel.onmessage = (e) => {
            if (this.onData) this.onData(channel.label, e.data);
        };
    }

    async startScreenShare(mode, participants) {
        try {
            console.log(`[WebRTC] Starting screen share (Mode: ${mode})`);
            const constraints = {
                video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 30 } },
                audio: false
            };
            this.localStream = await navigator.mediaDevices.getDisplayMedia(constraints);

            if (mode === 'show_all') {
                this.signaling.send({ type: "make_presenter", peer_id: this.myId });
            }

            participants.forEach((data, id) => {
                if (id === this.myId) return;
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

    async createSenderPC(targetId, stream) {
        console.log(`[WebRTC] Creating sender PC for ${targetId}`);
        if (this.outboundPCs.has(targetId)) {
            return;
        }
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

    stopAllSharing() {
        console.log("[WebRTC] Stopping all sharing.");
        if (this.localStream) {
            this.localStream.getTracks().forEach(t => t.stop());
            this.localStream = null;
        }
        this.outboundPCs.forEach(pc => pc.close());
        this.outboundPCs.clear();
        this.outboundIceQueues.clear();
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
