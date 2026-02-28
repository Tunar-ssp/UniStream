"use strict";

/**
 * UniStream — Chat Module
 * Sending, receiving, and rendering chat messages.
 */

function addChatMsg(sender, text, self) {
    const m = document.createElement('div');
    m.className = `msg ${self ? 'self' : ''}`;
    m.innerHTML = `<div class="msg-sender">${escapeHtml(String(sender))}</div><div class="msg-bubble">${escapeHtml(String(text))}</div>`;
    UI.chatMessages.appendChild(m);
    UI.chatMessages.scrollTop = UI.chatMessages.scrollHeight;
}

function addChatNotice(text) {
    const n = document.createElement('div');
    n.className = 'chat-notice';
    n.textContent = text;
    UI.chatMessages.appendChild(n);
    UI.chatMessages.scrollTop = UI.chatMessages.scrollHeight;
}

function initChat(signaling) {
    if (UI.btnSend) {
        UI.btnSend.onclick = () => {
            const val = UI.chatInput.value.trim();
            if (!val) return;
            signaling.send({ type: "chat_broadcast", text: val, name: UniState.myId });
            addChatMsg("You", val, true);
            UI.chatInput.value = "";
        };
    }

    // Enter key sends chat
    if (UI.chatInput) {
        UI.chatInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (UI.btnSend) UI.btnSend.click();
            }
        });
    }
}

window.addChatMsg = addChatMsg;
window.addChatNotice = addChatNotice;
window.initChat = initChat;
