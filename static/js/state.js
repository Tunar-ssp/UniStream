"use strict";

/**
 * UniStream — App State
 * Shared mutable state for the application.
 */

const getOrCreateClientId = () => {
    const key = 'unistream_tab_id';
    let id = sessionStorage.getItem(key);
    if (!id) {
        id = (crypto && crypto.randomUUID)
            ? crypto.randomUUID()
            : String(Date.now()) + Math.random().toString(16).slice(2);
        sessionStorage.setItem(key, id);
    }
    return id;
};

const UniState = {
    myId: null,
    myRole: UniConfig.IS_TEACHER ? "teacher" : "student",
    presenterId: null,
    participants: new Map(),
    videoWidth: 0,
    videoHeight: 0,
    targetFps: 'native',
    targetRes: 'native',
    unread: 0,
    isPresenting: false,
    clientId: getOrCreateClientId(),
};

window.UniState = UniState;
