let eventSource = null;

// Buffers for batching SSE events during a crawl
let _nodeQueue = [];
let _edgeQueue = [];
let _flushTimer = null;
const FLUSH_INTERVAL_MS = 180;

function startProgressStream(crawlId, { onDone } = {}) {
  stopProgressStream();
  setStreaming(true);
  eventSource = API.openProgressStream(crawlId);

  eventSource.addEventListener('node', e => {
    _nodeQueue.push(JSON.parse(e.data));
    _scheduleFlush();
  });

  eventSource.addEventListener('edge', e => {
    _edgeQueue.push(JSON.parse(e.data));
    _scheduleFlush();
  });

  eventSource.addEventListener('progress', e => {
    updateProgressUI(JSON.parse(e.data));
  });

  eventSource.addEventListener('done', e => {
    const snap = JSON.parse(e.data);
    _immediateFlush();
    updateProgressUI(snap);
    setStatusText(`Done — ${snap.stats.done} profiles · ${snap.stats.edges} edges`);
    stopProgressStream();
    setStreaming(false);     // triggers final layout + style refresh
    updateGraphStats();
    if (onDone) onDone(snap);
  });

  eventSource.addEventListener('error', e => {
    if (e.data) {
      const err = JSON.parse(e.data);
      setStatusText(`Error: ${err.message || 'unknown'}`);
    }
    _immediateFlush();
    setStreaming(false);
  });

  eventSource.onerror = () => {
    if (eventSource && eventSource.readyState === EventSource.CLOSED) {
      stopProgressStream();
      setStreaming(false);
    }
  };
}

function stopProgressStream() {
  if (_flushTimer) { clearInterval(_flushTimer); _flushTimer = null; }
  if (eventSource) { eventSource.close(); eventSource = null; }
  _nodeQueue = [];
  _edgeQueue = [];
}

function _scheduleFlush() {
  if (_flushTimer) return;
  _flushTimer = setInterval(_immediateFlush, FLUSH_INTERVAL_MS);
}

function _immediateFlush() {
  if (!_nodeQueue.length && !_edgeQueue.length) return;
  const nodes = _nodeQueue.splice(0);
  const edges = _edgeQueue.splice(0);
  batchAddElements(nodes, edges);
  updateGraphStats();
}

function updateProgressUI(snap) {
  const pct = snap.percentComplete || 0;
  document.getElementById('progress-bar').style.width = `${pct}%`;
  document.getElementById('progress-bar-wrap').classList.remove('hidden');

  const queueInfo = snap.queueSize > 0 ? ` · ${snap.queueSize} queued` : '';
  setStatusText(
    snap.status === 'running'
      ? `${snap.currentProfile || ''} — ${snap.stats.done}/${snap.stats.total}${queueInfo}`
      : snap.status
  );
}

function setStatusText(text) {
  document.getElementById('status-text').textContent = text;
}

function updateGraphStats() {
  document.getElementById('stat-nodes').textContent = `${getNodeCount()} nodes`;
  document.getElementById('stat-edges').textContent = `${getEdgeCount()} edges`;
}

function showProgressBar() {
  document.getElementById('progress-bar-wrap').classList.remove('hidden');
  document.getElementById('progress-bar').style.width = '0%';
}
