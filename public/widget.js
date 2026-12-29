/* Sujhav feedback button: <script src="https://sujhav.c2cv.com/widget.js" data-board="your-board" async></script> */
(function () {
  var s = document.currentScript; if (!s) return;
  var slug = s.getAttribute('data-board'); if (!slug) return;
  var origin = new URL(s.src).origin, color = s.getAttribute('data-color') || '#16a34a', label = s.getAttribute('data-label') || 'Feedback';
  var btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = label; btn.setAttribute('aria-haspopup', 'dialog');
  btn.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;background:' + color + ';color:#fff;border:0;border-radius:999px;padding:12px 18px;font:600 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);cursor:pointer';
  var wrap = null;
  function close() { if (wrap) { wrap.remove(); wrap = null; btn.focus(); } }
  btn.onclick = function () {
    if (wrap) return close();
    wrap = document.createElement('div');
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', label);
    wrap.style.cssText = 'position:fixed;right:18px;bottom:76px;z-index:2147483000;width:min(420px,calc(100vw - 36px));height:min(640px,calc(100vh - 110px));background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.25)';
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '\u00d7'; x.setAttribute('aria-label', 'Close');
    x.style.cssText = 'position:absolute;top:6px;right:8px;z-index:1;border:0;background:#fff;border-radius:50%;width:30px;height:30px;font:20px system-ui;cursor:pointer';
    x.onclick = close;
    var f = document.createElement('iframe'); f.src = origin + '/embed/b/' + encodeURIComponent(slug); f.title = label;
    f.style.cssText = 'width:100%;height:100%;border:0';
    wrap.appendChild(x); wrap.appendChild(f); document.body.appendChild(wrap);
  };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  (document.body ? Promise.resolve() : new Promise(function (r) { addEventListener('DOMContentLoaded', r); })).then(function () { document.body.appendChild(btn); });
})();
