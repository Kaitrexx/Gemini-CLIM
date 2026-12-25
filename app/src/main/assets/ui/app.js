const MOCK_MODE = false;
const BRIDGE_URL = 'http://127.0.0.1:3000';

/* ============================================================
   State
   ============================================================ */

const HISTORY_STORAGE_KEY = 'clim_chat_history_v1';

const state = {
  currentModel: 'gemini-2.5-pro',
  models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  cwd: '/sdcard',
  browsingPath: '/sdcard',
  messagesSent: 0,
  bridgeOnline: false,
  authenticated: false,
  authMethod: null,
  authAccount: null,
  lastAuthUrl: null,
  autoApprove: false,
  isSending: false,
  displayName: localStorage.getItem('clim_display_name') || '',
  chats: [],
  activeChatId: null,
  pinnedOnly: false,
  searchQuery: '',
  openHistoryMenuId: null
};

/* ============================================================
   DOM References
   ============================================================ */

const el = {
  mainStage: document.getElementById('mainStage'),
  heroView: document.getElementById('heroView'),
  chatView: document.getElementById('chatView'),
  messagesList: document.getElementById('messagesList'),
  greetingTitle: document.getElementById('greetingTitle'),

  menuBtn: document.getElementById('menuBtn'),
  newChatBtn: document.getElementById('newChatBtn'),
  topContextPill: document.getElementById('topContextPill'),
  topStatusDot: document.getElementById('topStatusDot'),
  topContextText: document.getElementById('topContextText'),

  folderPillBtn: document.getElementById('folderPillBtn'),
  folderPillLabel: document.getElementById('folderPillLabel'),
  statsPillBtn: document.getElementById('statsPillBtn'),
  statsPillDot: document.getElementById('statsPillDot'),
  statsPillLabel: document.getElementById('statsPillLabel'),

  plusBtn: document.getElementById('plusBtn'),
  quickMenu: document.getElementById('quickMenu'),
  modelPillBtn: document.getElementById('modelPillBtn'),
  modelNamePrimary: document.getElementById('modelNamePrimary'),
  modelNameTier: document.getElementById('modelNameTier'),
  shieldBtn: document.getElementById('shieldBtn'),

  promptInput: document.getElementById('promptInput'),
  sendBtn: document.getElementById('sendBtn'),
  sendIcon: document.querySelector('.send-icon'),
  sendSpinner: document.querySelector('.send-spinner'),

  setupOverlay: document.getElementById('setupOverlay'),
  setupStageText: document.getElementById('setupStageText'),
  setupStageBadge: document.getElementById('setupStageBadge'),
  setupProgressFill: document.getElementById('setupProgressFill'),
  setupPercentText: document.getElementById('setupPercentText'),
  setupLogBox: document.getElementById('setupLogBox'),
  setupLogExportBtn: document.getElementById('setupLogExportBtn'),
  setupErrorBox: document.getElementById('setupErrorBox'),
  retrySetupBtn: document.getElementById('retrySetupBtn'),
  downloadLogBtn: document.getElementById('downloadLogBtn'),

  authOverlay: document.getElementById('authOverlay'),
  googleSignInBtn: document.getElementById('googleSignInBtn'),
  googleSignInBtnText: document.getElementById('googleSignInBtnText'),
  oauthPendingBox: document.getElementById('oauthPendingBox'),
  oauthReopenBtn: document.getElementById('oauthReopenBtn'),
  oauthCodeInput: document.getElementById('oauthCodeInput'),
  oauthCodeSubmitBtn: document.getElementById('oauthCodeSubmitBtn'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  apiKeySubmitBtn: document.getElementById('apiKeySubmitBtn'),
  authErrorBox: document.getElementById('authErrorBox'),
  authDownloadLogBtn: document.getElementById('authDownloadLogBtn'),

  sheetBackdrop: document.getElementById('sheetBackdrop'),
  folderSheet: document.getElementById('folderSheet'),
  folderCurrentPath: document.getElementById('folderCurrentPath'),
  folderUpBtn: document.getElementById('folderUpBtn'),
  folderRefreshBtn: document.getElementById('folderRefreshBtn'),
  folderList: document.getElementById('folderList'),
  selectFolderConfirmBtn: document.getElementById('selectFolderConfirmBtn'),

  modelSheet: document.getElementById('modelSheet'),
  modelList: document.getElementById('modelList'),

  statsSheet: document.getElementById('statsSheet'),
  statStatusVal: document.getElementById('statStatusVal'),
  statMsgsVal: document.getElementById('statMsgsVal'),
  statModelVal: document.getElementById('statModelVal'),
  statCwdVal: document.getElementById('statCwdVal'),

  settingsSheet: document.getElementById('settingsSheet'),
  modeBadgeText: document.getElementById('modeBadgeText'),
  settingsAccountInfo: document.getElementById('settingsAccountInfo'),
  settingsLogoutBtn: document.getElementById('settingsLogoutBtn'),
  displayNameInput: document.getElementById('displayNameInput'),
  settingsNewChatBtn: document.getElementById('settingsNewChatBtn'),
  settingsClearHistoryBtn: document.getElementById('settingsClearHistoryBtn'),

  drawerBackdrop: document.getElementById('drawerBackdrop'),
  navDrawer: document.getElementById('navDrawer'),
  drawerCloseBtn: document.getElementById('drawerCloseBtn'),
  drawerSearchToggleBtn: document.getElementById('drawerSearchToggleBtn'),
  drawerSearchWrap: document.getElementById('drawerSearchWrap'),
  drawerSearchInput: document.getElementById('drawerSearchInput'),
  drawerNewChatBtn: document.getElementById('drawerNewChatBtn'),
  drawerWorkspacesBtn: document.getElementById('drawerWorkspacesBtn'),
  drawerStatsBtn: document.getElementById('drawerStatsBtn'),
  drawerSettingsBtn: document.getElementById('drawerSettingsBtn'),
  drawerHistoryTitle: document.getElementById('drawerHistoryTitle'),
  drawerFilterBtn: document.getElementById('drawerFilterBtn'),
  drawerHistoryList: document.getElementById('drawerHistoryList'),

  toast: document.getElementById('toast')
};

/* ============================================================
   Native Android Bridge Helpers
   ============================================================ */

function readNativeSetupStatus() {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getSetupStatus === 'function') {
      const raw = window.AndroidBridge.getSetupStatus();
      return JSON.parse(raw);
    }
  } catch {
    // ignore parse error
  }
  return null;
}

function triggerNativeRetrySetup() {
  if (window.AndroidBridge && typeof window.AndroidBridge.retrySetup === 'function') {
    window.AndroidBridge.retrySetup();
  }
}

function readNativeSetupLog() {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getSetupLogTail === 'function') {
      return window.AndroidBridge.getSetupLogTail() || '';
    }
  } catch {
    // ignore
  }
  return '';
}

function exportNativeSetupLog() {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.exportSetupLogToDownloads === 'function') {
      return JSON.parse(window.AndroidBridge.exportSetupLogToDownloads());
    }
  } catch (err) {
    return { ok: false, error: err.message || 'Export xətası' };
  }
  return { ok: false, error: 'Android bridge aktiv deyil' };
}

function openExternalBrowser(url) {
  if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === 'function') {
    return window.AndroidBridge.openExternalUrl(url);
  }
  window.open(url, '_blank');
  return true;
}

function hasNativeStoragePermission() {
  if (window.AndroidBridge && typeof window.AndroidBridge.hasStoragePermission === 'function') {
    try {
      return Boolean(window.AndroidBridge.hasStoragePermission());
    } catch {
      return true;
    }
  }
  return true;
}

function requestNativeStoragePermission() {
  if (window.AndroidBridge && typeof window.AndroidBridge.requestStoragePermission === 'function') {
    window.AndroidBridge.requestStoragePermission();
  }
}

/* ============================================================
   API Layer (Live bridge.js on 127.0.0.1:3000)
   ============================================================ */

async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const api = {
  async getModels() {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/models`, {}, 5000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  },

  async setModel(model) {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model })
    }, 5000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  },

  async getFiles(targetPath) {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/files?path=${encodeURIComponent(targetPath)}`, {}, 6000);
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  async getStats(timeoutMs = 2000) {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/stats`, {}, timeoutMs);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  },

  async getAuthStatus() {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/auth/status`, {}, 4000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  },

  async startGoogleAuth() {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/auth/google/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }, 45000);
    const data = await res.json();
    if (!res.ok && !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  async submitGoogleCode(code) {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/auth/google/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    }, 35000);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  async saveApiKey(apiKey) {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/auth/apikey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey })
    }, 6000);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  async logout() {
    const res = await fetchWithTimeout(`${BRIDGE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }, 6000);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },

  async sendChat(message, cwd) {
    const res = await fetch(`${BRIDGE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        cwd,
        autoApprove: state.autoApprove
      })
    });
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    state.messagesSent++;
    return data;
  }
};

/* ============================================================
   UI Helpers
   ============================================================ */

let toastTimer = null;
function showToast(text) {
  el.toast.textContent = text;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2400);
}

function updateGreeting() {
  const hour = new Date().getHours();
  let part = 'Evening';
  if (hour >= 5 && hour < 12) part = 'Morning';
  else if (hour >= 12 && hour < 18) part = 'Afternoon';

  const name = state.displayName.trim();
  el.greetingTitle.textContent = name ? `${part}, ${name}` : part;
}

function formatModelLabel(modelId) {
  const parts = modelId.split('-');
  if (parts.length >= 3 && parts[0].toLowerCase() === 'gemini') {
    const tier = parts.slice(2).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
    return { primary: `Gemini ${parts[1]}`, tier };
  }
  return { primary: modelId, tier: '' };
}

function formatFolderShort(fullPath) {
  if (!fullPath || fullPath === '/') return '/';
  const cleaned = fullPath.replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length <= 1) return cleaned;
  return parts[parts.length - 1];
}

function syncChrome() {
  const { primary, tier } = formatModelLabel(state.currentModel);
  el.modelNamePrimary.textContent = primary;
  el.modelNameTier.textContent = tier;

  el.folderPillLabel.textContent = formatFolderShort(state.cwd);
  el.folderPillBtn.title = state.cwd;
  el.topContextText.textContent = formatFolderShort(state.cwd);

  const msgWord = state.messagesSent === 1 ? 'msg' : 'msgs';
  el.statsPillLabel.textContent = `Stats · ${state.messagesSent} ${msgWord}`;

  const dotClass = state.bridgeOnline ? 'online' : 'offline';
  el.statsPillDot.className = `status-dot ${dotClass}`;
  el.topStatusDot.className = `status-dot ${dotClass}`;

  el.shieldBtn.classList.toggle('active', state.autoApprove);
  el.shieldBtn.title = state.autoApprove ? 'Auto-approve edits (ON)' : 'Ask before edits';

  el.modeBadgeText.textContent = state.bridgeOnline
    ? 'Gemini CLI Engine · Online'
    : 'Gemini CLI Engine · Starting...';

  if (state.authenticated) {
    const label = state.authMethod === 'google'
      ? `Google (${state.authAccount || 'Qoşuludur'})`
      : `API Key (${state.authAccount || 'Aktiv'})`;
    el.settingsAccountInfo.textContent = label;
  } else {
    el.settingsAccountInfo.textContent = 'Giriş edilməyib';
  }
}

function setChatActive(active) {
  el.heroView.classList.toggle('hidden', active);
  el.chatView.classList.toggle('hidden', !active);
  el.newChatBtn.classList.toggle('hidden', !active);
  el.topContextPill.classList.toggle('hidden', !active);
}

function autoResizeInput() {
  const ta = el.promptInput;
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 132) + 'px';
  updateSendButton();
}

function updateSendButton() {
  const hasText = el.promptInput.value.trim().length > 0;
  el.sendBtn.disabled = state.isSending || !hasText;
  el.sendIcon.classList.toggle('hidden', state.isSending);
  el.sendSpinner.classList.toggle('hidden', !state.isSending);
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    el.mainStage.scrollTop = el.mainStage.scrollHeight;
  });
}

/* ============================================================
   Setup Wizard Flow
   ============================================================ */

const STAGE_LABELS = {
  bootstrap: 'Mühərrik hazırlanır',
  init: 'Başladılır',
  apt_update: 'Mənbələr yenilənir',
  install_node: 'Node.js LTS',
  install_cli: 'Gemini CLI',
  starting_bridge: 'Körpü qoşulur',
  ready: 'Hazırdır',
  error: 'Xəta'
};

let setupPollTimer = null;

function renderSetupStatus(statusObj) {
  if (!statusObj) return;
  const stage = statusObj.stage || 'init';
  const percent = Math.max(0, Math.min(100, Number(statusObj.percent) || 0));
  const message = statusObj.message || 'Hazırlanır...';
  const errMsg = statusObj.error || '';

  el.setupStageText.textContent = message;
  el.setupStageBadge.textContent = STAGE_LABELS[stage] || stage;
  el.setupProgressFill.style.width = `${percent}%`;
  el.setupPercentText.textContent = `${percent}%`;

  const isErr = stage === 'error';
  el.setupErrorBox.classList.toggle('hidden', !isErr);
  el.retrySetupBtn.classList.toggle('hidden', !isErr);
  if (el.downloadLogBtn) el.downloadLogBtn.classList.toggle('hidden', !isErr);
  if (isErr) {
    el.setupErrorBox.textContent = errMsg || 'Quraşdırma yarımçıq qaldı. İnterneti yoxlayıb yenidən cəhd edin.';
  }
}

function showSetupOverlay() {
  el.setupOverlay.classList.remove('hidden');
  el.authOverlay.classList.add('hidden');
}

function hideSetupOverlay() {
  el.setupOverlay.classList.add('hidden');
  if (setupPollTimer) {
    clearInterval(setupPollTimer);
    setupPollTimer = null;
  }
}

function refreshSetupLogView() {
  if (!el.setupLogBox) return;
  const logText = readNativeSetupLog();
  if (!logText) return;
  const nearBottom = (el.setupLogBox.scrollHeight - el.setupLogBox.scrollTop - el.setupLogBox.clientHeight) < 32;
  if (el.setupLogBox.textContent !== logText) {
    el.setupLogBox.textContent = logText;
    if (nearBottom) {
      el.setupLogBox.scrollTop = el.setupLogBox.scrollHeight;
    }
  }
}

function handleExportSetupLog() {
  const res = exportNativeSetupLog();
  if (res && res.ok) {
    showToast(`Log endirildi: ${res.path}`);
  } else {
    showToast(`Log endirilə bilmədi: ${(res && res.error) || 'xəta'}`);
  }
}

function startSetupPolling() {
  showSetupOverlay();
  const initialStatus = readNativeSetupStatus();
  if (initialStatus) renderSetupStatus(initialStatus);
  refreshSetupLogView();

  if (setupPollTimer) clearInterval(setupPollTimer);
  setupPollTimer = setInterval(async () => {
    const st = readNativeSetupStatus();
    if (st) renderSetupStatus(st);
    refreshSetupLogView();

    try {
      const statsData = await api.getStats(1500);
      if (statsData && statsData.status === 'online') {
        renderSetupStatus({ stage: 'ready', percent: 100, message: 'Gemini CLIM hazırdır!', error: '' });
        state.bridgeOnline = true;
        if (typeof statsData.messagesSent === 'number') state.messagesSent = statsData.messagesSent;
        if (statsData.model) state.currentModel = statsData.model;
        setTimeout(async () => {
          hideSetupOverlay();
          await onBridgeReady();
        }, 350);
      }
    } catch {
      // Bridge still installing/starting
    }
  }, 1200);
}

/* ============================================================
   Authentication Flow (Google OAuth + Optional API Key)
   ============================================================ */

let authPollTimer = null;

function showAuthError(msg) {
  if (!msg) {
    el.authErrorBox.classList.add('hidden');
    el.authErrorBox.textContent = '';
    if (el.authDownloadLogBtn) el.authDownloadLogBtn.classList.add('hidden');
    return;
  }
  el.authErrorBox.textContent = msg;
  el.authErrorBox.classList.remove('hidden');
  if (el.authDownloadLogBtn) el.authDownloadLogBtn.classList.remove('hidden');
}

function showAuthOverlay() {
  el.authOverlay.classList.remove('hidden');
  showAuthError('');
}

function hideAuthOverlay() {
  el.authOverlay.classList.add('hidden');
  el.oauthPendingBox.classList.add('hidden');
  showAuthError('');
  stopAuthPolling();
}

function stopAuthPolling() {
  if (authPollTimer) {
    clearInterval(authPollTimer);
    authPollTimer = null;
  }
}

function startAuthPolling() {
  stopAuthPolling();
  authPollTimer = setInterval(async () => {
    try {
      const st = await api.getAuthStatus();
      if (st.authenticated) {
        applyAuthState(st);
        hideAuthOverlay();
        showToast('Google hesabı ilə giriş tamamlandı');
        await loadBridgeMetadata();
      }
    } catch {
      // ignore transient error
    }
  }, 2000);
}

function applyAuthState(authData) {
  state.authenticated = Boolean(authData && authData.authenticated);
  state.authMethod = authData ? authData.method : null;
  state.authAccount = authData ? authData.account : null;
  syncChrome();
}

async function onBridgeReady() {
  try {
    const authData = await api.getAuthStatus();
    applyAuthState(authData);
    if (!state.authenticated) {
      showAuthOverlay();
      return;
    }
    hideAuthOverlay();
    await loadBridgeMetadata();
  } catch {
    showAuthOverlay();
  }
}

async function loadBridgeMetadata() {
  try {
    const [modelsData, statsData] = await Promise.all([api.getModels(), api.getStats(3000)]);
    if (modelsData.models) state.models = modelsData.models;
    if (modelsData.current) state.currentModel = modelsData.current;
    if (typeof statsData.messagesSent === 'number') state.messagesSent = statsData.messagesSent;
    state.bridgeOnline = statsData.status === 'online';
  } catch {
    // keep current state
  }
  syncChrome();
}

/* ============================================================
   Markdown Renderer (Safe, Offline, Zero Dependencies)
   ============================================================ */

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return html;
}

function renderMarkdown(rawText) {
  const container = document.createElement('div');
  const codeBlockRegex = /```([\w-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;

  while ((match = codeBlockRegex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      appendTextBlocks(container, rawText.slice(lastIndex, match.index));
    }
    const lang = match[1] || 'text';
    const code = match[2].replace(/\n$/, '');
    container.appendChild(createCodeBlock(lang, code));
    lastIndex = codeBlockRegex.lastIndex;
  }

  if (lastIndex < rawText.length) {
    appendTextBlocks(container, rawText.slice(lastIndex));
  }

  return container;
}

function appendTextBlocks(container, text) {
  const lines = text.split('\n');
  let listEl = null;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      listEl = null;
      continue;
    }

    if (/^[-*]\s+/.test(line.trim())) {
      if (!listEl) {
        listEl = document.createElement('ul');
        container.appendChild(listEl);
      }
      const li = document.createElement('li');
      li.innerHTML = renderInlineMarkdown(line.trim().replace(/^[-*]\s+/, ''));
      listEl.appendChild(li);
      continue;
    }

    listEl = null;
    const p = document.createElement('p');
    const cleanLine = line.replace(/^>\s*/, '');
    p.innerHTML = renderInlineMarkdown(cleanLine);
    container.appendChild(p);
  }
}

function createCodeBlock(lang, code) {
  const wrap = document.createElement('div');
  wrap.className = 'code-block';

  const header = document.createElement('div');
  header.className = 'code-block-header';

  const langSpan = document.createElement('span');
  langSpan.textContent = lang;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'copy-code-btn';
  copyBtn.textContent = 'Copy';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      copyBtn.textContent = 'Copied';
      setTimeout(() => (copyBtn.textContent = 'Copy'), 1400);
    } catch {
      showToast('Copy unavailable');
    }
  });

  header.append(langSpan, copyBtn);

  const pre = document.createElement('pre');
  const codeEl = document.createElement('code');
  codeEl.textContent = code;
  pre.appendChild(codeEl);

  wrap.append(header, pre);
  return wrap;
}

function createApprovalCard(diff) {
  const card = document.createElement('div');
  card.className = 'approval-card';

  const header = document.createElement('div');
  header.className = 'approval-header';

  const fileSpan = document.createElement('span');
  fileSpan.className = 'approval-file';
  fileSpan.textContent = diff.file;

  const badge = document.createElement('span');
  badge.className = 'approval-badge';
  badge.textContent = state.autoApprove ? 'Auto-approved' : 'Pending';
  if (state.autoApprove) badge.classList.add('approved');

  header.append(fileSpan, badge);

  const preview = document.createElement('div');
  preview.className = 'diff-preview';
  for (const line of diff.lines) {
    const span = document.createElement('span');
    span.className = `diff-line ${line.type}`;
    span.textContent = line.text;
    preview.appendChild(span);
  }

  card.append(header, preview);

  if (!state.autoApprove) {
    const actions = document.createElement('div');
    actions.className = 'approval-actions';

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'btn-reject';
    rejectBtn.textContent = 'Reject';

    const approveBtn = document.createElement('button');
    approveBtn.type = 'button';
    approveBtn.className = 'btn-approve';
    approveBtn.textContent = 'Approve Edit';

    approveBtn.addEventListener('click', () => {
      badge.textContent = 'Approved';
      badge.className = 'approval-badge approved';
      actions.remove();
      showToast('File change approved');
    });

    rejectBtn.addEventListener('click', () => {
      badge.textContent = 'Rejected';
      badge.className = 'approval-badge rejected';
      actions.remove();
      showToast('File change rejected');
    });

    actions.append(rejectBtn, approveBtn);
    card.appendChild(actions);
  }

  return card;
}

/* ============================================================
   Message Rendering & Sending
   ============================================================ */

function appendUserMessage(text) {
  const row = document.createElement('div');
  row.className = 'message-row user';

  const bubble = document.createElement('div');
  bubble.className = 'user-bubble';
  bubble.textContent = text;

  row.appendChild(bubble);
  el.messagesList.appendChild(row);
  scrollToBottom();
}

function appendThinkingMessage() {
  const row = document.createElement('div');
  row.className = 'message-row assistant';

  const header = document.createElement('div');
  header.className = 'assistant-header';
  header.innerHTML = `
    <span class="assistant-badge">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="#60a5fa">
        <path d="M12 2C12.8 7.4 16.6 11.2 22 12C16.6 12.8 12.8 16.6 12 22C11.2 16.6 7.4 12.8 2 12C7.4 11.2 11.2 7.4 12 2Z"/>
      </svg>
    </span>
    <span>${escapeHtml(state.currentModel)}</span>
  `;

  const body = document.createElement('div');
  body.className = 'assistant-body';
  body.innerHTML = '<div class="thinking-dots"><span></span><span></span><span></span></div>';

  row.append(header, body);
  el.messagesList.appendChild(row);
  scrollToBottom();
  return { row, body };
}

async function handleSend(overrideText) {
  const raw = typeof overrideText === 'string' ? overrideText : el.promptInput.value;
  const text = raw.trim();
  if (!text || state.isSending) return;

  closeQuickMenu();

  if (text === '/clear') {
    el.promptInput.value = '';
    autoResizeInput();
    resetConversation();
    return;
  }

  if (text === '/stats') {
    el.promptInput.value = '';
    autoResizeInput();
    openStatsSheet();
    return;
  }

  setChatActive(true);
  appendUserMessage(text);

  el.promptInput.value = '';
  state.isSending = true;
  autoResizeInput();

  const pending = appendThinkingMessage();
  const chat = ensureActiveChat(text);
  chat.messages.push({ role: 'user', text });
  saveHistory();
  renderDrawerHistory();

  try {
    const data = await api.sendChat(text, state.cwd);
    const replyText = data.reply || 'No response received.';
    pending.body.innerHTML = '';
    pending.body.appendChild(renderMarkdown(replyText));

    if (data.mockDiff) {
      pending.body.appendChild(createApprovalCard(data.mockDiff));
    }

    chat.messages.push({
      role: 'assistant',
      text: replyText,
      model: state.currentModel,
      mockDiff: data.mockDiff || null
    });
    chat.updatedAt = Date.now();
    saveHistory();
    renderDrawerHistory();

    state.bridgeOnline = true;
  } catch (err) {
    if (err.status === 401) {
      state.authenticated = false;
      showAuthOverlay();
    } else if (!err.status) {
      state.bridgeOnline = false;
    }
    const errText = err.message || 'Bağlantı xətası';
    pending.body.innerHTML = `<div class="assistant-error">${escapeHtml(errText)}</div>`;
    chat.messages.push({ role: 'error', text: errText, model: state.currentModel });
    saveHistory();
  } finally {
    state.isSending = false;
    syncChrome();
    updateSendButton();
    scrollToBottom();
  }
}

function resetConversation(silent) {
  state.activeChatId = null;
  el.messagesList.innerHTML = '';
  setChatActive(false);
  renderDrawerHistory();
  if (!silent) showToast('Started a new chat');
}

/* ============================================================
   Chat History (localStorage) & Left Sidebar Drawer
   ============================================================ */

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        state.chats = parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(state.chats));
  } catch {
    // ignore quota errors
  }
}

function ensureActiveChat(firstPrompt) {
  let chat = state.chats.find(c => c.id === state.activeChatId);
  if (chat) return chat;

  const title = firstPrompt.replace(/\s+/g, ' ').slice(0, 44);
  chat = {
    id: 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    title: title || 'Untitled chat',
    cwd: state.cwd,
    pinned: false,
    updatedAt: Date.now(),
    messages: []
  };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  return chat;
}

function openChatById(chatId) {
  const chat = state.chats.find(c => c.id === chatId);
  if (!chat) return;

  state.activeChatId = chat.id;
  if (chat.cwd) state.cwd = chat.cwd;
  el.messagesList.innerHTML = '';

  for (const msg of chat.messages) {
    if (msg.role === 'user') {
      appendUserMessage(msg.text);
    } else if (msg.role === 'error') {
      const pending = appendThinkingMessage();
      pending.body.innerHTML = `<div class="assistant-error">${escapeHtml(msg.text)}</div>`;
    } else {
      const row = document.createElement('div');
      row.className = 'message-row assistant';
      const header = document.createElement('div');
      header.className = 'assistant-header';
      header.innerHTML = `
        <span class="assistant-badge">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="#60a5fa">
            <path d="M12 2C12.8 7.4 16.6 11.2 22 12C16.6 12.8 12.8 16.6 12 22C11.2 16.6 7.4 12.8 2 12C7.4 11.2 11.2 7.4 12 2Z"/>
          </svg>
        </span>
        <span>${escapeHtml(msg.model || state.currentModel)}</span>
      `;
      const body = document.createElement('div');
      body.className = 'assistant-body';
      body.appendChild(renderMarkdown(msg.text || ''));
      if (msg.mockDiff) body.appendChild(createApprovalCard(msg.mockDiff));
      row.append(header, body);
      el.messagesList.appendChild(row);
    }
  }

  setChatActive(chat.messages.length > 0);
  syncChrome();
  renderDrawerHistory();
  closeDrawer();
  scrollToBottom();
}

function togglePinChat(chatId) {
  const chat = state.chats.find(c => c.id === chatId);
  if (!chat) return;
  chat.pinned = !chat.pinned;
  state.openHistoryMenuId = null;
  saveHistory();
  renderDrawerHistory();
  showToast(chat.pinned ? 'Pinned conversation' : 'Unpinned conversation');
}

function deleteChat(chatId) {
  state.chats = state.chats.filter(c => c.id !== chatId);
  state.openHistoryMenuId = null;
  saveHistory();
  if (state.activeChatId === chatId) {
    resetConversation(true);
  }
  renderDrawerHistory();
  showToast('Conversation deleted');
}

function renderDrawerHistory() {
  el.drawerHistoryTitle.textContent = state.pinnedOnly ? 'Pinned' : 'All';
  el.drawerFilterBtn.classList.toggle('active', state.pinnedOnly);

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.chats
    .filter(c => (!state.pinnedOnly || c.pinned))
    .filter(c => !q || c.title.toLowerCase().includes(q))
    .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || ((b.updatedAt || 0) - (a.updatedAt || 0)));

  el.drawerHistoryList.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'drawer-history-empty';
    empty.textContent = state.pinnedOnly ? 'No pinned chats yet.' : (q ? 'No matching chats.' : 'No conversations yet.');
    el.drawerHistoryList.appendChild(empty);
    return;
  }

  for (const chat of filtered) {
    const row = document.createElement('div');
    row.className = `history-row${chat.id === state.activeChatId ? ' active' : ''}`;

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'history-select-btn';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'history-title';
    titleSpan.textContent = chat.title;
    selectBtn.appendChild(titleSpan);

    if (chat.pinned) {
      const pinSpan = document.createElement('span');
      pinSpan.className = 'history-pin-indicator';
      pinSpan.title = 'Pinned';
      pinSpan.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 17v5"></path>
          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>
        </svg>
      `;
      selectBtn.appendChild(pinSpan);
    }

    selectBtn.addEventListener('click', () => openChatById(chat.id));

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'history-more-btn';
    moreBtn.setAttribute('aria-label', 'Chat options');
    moreBtn.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="5" cy="12" r="1.8"></circle>
        <circle cx="12" cy="12" r="1.8"></circle>
        <circle cx="19" cy="12" r="1.8"></circle>
      </svg>
    `;

    moreBtn.addEventListener('click', e => {
      e.stopPropagation();
      state.openHistoryMenuId = state.openHistoryMenuId === chat.id ? null : chat.id;
      renderDrawerHistory();
    });

    row.append(selectBtn, moreBtn);

    if (state.openHistoryMenuId === chat.id) {
      const menu = document.createElement('div');
      menu.className = 'history-action-menu';

      const pinAction = document.createElement('button');
      pinAction.type = 'button';
      pinAction.className = 'history-action-item';
      pinAction.textContent = chat.pinned ? 'Unpin' : 'Pin chat';
      pinAction.addEventListener('click', e => {
        e.stopPropagation();
        togglePinChat(chat.id);
      });

      const delAction = document.createElement('button');
      delAction.type = 'button';
      delAction.className = 'history-action-item danger';
      delAction.textContent = 'Delete';
      delAction.addEventListener('click', e => {
        e.stopPropagation();
        deleteChat(chat.id);
      });

      menu.append(pinAction, delAction);
      row.appendChild(menu);
    }

    el.drawerHistoryList.appendChild(row);
  }
}

function openDrawer() {
  closeQuickMenu();
  closeAllSheets();
  state.openHistoryMenuId = null;
  renderDrawerHistory();
  el.drawerBackdrop.classList.remove('hidden');
  el.navDrawer.classList.add('open');
  el.navDrawer.setAttribute('aria-hidden', 'false');
}

function closeDrawer() {
  state.openHistoryMenuId = null;
  el.navDrawer.classList.remove('open');
  el.navDrawer.setAttribute('aria-hidden', 'true');
  el.drawerBackdrop.classList.add('hidden');
}

/* ============================================================
   Bottom Sheets Management
   ============================================================ */

let activeSheet = null;

function openSheet(sheetEl) {
  closeQuickMenu();
  if (activeSheet && activeSheet !== sheetEl) {
    activeSheet.classList.add('hidden');
  }
  activeSheet = sheetEl;
  el.sheetBackdrop.classList.remove('hidden');
  sheetEl.classList.remove('hidden');
}

function closeAllSheets() {
  if (activeSheet) {
    activeSheet.classList.add('hidden');
    activeSheet = null;
  }
  el.sheetBackdrop.classList.add('hidden');
}

/* Folder Picker Sheet */
async function openFolderSheet() {
  if (!hasNativeStoragePermission()) {
    requestNativeStoragePermission();
  }
  state.browsingPath = state.cwd;
  openSheet(el.folderSheet);
  await loadFolderEntries(state.browsingPath);
}

async function loadFolderEntries(targetPath) {
  el.folderCurrentPath.textContent = targetPath;
  el.folderList.innerHTML = '<div class="list-item"><span class="list-item-meta">Loading...</span></div>';

  try {
    const data = await api.getFiles(targetPath);
    state.browsingPath = data.path;
    el.folderCurrentPath.textContent = data.path;
    el.folderList.innerHTML = '';

    if (!data.items || data.items.length === 0) {
      el.folderList.innerHTML = '<div class="list-item"><span class="list-item-meta">Folder is empty</span></div>';
      return;
    }

    for (const item of data.items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'list-item';

      const icon = item.isDir
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="1.9"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8c93a3" stroke-width="1.8"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>';

      btn.innerHTML = `
        <div class="list-item-main">
          ${icon}
          <span class="list-item-name">${escapeHtml(item.name)}</span>
        </div>
        <span class="list-item-meta">${item.isDir ? 'Open' : 'File'}</span>
      `;

      btn.addEventListener('click', () => {
        if (item.isDir) {
          loadFolderEntries(item.path);
        } else {
          const prefix = el.promptInput.value ? el.promptInput.value + ' ' : '';
          el.promptInput.value = `${prefix}${item.path}`;
          autoResizeInput();
          closeAllSheets();
          el.promptInput.focus();
          showToast(`Added ${item.name}`);
        }
      });

      el.folderList.appendChild(btn);
    }
  } catch (err) {
    el.folderList.innerHTML = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'assistant-error';
    errDiv.textContent = err.message;
    el.folderList.appendChild(errDiv);

    if (err.status === 403) {
      const permBtn = document.createElement('button');
      permBtn.type = 'button';
      permBtn.className = 'secondary-sheet-btn';
      permBtn.style.marginTop = '8px';
      permBtn.textContent = 'Yaddaş icazəsi ver';
      permBtn.addEventListener('click', () => {
        requestNativeStoragePermission();
      });
      el.folderList.appendChild(permBtn);
    }
  }
}

/* Model Switcher Sheet */
async function openModelSheet() {
  openSheet(el.modelSheet);
  el.modelList.innerHTML = '<div class="list-item"><span class="list-item-meta">Loading models...</span></div>';

  try {
    const data = await api.getModels();
    state.models = data.models || state.models;
    state.currentModel = data.current || state.currentModel;
  } catch {
    // keep cached models
  }

  el.modelList.innerHTML = '';
  for (const modelId of state.models) {
    const isCurrent = modelId === state.currentModel;
    const { primary, tier } = formatModelLabel(modelId);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `list-item${isCurrent ? ' selected' : ''}`;
    btn.innerHTML = `
      <div class="list-item-main">
        <span class="list-item-name">${escapeHtml(primary)} ${escapeHtml(tier)}</span>
      </div>
      <span class="list-item-meta">${isCurrent ? 'Active' : modelId}</span>
    `;

    btn.addEventListener('click', async () => {
      try {
        const res = await api.setModel(modelId);
        state.currentModel = res.current || modelId;
        syncChrome();
        closeAllSheets();
        showToast(`Switched to ${state.currentModel}`);
      } catch (err) {
        showToast(`Failed: ${err.message}`);
      }
    });

    el.modelList.appendChild(btn);
  }
}

/* Stats Sheet */
async function openStatsSheet() {
  openSheet(el.statsSheet);
  try {
    const data = await api.getStats(3000);
    state.bridgeOnline = data.status === 'online';
    state.messagesSent = typeof data.messagesSent === 'number' ? data.messagesSent : state.messagesSent;
    state.currentModel = data.model || state.currentModel;
  } catch {
    state.bridgeOnline = false;
  }

  el.statStatusVal.textContent = state.bridgeOnline ? 'Online' : 'Offline';
  el.statStatusVal.className = `stat-value ${state.bridgeOnline ? 'status-ok' : ''}`;
  el.statMsgsVal.textContent = String(state.messagesSent);
  el.statModelVal.textContent = state.currentModel;
  el.statCwdVal.textContent = state.cwd;
  syncChrome();
}

/* Quick Commands Popover */
function toggleQuickMenu() {
  el.quickMenu.classList.toggle('hidden');
}

function closeQuickMenu() {
  el.quickMenu.classList.add('hidden');
}

/* ============================================================
   Event Listeners & Init
   ============================================================ */

function bindEvents() {
  el.promptInput.addEventListener('input', autoResizeInput);
  el.promptInput.addEventListener('focus', () => {
    setTimeout(scrollToBottom, 180);
  });
  window.addEventListener('resize', () => {
    scrollToBottom();
  });
  el.promptInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  el.sendBtn.addEventListener('click', () => handleSend());
  el.newChatBtn.addEventListener('click', resetConversation);
  el.settingsNewChatBtn.addEventListener('click', () => {
    closeAllSheets();
    resetConversation();
  });

  el.menuBtn.addEventListener('click', openDrawer);
  el.drawerCloseBtn.addEventListener('click', closeDrawer);
  el.drawerBackdrop.addEventListener('click', closeDrawer);

  el.drawerNewChatBtn.addEventListener('click', () => {
    closeDrawer();
    resetConversation();
  });

  el.drawerWorkspacesBtn.addEventListener('click', () => {
    closeDrawer();
    openFolderSheet();
  });

  el.drawerStatsBtn.addEventListener('click', () => {
    closeDrawer();
    openStatsSheet();
  });

  el.drawerSettingsBtn.addEventListener('click', () => {
    closeDrawer();
    el.displayNameInput.value = state.displayName;
    syncChrome();
    openSheet(el.settingsSheet);
  });

  el.drawerSearchToggleBtn.addEventListener('click', () => {
    const isHidden = el.drawerSearchWrap.classList.toggle('hidden');
    el.drawerSearchToggleBtn.classList.toggle('active', !isHidden);
    if (!isHidden) {
      el.drawerSearchInput.focus();
    } else {
      state.searchQuery = '';
      el.drawerSearchInput.value = '';
      renderDrawerHistory();
    }
  });

  el.drawerSearchInput.addEventListener('input', () => {
    state.searchQuery = el.drawerSearchInput.value;
    renderDrawerHistory();
  });

  el.drawerFilterBtn.addEventListener('click', () => {
    state.pinnedOnly = !state.pinnedOnly;
    renderDrawerHistory();
  });

  el.settingsClearHistoryBtn.addEventListener('click', () => {
    state.chats = [];
    saveHistory();
    resetConversation(true);
    closeAllSheets();
    showToast('All chat history cleared');
  });

  el.settingsLogoutBtn.addEventListener('click', async () => {
    try {
      const st = await api.logout();
      applyAuthState(st);
      closeAllSheets();
      showAuthOverlay();
      showToast('Hesabdan çıxış edildi');
    } catch (err) {
      showToast(`Çıxış xətası: ${err.message}`);
    }
  });

  el.navDrawer.addEventListener('click', () => {
    if (state.openHistoryMenuId) {
      state.openHistoryMenuId = null;
      renderDrawerHistory();
    }
  });

  el.folderPillBtn.addEventListener('click', openFolderSheet);
  el.modelPillBtn.addEventListener('click', openModelSheet);
  el.statsPillBtn.addEventListener('click', openStatsSheet);

  el.shieldBtn.addEventListener('click', () => {
    state.autoApprove = !state.autoApprove;
    syncChrome();
    showToast(state.autoApprove ? 'Auto-approve edits ON' : 'Ask before edits ON');
  });

  el.plusBtn.addEventListener('click', e => {
    e.stopPropagation();
    toggleQuickMenu();
  });

  document.addEventListener('click', e => {
    if (!el.quickMenu.classList.contains('hidden') && !el.quickMenu.contains(e.target) && e.target !== el.plusBtn) {
      closeQuickMenu();
    }
  });

  el.quickMenu.querySelectorAll('.quick-menu-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      closeQuickMenu();
      if (action === 'stats') openStatsSheet();
      else if (action === 'clear') resetConversation();
      else if (action === 'ls') handleSend('Inspect files in this folder');
      else if (action === 'diff') handleSend('Show a sample code edit and diff approval');
    });
  });

  el.folderUpBtn.addEventListener('click', () => {
    if (state.browsingPath === '/' || state.browsingPath === '/sdcard') {
      showToast('Already at root');
      return;
    }
    const parent = state.browsingPath.replace(/\/[^/]+\/?$/, '') || '/';
    loadFolderEntries(parent);
  });

  el.folderRefreshBtn.addEventListener('click', () => loadFolderEntries(state.browsingPath));

  el.selectFolderConfirmBtn.addEventListener('click', () => {
    state.cwd = state.browsingPath;
    syncChrome();
    closeAllSheets();
    showToast(`Folder set to ${formatFolderShort(state.cwd)}`);
  });

  el.displayNameInput.addEventListener('input', () => {
    state.displayName = el.displayNameInput.value;
    localStorage.setItem('clim_display_name', state.displayName);
    updateGreeting();
  });

  // Setup Wizard Retry & Log Export
  el.retrySetupBtn.addEventListener('click', () => {
    el.setupErrorBox.classList.add('hidden');
    el.retrySetupBtn.classList.add('hidden');
    if (el.downloadLogBtn) el.downloadLogBtn.classList.add('hidden');
    renderSetupStatus({
      stage: 'init',
      percent: 5,
      message: 'Quraşdırma yenidən başladılır...',
      error: ''
    });
    triggerNativeRetrySetup();
  });

  if (el.downloadLogBtn) {
    el.downloadLogBtn.addEventListener('click', handleExportSetupLog);
  }
  if (el.setupLogExportBtn) {
    el.setupLogExportBtn.addEventListener('click', handleExportSetupLog);
  }
  if (el.authDownloadLogBtn) {
    el.authDownloadLogBtn.addEventListener('click', handleExportSetupLog);
  }

  // Google OAuth Sign-In
  el.googleSignInBtn.addEventListener('click', async () => {
    showAuthError('');
    el.googleSignInBtn.disabled = true;
    el.googleSignInBtnText.textContent = 'Giriş linki hazırlanır...';

    try {
      const res = await api.startGoogleAuth();
      if (res.authenticated) {
        applyAuthState(res);
        hideAuthOverlay();
        showToast('Google hesabı ilə daxil olundu');
        await loadBridgeMetadata();
        return;
      }

      if (res.authUrl) {
        state.lastAuthUrl = res.authUrl;
        el.oauthPendingBox.classList.remove('hidden');
        openExternalBrowser(res.authUrl);
        startAuthPolling();
      } else {
        showAuthError(res.error || 'Google giriş linki tapılmadı.');
      }
    } catch (err) {
      showAuthError(err.message || 'Google girişi başladıla bilmədi.');
    } finally {
      el.googleSignInBtn.disabled = false;
      el.googleSignInBtnText.textContent = 'Google (Gmail) ilə daxil ol';
    }
  });

  el.oauthReopenBtn.addEventListener('click', () => {
    if (state.lastAuthUrl) {
      openExternalBrowser(state.lastAuthUrl);
    }
  });

  el.oauthCodeSubmitBtn.addEventListener('click', async () => {
    const code = el.oauthCodeInput.value.trim();
    if (!code) {
      showAuthError('Təsdiqləmə kodunu daxil edin.');
      return;
    }
    showAuthError('');
    el.oauthCodeSubmitBtn.disabled = true;
    try {
      const res = await api.submitGoogleCode(code);
      if (res.authenticated) {
        el.oauthCodeInput.value = '';
        applyAuthState(res);
        hideAuthOverlay();
        showToast('Google hesabı təsdiqləndi');
        await loadBridgeMetadata();
      } else {
        showAuthError(res.error || 'Kod təsdiqlənmədi.');
      }
    } catch (err) {
      showAuthError(err.message || 'Kod göndərilmədi.');
    } finally {
      el.oauthCodeSubmitBtn.disabled = false;
    }
  });

  // API Key Sign-In
  el.apiKeySubmitBtn.addEventListener('click', async () => {
    const apiKey = el.apiKeyInput.value.trim();
    if (!apiKey) {
      showAuthError('Gemini API açarını daxil edin.');
      return;
    }
    showAuthError('');
    el.apiKeySubmitBtn.disabled = true;
    try {
      const res = await api.saveApiKey(apiKey);
      el.apiKeyInput.value = '';
      applyAuthState(res);
      hideAuthOverlay();
      showToast('API açarı yadda saxlanıldı');
      await loadBridgeMetadata();
    } catch (err) {
      showAuthError(err.message || 'API açarı saxlanılmadı.');
    } finally {
      el.apiKeySubmitBtn.disabled = false;
    }
  });

  // When returning from Chrome OAuth tab, immediately re-check auth status
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && state.bridgeOnline && !state.authenticated) {
      try {
        const st = await api.getAuthStatus();
        if (st.authenticated) {
          applyAuthState(st);
          hideAuthOverlay();
          showToast('Google hesabı ilə giriş tamamlandı');
          await loadBridgeMetadata();
        }
      } catch {
        // ignore
      }
    }
  });

  el.sheetBackdrop.addEventListener('click', closeAllSheets);
  document.querySelectorAll('[data-close-sheet]').forEach(btn => {
    btn.addEventListener('click', closeAllSheets);
  });
}

async function init() {
  loadHistory();
  updateGreeting();
  bindEvents();
  syncChrome();
  updateSendButton();
  renderDrawerHistory();

  try {
    const statsData = await api.getStats(1500);
    if (statsData && statsData.status === 'online') {
      state.bridgeOnline = true;
      if (typeof statsData.messagesSent === 'number') state.messagesSent = statsData.messagesSent;
      if (statsData.model) state.currentModel = statsData.model;
      hideSetupOverlay();
      await onBridgeReady();
      return;
    }
  } catch {
    // Bridge not online yet -> show Setup Wizard instead of Offline error
  }

  startSetupPolling();
}


window.climHandleShortcut = function (action) {
  if (!state.bridgeOnline || !state.authenticated) return;
  closeDrawer();
  closeAllSheets();
  if (action === 'new_chat') {
    resetConversation();
    if (el.promptInput) el.promptInput.focus();
  } else if (action === 'workspace') {
    openFolderSheet();
  } else if (action === 'settings') {
    el.displayNameInput.value = state.displayName;
    syncChrome();
    openSheet(el.settingsSheet);
  }
};

init();
