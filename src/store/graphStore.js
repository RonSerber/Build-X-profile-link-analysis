const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../../data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// In-memory graph store keyed by crawlId
const crawls = new Map();

function initCrawl(crawlId) {
  crawls.set(crawlId, {
    nodes: new Map(),
    edges: new Map(), // key: "source→target", value: { id, source, target, type }
    createdAt: new Date().toISOString(),
  });
}

function addNode(crawlId, data) {
  const crawl = crawls.get(crawlId);
  if (!crawl) return;
  if (crawl.nodes.has(data.username)) return;
  crawl.nodes.set(data.username, {
    id: data.username,
    displayName: data.displayName || data.username,
    username: data.username,
    profileUrl: data.profileUrl || `https://x.com/${data.username}`,
    avatarUrl: data.avatarUrl || null,
    joinDateISO: data.joinDateISO || null,
    joinDateRaw: data.joinDateRaw || null,
    followersCount: data.followersCount || 0,
    followingCount: data.followingCount || 0,
  });
}

// type: 'following' (source follows target, outgoing edge)
//       'follower'  (target is followed by source, incoming edge from seed's perspective)
function addEdge(crawlId, source, target, type = 'following') {
  const crawl = crawls.get(crawlId);
  if (!crawl) return;
  if (source === target) return;
  const key = `${source}→${target}`;
  if (!crawl.edges.has(key)) {
    crawl.edges.set(key, { id: key, source, target, type });
  }
}

function getGraph(crawlId) {
  const crawl = crawls.get(crawlId);
  if (!crawl) return null;

  const nodes = Array.from(crawl.nodes.values()).map(n => ({ data: { ...n } }));
  const edges = Array.from(crawl.edges.values()).map(e => ({ data: { ...e } }));

  return { nodes, edges };
}

// ── Disk persistence ────────────────────────────────────────────────────────

function saveGraph(crawlId, seedUsername) {
  const graph = getGraph(crawlId);
  if (!graph) return;

  const payload = {
    username: seedUsername,
    savedAt: new Date().toISOString(),
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    graph,
  };

  const filePath = path.join(DATA_DIR, `${seedUsername.toLowerCase()}.json`);
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2));
  console.log(`[store] Saved graph for @${seedUsername} → ${filePath}`);
  return payload;
}

function loadSavedGraph(username) {
  const filePath = path.join(DATA_DIR, `${username.toLowerCase()}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function listSavedProfiles() {
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs.readdirSync(DATA_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
        return {
          username: raw.username,
          savedAt: raw.savedAt,
          nodeCount: raw.nodeCount,
          edgeCount: raw.edgeCount,
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function nodeExists(crawlId, username) {
  const crawl = crawls.get(crawlId);
  return crawl ? crawl.nodes.has(username) : false;
}

function deleteCrawl(crawlId) {
  crawls.delete(crawlId);
}

module.exports = {
  initCrawl, addNode, addEdge, getGraph,
  saveGraph, loadSavedGraph, listSavedProfiles,
  nodeExists, deleteCrawl,
};
