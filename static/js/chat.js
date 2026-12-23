"use strict";

/**
 * UniStream — Chat Module
 * Sending, receiving, and rendering chat messages.
 */

function chatIsVisible() {
    return !UI.sidebar.classList.contains('hidden')
        && document.getElementById('chatPanel').classList.contains('active');
}

function clearUnreadIfVisible() {
    if (!chatIsVisible()) return;
    UniState.unread = 0;
    UI.unread.hidden = true;
}

function addChatMsg(sender, text, self) {
    UI.chatEmpty.hidden = true;
    if (!self && !chatIsVisible()) {
        UniState.unread += 1;
        UI.unread.textContent = UniState.unread > 9 ? '9+' : UniState.unread;
        UI.unread.hidden = false;
    }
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

window.clearUnreadIfVisible = clearUnreadIfVisible;
window.addChatMsg = addChatMsg;
window.addChatNotice = addChatNotice;
window.initChat = initChat;
