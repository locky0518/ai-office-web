/* AI 비서실 — 화면 로직 (프레임워크 없음, GitHub Pages 정적 배포)
 * 세션 토큰은 sessionStorage 에만 둔다. 비밀값은 이 파일에 없다.
 */
(() => {
  'use strict';

  const CFG = Object.assign(
    {
      GOOGLE_CLIENT_ID: '',
      RELAY_BASE_URL: '',
      POLL_DIRECTIVE_MS: 25000,
      POLL_FEED_MS: 28000,
      DEFAULT_TURNS: 4,
      TURN_OPTIONS: [4, 6, 8],
    },
    window.MUSE_CONFIG || {}
  );

  const SESSION_KEY = 'muse.session.v1';
  const TURNS_KEY = 'muse.turns.v1';
  const TAB_KEY = 'muse.tab.v1';
  const MAX_FEED = 120;

  const SPEAKERS = {
    pickle: { name: '피클2', emoji: '🥒', cls: 'pickle' },
    'agent-room': { name: '뮤즈2', emoji: '🎼', cls: 'muse' },
    web: { name: '나', emoji: '🙂', cls: 'me' },
  };

  const byId = (id) => document.getElementById(id);

  const state = {
    session: null,
    tab: 'directive',
    mode: 'single',
    turns: CFG.DEFAULT_TURNS,
    feed: [],
    replies: [],
    pendingOutgoing: [],
    clearedAt: '',
    clearedStack: [],
    pollTimer: null,
    loading: false,
    gsiReady: false,
    toastTimer: null,
  };

  // ------------------------------------------------------------------ 공통

  class ApiError extends Error {
    constructor(message, { status = 0, kind = 'http' } = {}) {
      super(message);
      this.status = status;
      this.kind = kind;
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const baseUrl = () => String(CFG.RELAY_BASE_URL || '').replace(/\/+$/, '');

  const isConfigured = () =>
    Boolean(baseUrl()) &&
    !baseUrl().includes('YOUR_RENDER_URL') &&
    Boolean(CFG.GOOGLE_CLIENT_ID) &&
    !String(CFG.GOOGLE_CLIENT_ID).includes('YOUR_GOOGLE_CLIENT_ID');

  function showToast(message) {
    const toast = byId('toast');
    toast.textContent = message;
    toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 3600);
  }

  function timeLabel(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (value) => String(value).padStart(2, '0');
    const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay ? hm : `${date.getMonth() + 1}/${date.getDate()} ${hm}`;
  }

  function stripTurnHeader(message) {
    const text = String(message || '');
    const match = text.match(/^\[자동 회의 \d+\/\d+\]\s*(?:주제:\s*)?([\s\S]*)$/);
    const rest = match ? match[1] : text;
    return rest.split('\n\n')[0].trim();
  }

  async function api(path, { method = 'GET', body, auth = true, retry = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && state.session && state.session.token) {
      headers.Authorization = `Bearer ${state.session.token}`;
    }

    for (let attempt = 0; ; attempt += 1) {
      let response;
      try {
        response = await fetch(baseUrl() + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          cache: 'no-store',
        });
      } catch (error) {
        if (attempt === 0 && retry) {
          showToast('서버를 깨우는 중이에요… (최대 1분)');
          await sleep(6000);
          continue;
        }
        throw new ApiError('서버에 연결하지 못했어요.', { kind: 'network' });
      }

      if (response.status === 401 && auth) {
        logout('세션이 끝났어요. 다시 로그인해 주세요.');
        throw new ApiError('로그인이 필요합니다.', { status: 401 });
      }
      if (!response.ok) {
        let detail = '';
        try {
          const data = await response.json();
          detail = typeof data.detail === 'string' ? data.detail : '';
        } catch (error) {
          /* 본문 없음 */
        }
        if (response.status === 429) {
          const wait = response.headers.get('Retry-After') || '?';
          throw new ApiError(`${wait}초 뒤에 다시 시도해 주세요.`, { status: 429 });
        }
        throw new ApiError(detail || `요청이 실패했어요 (${response.status})`, {
          status: response.status,
        });
      }
      if (response.status === 204) return null;
      return response.json();
    }
  }

  // ------------------------------------------------------------------ 로그인

  function showLoginNote(message) {
    byId('login-note').textContent = message;
  }

  function showLogin() {
    byId('app-view').hidden = true;
    byId('login-view').hidden = false;
  }

  async function loginWithIdToken(idToken) {
    const result = await api('/api/auth/google', {
      method: 'POST',
      body: { id_token: idToken },
      auth: false,
    });
    const session = {
      token: result.token,
      email: result.email,
      expiresAt: result.expires_at,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    state.session = session;
    enterApp();
  }

  async function onCredential(response) {
    if (!response || !response.credential) return;
    showLoginNote('로그인 확인 중…');
    try {
      await loginWithIdToken(response.credential);
    } catch (error) {
      showLoginNote(error.message || '로그인하지 못했어요.');
      showToast(error.message || '로그인하지 못했어요.');
    }
  }

  function initGsi() {
    if (!isConfigured()) {
      showLoginNote('config.js 의 GOOGLE_CLIENT_ID 와 RELAY_BASE_URL 을 먼저 채워 주세요.');
      return;
    }
    const google = window.google;
    if (!google || !google.accounts || !google.accounts.id) return;
    if (state.gsiReady) return;
    state.gsiReady = true;
    try {
      google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID,
        callback: onCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup',
      });
      google.accounts.id.renderButton(byId('gsi-button'), {
        type: 'standard',
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        logo_alignment: 'left',
        locale: 'ko',
        width: 300,
      });
    } catch (error) {
      state.gsiReady = false;
      showLoginNote('Google 로그인을 준비하지 못했어요. config.js 의 GOOGLE_CLIENT_ID 을 확인해 주세요.');
    }
  }

  function initGsiWhenReady(attempt = 0) {
    if (!isConfigured()) {
      showLoginNote('config.js 의 GOOGLE_CLIENT_ID 와 RELAY_BASE_URL 을 먼저 채워 주세요.');
      return;
    }
    if (window.google && window.google.accounts && window.google.accounts.id) {
      initGsi();
      return;
    }
    if (attempt > 20) {
      showLoginNote('Google 로그인 스크립트를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      byId('login-retry').hidden = false;
      return;
    }
    setTimeout(() => initGsiWhenReady(attempt + 1), 500);
  }

  function logout(message) {
    sessionStorage.removeItem(SESSION_KEY);
    state.session = null;
    state.feed = [];
    state.replies = [];
    state.pendingOutgoing = [];
    state.clearedAt = '';
    state.clearedStack = [];
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
    showLogin();
    showLoginNote(message || 'Google 계정으로 로그인하세요.');
    byId('me').textContent = '';
  }

  function enterApp() {
    byId('login-view').hidden = true;
    byId('app-view').hidden = false;
    byId('me').textContent = state.session && state.session.email ? state.session.email : '';
    renderInbox();
    setTab(state.tab, { silent: true });
    refreshActive().catch(() => {});
    schedulePoll();
  }

  // ------------------------------------------------------------------ 폴링

  function schedulePoll() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    if (!state.session) return;
    const delay = state.tab === 'room' ? CFG.POLL_FEED_MS : CFG.POLL_DIRECTIVE_MS;
    state.pollTimer = setTimeout(async () => {
      state.pollTimer = null;
      try {
        await refreshActive();
      } catch (error) {
        /* 네트워크 오류는 다음 주기에 다시 시도한다 */
      } finally {
        if (state.session) schedulePoll();
      }
    }, delay);
  }

  async function refreshActive() {
    if (!state.session) return;
    if (state.tab === 'room') {
      await syncFeed();
    } else {
      await pollReplies();
    }
  }

  async function pollReplies() {
    let items;
    try {
      items = await api('/api/muse-chat/replies?include_acked=false&limit=20');
    } catch (error) {
      if (error.kind === 'network') return;
      throw error;
    }
    if (!Array.isArray(items)) return;

    const known = new Set(state.replies.map((item) => item.id));
    const fresh = items.filter((item) => !known.has(item.id));
    if (!fresh.length) {
      updateInboxState();
      return;
    }

    state.replies = [...fresh, ...state.replies].slice(0, 60);
    state.pendingOutgoing = state.pendingOutgoing.filter(
      (pending) => !fresh.some((item) => item.id === pending.id)
    );
    renderInbox();

    // 화면에 띄운 완료 항목은 즉시 ack 한다.
    fresh.forEach((item) => {
      api('/api/muse-chat/ack', { method: 'POST', body: { id: item.id } }).catch(() => {});
    });
  }

  async function syncFeed() {
    let items;
    try {
      items = await api('/api/agent-chat/feed?limit=100');
    } catch (error) {
      if (error.kind === 'network') return;
      throw error;
    }
    if (!Array.isArray(items)) return;
    state.feed = items.slice(-MAX_FEED);
    renderChat();
  }

  // ------------------------------------------------------------------ 렌더: 채팅방

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function meetingBadge(turn, max) {
    return `회의 ${turn}/${max}`;
  }

  function messageNode({ speaker, text, badge, time, mine }) {
    const row = element('div', `msg${mine ? ' mine' : ''} ${speaker.cls}`);

    if (!mine) {
      row.appendChild(element('div', 'avatar', speaker.emoji));
    }

    const body = element('div', 'msg-body');
    const meta = element('div', 'msg-meta');
    meta.appendChild(element('span', `name ${speaker.cls}`, speaker.name));
    if (badge) meta.appendChild(element('span', 'badge', badge));
    const label = timeLabel(time);
    if (label) meta.appendChild(element('span', 'time', label));
    body.appendChild(meta);

    body.appendChild(element('div', `bubble ${speaker.cls}`, text));
    row.appendChild(body);
    return row;
  }

  function relayBadgeNode(turn, max, speaker) {
    return element(
      'div',
      'relay-badge',
      `🤝 회의의 ${turn}/${max} · ${speaker.name}에게 전달 중`
    );
  }

  function captionNode(text) {
    return element('div', 'relay-caption', text);
  }

  function buildItemNodes(item) {
    const nodes = [];
    const speaker = SPEAKERS[item.source] || { name: String(item.source), emoji: '🤖', cls: 'muse' };
    const isMeeting = Boolean(item.meeting_id);
    const turn = Number(item.turn_index || 1);
    const max = Number(item.max_turns || 1);

    if (isMeeting && turn === 1) {
      // 1턴 머리말([자동 회의 n/m] 주제:)은 떼고 주제 원문만 내 말풍선으로 보여준다.
      nodes.push(
        messageNode({
          speaker: SPEAKERS.web,
          text: stripTurnHeader(item.message) || item.topic || '',
          badge: meetingBadge(turn, max),
          time: item.created_at,
          mine: true,
        })
      );
    } else if (isMeeting) {
      // 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지로.
      nodes.push(relayBadgeNode(turn, max, speaker));
    } else {
      nodes.push(
        messageNode({
          speaker: SPEAKERS.web,
          text: item.message,
          time: item.created_at,
          mine: true,
        })
      );
      const status = item.status === 'pending' ? '답변 대기 중' : '답변 도착';
      nodes.push(captionNode(`→ ${speaker.name}에게 전달 · ${status}`));
    }

    if (item.reply) {
      nodes.push(
        messageNode({
          speaker,
          text: item.reply,
          badge: isMeeting ? meetingBadge(turn, max) : '',
          time: item.replied_at || item.created_at,
          mine: false,
        })
      );
    }
    return nodes;
  }

  function nearBottom(container) {
    return container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  }

  function renderChat() {
    const chat = byId('chat');
    const stick = nearBottom(chat);
    const items = state.feed.filter((item) => {
      if (!state.clearedAt) return true;
      // 정리 시각 이후에 생긴 항목, 아직 답을 기다리는 항목, 정리 뒤에 답이 온 항목은 보여 준다.
      if (String(item.created_at) > state.clearedAt) return true;
      if (item.status === 'pending') return true;
      return Boolean(item.replied_at) && String(item.replied_at) > state.clearedAt;
    });
    chat.textContent = '';

    if (!items.length) {
      chat.appendChild(
        element('p', 'empty', '아직 대화가 없어요. 아래에 주제를 적어 보세요.')
      );
    } else {
      items.forEach((item) => {
        buildItemNodes(item).forEach((node) => chat.appendChild(node));
      });
    }

    const waiting = items.some((item) => item.status === 'pending');
    byId('room-state').textContent = waiting ? '다음 답변을 기다려요…' : '';
    byId('room-undo').hidden = state.clearedStack.length === 0;

    if (stick) chat.scrollTop = chat.scrollHeight;
  }

  function clearRoom() {
    const last = state.feed.length ? String(state.feed[state.feed.length - 1].created_at) : '';
    state.clearedStack.push(state.clearedAt);
    state.clearedAt = last || new Date().toISOString();
    renderChat();
    showToast('화면만 정리했어요. 서버 기록은 그대로예요.');
  }

  function undoClear() {
    if (!state.clearedStack.length) return;
    state.clearedAt = state.clearedStack.pop() || '';
    renderChat();
  }

  // ------------------------------------------------------------------ 렌더: 지시함

  function inboxItem(row) {
    const speaker = SPEAKERS[row.source] || { name: String(row.source), emoji: '🤖', cls: 'muse' };
    const article = element('article', 'inbox-item');

    const header = element('header', 'inbox-head');
    const who = element('span', `who ${speaker.cls}`);
    who.appendChild(element('span', 'who-emoji', speaker.emoji));
    who.appendChild(element('span', 'who-name', speaker.name));
    header.appendChild(who);

    const stamp = timeLabel(row.replied_at || row.created_at);
    if (stamp) header.appendChild(element('span', 'time', stamp));
    article.appendChild(header);

    article.appendChild(element('p', 'inbox-q', row.message));

    if (row.pending) {
      article.appendChild(element('p', 'inbox-wait', '답변을 기다리는 중…'));
    } else {
      article.appendChild(element('p', 'inbox-a', row.reply || '(빈 답변)'));
    }
    return article;
  }

  function updateInboxState() {
    const count = state.replies.length;
    byId('inbox-state').textContent = count ? `최근 ${count}건` : '';
  }

  function renderInbox() {
    const inbox = byId('inbox');
    inbox.textContent = '';
    const rows = [...state.pendingOutgoing.map((item) => ({ ...item, pending: true })), ...state.replies];
    if (!rows.length) {
      inbox.appendChild(element('p', 'empty', '아직 받은 답변이 없어요.'));
    } else {
      rows.forEach((row) => inbox.appendChild(inboxItem(row)));
    }
    updateInboxState();
  }

  // ------------------------------------------------------------------ 보내기

  function setBusy(busy) {
    byId('directive-send').disabled = busy;
    byId('room-send').disabled = busy;
  }

  async function sendDirective() {
    const input = byId('directive-input');
    const text = input.value.trim();
    if (!text || state.loading) return;
    const target = byId('directive-target').value;

    state.loading = true;
    setBusy(true);
    try {
      const result = await api('/api/muse-chat/send', {
        method: 'POST',
        body: { message: text, source: target, meeting_turns: 1 },
      });
      input.value = '';
      if (result && result.item) {
        state.pendingOutgoing.unshift({
          id: result.item.id,
          message: result.item.message,
          source: result.item.source,
          created_at: result.item.created_at,
        });
        renderInbox();
      }
      schedulePoll();
      setTimeout(() => pollReplies().catch(() => {}), 5000);
      setTimeout(() => pollReplies().catch(() => {}), 14000);
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    } finally {
      state.loading = false;
      setBusy(false);
    }
  }

  async function sendRoom() {
    const input = byId('room-input');
    const text = input.value.trim();
    if (!text || state.loading) return;

    const meeting = state.mode === 'meeting';
    const turns = meeting ? state.turns : 1;

    state.loading = true;
    setBusy(true);
    try {
      const result = await api('/api/muse-chat/send', {
        method: 'POST',
        body: { message: text, source: 'pickle', meeting_turns: turns },
      });
      input.value = '';
      autoGrow(input);
      if (result && result.item) {
        state.feed = state.feed
          .filter((item) => item.id !== result.item.id)
          .concat(result.item)
          .slice(-MAX_FEED);
        renderChat();
        byId('chat').scrollTop = byId('chat').scrollHeight;
      }
      schedulePoll();
      setTimeout(() => syncFeed().catch(() => {}), 8000);
    } catch (error) {
      if (error.status !== 401) showToast(error.message);
    } finally {
      state.loading = false;
      setBusy(false);
    }
  }

  // ------------------------------------------------------------------ UI 상태

  function renderTurns() {
    document.querySelectorAll('.pill').forEach((pill) => {
      const active = Number(pill.dataset.turns) === state.turns;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', String(active));
    });
  }

  function applyModeCopy() {
    const input = byId('room-input');
    const hint = byId('room-hint');
    if (state.mode === 'meeting') {
      input.placeholder = `회의 주제를 적어 주세요. (${state.turns}턴)`;
      hint.textContent = `${state.turns}턴 자동 회의 · 뮤즈2 개회 → 피클2 → 다시 뮤즈2 순서로 자동으로 이어져요.`;
    } else {
      input.placeholder = '한 번만 물어볼 내용을 적어 주세요.';
      hint.textContent = '한 번만 물어보고 피클2의 답을 받아요.';
    }
  }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll('.mode').forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    byId('turn-pills').hidden = mode !== 'meeting';
    applyModeCopy();
  }

  function setTurns(turns) {
    state.turns = turns;
    sessionStorage.setItem(TURNS_KEY, String(turns));
    renderTurns();
    applyModeCopy();
  }

  function setTab(tab, { silent = false } = {}) {
    state.tab = tab === 'room' ? 'room' : 'directive';
    sessionStorage.setItem(TAB_KEY, state.tab);
    document.querySelectorAll('.tab').forEach((button) => {
      const active = button.dataset.tab === state.tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    byId('panel-directive').hidden = state.tab !== 'directive';
    byId('panel-room').hidden = state.tab !== 'room';
    if (!silent) {
      refreshActive().catch(() => {});
      schedulePoll();
    }
  }

  function autoGrow(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 120)}px`;
  }

  // ------------------------------------------------------------------ 이벤트

  function bindEvents() {
    byId('logout').addEventListener('click', () => logout('로그아웃했어요.'));
    byId('login-retry').addEventListener('click', () => initGsiWhenReady(0));

    document.querySelectorAll('.tab').forEach((button) => {
      button.addEventListener('click', () => setTab(button.dataset.tab));
    });

    byId('directive-send').addEventListener('click', sendDirective);
    byId('directive-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        sendDirective();
      }
    });

    document.querySelectorAll('.mode').forEach((button) => {
      button.addEventListener('click', () => setMode(button.dataset.mode));
    });
    document.querySelectorAll('.pill').forEach((pill) => {
      pill.addEventListener('click', () => setTurns(Number(pill.dataset.turns)));
    });

    byId('room-form').addEventListener('submit', (event) => {
      event.preventDefault();
      sendRoom();
    });
    const roomInput = byId('room-input');
    roomInput.addEventListener('input', () => autoGrow(roomInput));
    roomInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendRoom();
      }
    });

    byId('room-clear').addEventListener('click', clearRoom);
    byId('room-undo').addEventListener('click', undoClear);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.session) {
        refreshActive().catch(() => {});
        schedulePoll();
      }
    });
  }

  // ------------------------------------------------------------------ 시작

  function boot() {
    bindEvents();

    const storedTurns = Number(sessionStorage.getItem(TURNS_KEY));
    state.turns = CFG.TURN_OPTIONS.includes(storedTurns) ? storedTurns : CFG.DEFAULT_TURNS;
    state.tab = sessionStorage.getItem(TAB_KEY) === 'room' ? 'room' : 'directive';

    setMode('single');
    setTurns(state.turns);
    setTab(state.tab, { silent: true });

    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    } catch (error) {
      saved = null;
    }

    if (saved && saved.token && Number(saved.expiresAt) * 1000 > Date.now()) {
      state.session = saved;
      enterApp();
    } else {
      sessionStorage.removeItem(SESSION_KEY);
      state.session = null;
      showLogin();
      if (!isConfigured()) {
        showLoginNote('config.js 의 GOOGLE_CLIENT_ID 와 RELAY_BASE_URL 을 먼저 채워 주세요.');
      }
    }

    initGsiWhenReady();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
