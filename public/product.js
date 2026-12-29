window.PRODUCT = {
  name: 'Sujhav',
  logo: '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#f97316"/><path d="M16 7l6 7h-4v9h-4v-9h-4z" fill="#fff"/></svg>',
  authArt: { title: 'Hear what your users want, then show them you built it.', points: ['A public board where users post and upvote ideas', 'Roadmap that updates as you change status', 'Changelog that closes the loop'] },
  nav: [
    { id: 'overview', label: 'Overview', icon: 'home' },
    { id: 'boards', label: 'Boards', icon: 'list' },
  ],
  views: {},
};
(() => {
  const V = window.PRODUCT.views;
  const S = { open: 'Open', planned: 'Planned', progress: 'In progress', done: 'Done', closed: 'Closed' };
  const link = (b) => `${location.origin}/b/${b.slug}`;

  V.overview = async (el, A) => {
    el.innerHTML = `<div class="topbar"><h1>Overview</h1></div>${A.skeleton(4)}`;
    const d = await A.api('/api/overview');
    const ideas = d.boards.reduce((a, b) => a + b.ideas, 0), votes = d.boards.reduce((a, b) => a + b.votes, 0), pending = d.boards.reduce((a, b) => a + b.pending, 0);
    const steps = [
      { label: 'Create a feedback board', done: d.boards.length > 0, href: '#/app/boards' },
      { label: 'Share the board link with your users', done: ideas > 0, href: d.boards[0] ? `#/app/board/${d.boards[0].id}` : '#/app/boards' },
      { label: 'Post your first changelog update', done: d.shipped > 0, href: d.boards[0] ? `#/app/board/${d.boards[0].id}` : '#/app/boards' },
    ];
    const n = steps.filter((s) => s.done).length;
    el.innerHTML = `<div class="topbar"><h1>Hi ${A.esc(A.me.name.split(' ')[0])}</h1><div class="spacer"></div><a class="btn btn-primary" href="#/app/boards/new">+ New board</a></div>
      ${n < 3 ? `<div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Get set up</h3><span class="muted small">${n} of 3 done</span></div><div class="progress" style="margin:12px 0"><i style="width:${(n / 3) * 100}%"></i></div>
        ${steps.map((s) => `<a class="check ${s.done ? 'done' : ''}" href="${s.href}" style="color:inherit;text-decoration:none"><span class="box">${s.done ? '✓' : ''}</span><span>${s.label}</span></a>`).join('')}</div>` : ''}
      <div class="grid g4" style="margin-bottom:18px"><div class="card stat"><div class="k">Boards</div><div class="v">${d.boards.length}</div></div><div class="card stat"><div class="k">Ideas</div><div class="v">${ideas}</div></div>
        <div class="card stat"><div class="k">Votes</div><div class="v">${votes}</div></div><div class="card stat"><div class="k">Waiting approval</div><div class="v" style="color:var(--brand)">${pending}</div></div></div>
      <div class="card"><h3>Most wanted</h3>${d.top.length ? `<table class="t"><tbody>${d.top.map((p) => `<tr><td><a href="#/app/board/${p.board_id}"><strong>${A.esc(p.title)}</strong></a><div class="small muted">${A.esc(p.board)}</div></td><td><span class="badge">${S[p.status]}</span></td><td style="text-align:right"><strong>▲ ${p.votes}</strong></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No ideas yet. Share your board link to start hearing from users.</p>'}</div>`;
  };

  function openBoard(A, b) {
    const pro = A.me.plan !== 'free';
    A.modal(`<h3>${b ? 'Board settings' : 'New board'}</h3><div id="bm"></div><form id="bf">
      <div class="field"><label for="bn">Product or board name</label><input id="bn" name="name" required maxlength="80" value="${A.esc(b?.name || '')}" placeholder="Acme app"></div>
      <div class="field"><label for="bs">Board address</label><input id="bs" name="slug" maxlength="40" value="${A.esc(b?.slug || '')}" placeholder="acme"><div class="hint">${location.origin}/b/<em>address</em>. Leave empty to use the name.</div></div>
      <div class="field"><label for="bd">Short description</label><textarea id="bd" name="description" maxlength="300" rows="2" placeholder="Tell us what to build next">${A.esc(b?.description || '')}</textarea></div>
      <label class="row" style="font-weight:500"><input type="checkbox" name="require_approval" ${b?.require_approval ? 'checked' : ''} ${pro ? '' : 'disabled'} style="width:auto"> Approve ideas before they show${pro ? '' : ' (Pro)'}</label>
      <div class="row" style="margin-top:16px">${b ? '<button type="button" class="btn btn-danger" id="db">Delete board</button>' : ''}<span class="spacer"></span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">${b ? 'Save' : 'Create board'}</button></div></form>`, (m, close) => {
      m.querySelector('#bf').onsubmit = async (e) => {
        e.preventDefault(); const x = A.formData(e.target); x.require_approval = !!x.require_approval;
        try { const r = await A.api(b ? `/api/boards/${b.id}` : '/api/boards', { method: b ? 'PATCH' : 'POST', body: x }); close(); A.toast(b ? 'Saved' : 'Board created'); A.go(`#/app/board/${r.board.id}`); if (b) window.dispatchEvent(new HashChangeEvent('hashchange')); }
        catch (er) { m.querySelector('#bm').innerHTML = A.errorBox(er); }
      };
      m.querySelector('#db')?.addEventListener('click', async () => { if (!confirm(`Delete ${b.name} with all its ideas, votes and changelog?`)) return; await A.api(`/api/boards/${b.id}`, { method: 'DELETE' }); close(); A.toast('Board deleted'); A.go('#/app/boards'); });
    });
  }

  V.boards = async (el, A, param) => {
    el.innerHTML = `<div class="topbar"><h1>Boards</h1></div>${A.skeleton()}`;
    const d = await A.api('/api/boards');
    el.innerHTML = `<div class="topbar"><h1>Boards</h1><span class="badge">${d.boards.length} of ${d.limits.boards}</span><div class="spacer"></div><button class="btn btn-primary" id="nb">+ New board</button></div>
      ${d.boards.length ? `<div class="card" style="padding:0"><div class="table-wrap"><table class="t"><thead><tr><th>Board</th><th>Public link</th></tr></thead><tbody>${d.boards.map((b) => `<tr><td><a href="#/app/board/${b.id}"><strong>${A.esc(b.name)}</strong></a></td><td><a class="mono small" href="/b/${b.slug}" target="_blank" rel="noopener">/b/${A.esc(b.slug)}</a></td></tr>`).join('')}</tbody></table></div></div>`
        : `<div class="empty"><h3>No boards yet</h3><p>Make a board, share its link, and let your users tell you what to build.</p><button class="btn btn-primary" id="nb2">Create your first board</button></div>`}`;
    el.querySelector('#nb').onclick = () => openBoard(A);
    el.querySelector('#nb2')?.addEventListener('click', () => openBoard(A));
    if (param === 'new') openBoard(A);
  };

  V.board = async (el, A, id) => {
    el.innerHTML = A.skeleton(5);
    const [{ board: b }, { posts }, { entries }] = await Promise.all([A.api(`/api/boards/${id}`), A.api(`/api/boards/${id}/posts`), A.api(`/api/boards/${id}/changelog`)]);
    const pending = posts.filter((p) => !p.approved);
    el.innerHTML = `<div class="topbar"><div><a class="small muted" href="#/app/boards">← Boards</a><h1>${A.esc(b.name)}</h1></div><div class="spacer"></div><a class="btn btn-ghost btn-sm" href="/b/${b.slug}" target="_blank" rel="noopener">Open board</a><button class="btn btn-ghost btn-sm" id="set">Settings</button>${A.me.plan !== 'free' ? `<a class="btn btn-ghost btn-sm" href="/api/boards/${b.id}/export.csv">Export CSV</a>` : ''}</div>
      <div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Share this link with your users</h3><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy="${A.esc(link(b))}">Copy link</button></div><input readonly value="${link(b)}" class="mono" style="margin-top:10px" aria-label="Board link">
        <details style="margin-top:12px"><summary class="small" style="cursor:pointer;font-weight:600">Add a Feedback button to your website</summary><p class="small muted">Paste this before &lt;/body&gt;. A Feedback button appears in the corner and opens your board.</p><pre class="code" id="wg">&lt;script src="${location.origin}/widget.js" data-board="${A.esc(b.slug)}" async&gt;&lt;/script&gt;</pre><button class="btn btn-ghost btn-sm" id="wgc">Copy code</button></details></div>
      ${pending.length ? `<div class="card" style="margin-bottom:18px"><h3>Waiting for approval (${pending.length})</h3>${pending.map((p) => row(A, p, true)).join('')}</div>` : ''}
      <div class="grid g2" style="align-items:start"><div class="card" style="padding:0"><div style="padding:16px 18px;border-bottom:1px solid var(--line)"><h3 style="margin:0">Ideas (${posts.length - pending.length})</h3></div>
        ${posts.filter((p) => p.approved).map((p) => row(A, p)).join('') || '<div class="empty" style="margin:18px"><h3>No ideas yet</h3><p>Share the link above. Ideas show here as they come in.</p></div>'}</div>
      <div class="card"><h3>Changelog</h3><form id="cf"><div class="field"><label for="ct">Title</label><input id="ct" name="title" required maxlength="120" placeholder="Dark mode is here"></div>
        <div class="field"><label for="cb">What changed</label><textarea id="cb" name="body" required rows="4" maxlength="5000"></textarea></div>
        ${posts.some((p) => p.approved && ['planned', 'progress'].includes(p.status)) ? `<div class="field"><label>Mark these ideas done</label>${posts.filter((p) => p.approved && ['planned', 'progress'].includes(p.status)).map((p) => `<label class="row small" style="font-weight:500"><input type="checkbox" name="done" value="${p.id}" style="width:auto"> ${A.esc(p.title)}</label>`).join('')}</div>` : ''}
        <button class="btn btn-primary">Publish update</button></form>
        ${entries.map((c) => `<div style="border-top:1px solid var(--line);padding-top:12px;margin-top:14px"><div class="row small"><strong>${A.esc(c.title)}</strong><span class="spacer"></span><span class="muted">${A.fmtDate(c.created_at)}</span><button class="btn btn-danger btn-sm" data-dc="${c.id}">Delete</button></div><p class="small muted" style="white-space:pre-wrap;margin:6px 0 0">${A.esc(c.body)}</p></div>`).join('')}</div></div>`;
    const re = () => V.board(el, A, id);
    el.querySelector('#set').onclick = () => openBoard(A, b);
    el.querySelector('#wgc').onclick = async () => { await navigator.clipboard.writeText(el.querySelector('#wg').textContent); A.toast('Copied'); };
    el.querySelectorAll('[data-copy]').forEach((x) => x.onclick = async () => { await navigator.clipboard.writeText(x.dataset.copy); A.toast('Copied'); });
    const patch = (pid, body, msg) => A.api(`/api/posts/${pid}`, { method: 'PATCH', body }).then(() => { if (msg) A.toast(msg); re(); }).catch((e) => A.toast(e.message));
    el.querySelectorAll('[data-st]').forEach((s) => s.onchange = () => patch(s.dataset.st, { status: s.value }, 'Status updated'));
    el.querySelectorAll('[data-ap]').forEach((x) => x.onclick = () => patch(x.dataset.ap, { approved: true }, 'Approved'));
    el.querySelectorAll('[data-rp]').forEach((x) => x.onclick = () => { const p = posts.find((q) => q.id == x.dataset.rp); const r = prompt('Public reply (leave empty to remove)', p.reply || ''); if (r !== null) patch(p.id, { reply: r }, 'Reply saved'); });
    el.querySelectorAll('[data-del]').forEach((x) => x.onclick = async () => { if (!confirm('Delete this idea and its votes?')) return; await A.api(`/api/posts/${x.dataset.del}`, { method: 'DELETE' }); re(); });
    el.querySelectorAll('[data-dc]').forEach((x) => x.onclick = async () => { if (!confirm('Delete this update?')) return; await A.api(`/api/changelog/${x.dataset.dc}`, { method: 'DELETE' }); re(); });
    el.querySelector('#cf').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      try { await A.api(`/api/boards/${b.id}/changelog`, { method: 'POST', body: { title: fd.get('title'), body: fd.get('body'), done_ids: fd.getAll('done') } }); A.toast('Update published'); re(); } catch (er) { A.toast(er.message); }
    };
  };
  function row(A, p, pending) {
    return `<div style="padding:14px 18px;border-bottom:1px solid var(--line)"><div class="row"><strong style="flex:1">${A.esc(p.title)}</strong><span class="badge">▲ ${p.votes}</span></div>
      ${p.body ? `<p class="small muted" style="margin:6px 0;white-space:pre-wrap">${A.esc(p.body)}</p>` : ''}<div class="small muted">${p.author_name ? A.esc(p.author_name) : 'Anonymous'}${p.author_email ? ` · ${A.esc(p.author_email)}` : ''} · ${A.fmtDate(p.created_at)}</div>
      ${p.reply ? `<div class="small" style="background:var(--surface-2);border-radius:8px;padding:6px 10px;margin-top:6px">Your reply: ${A.esc(p.reply)}</div>` : ''}
      <div class="row" style="margin-top:8px">${pending ? `<button class="btn btn-primary btn-sm" data-ap="${p.id}">Approve</button>` : `<select data-st="${p.id}" aria-label="Status" style="width:auto;height:32px">${Object.entries(S).map(([k, l]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="btn btn-ghost btn-sm" data-rp="${p.id}">Reply</button>`}<button class="btn btn-danger btn-sm" data-del="${p.id}">Delete</button></div></div>`;
  }
})();
