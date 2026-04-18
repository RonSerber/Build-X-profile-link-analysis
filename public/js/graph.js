// Threshold above which we drop avatars and simplify edges for performance
const PERF_THRESHOLD = 400;

const LAYOUTS = {
  fcose: {
    name: 'fcose',
    animate: true,
    animationDuration: 800,
    randomize: false,
    quality: 'default',
    idealEdgeLength: 80,
    nodeRepulsion: 8000,
    edgeElasticity: 0.45,
    nestingFactor: 0.1,
    gravity: 0.25,
    gravityRange: 3.8,
    numIter: 2500,
    tile: true,
    tilingPaddingVertical: 10,
    tilingPaddingHorizontal: 10,
    fit: true,
    padding: 30,
  },
  cose: {
    name: 'cose',
    animate: true,
    animationDuration: 600,
    randomize: false,
    nodeRepulsion: () => 450000,
    idealEdgeLength: () => 100,
    gravity: 1,
  },
  breadthfirst: {
    name: 'breadthfirst',
    directed: true,
    animate: true,
    animationDuration: 500,
    spacingFactor: 1.4,
    padding: 30,
  },
  circle: {
    name: 'circle',
    animate: true,
    animationDuration: 500,
    padding: 30,
  },
  concentric: {
    name: 'concentric',
    animate: true,
    animationDuration: 500,
    concentric: node => node.data('followersCount') || 0,
    levelWidth: () => 5000,
    padding: 30,
  },
  grid: {
    name: 'grid',
    animate: true,
    animationDuration: 500,
    padding: 30,
  },
};

// Edge colours
const EDGE_COLORS = {
  following: '#1d9bf0',
  follower:  '#f97316',
  mutual:    '#a855f7',
};

let cy = null;
let currentLayout = 'fcose';
let filterMinIn = 0;
let filterMinOut = 0;
let filterHideIsolated = true;
let filterHideOwner = false;
let isStreaming = false;
let _seedUsername = null;

// Edges whose endpoints weren't in the graph yet — retried on every batch flush
const pendingEdges = [];

// Node/edge buffers used during streaming
const _nodeBuf = [];
const _edgeBuf = [];

let _fcoseAvailable = false;

function initGraph(container) {
  // Register fcose if available
  try {
    if (typeof cytoscapeFcose !== 'undefined') {
      cytoscape.use(cytoscapeFcose);
      _fcoseAvailable = true;
    }
  } catch (e) {
    // already registered or unavailable — safe to ignore
    _fcoseAvailable = true;
  }
  if (!_fcoseAvailable) currentLayout = 'cose';

  cy = cytoscape({
    container,
    style: _buildStyle(0),
    layout: { name: 'preset' },
    minZoom: 0.05,
    maxZoom: 4,
    wheelSensitivity: 0.25,
    boxSelectionEnabled: false,
    // Performance options
    textureOnViewport: true,
    hideEdgesOnViewport: true,
    motionBlur: false,
    pixelRatio: 'auto',
  });

  return cy;
}

// ── Style builder — switches between avatar-rich and performance mode ─────────

function _buildStyle(nodeCount) {
  const perfMode = nodeCount >= PERF_THRESHOLD;

  return [
    {
      selector: 'node',
      style: {
        'width': 38,
        'height': 38,
        'shape': 'ellipse',
        'background-color': '#1c2128',
        ...(perfMode ? {} : {
          'background-image': 'data(avatarUrl)',
          'background-fit': 'cover',
          'background-clip': 'node',
        }),
        'border-width': perfMode ? 1 : 2,
        'border-color': '#1d9bf0',
        'label': perfMode ? '' : 'data(displayName)',
        'font-size': '10px',
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 5,
        'color': '#e6edf3',
        'text-outline-color': '#0e1117',
        'text-outline-width': 2,
        'min-zoomed-font-size': 8,
      },
    },
    {
      selector: 'node:selected',
      style: { 'border-color': '#f4d03f', 'border-width': 3, 'label': 'data(displayName)' },
    },
    {
      selector: 'node.seed',
      style: { 'width': 54, 'height': 54, 'border-color': '#f4d03f', 'border-width': 3, 'label': 'data(displayName)' },
    },
    {
      selector: 'edge[type = "following"]',
      style: {
        'width': perfMode ? 1 : 1.5,
        'line-color': EDGE_COLORS.following,
        'target-arrow-color': EDGE_COLORS.following,
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.8,
        'curve-style': perfMode ? 'haystack' : 'bezier',
        'opacity': perfMode ? 0.4 : 0.55,
      },
    },
    {
      selector: 'edge[type = "follower"]',
      style: {
        'width': perfMode ? 1 : 1.5,
        'line-color': EDGE_COLORS.follower,
        'target-arrow-color': EDGE_COLORS.follower,
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.8,
        'curve-style': perfMode ? 'haystack' : 'bezier',
        'opacity': perfMode ? 0.4 : 0.55,
      },
    },
    {
      selector: 'edge[type = "mutual"]',
      style: {
        'width': perfMode ? 1.5 : 2,
        'line-color': EDGE_COLORS.mutual,
        'source-arrow-shape': perfMode ? 'none' : 'triangle',
        'source-arrow-color': EDGE_COLORS.mutual,
        'target-arrow-shape': 'triangle',
        'target-arrow-color': EDGE_COLORS.mutual,
        'arrow-scale': 0.8,
        'curve-style': 'straight',
        'opacity': perfMode ? 0.5 : 0.75,
      },
    },
    {
      selector: 'edge:selected',
      style: { 'opacity': 1, 'width': 2.5 },
    },
  ];
}

function _refreshStyle() {
  if (!cy) return;
  cy.style(_buildStyle(cy.nodes().length));
}

// ── Streaming control ────────────────────────────────────────────────────────

function setStreaming(active) {
  isStreaming = active;
  if (!active) {
    // Flush anything remaining in the buffers
    _flushBuffers();
    _refreshStyle();
    applyFilters(filterMinIn, filterMinOut, filterHideIsolated);
    runLayout(currentLayout, true);
  }
}

// ── Batched add (called by progress.js) ─────────────────────────────────────

function batchAddElements(nodes, edges) {
  if (!cy) return;

  const newIds = [];
  cy.batch(() => {
    for (const nodeData of nodes) {
      const id = nodeData.id || nodeData.username;
      if (!id) continue;
      if (!cy.getElementById(id).length) {
        const data = { ...nodeData, id };
        if (!data.avatarUrl) delete data.avatarUrl;
        cy.add({ group: 'nodes', data });
        newIds.push(id);
      }
    }
    // Re-apply seed class in case markSeed was called before the node existed
    if (_seedUsername) {
      const s = cy.getElementById(_seedUsername);
      if (s.length && !s.hasClass('seed')) s.addClass('seed');
    }

    // Flush any pending edges now that new nodes are added
    flushPendingEdges();

    for (const { source, target, type } of edges) {
      _addEdgeToGraph(source, target, type || 'following');
    }
  });

  // Always filter new nodes so the hide-isolated checkbox works live
  for (const id of newIds) applyFiltersToNode(cy.getElementById(id));
  // Re-check neighbours whose degree just changed (edges added above)
  // — do a full pass during streaming only if edge count is small to avoid jank
  if (!isStreaming || cy.edges().length < 2000) {
    cy.nodes().forEach(n => applyFiltersToNode(n));
  }

  if (!isStreaming) {
    _refreshStyle();
    debouncedLayout();
  }
}

function _flushBuffers() {
  if (_nodeBuf.length || _edgeBuf.length) {
    batchAddElements(_nodeBuf.splice(0), _edgeBuf.splice(0));
  }
}

// ── Single-item add (kept for compatibility) ──────────────────────────────────

let layoutDebounceTimer = null;

function addNode(nodeData) {
  if (isStreaming) {
    _nodeBuf.push(nodeData);
    return;
  }
  if (!cy) return;
  const id = nodeData.id || nodeData.username;
  if (!id) return;

  if (!cy.getElementById(id).length) {
    const data = { ...nodeData, id };
    if (!data.avatarUrl) delete data.avatarUrl;
    cy.add({ group: 'nodes', data });
  }

  flushPendingEdges();
  applyFiltersToNode(cy.getElementById(id));
  debouncedLayout();
}

function addEdge(source, target, type = 'following') {
  if (isStreaming) {
    _edgeBuf.push({ source, target, type });
    return;
  }
  if (!cy) return;
  _addEdgeToGraph(source, target, type);
}

function _addEdgeToGraph(source, target, type) {
  if (!cy.getElementById(source).length || !cy.getElementById(target).length) {
    pendingEdges.push({ source, target, type });
    return;
  }
  _connectEdge(source, target, type);
}

/** Place an edge, upgrading to mutual if the reverse already exists. */
function _connectEdge(source, target, type) {
  const mutualId  = [source, target].sort().join('↔');
  const forwardId = `${source}→${target}`;
  const reverseId = `${target}→${source}`;

  if (cy.getElementById(mutualId).length) return;

  if (cy.getElementById(reverseId).length) {
    cy.getElementById(reverseId).remove();
    cy.add({ group: 'edges', data: { id: mutualId, source, target, type: 'mutual' } });
    return;
  }

  if (!cy.getElementById(forwardId).length) {
    cy.add({ group: 'edges', data: { id: forwardId, source, target, type } });
  }
}

function flushPendingEdges() {
  if (!pendingEdges.length) return;
  const remaining = [];
  for (const e of pendingEdges) {
    if (cy.getElementById(e.source).length && cy.getElementById(e.target).length) {
      _connectEdge(e.source, e.target, e.type);
    } else {
      remaining.push(e);
    }
  }
  pendingEdges.length = 0;
  pendingEdges.push(...remaining);
}

function loadGraph(graphData) {
  if (!cy) return;
  pendingEdges.length = 0;
  _nodeBuf.length = 0;
  _edgeBuf.length = 0;
  cy.elements().remove();

  cy.batch(() => {
    cy.add(graphData.nodes.map(n => {
      const d = { ...n.data };
      if (!d.avatarUrl) delete d.avatarUrl;
      return { group: 'nodes', data: d };
    }));
    for (const e of graphData.edges) {
      const { source, target, type } = e.data;
      _connectEdge(source, target, type || 'following');
    }
  });

  _refreshStyle();
  applyFilters(filterMinIn, filterMinOut, filterHideIsolated);
  runLayout(currentLayout, false);
}

// ── Layout ───────────────────────────────────────────────────────────────────

function runLayout(name, animate = true) {
  if (!cy) return;
  if (name === 'fcose' && !_fcoseAvailable) name = 'cose';
  currentLayout = name;
  const cfg = LAYOUTS[name] || LAYOUTS.cose;
  try {
    cy.layout({ ...cfg, animate }).run();
  } catch (e) {
    console.warn('Layout failed, falling back to cose:', e);
    currentLayout = 'cose';
    cy.layout({ ...LAYOUTS.cose, animate }).run();
  }
}

function debouncedLayout() {
  if (isStreaming) return;
  clearTimeout(layoutDebounceTimer);
  layoutDebounceTimer = setTimeout(() => runLayout(currentLayout, false), 1500);
}

// ── Degree helpers — mutual edges count as +1 to BOTH in and out ─────────────

function trueInDegree(node) {
  const id = node.id();
  let n = 0;
  node.connectedEdges().forEach(e => {
    const t = e.data('type');
    if (t === 'mutual') { n++; return; }
    if (t === 'following' && e.data('target') === id) n++;   // A follows this node
    if (t === 'follower'  && e.data('source') === id) n++;   // this node is followed by A
  });
  return n;
}

function trueOutDegree(node) {
  const id = node.id();
  let n = 0;
  node.connectedEdges().forEach(e => {
    const t = e.data('type');
    if (t === 'mutual') { n++; return; }
    if (t === 'following' && e.data('source') === id) n++;   // this node follows A
    if (t === 'follower'  && e.data('target') === id) n++;   // A follows this node
  });
  return n;
}

// ── Filters ──────────────────────────────────────────────────────────────────

function applyFilters(minIn, minOut, hideIsolated, hideOwner) {
  if (!cy) return;
  filterMinIn        = minIn        ?? filterMinIn;
  filterMinOut       = minOut       ?? filterMinOut;
  filterHideIsolated = hideIsolated ?? filterHideIsolated;
  filterHideOwner    = hideOwner    ?? filterHideOwner;

  // Start from a clean slate so toggling filters is always correct
  cy.elements().show();

  // Hide owner node + every edge touching it before per-node logic
  if (filterHideOwner) {
    const seed = _seedUsername
      ? cy.getElementById(_seedUsername)
      : cy.$('node.seed');
    if (seed.length) {
      seed.connectedEdges().hide();
      seed.hide();
    }
  }

  cy.nodes().forEach(node => applyFiltersToNode(node));
}

function applyFiltersToNode(node) {
  if (!node || !node.length) return;
  // Owner is fully handled by applyFilters — don't double-process
  if (filterHideOwner && node.hasClass('seed')) return;

  const inDeg  = trueInDegree(node);
  const outDeg = trueOutDegree(node);
  const total  = inDeg + outDeg;

  if ((filterHideIsolated && total <= 1) ||
      inDeg  < filterMinIn ||
      outDeg < filterMinOut) {
    node.hide();
  } else {
    node.show();
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function getNodeCount() { return cy ? cy.nodes(':visible').length : 0; }
function getEdgeCount() { return cy ? cy.edges(':visible').length : 0; }

function markSeed(username) {
  if (!cy) return;
  _seedUsername = username;
  const node = cy.getElementById(username);
  if (node.length) node.addClass('seed');
}
