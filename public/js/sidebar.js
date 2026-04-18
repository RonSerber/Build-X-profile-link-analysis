function formatCount(n) {
  if (!n && n !== 0) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return n.toLocaleString();
}

function formatJoinDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  } catch { return '—'; }
}

function initSidebar(cy) {
  cy.on('tap', 'node', evt => showSidebar(evt.target));
  cy.on('tap',        evt => { if (evt.target === cy) hideSidebar(); });
  document.getElementById('sidebar-close').addEventListener('click', hideSidebar);
}

function showSidebar(node) {
  const data   = node.data();
  const inDeg  = trueInDegree(node);
  const outDeg = trueOutDegree(node);

  const avatar = document.getElementById('sb-avatar');
  const placeholder = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#7d8590">' +
    '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>'
  );
  avatar.src = data.avatarUrl || placeholder;
  avatar.onerror = () => { avatar.src = placeholder; };

  document.getElementById('sb-name').textContent      = data.displayName || data.username;
  document.getElementById('sb-handle').textContent    = `@${data.username}`;
  document.getElementById('sb-followers').textContent = formatCount(data.followersCount);
  document.getElementById('sb-following').textContent = formatCount(data.followingCount);
  document.getElementById('sb-in-degree').textContent  = inDeg;
  document.getElementById('sb-out-degree').textContent = outDeg;
  document.getElementById('sb-joined').textContent    = formatJoinDate(data.joinDateISO);
  document.getElementById('sb-link').href             = data.profileUrl || `https://x.com/${data.username}`;

  document.getElementById('sidebar').classList.remove('hidden');
}

function hideSidebar() {
  document.getElementById('sidebar').classList.add('hidden');
}
