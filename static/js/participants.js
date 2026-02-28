"use strict";

/**
 * UniStream — Participants Module
 * Renders the participant list with role badges and presenter controls.
 */

function renderParticipants(signaling) {
    if (!UI.participantList) return;
    UI.participantList.innerHTML = "";

    const items = [];
    UniState.participants.forEach((data, id) => items.push([id, data]));

    const rank = (id, role) => {
        if (id === UniState.presenterId) return 0;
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
        const isSelf = id === UniState.myId;
        const isPres = id === UniState.presenterId;

        const shortName = (() => {
            if (id === 'teacher') return 'Streamer';
            if (id.startsWith('teacher_ui-')) return `Teacher #${id.split('-').pop()}`;
            if (id.startsWith('student-')) {
                const parts = id.split('-');
                return `Student #${parts[parts.length - 1]}`;
            }
            return id;
        })();

        // Deterministic avatar colour from peer id
        let hash = 0;
        for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
        const hue = Math.abs(hash) % 360;

        el.innerHTML = `<div class="p-info">
            <div class="p-avatar" style="background: linear-gradient(135deg, hsl(${hue}, 70%, 55%), hsl(${(hue + 40) % 360}, 80%, 40%))">
                ${escapeHtml(shortName[0].toUpperCase())}
            </div>
            <div>
                <div class="p-name">${escapeHtml(shortName)} ${isPres ? '<span class="presenter-badge">LIVE</span>' : ''} ${isSelf ? '<span class="self-badge">You</span>' : ''}</div>
                <div class="p-role ${escapeHtml(data.role)}">${escapeHtml(data.role)}</div>
            </div>
        </div>`;

        if (UniConfig.IS_TEACHER && !isSelf) {
            const btn = document.createElement('button');
            btn.className = "btn p-btn";
            btn.textContent = "Make Presenter";
            btn.onclick = () => signaling.send({ type: 'make_presenter', peer_id: id });
            el.appendChild(btn);
        }

        UI.participantList.appendChild(el);
    });
    if (UI.partCount) UI.partCount.textContent = UniState.participants.size;
}

window.renderParticipants = renderParticipants;
