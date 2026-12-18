/* GTDタブ（2026-12-18）。PROJECT と TASK のボード1枚。
   上の段 FOCUS＝自分の手でやる／下の段 AUTOPILOT＝AIに任せている。右へ動かすと進み、上下に動かすと担当が替わる。
   ★今は【見本のデータ】で動く（Notion にも Orca にもつないでいない）。本物につなぐのは次の段階。
   index.html の $ / showToast / state / openCheck / checkCount / withTransition / refresh を使う */
(function () {
  'use strict';
  var NAME = { bukiya: 'ブキヤさん', gt: 'ジーティーくん', post: 'ポストちゃん', labo: 'ラボくん', koyomi: 'こよみさん', slide: 'スライドくん',
               michirube: 'ミチルベさん', tayori: 'たよりくん', kokoro: 'こころさん', koban: 'こばんくん', mogumogu: 'もぐもぐさん', antenna: 'アンテナくん', kodama: 'こだまさん' };
  var NOIMG = { slide: 1 };   /* イラストがまだ無い担当は頭文字で出す */
  var COLS = ['INBOX', 'TODAY', 'DOING', 'REVIEW', 'WAITING', 'DONE'];
  var PJ = {
    '引越し': { c: 'p0', k: 'プライベート', goal: '年内に新居で暮らせる状態にする', all: 14, done: 8 },
    '理科': { c: 'p1', k: '仕事', goal: '3学期の授業とリカリアの準備をそろえる', all: 11, done: 6 },
    '学級': { c: 'p2', k: '仕事', goal: '3年生を気持ちよく送り出す', all: 9, done: 5 },
    'コックピット': { c: 'p3', k: 'プライベート', goal: 'AIとタスクの今がひと目で分かる画面にする', all: 4, done: 1 },
    '家計': { c: 'p4', k: 'プライベート', goal: '子どもの口座づくりを終える', all: 3, done: 2 },
    'ICT': { c: 'p5', k: '仕事', goal: '端末の台帳を1つにまとめる', all: 5, done: 2 },
    '年賀状': { c: 'p5', k: 'プライベート', goal: '', all: 2, done: 2 }
  };
  function svg(p) { return '<svg viewBox="0 0 16 16" aria-hidden="true">' + p + '</svg>'; }
  var BARS = svg('<path d="M5.8 4v8M10.2 4v8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>');
  var MARK = {
    run: svg('<path d="M5 3.5v9l7.5-4.5z" fill="#fff"/>'),
    ask: svg('<path d="M3 3.5h10v7H8l-3 2.5v-2.5H3z" fill="#fff"/><path d="M6 7h.01M8 7h.01M10 7h.01" stroke="#b8700a" stroke-width="1.6" stroke-linecap="round"/>'),
    wait: svg('<path d="M4.5 3h7M4.5 13h7M5.5 3c0 3 5 4 5 10M10.5 3c0 3-5 4-5 10" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/>'),
    stop: BARS, pause: BARS,
    check: svg('<path d="M4 8.5l2.8 2.8L12.2 5" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>'),
    today: svg('<circle cx="8" cy="8" r="3" fill="#fff"/><path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>')
  };

  var T, S = { stale: false, filter: 'すべて', sel: null, view: 'ALL', cur: 'DOING', open: null, menu: null, pick: null };
  var prev = {}, drag = null, wired = false;

  function sample() {
    function t(id, col, n, p, o) {
      var b = { id: id, col: col, n: n, p: p, who: 'me', g: '', a: '', b: '', y: '', due: '', kind: '▶次にやること', st: '', tm: '', days: 0, paused: false, notask: false };
      for (var k in (o || {})) b[k] = o[k];
      return b;
    }
    return [
      t(1, 'INBOX', '年賀状の宛名を確認する', '引越し'),
      t(3, 'TODAY', 'ガスの開栓を予約する', '引越し', { y: '2026-12-18', due: '2026-12-20', a: 'ガス会社に連絡し、開栓の日を決める', b: '日時が決まったら', g: 'ガスだけ手続きが残っている' }),
      t(4, 'TODAY', '合同理科を相談する', '理科', { y: '2026-12-18', a: '合同理科を今後も時間割に入れてよいか相談する', b: 'どちらか決まったら' }),
      t(7, 'DOING', '学級の掲示を作り直す', '学級', { g: '下書きまで。色は未決定', paused: true }),
      t(11, 'WAITING', '分岐水栓の返事', '引越し', { g: '審査のあとに返事する約束', kind: '☎連絡待ち' }),
      t(5, 'DOING', '個別用の問題を入れる', '理科', { who: 'labo', st: 'run', tm: '動いている・12分', g: '計算の問題を作っている', due: '2026-12-25' }),
      t(6, 'DOING', 'GTDタブを作る', 'コックピット', { who: 'bukiya', st: 'run', tm: '動いている・3分', g: 'ボードを本番に組み込んでいる' }),
      t(8, 'REVIEW', '交流大会の扱い', '学級', { who: 'post', st: 'ask', tm: '返事待ち・5時間', g: '直す先の予定はどれですか？' }),
      t(9, 'REVIEW', '冬休みの予定表', '学級', { who: 'koyomi', st: 'check', tm: '仕上がりの確認待ち・40分', g: '下書きの日付を見てほしい' }),
      t(12, 'WAITING', 'NISAの口座づくり', '家計', { who: 'gt', st: 'wait', tm: 'ほかを待っている・12/9から', days: 9, g: '楽天の審査を待っている', kind: '☎連絡待ち' }),
      t(15, 'WAITING', 'メールの仕分け', '', { who: 'post', st: 'stop', tm: '止まっている・2時間', g: '動きも質問もない', notask: true }),
      t(13, 'DONE', '週報を入れる', '学級', { who: 'koyomi' }),
      t(14, 'DONE', '保育園の準備', '引越し')
    ];
  }
  T = sample();

  function E(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function root() { return document.getElementById('gtd-root'); }
  function q(s) { return root().querySelector(s); }
  function byId(id) { for (var i = 0; i < T.length; i++) if (T[i].id === id) return T[i]; return null; }
  function isPhone() { return window.matchMedia('(max-width:700px)').matches; }
  function mark(k, tip) { return '<span class="i i-' + k + '" role="img" tabindex="0" aria-label="' + tip + '" data-tip="' + tip + '">' + MARK[k] + '</span>'; }
  function face(w) { return NOIMG[w] ? '<span class="noimg">' + NAME[w].charAt(0) + '</span>' : '<img src="chara/' + w + '.jpg" alt="' + NAME[w] + '">'; }
  function avatar(t) {
    var st = S.stale ? '' : t.st;
    return '<span class="av ' + (st === 'run' ? 'glow' : '') + '" data-tip="' + NAME[t.who] + (st ? '／' + t.tm : '') + '" tabindex="0">' + face(t.who) +
      (st ? '<span class="i i-' + st + '" role="img" aria-label="' + t.tm + '">' + MARK[st] + '</span>' : '') + '</span>';
  }
  function vis(p) { return !p || S.filter === 'すべて' || PJ[p].k === S.filter; }
  function shown(t) { return vis(t.p) && (!S.sel || t.p === S.sel); }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8)); }
  function moves(t) {
    return '<div class="menu">' + COLS.filter(function (c) { return c !== t.col; }).map(function (c) { return '<button data-to="' + c + '">' + c + '</button>'; }).join('') +
      '<button data-golane="' + (t.who === 'me' ? 'auto' : 'focus') + '">' + (t.who === 'me' ? '↓ AUTOPILOT' : '↑ FOCUS') + '</button></div>';
  }
  function card(t) {
    var st = S.stale ? '' : t.st;
    var note = ['DOING', 'REVIEW', 'WAITING'].indexOf(t.col) >= 0 && t.g && !(S.stale && t.notask) ? '<p>' + E(t.g) + '</p>' : '';
    var cal = t.due ? '<span class="cal" role="img" tabindex="0" aria-label="期限 ' + md(t.due) + '" data-tip="期限 ' + md(t.due) + '"><s>' + (+t.due.slice(5, 7)) + '</s><b>' + (+t.due.slice(8)) + '</b></span>' : '';
    var dots = st === 'wait' && t.days ? '<span class="dots" role="img" tabindex="0" aria-label="' + t.days + '日待っている" data-tip="' + t.days + '日待っている">' + new Array(t.days + 1).join('<i></i>') + '</span>' : '';
    return '<div class="k ' + (st === 'ask' ? 'ask ' : '') + (st === 'stop' ? 'stop ' : '') + (t.notask ? 'notask' : '') + '" data-id="' + t.id + '" draggable="' + (!isPhone() && !t.notask) + '">' +
      '<div class="r"><button class="nm">' + E(t.n) + '</button>' + (t.who !== 'me' ? avatar(t) : '') + '</div>' + note +
      '<div class="m">' + (t.p ? '<span class="tag ' + PJ[t.p].c + '">' + t.p + '</span>' : '<span class="tag p5">タスクなし</span>') + cal + dots +
      (t.paused ? mark('pause', '中断中') : '') + (t.notask ? '' : '<button class="mv" aria-label="移す">▶</button>') + '</div>' +
      (S.menu === t.id ? moves(t) : '') + '</div>';
  }

  function render() {
    var R = root(); if (!R) return;
    if (!wired) wire(R);
    var before = {};
    [].forEach.call(R.querySelectorAll('.k'), function (e) { var r = e.getBoundingClientRect(); if (r.width) before[e.dataset.id] = r; });
    var names = Object.keys(PJ).filter(vis);
    function openOf(p) { return T.filter(function (t) { return t.p === p && t.col !== 'DONE'; }); }
    var active = names.filter(function (p) { return T.some(function (t) { return t.p === p && ['TODAY', 'DOING', 'REVIEW'].indexOf(t.col) >= 0; }); });
    var idle = names.filter(function (p) { return active.indexOf(p) < 0; });
    var ord = ['REVIEW', 'DOING', 'TODAY', 'INBOX', 'WAITING'];
    function next(p) { return openOf(p).sort(function (a, b) { return ord.indexOf(a.col) - ord.indexOf(b.col); })[0]; }
    function n(k) { return T.filter(function (t) { return t.st === k; }).length; }
    var info = '';
    if (S.sel) {
      var pq = PJ[S.sel], pr = Math.round(pq.done / pq.all * 100);
      info = '<div class="pinfo"><span class="tag ' + pq.c + '">' + S.sel + '</span>　' + (pq.goal ? 'GOAL：' + E(pq.goal) : 'GOALは未記入') +
        '<div class="bar"><i style="width:' + pr + '%"></i></div>' + pq.done + '/' + pq.all + '　<button class="link" data-more="1">詳しく見る</button></div>';
    }
    var count = {};
    function list(c, me) {
      return T.filter(function (t) { return shown(t) && t.col === c && (t.who === 'me') === me; })
        .sort(function (a, b) { return (a.due || '9').localeCompare(b.due || '9'); });
    }
    COLS.forEach(function (c) {
      count[c] = T.filter(function (t) { return shown(t) && t.col === c && (S.view === 'ALL' || (t.who === 'me') === (S.view === 'FOCUS')); }).length;
    });
    function lane(k, label, me) {
      return '<div class="row lane ' + k + '"><div class="lb">' + (me ? '<img src="chara/nagira-face.png" alt="自分">' : '') + '<span class="en">' + label + '</span></div>' + COLS.map(function (c) {
        return '<div class="cell ' + (S.cur === c ? 'cur' : '') + '" data-col="' + c + '" data-lane="' + k + '">' + list(c, me).map(card).join('') + '</div>';
      }).join('') + '</div>';
    }
    function seg(items, key, curv) {
      return '<span class="seg">' + items.map(function (f) { return '<button data-' + key + '="' + f + '" aria-pressed="' + (curv === f) + '">' + f + '</button>'; }).join('') + '</span>';
    }
    var fresh = S.stale ? '12分前の情報。今の状態は分かりません' : '1分前の情報';
    var nc = (typeof checkCount === 'function') ? checkCount() : 0;
    var layer = R.querySelector('.layer');
    var html =
      '<div class="pane"><div class="sh"><h4 class="en">PROJECT</h4>' + seg(['すべて', '仕事', 'プライベート'], 'fl', S.filter) +
      '<span class="sample" data-tip="今は見本のデータです。本物のタスクとAIの状態には、まだつないでいません" tabindex="0">見本のデータ</span><span class="ln"></span><div class="s">' +
      (nc ? '<button class="chk" data-check="1">AIからの確認 ' + nc + '件</button>' : '') +
      (S.stale ? '' : '<span>' + mark('ask', '返事待ち') + '<b>' + n('ask') + '</b></span><span>' + mark('run', '動いている') + '<b>' + n('run') + '</b></span><span>' + mark('stop', '止まっている') + '<b>' + n('stop') + '</b></span>') +
      '<span>' + mark('today', '今日やる') + '<b>' + T.filter(function (t) { return t.col === 'TODAY'; }).length + '</b></span>' +
      '<span class="fresh ' + (S.stale ? 'old' : '') + '" role="img" tabindex="0" aria-label="' + fresh + '" data-tip="' + fresh + '"></span></div></div>' +
      '<div class="ps">' + active.map(function (p) {
        return '<button class="pj" data-pj="' + p + '" aria-pressed="' + (S.sel === p) + '"><span class="tag ' + PJ[p].c + '">' + p + '</span>' + (next(p) ? E(next(p).n) : '') + '</button>';
      }).join('') + '</div>' + info +
      '<details><summary>止まっている（' + idle.length + '）</summary><ul class="rows">' + idle.map(function (p) {
        return '<li><button class="link" data-pj="' + p + '">' + p + '</button>' + (openOf(p).length ? '' : '<span class="none">未完了なし</span>') + '</li>';
      }).join('') + '</ul></details></div>' +
      '<div class="pane"><div class="sh"><h4 class="en">TASK</h4><span class="ln"></span>' + seg(['ALL', 'FOCUS', 'AUTOPILOT'], 'view', S.view) + '</div>' +
      '<div class="tabs">' + COLS.map(function (c) { return '<button class="en" data-tab="' + c + '" aria-pressed="' + (S.cur === c) + '">' + c + ' ' + count[c] + '</button>'; }).join('') + '</div>' +
      '<div class="x"><div class="tb"><div class="row hd"><span></span>' + COLS.map(function (c) {
        return '<span class="en">' + c + '<em class="' + (c in prev && prev[c] !== count[c] ? 'flash' : '') + '">' + count[c] + '</em></span>';
      }).join('') + '</div>' + (S.view !== 'AUTOPILOT' ? lane('focus', 'FOCUS', true) : '') + (S.view !== 'FOCUS' ? lane('auto', 'AUTOPILOT', false) : '') + '</div></div>' +
      '<details><summary>明日以降の予定（3）</summary><ul class="rows"><li>12/19　新居の採寸</li><li>12/22　所見を見直す</li><li>12/26　鍵を受け取る</li></ul></details>' +
      '<details><summary>いつかやる（2）</summary><ul class="rows"><li>写真の整理</li><li>理科室の掲示を増やす</li></ul></details></div>';
    var main = R.querySelector('.gmain');
    if (!main) { R.innerHTML = '<div class="gmain"></div><div class="layer"></div>'; main = R.querySelector('.gmain'); }
    main.innerHTML = html;
    prev = count;
    if (!window.matchMedia('(prefers-reduced-motion:reduce)').matches && main.animate) {
      [].forEach.call(R.querySelectorAll('.k'), function (e) {
        var a = before[e.dataset.id], b = e.getBoundingClientRect();
        if (!a || !b.width) return;
        var x = a.left - b.left, y = a.top - b.top;
        if (Math.abs(x) + Math.abs(y) < 2) return;
        e.animate([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }], { duration: 550, easing: 'cubic-bezier(.3,.8,.3,1)' });
      });
    }
    drawLayer();
    if (typeof udeSay === 'function') udeSay();
  }

  function drawLayer() {
    var L = q('.layer'); if (!L) return;
    if (S.pick) {
      L.innerHTML = '<div class="veil"></div><div class="dlg" role="dialog" aria-label="どのAIに任せるか"><button class="close">やめる</button><h5>どのAIに任せますか</h5>' +
        '<div>担当が替わるだけで、AIへの依頼は出ません。</div><div class="pick">' + Object.keys(NAME).map(function (w) { return '<button data-ai="' + w + '">' + face(w) + NAME[w] + '</button>'; }).join('') + '</div></div>';
      return;
    }
    if (!S.open) { L.innerHTML = ''; return; }
    var t = byId(S.open);
    if (!t) { S.open = null; L.innerHTML = ''; return; }
    if (t.notask) {
      L.innerHTML = '<div class="veil"></div><div class="dlg" role="dialog"><button class="close">閉じる</button><h5>' + E(t.n) + '</h5><p>' + E(t.g) + '</p><div>' +
        NAME[t.who] + (S.stale ? '' : '・' + t.tm) + '。タスクのない仕事なので、ここでは変えられません。</div></div>';
      return;
    }
    function sl(k, o, v) { return '<select data-k="' + k + '">' + o.map(function (x) { return '<option value="' + x[0] + '" ' + (x[0] === v ? 'selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>'; }
    var whoOpts = [['me', '自分']].concat(Object.keys(NAME).map(function (w) { return [w, NAME[w]]; }));
    L.innerHTML = '<div class="veil"></div><div class="dlg" role="dialog" aria-label="' + E(t.n) + '"><button class="close">閉じる</button><h5>' + E(t.n) + '</h5>' +
      (isPhone() ? '<label>移す</label>' + moves(t) : '') +
      '<label>やること</label><textarea data-k="a" rows="2">' + E(t.a) + '</textarea><label>終わり</label><textarea data-k="b" rows="1">' + E(t.b) + '</textarea><label>現状</label><textarea data-k="g" rows="2">' + E(t.g) + '</textarea>' +
      '<div class="g2"><div><label>予定</label><input type="date" data-k="y" value="' + t.y + '"></div><div><label>期限</label><input type="date" data-k="due" value="' + t.due + '"></div>' +
      '<div><label>種別</label>' + sl('kind', ['▶次にやること', '☎連絡待ち', '💡いつかやる'].map(function (x) { return [x, x]; }), t.kind) + '</div>' +
      '<div><label>プロジェクト</label>' + sl('p', Object.keys(PJ).map(function (x) { return [x, x]; }), t.p) + '</div>' +
      '<div><label>担当</label>' + sl('who', whoOpts, t.who) + '</div></div></div>';
  }

  function say(msg, undo) { if (typeof showToast === 'function') showToast(msg, undo ? function () { undo(); render(); } : undefined); }

  /* 右へ＝列、上下＝担当。who を渡すと担当も替える。期限は変えない */
  function move(id, col, who) {
    var t = byId(id); if (!t || t.notask) return;
    var cw = who && who !== t.who, cc = col && col !== t.col;
    S.menu = null;
    if (!cw && !cc) { render(); return; }
    var old = {}; for (var k in t) old[k] = t[k];
    if (cw) { t.who = who; t.st = ''; t.tm = ''; t.days = 0; }
    if (cc) {
      t.col = col; t.paused = false; t.st = ''; t.tm = ''; t.days = 0;
      if (col === 'TODAY') t.y = (typeof realToday === 'function') ? realToday() : t.y;
      if (col === 'INBOX') t.y = '';
      if (col === 'WAITING') t.kind = '☎連絡待ち'; else if (col === 'TODAY' || col === 'INBOX') t.kind = '▶次にやること';
    }
    render();
    say(cw ? '「' + t.n + '」の担当を' + (who === 'me' ? '自分' : NAME[who]) + 'へ' + (cc ? '、' + col + 'へ' : '') : '「' + t.n + '」が『' + col + '』へ',
      function () { for (var k2 in old) t[k2] = old[k2]; });
  }
  /* AUTOPILOT へは、どのAIかを選んでから */
  function toLane(id, lane, col) {
    var t = byId(id); if (!t) return;
    S.menu = null; S.open = null;
    if (lane === 'auto' && t.who === 'me') { S.pick = { id: id, col: col }; render(); return; }
    move(id, col, lane === 'focus' ? 'me' : t.who); render();
  }
  function tip(elm) {
    var R = root(), old = R.querySelector('.tip'); if (old) old.remove();
    if (!elm) return;
    var r = elm.getBoundingClientRect(), w = R.getBoundingClientRect(), d = document.createElement('div');
    d.className = 'tip'; d.textContent = elm.dataset.tip; R.appendChild(d);
    var half = d.offsetWidth / 2;
    d.style.left = Math.min(Math.max(r.left - w.left + r.width / 2, half + 4), w.width - half - 4) + 'px';
    d.style.top = (r.bottom - w.top + 4) + 'px';
  }

  function wire(R) {
    wired = true;
    R.addEventListener('mouseover', function (e) { tip(e.target.closest('[data-tip]')); });
    R.addEventListener('focusin', function (e) { tip(e.target.closest('[data-tip]')); });
    R.addEventListener('focusout', function () { tip(null); });
    R.addEventListener('click', function (e) {
      function c(s) { return e.target.closest(s); }
      var x, k;
      if ((x = c('[data-tip]'))) { tip(x); return; }
      tip(null);
      if (c('.veil,.close')) { S.open = S.pick = null; render(); return; }
      if ((x = c('[data-ai]'))) { var p = S.pick; S.pick = null; move(p.id, p.col, x.dataset.ai); render(); return; }
      if ((x = c('[data-golane]'))) { k = x.closest('.k'); toLane(k ? +k.dataset.id : S.open, x.dataset.golane); return; }
      if ((x = c('[data-to]'))) { k = x.closest('.k'); var id = k ? +k.dataset.id : S.open; S.open = null; move(id, x.dataset.to); return; }
      if (c('.dlg')) return;
      if (c('[data-check]')) { if (typeof openCheck === 'function') openCheck(); return; }
      if ((x = c('.mv'))) { var mid = +x.closest('.k').dataset.id; S.menu = S.menu === mid ? null : mid; render(); return; }
      if ((x = c('.k'))) { S.open = +x.dataset.id; drawLayer(); return; }
      if ((x = c('[data-pj]'))) { S.sel = S.sel === x.dataset.pj ? null : x.dataset.pj; render(); return; }
      if ((x = c('[data-fl]'))) { S.filter = x.dataset.fl; S.sel = null; render(); return; }
      if ((x = c('[data-view]'))) { S.view = x.dataset.view; render(); return; }
      if ((x = c('[data-tab]'))) { S.cur = x.dataset.tab; render(); return; }
      if (c('[data-more]')) say('詳しい画面は、本物のデータにつないでから開けるようにします');
    });
    R.addEventListener('change', function (e) {
      var k = e.target.dataset.k; if (!k) return;
      var t = byId(S.open); if (!t) return;
      t[k] = e.target.value;
      if (k === 'who') { t.st = ''; t.tm = ''; }
      render();
    });
    R.addEventListener('dragstart', function (e) { var k = e.target.closest('.k'); if (k) { tip(null); drag = +k.dataset.id; e.dataTransfer.setData('text/plain', String(drag)); } });
    R.addEventListener('dragover', function (e) { var k = e.target.closest('.cell'); if (k) { e.preventDefault(); k.classList.add('over'); } });
    R.addEventListener('dragleave', function (e) { var k = e.target.closest('.cell'); if (k && !k.contains(e.relatedTarget)) k.classList.remove('over'); });
    R.addEventListener('drop', function (e) {
      var k = e.target.closest('.cell'); if (!k) return;
      e.preventDefault(); k.classList.remove('over');
      var t = byId(drag); if (!t) return;
      if (k.dataset.lane === (t.who === 'me' ? 'focus' : 'auto')) move(drag, k.dataset.col); else toLane(drag, k.dataset.lane, k.dataset.col);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && (S.open || S.pick)) { S.open = S.pick = null; render(); } });
  }

  window.renderGtdTab = render;
  /* うでまるの帯に出すひとこと。見本のデータの間は何も言わない（本物でないことを言わせない） */
  window.gtdHeadline = function () { return ''; };
  /* 確認用（自動テストから使う） */
  window.GTD = { tasks: function () { return T; }, state: S, move: move, toLane: toLane, reset: function () { T = sample(); S.stale = false; S.sel = null; S.open = S.menu = S.pick = null; prev = {}; render(); } };
})();
