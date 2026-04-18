const express = require('express');
const router = express.Router();
const graphStore = require('../store/graphStore');

// Static routes MUST come before /:id to avoid being swallowed by the param matcher

// GET /api/graph/saved/list — list all saved profiles
router.get('/saved/list', (req, res) => {
  res.json(graphStore.listSavedProfiles());
});

// GET /api/graph/saved/:username — load a saved graph by seed username
router.get('/saved/:username', (req, res) => {
  const data = graphStore.loadSavedGraph(req.params.username);
  if (!data) return res.status(404).json({ error: 'No saved data for that profile' });
  res.json(data);
});

// GET /api/graph/:crawlId — full Cytoscape-ready snapshot of an active crawl
router.get('/:id', (req, res) => {
  const graph = graphStore.getGraph(req.params.id);
  if (!graph) return res.status(404).json({ error: 'Graph not found' });
  res.json(graph);
});

module.exports = router;
