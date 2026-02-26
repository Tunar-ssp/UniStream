"use strict";

class SignalingChannel {
    constructor(url) {
        this.url = url;
        this.ws = null;
        this.onMessage = null;
        this.onConnect = null;
        this.onDisconnect = null;
        this.reconnectTimeout = 3000;
    }

    connect(hello = { role: "student" }) {
        const role = (hello && typeof hello === 'object' && hello.role) ? hello.role : 'student';
        console.log(`[Signaling] Connecting to ${this.url} as ${role}...`);
        this.ws = new WebSocket(this.url);

        this.ws.onopen = () => {
            console.log("[Signaling] Connected.");
            const payload = (hello && typeof hello === 'object') ? hello : { role: role };
            this.send({ type: "viewer", ...payload });
            if (this.onConnect) this.onConnect();
        };

        this.ws.onmessage = (evt) => {
            const msg = JSON.parse(evt.data);
            if (this.onMessage) this.onMessage(msg);
        };

        this.ws.onclose = () => {
            console.log("[Signaling] Disconnected. Reconnecting...");
            if (this.onDisconnect) this.onDisconnect();
            setTimeout(() => this.connect(hello), this.reconnectTimeout);
        };

        this.ws.onerror = (err) => {
            console.error("[Signaling] WebSocket error:", err);
        };
    }

    send(msg) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify(msg));
        } else {
            console.warn("[Signaling] Cannot send, WS not open:", msg);
        }
    }
}

window.SignalingChannel = SignalingChannel;
