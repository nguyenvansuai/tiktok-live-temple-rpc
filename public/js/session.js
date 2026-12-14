/**
 * Phiên riêng cho từng người dùng (per-user session).
 * - Mã phiên nằm trên link: ?s=<mã>. Thiếu thì lấy mã đã nhớ trong trình duyệt, hoặc tự sinh mới.
 * - Mọi lệnh /rpc, /api/state và WebSocket /ws đều gắn mã phiên này,
 *   nên kênh TikTok, Bảng Công Đức và màn hình OBS của người A không lẫn với người B.
 */
(function () {
  const STORAGE_KEY = 'templeSessionId';
  const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

  function generateId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID().replace(/-/g, '').slice(0, 20);
      }
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(10);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    return (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).slice(0, 20);
  }

  const params = new URLSearchParams(window.location.search);
  let id = params.get('s');

  if (!SESSION_ID_RE.test(id || '')) {
    try {
      id = window.localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      id = null;
    }
    if (!SESSION_ID_RE.test(id || '')) id = generateId();
    params.set('s', id);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}?${query}${window.location.hash}`);
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch (_) {}

  function withSession(url) {
    const u = new URL(url, window.location.origin);
    u.searchParams.set('s', id);
    return u.origin === window.location.origin ? `${u.pathname}${u.search}${u.hash}` : u.toString();
  }

  function wsUrl() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws?s=${encodeURIComponent(id)}`;
  }

  window.TempleSession = Object.freeze({ id, withSession, wsUrl });
})();
