const { getLoggedInPage } = require('./browserManager');
const SEL = require('./selectors');
const { delay, randomBetween } = require('../utils/delay');
const { parseJoinDate, parseCount } = require('../utils/parseProfile');

const MAX_PER_PROFILE = () => parseInt(process.env.MAX_FOLLOWERS_PER_PROFILE) || 100;
const MAX_STABLE_SCROLLS = 4;

async function scrapeProfilePage(username) {
  const page = await getLoggedInPage();
  try {
    const url = `https://x.com/${username}`;
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 20000 });

    // Guard: if X redirected us to login, the session is broken
    if (page.url().includes('/login') || page.url().includes('/flow/login')) {
      throw new Error('Session expired — redirected to login. Use "Reset Session" in the UI and restart the server.');
    }

    await delay(randomBetween(800, 1500));

    const data = await page.evaluate((sel) => {
      function parseCount(text) {
        if (!text) return 0;
        const clean = text.replace(/,/g, '').trim();
        const n = parseFloat(clean);
        if (isNaN(n)) return 0;
        if (clean.toUpperCase().includes('K')) return Math.round(n * 1000);
        if (clean.toUpperCase().includes('M')) return Math.round(n * 1000000);
        if (clean.toUpperCase().includes('B')) return Math.round(n * 1000000000);
        return Math.round(n);
      }

      const nameEl = document.querySelector(sel.PROFILE_NAME);
      // First span = display name, second span with @ = handle
      const spans = nameEl ? Array.from(nameEl.querySelectorAll('span')) : [];
      const displayName = spans.find(s => !s.textContent.startsWith('@'))?.textContent?.trim();

      const avatarEl = document.querySelector(sel.PROFILE_AVATAR);

      const joinEl = document.querySelector(sel.PROFILE_JOIN_DATE);
      const joinText = joinEl?.textContent?.trim();

      // Followers/following counts from stat links
      const allLinks = Array.from(document.querySelectorAll('a[href]'));
      const followingLink = allLinks.find(a => a.href.endsWith('/following'));
      const followersLink = allLinks.find(
        a => a.href.endsWith('/followers') || a.href.endsWith('/verified_followers')
      );

      const followingCount = parseCount(
        followingLink?.querySelector('span span')?.textContent
      );
      const followersCount = parseCount(
        followersLink?.querySelector('span span')?.textContent
      );

      return {
        displayName: displayName || document.title.split(' / ')[0],
        avatarUrl: avatarEl?.src || null,
        joinDateRaw: joinText,
        followersCount,
        followingCount,
      };
    }, SEL);

    await page.close();

    return {
      id: username,
      username,
      displayName: data.displayName || username,
      profileUrl: `https://x.com/${username}`,
      avatarUrl: data.avatarUrl,
      joinDateISO: parseJoinDate(data.joinDateRaw),
      joinDateRaw: data.joinDateRaw,
      followersCount: data.followersCount,
      followingCount: data.followingCount,
    };
  } catch (err) {
    await page.close().catch(() => {});
    throw err;
  }
}

async function scrapeUserList(username, type) {
  const page = await getLoggedInPage();
  const url = `https://x.com/${username}/${type}`;
  const maxUsers = MAX_PER_PROFILE();

  try {
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 20000 });
    if (page.url().includes('/login') || page.url().includes('/flow/login')) {
      throw new Error('Session expired — redirected to login.');
    }
    await delay(randomBetween(1000, 2000));

    const users = new Map();
    let stableScrolls = 0;
    let lastCount = 0;

    while (users.size < maxUsers && stableScrolls < MAX_STABLE_SCROLLS) {
      const found = await page.evaluate((cellSel) => {
        const cells = Array.from(document.querySelectorAll(cellSel));
        return cells.map(cell => {
          // Find the profile link: an <a> whose pathname is just /<username>
          const links = Array.from(cell.querySelectorAll('a[href]'));
          const profileLink = links.find(a => /^\/[^/]+$/.test(new URL(a.href).pathname));
          if (!profileLink) return null;

          const username = profileLink.pathname.replace('/', '').toLowerCase();
          if (!username || username === 'undefined') return null;

          // Display name: first non-handle span text
          const nameEl = cell.querySelector('[data-testid="User-Name"]');
          const nameSpans = nameEl ? Array.from(nameEl.querySelectorAll('span')) : [];
          const displayName = nameSpans
            .map(s => s.textContent.trim())
            .find(t => t && !t.startsWith('@'));

          const avatarImg = cell.querySelector('img[src*="profile_images"]');

          return {
            username,
            displayName: displayName || username,
            profileUrl: `https://x.com/${username}`,
            avatarUrl: avatarImg?.src || null,
          };
        }).filter(Boolean);
      }, SEL.USER_CELL);

      for (const u of found) {
        users.set(u.username, u);
      }

      if (users.size === lastCount) {
        stableScrolls++;
      } else {
        stableScrolls = 0;
        lastCount = users.size;
      }

      if (users.size >= maxUsers) break;

      // Scroll to load more
      await page.evaluate(() => window.scrollBy(0, 900));
      await waitForContent(page);
    }

    await page.close();
    return Array.from(users.values()).slice(0, maxUsers);
  } catch (err) {
    await page.close().catch(() => {});
    console.error(`[scraper] Failed to scrape ${url}: ${err.message}`);
    return [];
  }
}

async function waitForContent(page) {
  try {
    await page.waitForSelector(SEL.LOADING_SPINNER, { timeout: 1200 });
    await page.waitForSelector(SEL.LOADING_SPINNER, { hidden: true, timeout: 6000 });
  } catch {
    await delay(randomBetween(700, 1400));
  }
}

module.exports = { scrapeProfilePage, scrapeUserList };
