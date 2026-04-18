const MONTHS = {
  January: 1, February: 2, March: 3, April: 4,
  May: 5, June: 6, July: 7, August: 8,
  September: 9, October: 10, November: 11, December: 12,
};

function parseJoinDate(raw) {
  if (!raw) return null;
  const cleaned = raw.replace(/^Joined\s*/i, '').trim();
  const [month, year] = cleaned.split(' ');
  const m = MONTHS[month];
  const y = parseInt(year);
  if (!m || !y) return null;
  return new Date(y, m - 1, 1).toISOString();
}

function parseCount(text) {
  if (!text) return 0;
  const clean = text.replace(/,/g, '').trim();
  const n = parseFloat(clean);
  if (isNaN(n)) return 0;
  if (clean.toUpperCase().includes('K')) return Math.round(n * 1_000);
  if (clean.toUpperCase().includes('M')) return Math.round(n * 1_000_000);
  if (clean.toUpperCase().includes('B')) return Math.round(n * 1_000_000_000);
  return Math.round(n);
}

function extractUsername(url) {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts[0] || null;
  } catch {
    const match = url.match(/x\.com\/([^/?#]+)/);
    return match ? match[1] : null;
  }
}

module.exports = { parseJoinDate, parseCount, extractUsername };
