(() => {
  const D = JSON.parse(document.getElementById('data').textContent);
  const app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const date = (t) => new Date(t * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' });
  const LABEL = { open: 'Open', planned: 'Planned', progress: 'In progress', done: 'Done' };
  let tab = 'ideas', sort = 'top', msg = '';
  async function post(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Something went wrong'); return d;
  }
  function ideas() {
    const list = [...D.posts].sort((a, b) => sort === 'new' ? b.created_at - a.created_at : b.votes - a.votes || b.id - a.id);
    return `<div class="card" style="margin-bottom:18px"><h3>Suggest an idea</h3>${msg}<form id="nf">
      <div class="field"><label for="t">Your idea</label><input id="t" name="title" required minlength="3" maxlength="120" placeholder="Short title"></div>
      <div class="field"><label for="b">Details (optional)</label><textarea id="b" name="body" rows="3" maxlength="2000"></textarea></div>
      <div class="grid g2"><div class="field"><label for="n">Name (optional)</label><input id="n" name="name" maxlength="80"></div><div class="field"><label for="e">Email (optional, not shown; we tell you when it ships)</label><input id="e" name="email" type="email"></div></div>
      <input name="_gotcha" style="display:none" tabindex="-1" autocomplete="off"><button class="btn btn-primary">Post idea</button></form></div>
      <div class="row" style="margin-bottom:10px"><strong>${list.length} idea${list.length === 1 ? '' : 's'}</strong><span class="spacer"></span><button class="btn btn-sm ${sort === 'top' ? 'btn-primary' : 'btn-ghost'}" data-sort="top">Top</button><button class="btn btn-sm ${sort === 'new' ? 'btn-primary' : 'btn-ghost'}" data-sort="new">New</button></div>
      <div class="card" style="padding:0">${list.length ? list.map((p) => `<div class="idea"><button class="vote ${p.voted ? 'on' : ''}" data-vote="${p.id}" aria-pressed="${p.voted ? 'true' : 'false'}" aria-label="Upvote ${esc(p.title)}">▲<b>${p.votes}</b></button>
        <div><h3>${esc(p.title)}</h3>${p.body ? `<p class="muted" style="margin:0;white-space:pre-wrap">${esc(p.body)}</p>` : ''}
        <div class="small muted" style="margin-top:6px">${p.status !== 'open' ? `<span class="badge ${p.status === 'done' ? 'ok' : ''}">${LABEL[p.status]}</span> ` : ''}${p.author_name ? esc(p.author_name) + ' · ' : ''}${date(p.created_at)}</div>
        ${p.reply ? `<div class="reply"><strong>Team reply:</strong> ${esc(p.reply)}</div>` : ''}
        ${p.status !== 'done' ? `<button class="btn btn-ghost btn-sm" style="margin-top:6px" data-follow="${p.id}">${p.followed ? 'We will email you when it ships' : 'Email me when it ships'}</button>` : ''}</div></div>`).join('') : '<div class="empty" style="margin:16px">No ideas yet. Be the first.</div>'}</div>`;
  }
  function roadmap() {
    return `<div class="cols">${['planned', 'progress', 'done'].map((s) => { const l = D.posts.filter((p) => p.status === s);
      return `<div class="col"><h3>${LABEL[s]} · ${l.length}</h3>${l.map((p) => `<div class="card"><strong>${esc(p.title)}</strong><div class="small muted">▲ ${p.votes}</div></div>`).join('') || '<p class="small muted">Nothing here yet.</p>'}</div>`; }).join('')}</div>`;
  }
  function changelog() {
    return D.changelog.length ? D.changelog.map((c) => `<article class="entry"><div class="small muted">${date(c.created_at)}</div><h2 style="font-size:20px;margin:4px 0 8px">${esc(c.title)}</h2><div class="body">${esc(c.body)}</div></article>`).join('') : '<div class="empty">No updates posted yet.</div>';
  }
  function render() {
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
    app.innerHTML = tab === 'ideas' ? ideas() : tab === 'roadmap' ? roadmap() : changelog();
    app.querySelectorAll('[data-sort]').forEach((b) => b.onclick = () => { sort = b.dataset.sort; render(); });
    app.querySelectorAll('[data-vote]').forEach((b) => b.onclick = async () => {
      try { const r = await post(`/api/public/posts/${b.dataset.vote}/vote`); const p = D.posts.find((x) => x.id == b.dataset.vote); p.votes = r.votes; p.voted = r.voted; render(); } catch (e) { alert(e.message); }
    });
    app.querySelectorAll('[data-follow]').forEach((b) => b.onclick = async () => {
      const email = prompt('Your email. We send one email when this idea ships, nothing else.');
      if (!email) return;
      try { await post(`/api/public/posts/${b.dataset.follow}/follow`, { email }); const p = D.posts.find((x) => x.id == b.dataset.follow); p.followed = true; render(); } catch (e) { alert(e.message); }
    });
    const f = app.querySelector('#nf');
    if (f) f.onsubmit = async (e) => {
      e.preventDefault(); const body = Object.fromEntries(new FormData(f).entries()); const btn = f.querySelector('button'); btn.disabled = true;
      try {
        const r = await post(`/api/public/b/${app.dataset.slug}/posts`, body);
        if (r.pending) msg = '<div class="alert info">Thanks! Your idea will show once the team approves it.</div>';
        else { const d = await (await fetch(`/api/public/b/${app.dataset.slug}`)).json(); D.posts = d.posts; msg = '<div class="alert info">Thanks! Your idea is posted and has your vote.</div>'; }
      } catch (er) { msg = `<div class="alert" role="alert">${esc(er.message)}</div>`; }
      render();
    };
  }
  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
  render();
})();
