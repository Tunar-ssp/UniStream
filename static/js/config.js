"use strict";

/**
 * UniStream — Configuration
 * ICE servers, WS URL, and version string.
 */
const UniConfig = (() => {
    const wsScheme = (location.protocol === 'https:') ? 'wss' : 'ws';
    const wsUrl = `${wsScheme}://${location.host}/ws`;

    const urlParams = new URLSearchParams(window.location.search);
    const isTeacher = urlParams.get('role') === 'teacher';

    const defaultIceServers = [
        { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    ];

    const iceServers = (window.UNISTREAM_ICE_SERVERS && Array.isArray(window.UNISTREAM_ICE_SERVERS))
        ? window.UNISTREAM_ICE_SERVERS
        : defaultIceServers;

    return Object.freeze({
        VERSION: "2.0.0",
        WS_URL: wsUrl,
        IS_TEACHER: isTeacher,
        ICE_SERVERS: iceServers,
    });
})();

window.UniConfig = UniConfig;
