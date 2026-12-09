// Classic bootstrap runs before ES module loading. Native probes this object
// even when a dependency fails before reader.js can install its error handlers.
(() => {
  const documentSessionId = new URLSearchParams(globalThis.location.search).get('session');
  let failure = '';
  const fail = message => {
    failure = String(message || '阅读页面启动失败').slice(0, 600);
    const status = document.getElementById('status');
    if (status) { status.hidden = false; status.textContent = '阅读页面未能启动，请重试。'; }
  };
  globalThis.addEventListener('error', event => {
    if (typeof globalThis.Reader?.command === 'function') return;
    const resource = event.target?.src || event.target?.href;
    fail(resource ? '阅读资源加载失败：' + resource : event.message);
  }, true);
  globalThis.addEventListener('unhandledrejection', event => {
    if (typeof globalThis.Reader?.command !== 'function') fail(event.reason?.message || event.reason);
  });
  Object.defineProperty(globalThis, 'ReaderBoot', { value: Object.freeze({
    probe(requestId) {
      if (requestId !== documentSessionId) return { phase: 'stale-document' };
      if (failure) return { phase: 'error', message: failure };
      if (typeof globalThis.Reader?.command !== 'function') return { phase: 'loading' };
      const result = globalThis.Reader.command({ type: 'handshake', requestId });
      return { phase: result === 'ready' ? 'ready' : 'bridge-pending' };
    },
  }), writable: false, configurable: false });
})();
