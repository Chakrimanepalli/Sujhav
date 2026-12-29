import { makeHandler, json, err, html, esc, now, readJson, v, currentUser, rateLimit, rid, HttpError, clientIp, slugify, getCookie, sameOrigin, log, emailEnabled, sendEmail } from './core.js';

const PLANS = {
  free: { name: 'Free', price: 0, limits: { boards: 1, posts: 50, approval: false, branding: true }, features: ['1 feedback board', '50 ideas', 'Public roadmap', 'Changelog', 'Upvotes', 'Email people when their idea ships', 'Feedback button for your website'] },
  pro: { name: 'Pro', price: 299, popular: true, limits: { boards: 5, posts: 2000, approval: true, branding: false }, features: ['5 boards', '2,000 ideas', 'Approve ideas before they show', 'Remove Sujhav branding', 'CSV export'] },
  business: { name: 'Business', price: 799, limits: { boards: 25, posts: 20000, approval: true, branding: false }, features: ['25 boards', '20,000 ideas', 'Everything in Pro', 'Best for agencies and many products'] },
};
const lim = (plan) => PLANS[plan]?.limits || PLANS.free.limits;
const STATUSES = { open: 'Open', planned: 'Planned', progress: 'In progress', done: 'Done', closed: 'Closed' };
const RESERVED = new Set(['new', 'admin', 'api', 'app']);

async function auth(env, req) {
  const u = await currentUser(env, req);
  if (!u) throw new HttpError(401, 'Please log in');
  return u;
}
async function ownBoard(env, u, id) {
  const b = await env.DB.prepare('SELECT * FROM boards WHERE id = ? AND user_id = ?').bind(id, u.id).first();
  if (!b) throw new HttpError(404, 'Board not found');
  return b;
}
async function ownerPlan(env, uid) {
  const u = await env.DB.prepare('SELECT plan, plan_expires FROM users WHERE id = ?').bind(uid).first();
  return u && u.plan !== 'free' && u.plan_expires > now() ? u.plan : 'free';
}
async function freeSlug(env, want, selfId = 0) {
  let s = slugify(want);
  if (s.length < 3) s = (s + '-' + rid(2)).replace(/^-/, '');
  if (RESERVED.has(s)) s += '-' + rid(2);
  for (let i = 0; i < 5; i++) {
    const x = await env.DB.prepare('SELECT id FROM boards WHERE slug = ?').bind(s).first();
    if (!x || x.id === selfId) return s;
    s = `${slugify(want).slice(0, 33)}-${rid(2)}`;
  }
  throw new HttpError(409, 'That board address is taken');
}

// Voter id: random cookie, one vote per idea per browser.
function voterId(req) {
  const c = getCookie(req, 'vid');
  return c && /^[a-f0-9]{32}$/.test(c) ? { id: c, set: null } : (() => { const id = rid(16); return { id, set: `vid=${id}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=31536000` }; })();
}

async function publicData(env, req, slug) {
  const b = await env.DB.prepare('SELECT * FROM boards WHERE slug = ?').bind(slug).first();
  if (!b) return null;
  const vid = getCookie(req, 'vid') || '';
  const posts = (await env.DB.prepare(`SELECT p.id, p.title, p.body, p.author_name, p.status, p.reply, p.votes, p.created_at,
      EXISTS(SELECT 1 FROM votes WHERE post_id = p.id AND voter = ?) AS voted
    FROM posts p WHERE p.board_id = ? AND p.approved = 1 AND p.status != 'closed' ORDER BY p.votes DESC, p.id DESC LIMIT 500`).bind(vid, b.id).all()).results;
  const changelog = (await env.DB.prepare('SELECT id, title, body, created_at FROM changelog WHERE board_id = ? ORDER BY created_at DESC LIMIT 100').bind(b.id).all()).results;
  const plan = await ownerPlan(env, b.user_id);
  return { board: { name: b.name, slug: b.slug, description: b.description }, posts, changelog, branding: lim(plan).branding };
}

function boardPage(d) {
  const b = d.board;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(b.name)} · Feedback</title><meta name="description" content="${esc(b.description || `Share ideas and vote on what ${b.name} builds next.`)}">
<link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/board.css"></head>
<body><header class="bhead"><div class="bwrap"><h1>${esc(b.name)}</h1>${b.description ? `<p>${esc(b.description)}</p>` : ''}
<nav class="tabs" role="tablist"><button role="tab" data-tab="ideas" aria-selected="true">Ideas</button><button role="tab" data-tab="roadmap">Roadmap</button><button role="tab" data-tab="changelog">Changelog</button></nav></div></header>
<main class="bwrap" id="app" data-slug="${esc(b.slug)}"></main>
${d.branding ? '<p class="small muted" style="text-align:center;margin:30px 0">Feedback board by <a href="/">Sujhav</a></p>' : ''}
<script id="data" type="application/json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script><script src="/board.js"></script></body></html>`;
}

function boardInput(b, plan) {
  const o = { name: v.str(b.name, 'Board name', 1, 80), description: v.optStr(b.description, 300) || null };
  o.require_approval = b.require_approval ? 1 : 0;
  if (o.require_approval && !lim(plan).approval) throw new HttpError(402, 'Approving ideas before they show is on the Pro plan');
  return o;
}

function toCsv(rows) {
  const q = (s) => { s = String(s ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [['title', 'details', 'status', 'votes', 'author', 'email', 'created_at'].join(','), ...rows.map((r) => [r.title, r.body, STATUSES[r.status], r.votes, r.author_name, r.author_email, new Date(r.created_at * 1000).toISOString()].map(q).join(','))].join('\n');
}

async function notFound(env, req) {
  const r = await env.ASSETS.fetch(new Request(new URL('/404.html', req.url)));
  return html(await r.text(), 404);
}

// When ideas ship, email everyone who asked (followers + the idea's author), once.
async function notifyShipped(env, board, ids, origin) {
  if (!emailEnabled(env) || !ids.length) return;
  for (const id of ids.slice(0, 50)) {
    const post = await env.DB.prepare('SELECT id, title, author_email, reply FROM posts WHERE id = ? AND board_id = ?').bind(id, board.id).first();
    if (!post) continue;
    const rows = (await env.DB.prepare('SELECT email FROM followers WHERE post_id = ? LIMIT 500').bind(id).all()).results.map((r) => r.email.toLowerCase());
    const to = [...new Set([...(post.author_email ? [post.author_email.toLowerCase()] : []), ...rows])];
    for (const e of to) {
      await sendEmail(env, { fromName: board.name.replace(/[<>"\r\n]/g, '').slice(0, 60) || 'Sujhav', to: e, subject: `Shipped: ${post.title}`,
        text: `Good news: "${post.title}" is now live in ${board.name}.${post.reply ? `\n\nNote from the team: ${post.reply}` : ''}\n\nSee what else is planned:\n${origin}/b/${board.slug}\n\nYou got this one email because you suggested or followed this idea. We won't email you about it again.` });
    }
    await env.DB.prepare('DELETE FROM followers WHERE post_id = ?').bind(id).run();
  }
}

async function route(req, env, url, ctx) {
  // Free plan allows only 5 cron triggers per account, so housekeeping runs on about 1 in 100 requests.
  if (Math.random() < 0.01) ctx.waitUntil(product.cleanup(env).catch((e) => log({ level: 'warn', msg: 'cleanup failed', e: e.message })));
  const p = url.pathname, M = req.method;
  let m;
  if ((m = p.match(/^\/(?:embed\/)?b\/([a-z0-9-]{3,40})\/?$/)) && M === 'GET') {
    const d = await publicData(env, req, m[1]);
    if (!d) return notFound(env, req);
    return html(boardPage(d), 200, { 'cache-control': 'no-store' });
  }
  if (!p.startsWith('/api/')) return null;

  // ---- Public board API (used by the board page itself) ----
  if ((m = p.match(/^\/api\/public\/b\/([a-z0-9-]{3,40})$/)) && M === 'GET') {
    const d = await publicData(env, req, m[1]);
    return d ? json(d) : err(404, 'Board not found');
  }
  if ((m = p.match(/^\/api\/public\/b\/([a-z0-9-]{3,40})\/posts$/)) && M === 'POST') {
    if (!sameOrigin(req)) return err(403, 'Cross-site request blocked');
    const b = await env.DB.prepare('SELECT * FROM boards WHERE slug = ?').bind(m[1]).first();
    if (!b) return err(404, 'Board not found');
    if (!(await rateLimit(env, `idea:${clientIp(req)}`, 10, 3600))) return err(429, 'Too many ideas from this network. Try again later.');
    const x = await readJson(req);
    if (x._gotcha) return json({ ok: true, pending: true }, 201);
    const title = v.str(x.title, 'Title', 3, 120), body = v.optStr(x.body, 2000) || null;
    const name = v.optStr(x.name, 80) || null, email = x.email ? v.email(x.email) : null;
    const plan = await ownerPlan(env, b.user_id);
    const c = await env.DB.prepare('SELECT COUNT(*) c FROM posts p JOIN boards b ON b.id = p.board_id WHERE b.user_id = ?').bind(b.user_id).first();
    if (c.c >= lim(plan).posts) return err(429, "This board isn't taking new ideas right now.");
    const approved = b.require_approval && lim(plan).approval ? 0 : 1;
    const vid = voterId(req);
    const r = await env.DB.prepare('INSERT INTO posts (board_id, title, body, author_name, author_email, approved, votes, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?) RETURNING id').bind(b.id, title, body, name, email, approved, now()).first();
    await env.DB.prepare('INSERT OR IGNORE INTO votes (post_id, voter, created_at) VALUES (?, ?, ?)').bind(r.id, vid.id, now()).run();
    return json({ ok: true, id: r.id, pending: !approved }, 201, vid.set ? { 'set-cookie': vid.set } : {});
  }
  if ((m = p.match(/^\/api\/public\/posts\/(\d+)\/follow$/)) && M === 'POST') {
    if (!sameOrigin(req)) return err(403, 'Cross-site request blocked');
    if (!(await rateLimit(env, `follow:${clientIp(req)}`, 20, 3600))) return err(429, 'Too many requests from this network. Try again later.');
    const x = await readJson(req);
    const email = v.email(x.email);
    const post = await env.DB.prepare("SELECT id FROM posts WHERE id = ? AND approved = 1 AND status NOT IN ('done','closed')").bind(Number(m[1])).first();
    if (!post) return err(404, 'This idea is not open for updates');
    await env.DB.prepare('INSERT OR IGNORE INTO followers (post_id, email, created_at) VALUES (?, ?, ?)').bind(post.id, email.toLowerCase(), now()).run();
    return json({ ok: true });
  }
  if ((m = p.match(/^\/api\/public\/posts\/(\d+)\/vote$/)) && M === 'POST') {
    if (!sameOrigin(req)) return err(403, 'Cross-site request blocked');
    if (!(await rateLimit(env, `vote:${clientIp(req)}`, 120, 3600))) return err(429, 'Too many votes from this network. Try again later.');
    const post = await env.DB.prepare('SELECT id FROM posts WHERE id = ? AND approved = 1').bind(Number(m[1])).first();
    if (!post) return err(404, 'Idea not found');
    const vid = voterId(req);
    const had = await env.DB.prepare('DELETE FROM votes WHERE post_id = ? AND voter = ? RETURNING post_id').bind(post.id, vid.id).first();
    if (!had) await env.DB.prepare('INSERT INTO votes (post_id, voter, created_at) VALUES (?, ?, ?)').bind(post.id, vid.id, now()).run();
    const r = await env.DB.prepare('UPDATE posts SET votes = (SELECT COUNT(*) FROM votes WHERE post_id = ?) WHERE id = ? RETURNING votes').bind(post.id, post.id).first();
    return json({ ok: true, voted: !had, votes: r.votes }, 200, vid.set ? { 'set-cookie': vid.set } : {});
  }

  // ---- Owner dashboard API ----
  if (p === '/api/overview' && M === 'GET') {
    const u = await auth(env, req);
    const boards = (await env.DB.prepare(`SELECT b.id, b.name, b.slug, (SELECT COUNT(*) FROM posts WHERE board_id = b.id) ideas,
      (SELECT COUNT(*) FROM posts WHERE board_id = b.id AND approved = 0) pending, (SELECT COALESCE(SUM(votes),0) FROM posts WHERE board_id = b.id) votes
      FROM boards b WHERE b.user_id = ? ORDER BY b.id`).bind(u.id).all()).results;
    const top = (await env.DB.prepare(`SELECT p.id, p.title, p.votes, p.status, b.id board_id, b.name board FROM posts p JOIN boards b ON b.id = p.board_id
      WHERE b.user_id = ? AND p.approved = 1 AND p.status IN ('open','planned','progress') ORDER BY p.votes DESC LIMIT 8`).bind(u.id).all()).results;
    const shipped = await env.DB.prepare(`SELECT COUNT(*) c FROM changelog c JOIN boards b ON b.id = c.board_id WHERE b.user_id = ?`).bind(u.id).first();
    return json({ boards, top, shipped: shipped.c, limits: lim(u.plan) });
  }
  if (p === '/api/boards' && M === 'GET') {
    const u = await auth(env, req);
    return json({ boards: (await env.DB.prepare('SELECT * FROM boards WHERE user_id = ? ORDER BY id').bind(u.id).all()).results, limits: lim(u.plan) });
  }
  if (p === '/api/boards' && M === 'POST') {
    const u = await auth(env, req);
    const c = await env.DB.prepare('SELECT COUNT(*) c FROM boards WHERE user_id = ?').bind(u.id).first();
    if (c.c >= lim(u.plan).boards) return err(402, `Your plan allows ${lim(u.plan).boards} board${lim(u.plan).boards > 1 ? 's' : ''}. Upgrade to add more.`);
    const b = await readJson(req);
    const d = boardInput(b, u.plan);
    const slug = await freeSlug(env, b.slug || d.name);
    const row = await env.DB.prepare('INSERT INTO boards (user_id, slug, name, description, require_approval, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
      .bind(u.id, slug, d.name, d.description, d.require_approval, now()).first();
    return json({ board: row }, 201);
  }
  if ((m = p.match(/^\/api\/boards\/(\d+)$/))) {
    const u = await auth(env, req);
    const b = await ownBoard(env, u, Number(m[1]));
    if (M === 'GET') return json({ board: b });
    if (M === 'PATCH') {
      const x = await readJson(req);
      const d = boardInput({ ...b, ...x }, u.plan);
      const slug = x.slug && x.slug !== b.slug ? await freeSlug(env, x.slug, b.id) : b.slug;
      await env.DB.prepare('UPDATE boards SET name = ?, description = ?, require_approval = ?, slug = ? WHERE id = ?').bind(d.name, d.description, d.require_approval, slug, b.id).run();
      return json({ board: await ownBoard(env, u, b.id) });
    }
    if (M === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM votes WHERE post_id IN (SELECT id FROM posts WHERE board_id = ?)').bind(b.id),
        env.DB.prepare('DELETE FROM posts WHERE board_id = ?').bind(b.id),
        env.DB.prepare('DELETE FROM changelog WHERE board_id = ?').bind(b.id),
        env.DB.prepare('DELETE FROM boards WHERE id = ?').bind(b.id),
      ]);
      return json({ ok: true });
    }
  }
  if ((m = p.match(/^\/api\/boards\/(\d+)\/posts$/)) && M === 'GET') {
    const u = await auth(env, req);
    const b = await ownBoard(env, u, Number(m[1]));
    const rows = (await env.DB.prepare('SELECT * FROM posts WHERE board_id = ? ORDER BY approved ASC, votes DESC, id DESC LIMIT 1000').bind(b.id).all()).results;
    return json({ posts: rows, statuses: STATUSES });
  }
  if ((m = p.match(/^\/api\/boards\/(\d+)\/export\.csv$/)) && M === 'GET') {
    const u = await auth(env, req);
    const b = await ownBoard(env, u, Number(m[1]));
    if (u.plan === 'free') return err(402, 'CSV export is on the Pro plan');
    const rows = (await env.DB.prepare('SELECT * FROM posts WHERE board_id = ? ORDER BY votes DESC LIMIT 20000').bind(b.id).all()).results;
    return new Response(toCsv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${b.slug}-ideas.csv"` } });
  }
  if ((m = p.match(/^\/api\/posts\/(\d+)$/))) {
    const u = await auth(env, req);
    const post = await env.DB.prepare('SELECT p.* FROM posts p JOIN boards b ON b.id = p.board_id WHERE p.id = ? AND b.user_id = ?').bind(Number(m[1]), u.id).first();
    if (!post) return err(404, 'Idea not found');
    if (M === 'PATCH') {
      const x = await readJson(req);
      const status = x.status === undefined ? post.status : String(x.status);
      if (!STATUSES[status]) return err(400, 'Unknown status');
      const title = x.title === undefined ? post.title : v.str(x.title, 'Title', 3, 120);
      const reply = x.reply === undefined ? post.reply : v.optStr(x.reply, 2000) || null;
      const approved = x.approved === undefined ? post.approved : x.approved ? 1 : 0;
      await env.DB.prepare('UPDATE posts SET status = ?, title = ?, reply = ?, approved = ? WHERE id = ?').bind(status, title, reply, approved, post.id).run();
      if (status === 'done' && post.status !== 'done') {
        const board = await env.DB.prepare('SELECT * FROM boards WHERE id = ?').bind(post.board_id).first();
        ctx.waitUntil(notifyShipped(env, board, [post.id], url.origin).catch((e) => log({ level: 'warn', msg: 'ship notify failed', e: e.message })));
      }
      return json({ post: await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(post.id).first() });
    }
    if (M === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM votes WHERE post_id = ?').bind(post.id), env.DB.prepare('DELETE FROM followers WHERE post_id = ?').bind(post.id), env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(post.id)]);
      return json({ ok: true });
    }
  }
  if ((m = p.match(/^\/api\/boards\/(\d+)\/changelog$/))) {
    const u = await auth(env, req);
    const b = await ownBoard(env, u, Number(m[1]));
    if (M === 'GET') return json({ entries: (await env.DB.prepare('SELECT * FROM changelog WHERE board_id = ? ORDER BY created_at DESC').bind(b.id).all()).results });
    if (M === 'POST') {
      const x = await readJson(req);
      const row = await env.DB.prepare('INSERT INTO changelog (board_id, title, body, created_at) VALUES (?, ?, ?, ?) RETURNING *').bind(b.id, v.str(x.title, 'Title', 1, 120), v.str(x.body, 'What changed', 1, 5000), now()).first();
      if (Array.isArray(x.done_ids) && x.done_ids.length) {
        const ids = x.done_ids.map(Number).filter(Number.isInteger).slice(0, 50);
        const fresh = ids.length ? (await env.DB.prepare(`SELECT id FROM posts WHERE board_id = ? AND status != 'done' AND id IN (${ids.map(() => '?').join(',')})`).bind(b.id, ...ids).all()).results.map((r) => r.id) : [];
        ctx.waitUntil(notifyShipped(env, b, fresh, url.origin).catch((e) => log({ level: 'warn', msg: 'ship notify failed', e: e.message })));
        await env.DB.batch(ids.map((id) => env.DB.prepare("UPDATE posts SET status = 'done' WHERE id = ? AND board_id = ?").bind(id, b.id)));
      }
      return json({ entry: row }, 201);
    }
  }
  if ((m = p.match(/^\/api\/changelog\/(\d+)$/)) && M === 'DELETE') {
    const u = await auth(env, req);
    const r = await env.DB.prepare('DELETE FROM changelog WHERE id = ? AND board_id IN (SELECT id FROM boards WHERE user_id = ?) RETURNING id').bind(Number(m[1]), u.id).first();
    return r ? json({ ok: true }) : err(404, 'Entry not found');
  }
  return null;
}

const product = {
  name: 'Sujhav',
  PLANS,
  route,
  async cleanup(env) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 86400),
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    ]);
    log({ msg: 'cleanup done' });
  },
  async usage(env, u) {
    const b = await env.DB.prepare('SELECT COUNT(*) c FROM boards WHERE user_id = ?').bind(u.id).first();
    const p = await env.DB.prepare('SELECT COUNT(*) c FROM posts p JOIN boards b ON b.id = p.board_id WHERE b.user_id = ?').bind(u.id).first();
    return [{ label: 'Boards', used: b.c, limit: lim(u.plan).boards }, { label: 'Ideas', used: p.c, limit: lim(u.plan).posts }];
  },
  async adminStats(env) {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM boards) b, (SELECT COUNT(*) FROM posts WHERE created_at > ?) p, (SELECT COUNT(*) FROM votes WHERE created_at > ?) v').bind(now() - 86400, now() - 86400).first();
    return [{ label: 'Boards', value: c.b }, { label: 'Ideas 24h', value: c.p }, { label: 'Votes 24h', value: c.v }];
  },
  async deleteUserData(env, uid) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM votes WHERE post_id IN (SELECT p.id FROM posts p JOIN boards b ON b.id = p.board_id WHERE b.user_id = ?)').bind(uid),
      env.DB.prepare('DELETE FROM posts WHERE board_id IN (SELECT id FROM boards WHERE user_id = ?)').bind(uid),
      env.DB.prepare('DELETE FROM changelog WHERE board_id IN (SELECT id FROM boards WHERE user_id = ?)').bind(uid),
      env.DB.prepare('DELETE FROM boards WHERE user_id = ?').bind(uid),
    ]);
  },
};
export default makeHandler(product);
