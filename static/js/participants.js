"use strict";

/**
 * UniStream — Participants Module
 * Renders the participant list with role badges and presenter controls.
 */

/** Readable name for a peer id: "student-10-0-0-5-2" becomes "Student 2". */
function displayName(id) {
    if (!id) return 'None';
    if (id === 'teacher') return 'Streamer';
    if (id.startsWith('teacher_ui-')) return 'Teacher';
    if (id.startsWith('student-')) return `Student ${id.split('-').pop()}`;
    return id;
}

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

        // The native streamer is the teacher's own screen, not a person.
        const name = id === 'teacher' ? "Teacher's screen" : displayName(id);
        const note = isPres ? '<span class="p-live">Live</span>' : (isSelf ? '<span class="p-note">You</span>' : '');
        el.innerHTML = `<span>${escapeHtml(name)}</span>${note}`;

        // Students can't capture their screen over plain HTTP, so the only useful
        // switch is back to the teacher's own screen.
        if (UniConfig.IS_TEACHER && id === 'teacher' && !isPres) {
            const btn = document.createElement('button');
            btn.className = 'btn';
            btn.textContent = 'Show this';
            btn.onclick = () => signaling.send({ type: 'make_presenter', peer_id: id });
            el.appendChild(btn);
        }

        UI.participantList.appendChild(el);
    });
    if (UI.partCount) UI.partCount.textContent = [...UniState.participants.keys()].filter(id => id !== 'teacher').length;
}

window.renderParticipants = renderParticipants;
window.displayName = displayName;
