let activeCrawlId = null;

document.addEventListener('DOMContentLoaded', () => {
  const cy = initGraph(document.getElementById('cy'));
  initSidebar(cy);

  // Layout switcher
  document.querySelectorAll('.layout-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.layout-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      runLayout(btn.dataset.layout);
    });
  });

  // Filter inputs — live
  document.getElementById('filter-in').addEventListener('input', applyFilterInputs);
  document.getElementById('filter-out').addEventListener('input', applyFilterInputs);
  document.getElementById('filter-hide-isolated').addEventListener('change', applyFilterInputs);
  document.getElementById('filter-hide-owner').addEventListener('change', applyFilterInputs);

  // Start crawl button
  document.getElementById('btn-start').addEventListener('click', handleStart);
  document.getElementById('profile-url').addEventListener('keydown', e => {
    if (e.key === 'Enter') handleStart();
  });

  // Stop crawl
  document.getElementById('btn-stop').addEventListener('click', async () => {
    if (!activeCrawlId) return;
    stopProgressStream();
    await API.stopCrawl(activeCrawlId).catch(() => {});
    activeCrawlId = null;
    setCrawling(false);
    setStatusText('Crawl stopped');
  });

  // Reset session
  document.getElementById('btn-reset-session').addEventListener('click', async () => {
    if (!confirm('Clear the saved X session? The next crawl will require manual login.')) return;
    try {
      const res = await fetch('/api/session', { method: 'DELETE' });
      const data = await res.json();
      alert(data.message + '\n\nRestart the server to re-login.');
    } catch (err) {
      alert('Failed: ' + err.message);
    }
  });

  // Modal buttons
  document.getElementById('modal-load').addEventListener('click', () => {
    const username = document.getElementById('reload-modal').dataset.username;
    closeModal();
    loadSavedAndRender(username);
  });
  document.getElementById('modal-fresh').addEventListener('click', () => {
    const url = document.getElementById('reload-modal').dataset.url;
    closeModal();
    startFreshCrawl(url);
  });
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
});

// ── Start handler ─────────────────────────────────────────────────────────

async function handleStart() {
  const url = document.getElementById('profile-url').value.trim();
  if (!url) { alert('Please enter an X profile URL'); return; }

  const username = extractUsernameFromUrl(url);
  if (!username) { alert('Could not parse a username from that URL'); return; }

  // Check if saved data exists for this profile
  const saved = await API.getSavedGraph(username);
  if (saved) {
    showReloadModal(username, url, saved);
  } else {
    startFreshCrawl(url);
  }
}

function extractUsernameFromUrl(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[0] || null;
  } catch {
    const m = url.match(/x\.com\/([^/?#]+)/);
    return m ? m[1] : null;
  }
}

// ── Fresh crawl ───────────────────────────────────────────────────────────

async function startFreshCrawl(url) {
  document.getElementById('empty-state').classList.add('hidden');
  clearGraph();
  updateGraphStats();
  setCrawling(true);
  showProgressBar();
  setStatusText('Starting crawl...');

  try {
    const result = await API.startCrawl(url);
    activeCrawlId = result.crawlId;
    setStatusText(`Crawling @${result.username}...`);
    markSeed(result.username);

    startProgressStream(activeCrawlId, {
      onDone: () => {
        setCrawling(false);
        runLayout(document.querySelector('.layout-btn.active').dataset.layout);
        updateGraphStats();
      },
    });
  } catch (err) {
    setCrawling(false);
    setStatusText(`Error: ${err.message}`);
    console.error(err);
  }
}

// ── Load saved ────────────────────────────────────────────────────────────

async function loadSavedAndRender(username) {
  document.getElementById('empty-state').classList.add('hidden');
  clearGraph();
  setStatusText('Loading saved data...');

  const saved = await API.getSavedGraph(username);
  if (!saved) { setStatusText('Saved data not found'); return; }

  loadGraph(saved.graph);
  markSeed(username);

  const date = new Date(saved.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  setStatusText(`Loaded @${username} — ${saved.nodeCount} nodes · ${saved.edgeCount} edges · saved ${date}`);
  updateGraphStats();
}

// ── Reload modal ──────────────────────────────────────────────────────────

function showReloadModal(username, url, saved) {
  const modal = document.getElementById('reload-modal');
  modal.dataset.username = username;
  modal.dataset.url = url;

  const date = new Date(saved.savedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  document.getElementById('modal-username').textContent = `@${username}`;
  document.getElementById('modal-meta').textContent =
    `${saved.nodeCount} nodes · ${saved.edgeCount} edges · saved ${date}`;

  modal.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('reload-modal').classList.add('hidden');
}

// ── Filters ───────────────────────────────────────────────────────────────

function applyFilterInputs() {
  const minIn        = parseInt(document.getElementById('filter-in').value) || 0;
  const minOut       = parseInt(document.getElementById('filter-out').value) || 0;
  const hideIsolated = document.getElementById('filter-hide-isolated').checked;
  const hideOwner    = document.getElementById('filter-hide-owner').checked;
  applyFilters(minIn, minOut, hideIsolated, hideOwner);
  updateGraphStats();
}

// ── Utility ───────────────────────────────────────────────────────────────

function clearGraph() {
  loadGraph({ nodes: [], edges: [] });
}

function setCrawling(active) {
  document.getElementById('btn-start').disabled = active;
  document.getElementById('btn-stop').disabled = !active;
}
