"use strict";

/**
 * UniStream — Signaling Channel
 * WebSocket connection with exponential backoff reconnect.
 */
class SignalingChannel {
    constructor(url) {
        this.url = url;
        this.ws = null;
        this.onMessage = null;
        this.onConnect = null;
        this.onDisconnect = null;
        this.onReconnect = null;
        this._reconnectDelay = 1000;
        this._maxReconnectDelay = 15000;
        this._connectCount = 0;
        this._hello = null;
        this.state = 'CLOSED'; // CLOSED, CONNECTING, OPEN
    }

    connect(hello = { role: "student" }) {
        this._hello = hello;
        const role = (hello && typeof hello === 'object' && hello.role) ? hello.role : 'student';
        console.log(`[Signaling] Connecting to ${this.url} as ${role}...`);
        this.state = 'CONNECTING';
        this.ws = new WebSocket(this.url);

        this.ws.onopen = () => {
            console.log("[Signaling] Connected.");
            this.state = 'OPEN';
            this._reconnectDelay = 1000; // reset backoff
            this._connectCount++;

            const payload = (hello && typeof hello === 'object') ? hello : { role: role };
            this.send({ type: "viewer", ...payload });

            if (this._connectCount === 1) {
                if (this.onConnect) this.onConnect();
            } else {
                if (this.onReconnect) this.onReconnect();
                else if (this.onConnect) this.onConnect();
            }
        };

        this.ws.onmessage = (evt) => {
            try {
                const msg = JSON.parse(evt.data);
                if (this.onMessage) this.onMessage(msg);
            } catch (e) {
                console.error("[Signaling] Parse error:", e);
            }
        };

        this.ws.onclose = () => {
            console.log(`[Signaling] Disconnected. Reconnecting in ${this._reconnectDelay}ms...`);
            this.state = 'CLOSED';
            if (this.onDisconnect) this.onDisconnect();

            setTimeout(() => this.connect(this._hello), this._reconnectDelay);
            this._reconnectDelay = Math.min(this._reconnectDelay * 1.5, this._maxReconnectDelay);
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
