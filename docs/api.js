/**
 * daily-cockpit — google.script.run の代わり（GitHub Pages 版 2026-09-29）
 *
 * index.html の Store は GAS 時代のまま google.script.run を呼ぶ。ここでそれを
 * Cloudflare Worker への fetch に差し替える。Store 側は1行も変えなくてよい。
 *
 *   ・合言葉は初回だけ聞いて、この端末の localStorage に覚える（dc.key）
 *   ・401（合言葉違い）なら忘れて聞き直し、1回だけやり直す
 *   ・?mock=1 を付けて開くと何もしない（index.html のダミーデータで動く）
 */
(function () {
  var API_BASE = 'https://daily-cockpit-api.nagi-life-5s.workers.dev';   /* デプロイ後に書き換える */

  if (/[?&]mock=1\b/.test(location.search)) return;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }

  var asking = null;   /* 入力欄は1つだけ。同時に走る通信は同じ答えを待つ */

  /* window.prompt は使えないブラウザ（Orca の内蔵ブラウザなど）があるので、入力欄をページ内に出す */
  function askKey(message) {
    if (asking) return asking;
    asking = new Promise(function (resolve, reject) {
      var wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.5)';
      wrap.innerHTML =
        '<form role="dialog" aria-modal="true" aria-labelledby="dcKeyLabel" style="width:100%;max-width:360px;padding:20px;border-radius:12px;background:#fff;color:#222;box-shadow:0 10px 40px rgba(0,0,0,.3)">' +
          '<label id="dcKeyLabel" for="dcKeyInput" style="display:block;margin-bottom:12px;font-size:15px"></label>' +
          '<input id="dcKeyInput" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" style="box-sizing:border-box;width:100%;padding:10px;font-size:16px;border:1px solid #bbb;border-radius:8px;background:#fff;color:#222">' +
          '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">' +
            '<button type="button" data-cancel style="padding:8px 14px;border:1px solid #bbb;border-radius:8px;background:#fff;color:#222;cursor:pointer">キャンセル</button>' +
            '<button type="submit" style="padding:8px 18px;border:0;border-radius:8px;background:#2B333C;color:#fff;cursor:pointer">OK</button>' +
          '</div>' +
        '</form>';
      wrap.querySelector('label').textContent = message;
      var input = wrap.querySelector('input');
      function close() { wrap.remove(); asking = null; }
      function cancel() { close(); reject(new Error('合言葉が入力されていません。再読み込みしてください')); }
      wrap.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault();
        var k = input.value.trim();
        if (!k) { input.focus(); return; }
        lsSet('dc.key', k);
        close();
        resolve(k);
      });
      wrap.querySelector('[data-cancel]').addEventListener('click', cancel);
      wrap.addEventListener('keydown', function (e) {
        e.stopPropagation();   /* 画面側のキー操作（矢印で日付移動など）に渡さない */
        if (e.key === 'Escape' && !e.isComposing) cancel();
      });
      document.body.appendChild(wrap);
      input.focus();
    });
    return asking;
  }

  function getKey(retried) {
    var k = (lsGet('dc.key') || '').trim();
    if (k) return Promise.resolve(k);
    return askKey(retried ? '合言葉が違うようです。もう一度入力してください' : 'daily-cockpit の合言葉を入力してください');
  }

  var SLOW_WRITES = { updateTasks: 1, updateOrders: 1, setLessonSeqs: 1 };   /* まとめて書くものは長く待つ */
  function limitMs(fn) {
    if (SLOW_WRITES[fn]) return 90000;
    return /^(update|create|delete|check|set|answer|request)/.test(fn) ? 20000 : 40000;
  }
  function call(fn, args, retried, meta) {
    var base = lsGet('dc.apiBase') || API_BASE;
    return getKey(retried).then(function (key) {
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = ctl && setTimeout(function () { ctl.abort(); }, limitMs(fn));
      var done = function () { if (timer) clearTimeout(timer); };
      return fetch(base + '/api/' + fn, {
        method: 'POST',
        signal: ctl ? ctl.signal : undefined,
        headers: { 'Content-Type': 'application/json', 'X-Cockpit-Key': encodeURIComponent(key)  /* 日本語の合言葉でも送れるように */ },
        body: JSON.stringify(Object.assign({ args: args }, meta || {}))
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (js) {
          if (res.status === 401 && !retried) {
            if (lsGet('dc.key') === key) lsSet('dc.key', null);   /* 入れ直した新しい合言葉は消さない */
            return call(fn, args, true, meta);
          }
          if (!res.ok) throw new Error(js.error || ('通信エラー (' + res.status + ')'));
          return js.result;
        });
      }).then(function (r) { done(); return r; }, function (e) {
        done();
        throw ctl && ctl.signal.aborted ? new Error('返事がありません（通信を打ち切りました）') : e;
      });
    });
  }

  function runner(ok, ng, meta) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { return runner(f, ng, meta); };
        if (name === 'withFailureHandler') return function (f) { return runner(ok, f, meta); };
        if (name === 'withMeta') return function (m) { return runner(ok, ng, m); };
        if (typeof name !== 'string') return undefined;
        return function () {
          var args = Array.prototype.slice.call(arguments);
          call(name, args, false, meta).then(
            function (r) { if (ok) ok(r); },
            function (e) { if (ng) ng(e); else console.error(e); }
          );
        };
      }
    });
  }

  window.google = { script: { run: runner(null, null) } };
})();
