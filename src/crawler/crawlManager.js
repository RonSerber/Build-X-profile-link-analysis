const EventEmitter = require('events');
const { scrapeProfilePage, scrapeUserList } = require('../browser/scraper');
const graphStore = require('../store/graphStore');
const { humanDelay } = require('../utils/delay');
const { extractUsername } = require('../utils/parseProfile');

class CrawlManager extends EventEmitter {
  constructor(crawlId, seedUrl) {
    super();
    this.crawlId = crawlId;
    this.seedUrl = seedUrl;
    this.seedUsername = extractUsername(seedUrl);
    this.maxDepth = 2;
    this.visited = new Set();
    this.queue = [];
    this.status = 'idle';
    this.stats = { total: 1, done: 0, edges: 0, errors: 0 };
    this.currentProfile = null;
    this.aborted = false;
  }

  async start() {
    this.status = 'running';
    this.queue.push({ username: this.seedUsername, depth: 0 });

    while (this.queue.length > 0 && !this.aborted) {
      const item = this.queue.shift();

      if (this.visited.has(item.username)) continue;
      this.visited.add(item.username);
      this.currentProfile = `@${item.username}`;

      await this._processProfile(item);

      this.stats.done++;
      this._emitProgress();

      if (this.queue.length > 0 && !this.aborted) {
        await humanDelay();
      }
    }

    this.status = this.aborted ? 'aborted' : 'done';
    this.emit('done', this._snapshot());
  }

  async _processProfile({ username, depth }) {
    let profile;
    try {
      profile = await scrapeProfilePage(username);
    } catch (err) {
      console.error(`[crawl] Failed to scrape profile @${username}: ${err.message}`);
      this.stats.errors++;
      // Add a stub node so the graph still shows the connection
      profile = {
        id: username,
        username,
        displayName: username,
        profileUrl: `https://x.com/${username}`,
        avatarUrl: null,
        joinDateISO: null,
        followersCount: 0,
        followingCount: 0,
      };
    }

    graphStore.addNode(this.crawlId, profile);
    this.emit('node', profile);

    if (depth >= this.maxDepth || this.aborted) return;

    // Scrape following list (A → B: A follows B, outgoing edge from A)
    const following = await scrapeUserList(username, 'following');
    for (const f of following) {
      graphStore.addNode(this.crawlId, f);
      graphStore.addEdge(this.crawlId, username, f.username, 'following');
      this.stats.edges++;
      this.emit('node', { ...f, id: f.username });
      this.emit('edge', { source: username, target: f.username, type: 'following' });
      if (!this.visited.has(f.username)) {
        this.queue.push({ username: f.username, depth: depth + 1 });
        this.stats.total++;
      }
    }

    // Scrape followers list (B → A: B follows A, incoming edge to A)
    const followers = await scrapeUserList(username, 'followers');
    for (const f of followers) {
      graphStore.addNode(this.crawlId, f);
      graphStore.addEdge(this.crawlId, f.username, username, 'follower');
      this.stats.edges++;
      this.emit('node', { ...f, id: f.username });
      this.emit('edge', { source: f.username, target: username, type: 'follower' });
      if (!this.visited.has(f.username)) {
        this.queue.push({ username: f.username, depth: depth + 1 });
        this.stats.total++;
      }
    }
  }

  abort() {
    this.aborted = true;
    this.status = 'aborted';
  }

  _snapshot() {
    return {
      crawlId: this.crawlId,
      status: this.status,
      stats: { ...this.stats },
      currentProfile: this.currentProfile,
      queueSize: this.queue.length,
      percentComplete: this.stats.total > 0
        ? Math.round((this.stats.done / this.stats.total) * 100)
        : 0,
    };
  }

  _emitProgress() {
    this.emit('progress', this._snapshot());
  }
}

module.exports = CrawlManager;
