const express = require('express');
const router = express.Router();
const CrawlManager = require('../crawler/crawlManager');
const graphStore = require('../store/graphStore');
const { extractUsername } = require('../utils/parseProfile');

// Active crawls map: crawlId → CrawlManager
const activeCrawls = new Map();

// POST /api/crawl — start a new crawl
router.post('/', (req, res) => {
  const { profileUrl } = req.body;
  if (!profileUrl) {
    return res.status(400).json({ error: 'profileUrl is required' });
  }

  const username = extractUsername(profileUrl);
  if (!username) {
    return res.status(400).json({ error: 'Could not extract username from URL' });
  }

  const crawlId = `crawl_${Date.now()}`;
  graphStore.initCrawl(crawlId);

  const manager = new CrawlManager(crawlId, profileUrl);
  activeCrawls.set(crawlId, manager);

  manager.start()
    .then(() => {
      if (manager.status === 'done') {
        graphStore.saveGraph(crawlId, username);
      }
    })
    .catch(err => {
      console.error(`[crawl ${crawlId}] Fatal error:`, err.message);
      manager.status = 'error';
      manager.emit('error', { message: err.message });
    });

  res.json({ crawlId, username, status: 'started' });
});

// GET /api/crawl/:id/status — one-shot status snapshot
router.get('/:id/status', (req, res) => {
  const manager = activeCrawls.get(req.params.id);
  if (!manager) return res.status(404).json({ error: 'Crawl not found' });
  res.json(manager._snapshot());
});

// GET /api/crawl/:id/progress — SSE stream
router.get('/:id/progress', (req, res) => {
  const manager = activeCrawls.get(req.params.id);
  if (!manager) return res.status(404).json({ error: 'Crawl not found' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  function send(event, data) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  // Send current snapshot immediately so UI can show state on reconnect
  send('progress', manager._snapshot());

  const onProgress = snap => send('progress', snap);
  const onNode = node => send('node', node);
  const onEdge = edge => send('edge', edge);
  const onDone = snap => { send('done', snap); res.end(); cleanup(); };
  const onError = err => { send('error', err); };

  manager.on('progress', onProgress);
  manager.on('node', onNode);
  manager.on('edge', onEdge);
  manager.on('done', onDone);
  manager.on('error', onError);

  function cleanup() {
    manager.off('progress', onProgress);
    manager.off('node', onNode);
    manager.off('edge', onEdge);
    manager.off('done', onDone);
    manager.off('error', onError);
  }

  req.on('close', cleanup);
});

// DELETE /api/crawl/:id — abort a running crawl
router.delete('/:id', (req, res) => {
  const manager = activeCrawls.get(req.params.id);
  if (!manager) return res.status(404).json({ error: 'Crawl not found' });
  manager.abort();
  res.json({ crawlId: req.params.id, status: 'aborted' });
});

module.exports = router;
