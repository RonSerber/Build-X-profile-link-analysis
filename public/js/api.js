const API = {
  async startCrawl(profileUrl) {
    const res = await fetch('/api/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileUrl }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || 'Failed to start crawl');
    }
    return res.json();
  },

  async stopCrawl(crawlId) {
    const res = await fetch(`/api/crawl/${crawlId}`, { method: 'DELETE' });
    return res.json();
  },

  async getGraph(crawlId) {
    const res = await fetch(`/api/graph/${crawlId}`);
    if (!res.ok) throw new Error('Graph not found');
    return res.json();
  },

  async getSavedGraph(username) {
    const res = await fetch(`/api/graph/saved/${username}`);
    if (!res.ok) return null;
    return res.json();
  },

  async listSaved() {
    const res = await fetch('/api/graph/saved/list');
    if (!res.ok) return [];
    return res.json();
  },

  openProgressStream(crawlId) {
    return new EventSource(`/api/crawl/${crawlId}/progress`);
  },
};
