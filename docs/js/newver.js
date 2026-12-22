/* ==== 「新しい版があります」の案内（2026-12-23）
   開いたままの画面は古い版のままになるので、画面に戻ってきたときと30分ごとに、
   公開中の index.html の日時（Last-Modified）だけを確かめる。公開のたびに GitHub Pages が付け直すので、番号の書き直しは要らない。
   読み直すのは、押したときだけ。確かめられないとき（電波がないなど）は何も出さない。 */
(function () {
  'use strict';
  var mine = Date.parse(document.lastModified);    /* 今開いている画面の日時 */
  var bar = null, typed = [];

  function check() {
    if (bar || document.visibilityState !== 'visible' || !/^https?:$/.test(location.protocol)) return;
    fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      var now = r.ok ? Date.parse(r.headers.get('Last-Modified')) : NaN;
      if (now > mine + 1000) show();
    }).catch(function () {});
  }
  function show() {
    if (bar) return;
    bar = document.createElement('div');
    bar.className = 'toast newver';
    bar.setAttribute('role', 'status');
    var s = document.createElement('span'); s.textContent = '新しい版があります';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = '読み直す';
    b.addEventListener('click', function () { press(b); });
    bar.appendChild(s); bar.appendChild(b);
    document.body.appendChild(bar);
  }
  /* 打ち込んで、まだ画面に残っている文字があるか（保存して閉じた欄は数えない） */
  function unsaved() {
    return typed.some(function (e) { return e.isConnected && String(e.isContentEditable ? e.textContent : e.value).trim() !== ''; });
  }
  document.addEventListener('input', function (e) {
    var el = e.target;
    var text = el.isContentEditable || el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && (/^(text|number|url|email|tel)$/.test(el.type) || (/^(date|time)$/.test(el.type) && el.closest('.taskpicker'))));
    if (text && typed.indexOf(el) < 0) typed.push(el);
  }, true);

  function press(b) {
    if (unsaved() && !confirm('書きかけの文字があります。読み直すと消えます。\n読み直しますか？（先に保存するときは「キャンセル」）')) return;
    b.disabled = true;
    Store.flush(function () {                       /* 送っている途中の保存を先に終わらせる */
      /* 画面のファイルを取り直してから読み直す（?v= の直し忘れがあっても新しくなる。取れないときは読み直さない） */
      var urls = [location.href].concat([].map.call(document.querySelectorAll('script[src], link[rel="stylesheet"][href]'), function (e) { return e.src || e.href; })
        .filter(function (u) { return u.indexOf(location.origin + '/') === 0; }));
      Promise.all(urls.map(function (u) {
        return fetch(u, { cache: 'reload' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); });
      })).then(function () { location.reload(); }, function () {
        b.disabled = false;
        showToast('今は読み直せません。電波を確かめて、もう一度押してください');
      });
    });
  }
  document.addEventListener('visibilitychange', check);
  setInterval(check, 30 * 60000);
  window.NewVer = { check: check };
})();
