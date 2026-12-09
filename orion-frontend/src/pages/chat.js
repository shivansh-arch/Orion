import * as api from '../api.js';
import { getUserEmail } from '../auth.js';
import { initShell, mobileNavHtml, sidebarHtml, spaceBackdropHtml } from '../components/shell.js';
import { renderMarkdown } from '../utils/markdown.js';
import { chatErrorText, pickAnswer } from '../utils/answer.js';
import { themeToggleHtml } from '../theme/theme.js';
import { escapeHtml } from '../utils/html.js';

let currentConversationId = null;
let conversations = [];
let isLoading = false;

export function render() {
  const email = getUserEmail();
  return (
    '<div class="flex h-screen w-full relative overflow-hidden">' +
    spaceBackdropHtml() +
    sidebarHtml({
      active: 'chat',
      email,
      middle: '<div id="conversation-list" class="flex-1 overflow-y-auto custom-scrollbar px-3 space-y-1 mb-3"></div>',
    }) +

    // Center Panel
    '<main class="flex-1 ml-0 lg:ml-[280px] mr-0 xl:mr-[340px] flex flex-col relative pb-16 lg:pb-0">' +
      '<header class="app-topbar h-16 flex items-center justify-between px-4 lg:px-8 z-30">' +
        '<div class="flex items-center gap-4 min-w-0">' +
          '<div class="hidden sm:flex items-center gap-2 flex-shrink-0">' +
            '<span id="status-dot" class="w-2 h-2 rounded-full bg-secondary animate-pulse"></span>' +
            '<span class="font-medium text-on-surface/80">Orion AI Agent</span>' +
          '</div>' +
          '<div class="hidden sm:block h-4 w-[1px] bg-outline-variant/30"></div>' +
          '<span id="conversation-title" class="text-on-surface-variant font-label-sm truncate">New Conversation</span>' +
        '</div>' +
        '<div class="flex items-center gap-4">' +
          themeToggleHtml('lg:hidden') +
          '<button id="mobile-menu-btn" type="button" aria-controls="app-sidebar" aria-expanded="false" aria-label="Show conversations" class="lg:hidden material-symbols-outlined text-on-surface-variant hover:text-primary cursor-pointer transition-all">menu</button>' +
        '</div>' +
      '</header>' +

      '<div id="chat-messages" class="flex-1 overflow-y-auto custom-scrollbar p-8 lg:p-12 space-y-12">' +
        welcomeHtml() +
      '</div>' +

      '<div class="p-4 lg:p-8">' +
        '<div class="max-w-4xl mx-auto relative group">' +
          '<div class="absolute -inset-0.5 bg-gradient-to-r from-primary/20 to-secondary/20 rounded-2xl blur opacity-30 group-focus-within:opacity-100 transition duration-500"></div>' +
          '<div class="relative glass-panel rounded-2xl flex items-end p-4 gap-4 shadow-2xl">' +
            '<textarea id="chat-input" class="flex-1 bg-transparent border-none focus:ring-0 text-on-surface font-body-lg resize-none py-2 placeholder:text-on-surface-variant/40 custom-scrollbar" placeholder="Command Orion AI..." rows="1"></textarea>' +
            '<div class="flex items-center gap-2">' +
              '<button id="send-btn" class="bg-primary text-on-primary p-2 px-3 rounded-lg hover:brightness-110 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50" type="button">' +
                '<span class="material-symbols-outlined text-sm">send</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="mt-3 hidden sm:flex justify-center gap-6">' +
            '<span class="text-on-surface-variant/40 text-[10px] uppercase tracking-widest flex items-center gap-2">' +
              '<span class="material-symbols-outlined text-[12px]">keyboard_return</span> Enter to send · Shift+Enter for a new line' +
            '</span>' +
            '<span class="text-on-surface-variant/40 text-[10px] uppercase tracking-widest flex items-center gap-2">' +
              '<span class="material-symbols-outlined text-[12px]">travel_explore</span> Searches the web when needed' +
            '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</main>' +

    // Right Sidebar
    '<aside class="fixed h-screen w-[340px] right-0 top-0 glass-panel border-l border-outline-variant/10 flex flex-col z-40 hidden xl:flex">' +
      '<div class="h-16 flex items-center justify-between px-6 border-b border-outline-variant/10">' +
        '<h2 class="font-headline-md text-sm uppercase tracking-widest text-on-surface-variant font-bold">Reasoning & Execution</h2>' +
      '</div>' +
      '<div id="reasoning-panel" class="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-8">' +
        reasoningEmptyHtml() +
      '</div>' +
      '<div class="p-6 bg-surface-container-low border-t border-outline-variant/10">' +
        '<div class="flex items-center justify-between mb-4">' +
          '<span class="text-xs text-on-surface-variant">Agent Status</span>' +
          '<span id="agent-status" class="text-xs text-secondary font-bold">READY</span>' +
        '</div>' +
        '<div class="w-full h-1 bg-outline-variant/20 rounded-full overflow-hidden">' +
          '<div id="agent-progress" class="w-0 h-full bg-primary shadow-[0_0_8px_rgb(var(--c-primary)/0.5)] transition-all duration-500"></div>' +
        '</div>' +
      '</div>' +
    '</aside>' +
    '</div>' +

    mobileNavHtml('chat')
  );
}

// Starter questions on the empty chat: one per agent, so a first click shows what Orion does.
export const SUGGESTIONS = [
  { icon: 'travel_explore', text: 'What changed in the latest Python release?' },
  { icon: 'menu_book', text: 'Explain how transformers work, simply' },
  { icon: 'code', text: 'Write a Python function that checks if a string is a palindrome' },
  { icon: 'public', text: 'Summarise the Wikipedia article on the Orion Nebula' },
];

function reasoningEmptyHtml() {
  return '<div class="flex flex-col items-center justify-center h-full text-center text-on-surface-variant gap-3 px-6">' +
    '<span class="material-symbols-outlined text-primary/70 text-4xl">account_tree</span>' +
    '<p class="text-sm">Each answer shows here: which agent took it, the steps it took and the tools it used.</p>' +
  '</div>';
}

function welcomeHtml() {
  const chips = SUGGESTIONS.map((s) =>
    '<button type="button" class="suggestion glass-card rounded-2xl px-4 py-3 text-left flex items-start gap-3" data-suggest="' + escapeHtml(s.text) + '">' +
      '<span class="material-symbols-outlined text-primary text-[20px]">' + s.icon + '</span>' +
      '<span class="text-sm text-on-surface">' + escapeHtml(s.text) + '</span>' +
    '</button>').join('');
  return (
    '<div id="welcome-state" class="flex flex-col items-center justify-center min-h-full text-center py-6">' +
      // A small 3D planet with tilted rings (styles.css, .orbit-scene).
      '<div class="orbit-scene mb-8" aria-hidden="true">' +
        '<div class="orbit-ring orbit-ring-a"><span class="moon"></span></div>' +
        '<div class="orbit-ring orbit-ring-b"><span class="moon moon-b"></span></div>' +
        '<div class="planet"></div>' +
      '</div>' +
      '<h2 class="font-display-lg text-display-lg-mobile text-on-surface mb-3">How can I help you?</h2>' +
      '<p class="text-on-surface-variant font-body-lg max-w-md mb-8">Ask anything. The orchestrator hands research to the researcher and code to the coder.</p>' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-2xl">' + chips + '</div>' +
    '</div>'
  );
}

function _escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

export function init() {
  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const conversationList = document.getElementById('conversation-list');
  const conversationTitle = document.getElementById('conversation-title');
  const reasoningPanel = document.getElementById('reasoning-panel');
  const agentStatus = document.getElementById('agent-status');
  const agentProgress = document.getElementById('agent-progress');

  currentConversationId = null;
  conversations = [];
  isLoading = false;

  loadConversations();

  chatMessages.addEventListener('click', e => {
    const btn = e.target.closest('.copy-code-btn');
    if (!btn) return;
    const code = btn.closest('.code-block')?.querySelector('code');
    if (!code) return;
    navigator.clipboard.writeText(code.textContent).then(() => {
      btn.textContent = 'check';
      setTimeout(() => { btn.textContent = 'content_copy'; }, 1500);
    });
  });

  // New Chat
  function startNewChat() {
    currentConversationId = null;
    chatMessages.innerHTML = welcomeHtml();
    conversationTitle.textContent = 'New Conversation';
    resetReasoningPanel();
    highlightActiveConversation(null);
    chatInput.focus();
  }

  const stopShell = initShell({ onNewChat: startNewChat });

  // Starter questions: fill the box and send.
  chatMessages.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-suggest]');
    if (!chip) return;
    chatInput.value = chip.dataset.suggest;
    sendMessage();
  });

  // Phones: the conversation sidebar is hidden (lg:flex); the menu button slides it over the chat.
  const sidebar = document.getElementById('app-sidebar');
  const menuBtn = document.getElementById('mobile-menu-btn');
  function setSidebarOpen(open) {
    sidebar.classList.toggle('hidden', !open);
    sidebar.classList.toggle('flex', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  menuBtn?.addEventListener('click', () => setSidebarOpen(sidebar.classList.contains('hidden')));
  // Picking a conversation or a page closes it again.
  sidebar?.addEventListener('click', (event) => {
    if (event.target.closest('.delete-conv-btn')) return; // deleting keeps the list open
    if (event.target.closest('.conversation-item, [data-nav], #new-chat-btn')) setSidebarOpen(false);
  });

  // Send message
  async function sendMessage() {
    const message = chatInput.value.trim();
    if (!message || isLoading) return;

    const welcome = document.getElementById('welcome-state');
    if (welcome) welcome.remove();

    appendMessage('user', message);
    chatInput.value = '';
    autoResizeTextarea();

    isLoading = true;
    sendBtn.disabled = true;
    agentStatus.textContent = 'PROCESSING';
    agentStatus.className = 'text-xs text-primary font-bold animate-pulse';
    agentProgress.style.width = '30%';
    const loadingId = appendLoading();

    try {
      const data = await api.sendMessage(message, currentConversationId);
      document.getElementById(loadingId)?.remove();

      if (data.error) {
        appendMessage('assistant', chatErrorText(data));
      } else {
        const responseObj = data.response || data;
        appendMessage('assistant', pickAnswer(data));
        updateReasoningPanel(responseObj);

        if (data.conversationId && data.conversationId !== currentConversationId) {
          currentConversationId = data.conversationId;
          conversationTitle.textContent = message.slice(0, 40);
          loadConversations();
        }
      }
    } catch (err) {
      document.getElementById(loadingId)?.remove();
      appendMessage('assistant', 'Error: ' + err.message);
    } finally {
      isLoading = false;
      sendBtn.disabled = false;
      agentStatus.textContent = 'READY';
      agentStatus.className = 'text-xs text-secondary font-bold';
      agentProgress.style.width = '100%';
      setTimeout(() => { agentProgress.style.width = '0%'; }, 1000);
    }
  }

  sendBtn?.addEventListener('click', sendMessage);
  chatInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });

  function autoResizeTextarea() {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 150) + 'px';
  }
  chatInput?.addEventListener('input', autoResizeTextarea);

  // ---- Helpers ----

  function appendMessage(role, content, animate = true) {
    const isUser = role === 'user';
    const avatar = isUser
      ? '<span class="material-symbols-outlined text-on-surface-variant">person</span>'
      : '<span class="material-symbols-outlined text-primary" style="font-variation-settings: \'FILL\' 1;">auto_awesome</span>';
    const avatarClass = isUser
      ? 'bg-surface-container-high border border-tint/5'
      : 'bg-primary/10 border border-primary/20 ai-glow';
    const nameClass = isUser ? 'text-on-surface-variant' : 'text-primary font-semibold';
    const name = isUser ? 'You' : 'Orion AI';
    const body = isUser ? _escapeHtml(content) : renderMarkdown(content);

    const el = document.createElement('div');
    // New messages drop in from depth (styles.css .msg-in); history loads flat.
    el.className = 'flex gap-6 max-w-4xl mx-auto items-start' + (animate ? ' msg-in' : '');
    el.innerHTML =
      '<div class="w-10 h-10 rounded-lg ' + avatarClass + ' flex-shrink-0 flex items-center justify-center overflow-hidden">' + avatar + '</div>' +
      '<div class="flex-1 space-y-2 min-w-0">' +
        '<div class="font-label-sm uppercase tracking-wider ' + nameClass + '">' + name + '</div>' +
        '<div class="font-body-lg text-on-surface/90 leading-relaxed chat-markdown">' + body + '</div>' +
      '</div>';
    chatMessages.appendChild(el);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function appendLoading() {
    const id = 'loading-' + Date.now();
    const el = document.createElement('div');
    el.id = id;
    el.className = 'flex gap-6 max-w-4xl mx-auto items-start msg-in';
    el.innerHTML =
      '<div class="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 ai-glow flex-shrink-0 flex items-center justify-center">' +
        '<span class="material-symbols-outlined text-primary animate-spin">progress_activity</span>' +
      '</div>' +
      '<div class="flex-1 space-y-2">' +
        '<div class="text-primary font-label-sm uppercase tracking-wider font-semibold">Orion AI</div>' +
        '<div class="flex items-center gap-1 text-on-surface-variant">' +
          '<span class="loading-dot w-2 h-2 rounded-full bg-primary/60"></span>' +
          '<span class="loading-dot w-2 h-2 rounded-full bg-primary/60"></span>' +
          '<span class="loading-dot w-2 h-2 rounded-full bg-primary/60"></span>' +
          '<span class="ml-2 text-sm">Agent is thinking...</span>' +
        '</div>' +
      '</div>';
    chatMessages.appendChild(el);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return id;
  }

  async function loadConversations() {
    try {
      conversations = await api.getConversations();
      renderConversationList();
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }

  function renderConversationList() {
    if (!conversations || conversations.length === 0) {
      conversationList.innerHTML = '<p class="text-on-surface-variant/40 text-xs text-center py-4">No conversations yet</p>';
      return;
    }
    conversationList.innerHTML = '';
    conversations.forEach(c => {
      const item = document.createElement('div');
      item.className = 'conversation-item flex items-center gap-2 px-3 py-2.5 rounded-lg cursor-pointer hover:bg-tint/5 transition-colors group ' +
        (c._id === currentConversationId ? 'bg-tint/5 text-on-surface' : 'text-on-surface-variant');
      item.dataset.id = c._id;
      item.innerHTML =
        '<span class="material-symbols-outlined text-sm flex-shrink-0">chat_bubble</span>' +
        '<span class="text-sm truncate flex-1">' + _escapeHtml(c.title || 'Untitled') + '</span>' +
        '<button class="delete-conv-btn opacity-0 group-hover:opacity-100 text-on-surface-variant hover:text-error transition-all p-0.5">' +
          '<span class="material-symbols-outlined text-sm">close</span>' +
        '</button>';
      item.addEventListener('click', e => {
        if (e.target.closest('.delete-conv-btn')) return;
        loadConversation(item.dataset.id);
      });
      item.querySelector('.delete-conv-btn').addEventListener('click', async e => {
        e.stopPropagation();
        try {
          await api.deleteConversation(c._id);
          if (currentConversationId === c._id) startNewChat();
          loadConversations();
        } catch (err) { console.error('Delete failed:', err); }
      });
      conversationList.appendChild(item);
    });
  }

  function highlightActiveConversation(id) {
    conversationList.querySelectorAll('.conversation-item').forEach(el => {
      if (el.dataset.id === id) {
        el.classList.add('bg-tint/5', 'text-on-surface');
        el.classList.remove('text-on-surface-variant');
      } else {
        el.classList.remove('bg-tint/5', 'text-on-surface');
        el.classList.add('text-on-surface-variant');
      }
    });
  }

  async function loadConversation(id) {
    try {
      currentConversationId = id;
      highlightActiveConversation(id);
      const messages = await api.getMessages(id);
      chatMessages.innerHTML = '';
      const conv = conversations.find(c => c._id === id);
      conversationTitle.textContent = conv?.title || 'Conversation';
      messages.forEach(msg => appendMessage(msg.role, msg.content, false));
      resetReasoningPanel();
      chatInput.focus();
    } catch (err) {
      console.error('Failed to load conversation:', err);
    }
  }

  function updateReasoningPanel(responseObj) {
    const activity = responseObj.activity || [];
    const toolsUsed = responseObj.tools_used || [];
    const iterations = responseObj.iterations || 0;

    let stepsHtml = '';
    activity.forEach(step => {
      const isToolStep = step.toLowerCase().includes('called') || step.toLowerCase().includes('tool');
      const dotColor = isToolStep ? 'bg-secondary' : 'bg-primary';
      const ringColor = isToolStep ? 'ring-secondary/20' : 'ring-primary/20';
      stepsHtml +=
        '<div class="relative pl-10">' +
          '<div class="absolute left-1.5 top-1.5 w-3 h-3 rounded-full ' + dotColor + ' border-4 border-background ring-2 ' + ringColor + '"></div>' +
          '<div class="text-sm font-semibold mb-1">' + _escapeHtml(step) + '</div>' +
        '</div>';
    });

    const toolsHtml = toolsUsed
      .map(t => '<span class="px-2 py-1 rounded bg-surface-container-lowest/60 border border-tint/5 text-[10px] text-on-surface-variant">' + _escapeHtml(t) + '</span>')
      .join('');

    let html =
      '<section>' +
        '<h3 class="text-xs text-on-surface-variant/50 uppercase font-bold tracking-tighter mb-4">Compute Metrics</h3>' +
        '<div class="grid grid-cols-2 gap-3">' +
          '<div class="p-3 rounded-xl bg-surface-container-high border border-tint/5">' +
            '<div class="text-[10px] text-on-surface-variant uppercase mb-1">Iterations</div>' +
            '<div class="text-lg font-code font-bold text-primary">' + iterations + '</div>' +
          '</div>' +
          '<div class="p-3 rounded-xl bg-surface-container-high border border-tint/5">' +
            '<div class="text-[10px] text-on-surface-variant uppercase mb-1">Tools</div>' +
            '<div class="text-lg font-code font-bold text-secondary">' + toolsUsed.length + '</div>' +
          '</div>' +
        '</div>' +
      '</section>';

    if (stepsHtml) {
      html +=
        '<section>' +
          '<h3 class="text-xs text-on-surface-variant/50 uppercase font-bold tracking-tighter mb-4">Execution Steps</h3>' +
          '<div class="space-y-6 relative before:absolute before:left-3 before:top-2 before:bottom-2 before:w-[1px] before:bg-outline-variant/20">' +
            stepsHtml +
          '</div>' +
        '</section>';
    }

    if (toolsHtml) {
      html +=
        '<section>' +
          '<div class="p-4 rounded-2xl bg-primary/5 border border-primary/10">' +
            '<div class="flex items-center gap-2 mb-3">' +
              '<span class="material-symbols-outlined text-primary text-lg">psychology</span>' +
              '<h3 class="text-xs font-bold text-primary uppercase tracking-tight">Tools Used</h3>' +
            '</div>' +
            '<div class="flex flex-wrap gap-2">' + toolsHtml + '</div>' +
          '</div>' +
        '</section>';
    }

    reasoningPanel.innerHTML = html;
  }

  function resetReasoningPanel() {
    reasoningPanel.innerHTML =
      reasoningEmptyHtml();
    agentProgress.style.width = '0%';
  }

  return stopShell;
}
