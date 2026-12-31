/* GTDタブ（2026-12-18）。PROJECT と TASK のボード1枚。
   AUTOPILOT＝AIに任せている（上の段。件数が少なく、返事待ちをすぐ見たいので上。2026-12-18 本人の指摘で入れ替え）／FOCUS＝自分の手でやる（下の段）。右へ動かすと進み、上下に動かすと担当が替わる。
   ★タスクは本物（index.html の DUMMY_TASKS ＝ Notion の DB_TASK を読んだもの。?mock=1 のときだけ見本）。
     動かすと Store.updateTask で Notion に書く。期限は動かしても変えない。
   ★「AIの今」（動いている・返事待ち・ほかを待つ・止まっている の印、タスクのないAIの仕事）は Worker の getAiNow から読む。
     Mac の mac/ainow.py が3分おきに送る最新の1回分。10分以上古いときは印を出さない（分からないことは出さない）。
     見るだけで、ここから返事はしない（返事は Orca でする）。
     どのAIに任せたかは DB_TASK の「担当AI」（ボットの名前）。AUTOPILOT へ移すときに選ぶ。
   列の決め方:
     DONE    … status が Done で、完了日が今週（完了日が無ければ実施予定日で見る）
     REVIEW  … status が 確認待ち
     WAITING … タスク種別が ☎連絡待ち
     DOING   … status が In Progress か 中断
     TODAY   … 実施予定日が今日まで
     INBOX   … 実施予定日なし
     （実施予定日が明日以降のものと 💡いつかやる は下の一覧。📃資料 と 🗑ゴミ箱 は出さない）
   index.html の state / Store / DUMMY_TASKS / liveTask / taskSnap / restoreTask / settleSession / syncWeekTask /
   finishTask / openTaskEditor / showToast / realToday / jstIso を使う */
(function () {
  'use strict';
  var NAME = { bukiya: 'ブキヤさん', gt: 'ジーティーくん', post: 'ポストちゃん', labo: 'ラボくん', koyomi: 'こよみさん', slide: 'スライドくん',
               michirube: 'ミチルベさん', tayori: 'たよりくん', kokoro: 'こころさん', koban: 'こばんくん', mogumogu: 'もぐもぐさん', antenna: 'アンテナくん', kodama: 'こだまさん', udemaru: 'うでまる' };
  var NOIMG = { slide: 1 };   /* イラストがまだ無い担当は頭文字で出す */
  var COLS = ['INBOX', 'TODAY', 'DOING', 'REVIEW', 'WAITING', 'DONE'];
  var K_NEXT = '▶次に取るべき行動リスト', K_WAIT = '☎連絡待ち', K_SOME = '💡いつかやる・たぶんやる', K_DOC = '📃資料', K_TRASH = '🗑ゴミ箱';
  var ST_REVIEW = '確認待ち';
  function svg(p) { return '<svg viewBox="0 0 16 16" aria-hidden="true">' + p + '</svg>'; }
  var MARK = {
    run: svg('<path d="M5 3.5v9l7.5-4.5z" fill="#fff"/>'),
    pause: svg('<path d="M5.8 4v8M10.2 4v8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'),
    ask: svg('<path d="M3 3.5h10v7H8l-3 2.5v-2.5H3z" fill="#fff"/><path d="M6 7h.01M8 7h.01M10 7h.01" stroke="#b8700a" stroke-width="1.6" stroke-linecap="round"/>'),
    wait: svg('<path d="M4.5 3h7M4.5 13h7M5.5 3c0 3 5 4 5 10M10.5 3c0 3-5 4-5 10" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round"/>'),
    stop: svg('<path d="M5.8 4v8M10.2 4v8" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'),
    today: svg('<circle cx="8" cy="8" r="3" fill="#fff"/><path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>')
  };

  var S = { filter: 'すべて', sel: null, view: 'ALL', cur: 'TODAY', menu: null, pick: null, only: false, more: {}, cal: null };
  try { S.only = localStorage.getItem('dc.gtdOnly') === '1'; } catch (e) {}
  /* 多い列は先頭だけ出して、残りは押すと開く（下の AUTOPILOT の段が見えるように）。DONE はふだんたたんでおく */
  var CAP = { INBOX: 5, WAITING: 5, DONE: 0 };
  var NOW_COLS = ['TODAY', 'DOING', 'REVIEW'];   /* 「今日だけ」で出す列 */
  /* 3列（2026-12-24）：自分／AI：返事して・確認して／AI：今日の仕事。せまい画面の切り替えは S.cur を使う（TODAY=自分、REVIEW=返事して、DOING=AIの仕事） */
  var C3 = [['TODAY', 'me', '自分'], ['REVIEW', 'rv', '返事して'], ['DOING', 'ai', 'AIの仕事']];
  var C3CAP = 8;
  var prev = {}, drag = null, wired = false, pjAsked = false;

  function onScreen() { return state.mode === 'week' && state.gridMode === 'day'; }
  function dayT() { var v = state.selectedDate; return state.mode === 'week' && v && v > today() && v !== initialViewDate() ? v : today(); }   /* 土日に画面が翌月曜を出しているだけのときは、今日のまま */
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function root() { return document.getElementById('gtd-root'); }
  function all() { return (typeof DUMMY_TASKS !== 'undefined' && DUMMY_TASKS) ? DUMMY_TASKS : []; }
  function byId(id) { var a = all(); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function today() { return realToday(); }
  function weekStart() { return (typeof mondayOfStrict === 'function') ? mondayOfStrict(today()) : today(); }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function mark(k, tip) { return '<span class="i i-' + k + '" role="img" tabindex="0" aria-label="' + tip + '" data-tip="' + tip + '">' + MARK[k] + '</span>'; }

  /* どの列か。null は「ボードに出さない」（下の一覧か、対象外） */
  function colOf(t) {
    if (t.kind === K_TRASH || t.kind === K_DOC) return null;
    if (t.status === 'Done') { var dd = t.doneDate || t.date; return (dd && dd >= weekStart()) ? 'DONE' : null; }   /* 完了日がまだ無い古い完了は実施予定日で見る */
    if (t.status === ST_REVIEW) return 'REVIEW';
    if (t.kind === K_WAIT) return 'WAITING';
    if (t.status === 'In Progress' || t.status === '中断') return 'DOING';
    if (t.kind === K_SOME) return null;
    if (!t.date) return 'INBOX';
    if (dayT() > today()) return t.date === dayT() ? 'TODAY' : null;
    return t.date <= today() ? 'TODAY' : null;
  }
  function laneOf(t) { return t.assignee === 'AI' ? 'auto' : 'focus'; }
  function isLater(t) { return !(dayT() > today() && t.date === dayT()) && t.status !== 'Done' && t.status !== ST_REVIEW && t.status !== 'In Progress' && t.status !== '中断' && (!t.kind || t.kind === K_NEXT) && t.date && t.date > today(); }
  function isSomeday(t) { return t.status === 'Not Started' && t.kind === K_SOME; }

  /* プロジェクト。名前は state.projectNames、種類・GOAL・進み具合は state.projects（開いたときに1回読む） */
  function pid(t) { return (t.projectIds || [])[0] || ''; }
  function pname(id) { var p = pinfo(id); return (state.projectNames && state.projectNames[id]) || (p && p.name) || ''; }
  function pinfo(id) { var l = state.projects || []; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function pcolor(id) { id = pjBoxId(id) || id; var n = 0; for (var i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 997; return 'p' + (n % 6); }
  function vis(id) { if (!id || S.filter === 'すべて') return true; var p = pinfo(id); return !p || p.kind === S.filter; }
  function shown(t) { var id = pid(t); return vis(id) && (!S.sel || id === S.sel || pjBoxId(id) === S.sel); }
  function loadProjects() {
    if (state.projects || pjAsked) return;
    pjAsked = true;
    Store.getProjects(function (list) {
      state.projects = list || [];
      state.projectNames = state.projectNames || {};
      state.projects.forEach(function (p) { state.projectNames[p.id] = p.name; });
      if (onScreen()) render();
      if (window.ONE) window.ONE.tags();
    }, function () { pjAsked = false; });
  }

  /* ---- AIの今 ---- */
  var AI = { data: null, got: 0, asked: 0, sending: {}, req: {}, fast: 0 };
  var AI_LABEL = { run: '動いている', ask: '返事待ち', wait: 'ほかを待っている', stop: '止まっている' };
  var AI_COL = { ask: 'REVIEW', run: 'DOING', wait: 'WAITING', stop: 'WAITING' };
  var STALE_MS = 600000;
  function botKey(n) { if (n === 'コヨミさん') return 'koyomi'; for (var k in NAME) if (NAME[k] === n) return k; return ''; }
  function norm(id) { return String(id).replace(/-/g, '').toLowerCase(); }
  function aiAge() { return AI.data ? (AI.data.now - AI.data.at) + (Date.now() - AI.got) : Infinity; }
  function aiStale() { return aiAge() >= STALE_MS; }
  function dur(ms) { var m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + '分' : (m < 2880 ? Math.round(m / 60) + '時間' : Math.round(m / 1440) + '日'); }
  function aiSince(a) { return a.since ? AI.data.now + (Date.now() - AI.got) - a.since : 0; }
  /* 画面で見せる状態（2026-12-18）。選択肢を全部押した質問は、Mac の次の知らせを待たずに「動いている」として見せる */
  function aiState(a) { if (!a || aiStale()) return ''; return a.state === 'ask' && aiCol(a) === 'DOING' ? 'run' : a.state; }
  function aiTip(a) { var st = aiState(a) || a.state, did = st !== a.state; return a.bot + '／' + AI_LABEL[st] + (did ? '（返事を受け取った）' : (a.since ? '・' + dur(aiSince(a)) : '')); }
  function aiItems() { return (AI.data && AI.data.items) || []; }
  function aiFor(t) { var id = norm(t.id), l = aiItems(); for (var i = 0; i < l.length; i++) if ((l[i].tasks || []).indexOf(id) >= 0) return l[i]; return null; }
  function aiLoose() {   /* タスクにつながっていないAIの仕事（AUTOPILOT に1枚ずつ出す） */
    var ids = {}; all().forEach(function (t) { if (colOf(t)) ids[norm(t.id)] = 1; });
    /* 名前の無い仕事は、カードにしない（2026-12-23）。項目を作っていない会話は、Mac が中身を送らないので、
       何の仕事か分からず、ここから何もできない。動いていることは上の件数の印に出る */
    return aiItems().filter(function (a) { return a.title && !(a.tasks || []).some(function (x) { return ids[x]; }); });
  }
  function sampleAi() {
    var n = Date.now();
    return { at: n - 60000, now: n, items: [
      { bot: 'ラボくん', title: '音の問題を入れる', q: '', state: 'run', since: n - 12 * 60000, tasks: [] },
      { bot: 'ポストちゃん', title: '交流大会の扱い', rk: 'aa11', q: '直す先の予定はどれですか？', qs: [{ q: '直す先の予定はどれですか？', opts: ['12/22の学年会', '1/8の職員会議'] }], state: 'ask', since: n - 5 * 3600000, tasks: [] },
      { bot: 'ジーティーくん', title: '口座づくりを案内する', q: '', state: 'wait', since: n - 9 * 86400000, tasks: [] },
      { bot: 'ブキヤさん', title: '', q: '', state: 'run', since: n - 3 * 60000, tasks: [] },
      { bot: 'こよみさん', title: '理科室の片付け', q: '', state: 'stop', since: n - 2 * 3600000, tasks: ['tk05'] }
    ] };
  }
  function loadAi(force) {
    if (!force && Date.now() - AI.asked < 25000) return;
    AI.asked = Date.now();
    if (typeof IS_GAS !== 'undefined' && !IS_GAS) { AI.data = sampleAi(); AI.got = Date.now(); return; }
    google.script.run.withSuccessHandler(function (d) {
      AI.data = d || null; AI.got = Date.now();
      checkReqs();
      if (onScreen() && !S.pick && !drag) render();
      if (typeof udeSay === 'function') udeSay();
      var cr = document.getElementById('check-root');
      if (state.mode === 'check' && cr && !cr.contains(document.activeElement)) renderCheckTab();
    }).withFailureHandler(function () {}).getAiNow();
  }
  function botFace(name, a) {
    var k = botKey(name), st = aiState(a);
    return '<span class="av ' + (st === 'run' ? 'glow' : '') + '" data-tip="' + E(a && st ? aiTip(a) : name + 'に任せている') + '" tabindex="0">' +
      (k && !NOIMG[k] ? '<img src="chara/' + k + '.jpg" alt="' + E(name) + '">' : '<span class="noimg">' + E(name ? name.charAt(0) : 'AI') + '</span>') +
      (st ? '<span class="i i-' + st + '" role="img" aria-label="' + AI_LABEL[st] + '">' + MARK[st] + '</span>' : '') + '</span>';
  }
  function days(a) {
    var st = aiState(a), n = Math.min(14, Math.floor(aiSince(a) / 86400000));
    return st === 'wait' && n > 0 ? '<span class="dots" role="img" tabindex="0" aria-label="' + n + '日待っている" data-tip="' + n + '日待っている">' + new Array(n + 1).join('<i></i>') + '</span>' : '';
  }
  /* 送っている途中の返事（押してすぐ〜Mac が届けるまで）。3分たっても届かなければ、また押せるように戻す */
  function going(rk, qi) {
    var s = AI.sending[rk + ':' + qi];
    if (s && Date.now() - s.at < 180000) return s.oi;
    var p = (AI.data && AI.data.pend) || [];
    for (var i = 0; i < p.length; i++) if (p[i].rk === rk && p[i].qi === qi) return p[i].oi;
    return -1;
  }
  function askHtml(a) {   /* 質問と選択肢。選択肢を押すと、その返事が Orca に届く（文章で返すときは Orca で） */
    var qs = a.qs && a.qs.length ? a.qs : (a.q ? [{ q: a.q, opts: [] }] : []);
    var can = !!a.rk && !aiStale(), P = S.pend;
    return qs.map(function (x, qi) {
      var h = '<p>' + E(x.q) + '</p>', o = x.opts || [];
      if (!o.length) return h;
      if (x.fail) return h + '<div class="opts">' + o.map(function (t) { return '<span>' + E(t) + '</span>'; }).join('') + '</div><div class="ansnote">返事を届けられませんでした。Orcaで返事してください</div>';
      var sent = typeof x.sent === 'number' ? x.sent : -1, go = sent < 0 && a.rk ? going(a.rk, qi) : -1, fix = sent >= 0 ? sent : go;
      h += '<div class="opts">' + o.map(function (t, oi) {
        if (fix >= 0) return '<span class="' + (oi === fix ? 'on' : 'off') + '">' + E(t) + '</span>';
        if (!can) return '<span>' + E(t) + '</span>';
        return '<button type="button" data-ans="' + E(a.rk) + '" data-qi="' + qi + '" data-oi="' + oi + '"' + (P && P.rk === a.rk && P.qi === qi && P.oi === oi ? ' class="sel"' : '') + '>' + E(t) + '</button>';
      }).join('') + '</div>';
      if (sent >= 0) h += '<div class="ansnote">返事を届けました。AIが動き出します</div>';
      else if (go >= 0) h += '<div class="ansnote">返事を送っています…（Orcaに届くまで少しかかります）</div>';
      else if (can && P && P.rk === a.rk && P.qi === qi && o[P.oi] != null) h += '<div class="anscf"><span>「' + E(o[P.oi]) + '」で返事する？</span><button type="button" data-anssend="1">送る</button><button type="button" data-anscancel="1">やめる</button></div>';
      return h;
    }).join('');
  }
  function doneHtml(a) {   /* 返事を押したあとの1行（質問はもう出さない） */
    if (aiStale() || a.state !== 'ask' || aiState(a) !== 'run') return '';
    var picked = (a.qs || []).map(function (x, qi) { var i = typeof x.sent === 'number' ? x.sent : going(a.rk, qi); return (x.opts || [])[i]; }).filter(Boolean);
    return '<div class="ansdone">返事ずみ：' + picked.map(function (t) { return '「' + E(t) + '」'; }).join('') + '</div>';
  }
  /* 返事とお願いは、前の1件が受け付けられてから次を送る（同時に送ると、片方が消えることがある。2026-12-24） */
  var sendLine = Promise.resolve();
  function inTurn(fn, args, ok, ng) {
    sendLine = sendLine.then(function () {
      return new Promise(function (next) {
        var r = google.script.run.withSuccessHandler(function (x) { next(); ok(x); }).withFailureHandler(function () { next(); ng(); });
        r[fn].apply(r, args);
      });
    });
  }
  function sendAnswer() {
    var p = S.pend; if (!p) return;
    S.pend = null;
    var key = p.rk + ':' + p.qi;
    AI.sending[key] = { oi: p.oi, at: Date.now() };
    AI.fast = Date.now() + 150000;   /* しばらくは15秒おきに読み直す */
    var it = aiItems().filter(function (x) { return x.rk === p.rk; })[0];
    if (it && aiCol(it) === 'DOING') S.open = null;   /* 全部に返事したら、行を閉じる（3列） */
    render();
    if (typeof IS_GAS !== 'undefined' && !IS_GAS) { showToast('（見本）返事を送りました'); return; }
    function fail(msg) { delete AI.sending[key]; showToast(msg || '返事を送れませんでした。Orcaで返事してください'); render(); }
    inTurn('answerAi', [p.rk, p.qi, p.oi], function (r) {
      if (r && r.ok) showToast('返事を送りました。Orcaに届くまで少しかかります');
      else fail(r && r.msg);
    }, function () { fail(); });
  }
  /* AIの様子で決まる列（2026-12-18）。質問が出ている → REVIEW、動いている・返事を押した → DOING。
     Notion の状態は書き換えない（見せる場所だけ変える）。知らせが古いときは使わない */
  function aiCol(a) {
    if (!a || aiStale()) return '';
    if (a.state === 'run') return 'DOING';
    if (a.state !== 'ask') return '';
    var qs = (a.qs || []).filter(function (x) { return (x.opts || []).length; }), open = 0, n = 0;
    (a.qs || []).forEach(function (x, qi) {
      if (!(x.opts || []).length) return;
      n++;
      if (!(typeof x.sent === 'number' || (a.rk && going(a.rk, qi) >= 0))) open++;
    });
    return n && !open && qs.length === (a.qs || []).length ? 'DOING' : 'REVIEW';   /* 全部に返事を押したら、すぐ DOING へ */
  }
  function viewCol(t) { var c = colOf(t); if (!c || c === 'DONE') return c; if (asking(t)) return 'DOING'; return aiCol(aiFor(t)) || c; }
  function looseCol(a) { return aiCol(a) || AI_COL[a.state]; }
  /* 言葉の札（2026-12-24）。知らせが古いときは、今も作業中とは言い切らない */
  function aiSaid(a) { return !a ? '' : aiStale() ? a.state : aiState(a); }
  function aiTag(a) {
    var st = aiSaid(a), word = { run: '作業中', stop: '止まっている', ask: '返事して' }[st];
    if (!word) return '';
    if (aiStale()) word = st === 'ask' ? word + '（' + dur(aiAge()) + '前の情報）' : dur(aiAge()) + '前は' + word;
    return '<span class="aitag t-' + st + (aiStale() ? ' old' : '') + '">' + word + '</span>';
  }
  function aiCard(a) {
    var st = aiSaid(a), key = 'a:' + (a.rk || a.title), open = S.open === key || (S.pend && a.rk && S.pend.rk === a.rk);
    return '<div class="k notask ' + (open ? 'isopen ' : 'line ') + (st === 'ask' ? 'ask ' : '') + (st === 'stop' ? 'stop' : '') + '" data-ak="' + E(key) + '">' +
      '<div class="r"><span class="grip gx" aria-hidden="true">⠿</span>' + dot(st === 'run' ? 'run' : st === 'stop' ? 'stop' : st === 'ask' ? 'ask' : 'idle') + '<button class="nm" title="' + E(a.title || '') + '">' + E(a.title || 'タスクのない仕事') + '</button>' + botFace(a.bot, a) + fold(open, a.title) + '</div>' +
      (st === 'ask' ? askHtml(a) : doneHtml(a)) +
      '<div class="m">' + aiTag(a) + '<span class="tag p5">' + E(a.bot) + '</span>' + days(a) + '</div></div>';
  }

  /* 行の先頭の印。AI：緑＝動いている、砂時計＝待ち、灰＝まだ、赤＝止まっている、橙＝返事して。自分：▶＝始めた、⏸＝中断 */
  var DOT = { run: '動いている', hold: '返事などを待っていて、今は動いていない', idle: 'まだ始めていない', stop: '止まっている', ask: '返事を待っている', chk: '確認を待っている', go: '始めている', pause: '中断している', none: '' };
  function ldot(k) { return '<i class="dot d-' + k + '" aria-hidden="true"></i>'; }
  function dot(k) { return '<i class="dot d-' + k + '"' + (DOT[k] ? ' role="img" aria-label="' + DOT[k] + '" title="' + DOT[k] + '"' : ' aria-hidden="true"') + '>' + (k === 'go' ? '▶' : '') + '</i>'; }
  function fold(open, name) { var w = (name ? '「' + E(name) + '」' : '') + (open ? 'をたたむ' : 'の中身を開く'); if (!name) w = open ? 'たたむ' : '中身を開く'; return '<button type="button" class="fold" data-fold="1" aria-expanded="' + !!open + '" aria-label="' + w + '" title="' + (open ? 'たたむ' : '中身を開く') + '">' + (open ? '▾' : '▸') + '</button>'; }
  function ageDays(t) { var c = t.created ? String(t.created).slice(0, 10) : ''; return c ? Math.max(0, Math.round((Date.parse(today()) - Date.parse(c)) / 86400000)) : null; }
  function aiKey(t) { var n = t.ai || ''; for (var k in NAME) if (NAME[k] === n) return k; return ''; }
  function avatar(t) {
    var k = aiKey(t), nm = k ? NAME[k] : 'AI';
    return '<span class="av" data-tip="' + nm + 'に任せている" tabindex="0">' +
      (k && !NOIMG[k] ? '<img src="chara/' + k + '.jpg" alt="' + nm + '">' : '<span class="noimg">' + (k ? nm.charAt(0) : 'AI') + '</span>') + '</span>';
  }
  function moves(t) {
    var c0 = viewCol(t), auto = laneOf(t) === 'auto';
    var at = '<div class="atp"><span>時間に置く</span>' + [1, 2, 3, 4, 5, 6].map(function (p) { return '<button data-at="' + p + '" title="' + p + '校時 ' + PERIOD_START[p - 1] + '">' + p + '</button>'; }).join('') + '</div>';
    var canReq = !auto && !asking(t) && !aiFor(t) && ['INBOX', 'TODAY', 'DOING'].indexOf(c0) >= 0;
    /* 指の端末では、カードに出すのは ✓ ▶ ⋯ だけ。日付とお願いはここから（2026-12-24） */
    var touch = '<div class="tmenu">' + (t.status === 'Done' ? '' : '<button type="button" data-cal="1">' + CALICON + '日付を変える</button>') +
      (canReq ? '<button type="button" data-req="1"><img src="chara/udemaru.jpg" alt="">うでまるにお願い</button>' : '') + '</div>';
    return '<div class="menu">' + touch + at + COLS.filter(function (c) { return c !== c0; }).map(function (c) { return '<button data-to="' + c + '">' + c + '</button>'; }).join('') +
      '<button data-golane="' + (auto ? 'focus' : 'auto') + '">' + (auto ? '↑ FOCUS' : '↓ AUTOPILOT') + '</button>' + (auto ? '<button data-repick="1">AIを選び直す</button>' : '') + '</div>';
  }
  /* FOCUS のカードの2つのスタート（2026-12-18）。▶＝自分で手を動かす、うでまるの顔＝うでまるに頼む */
  function acts(t, c) {
    if (viewLane(t) !== 'focus' || ['INBOX', 'TODAY', 'DOING', 'REVIEW', 'WAITING'].indexOf(c) < 0) return '';
    var fin = '<button type="button" class="go fin" data-fin="1" title="完了にする" aria-label="完了にする">✓</button>';
    if (['INBOX', 'TODAY', 'DOING'].indexOf(c) < 0) return '<div class="acts">' + fin + '</div>';
    if (S.req === t.id) return '<div class="reqcf"><span><img src="chara/udemaru.jpg" alt="">うでまるにお願いする？</span><button type="button" data-reqsend="1">お願いする</button><button type="button" data-reqcancel="1">やめる</button></div>';
    return '<div class="acts">' + fin + (t.status !== 'In Progress' ? '<button type="button" class="go" data-start="1" title="' + (t.status === '中断' ? '再開' : '自分で始める') + '（時間を計りはじめます）" aria-label="' + (t.status === '中断' ? '再開' : '自分で始める') + '">▶</button>' : '<button type="button" class="go" data-pause="1" title="中断（ここまでの時間を記録）" aria-label="中断">⏸</button>') +
      (aiFor(t) ? '' : '<button type="button" class="go ude" data-req="1" title="うでまるにお願いする" aria-label="うでまるにお願いする"><img src="chara/udemaru.jpg" alt=""></button>') + '</div>';
  }
  /* うでまるへの「おねがい」。押したらすぐ AUTOPILOT の DOING に見せ、Mac が Orca に届けたら Notion も変わる。
     届かなければ元の場所に戻して知らせる */
  /* 始めたタスク（In Progress）が、今は動かず待っているか（2026-12-31 しんすけさんの依頼）。
     「現状」の行に 返事待ち・確認待ち とあるか、担当のAIがどの会話でも動いていないとき。
     AIの今が古い（Mac が閉じているなど）ときは、書いてある言葉だけで決める */
  function botBusy(n) { var k = botKey(n); return aiItems().some(function (a) { return a.state === 'run' && (a.bot === n || (k && botKey(a.bot) === k)); }); }
  function waitsMe(t) {
    var now = String(t.naiyo || '').split('\n').filter(function (l) { return /^\s*現状/.test(l); }).pop() || '';
    return /返事待ち|確認待ち/.test(now) || (!aiStale() && !botBusy(t.ai));
  }
  function asking(t) {
    if (!t || t.assignee === 'AI') return false;
    var k = norm(t.id), q = (AI.data && AI.data.reqs) || [];
    return !!AI.req[k] || q.some(function (r) { return r.task === k; });
  }
  function viewLane(t) { return asking(t) ? 'auto' : laneOf(t); }
  function taken(t) {   /* 届いた。裏側が Notion に書いたのと同じ形を、手元にも写す */
    t.assignee = 'AI'; t.ai = NAME.udemaru; t.status = 'In Progress'; t.startedAt = null;
    if (t.date !== today()) { t.date = today(); t.period = null; t.time = null; }
    syncWeekTask(t);
  }
  function checkReqs() {   /* 届いたか・届かなかったかを、知らせを読むたびに確かめる */
    var done = (AI.data && AI.data.reqDone) || [], wait = (AI.data && AI.data.reqs) || [];
    Object.keys(AI.req).forEach(function (k) {
      var q = AI.req[k], t = all().filter(function (x) { return norm(x.id) === k; })[0];
      var r = q.id && done.filter(function (x) { return x.id === q.id; })[0];
      if (r) {
        delete AI.req[k];
        if (r.ok) { if (t && t.assignee !== 'AI') taken(t); showToast('うでまるにお願いが届きました'); }
        else showToast('お願いを届けられませんでした。タスクは元のままです');
      } else if (Date.now() - q.at > 180000 && !wait.some(function (x) { return x.task === k; })) {
        delete AI.req[k];
        showToast('お願いが届いたか分かりません。Orcaのうでまるを確かめてください');
      }
    });
  }
  function sendRequest(id) {
    var t = byId(id); if (!t || asking(t)) return;
    var k = norm(t.id);
    AI.req[k] = { at: Date.now() };
    AI.fast = Date.now() + 150000;
    render();
    if (typeof IS_GAS !== 'undefined' && !IS_GAS) {
      setTimeout(function () { if (!AI.req[k]) return; delete AI.req[k]; taken(t); showToast('（見本）うでまるにお願いしました'); render(); }, 900);
      return;
    }
    function fail(msg) { delete AI.req[k]; showToast(msg || 'お願いを送れませんでした。タスクは元のままです'); render(); }
    inTurn('requestAi', [t.id], function (r) {
      if (r && r.ok) { if (AI.req[k]) AI.req[k].id = r.id; showToast('お願いを送りました。うでまるに届くまで少しかかります'); }
      else fail(r && r.msg);
    }, function () { fail(); });
  }
  /* 日付を別の日へ飛ばす小さなカレンダー（月曜始まり）。変えるのは実施予定日だけ（期限は触らない） */
  var CALICON = svg('<rect x="2.5" y="3.5" width="11" height="10" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.8h11M5.6 2v3M10.4 2v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>');
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function iso(y, m, d) { return y + '-' + pad2(m + 1) + '-' + pad2(d); }
  function calHtml() {
    var c = S.cal, t = c && byId(c.id); if (!t) return '';
    var first = new Date(Date.UTC(c.y, c.m, 1)), lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(c.y, c.m + 1, 0)).getUTCDate();
    var rows = Math.ceil((lead + days) / 7), td = today(), h = '';
    ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) { h += '<i class="w' + (i === 5 ? ' sa' : i === 6 ? ' su' : '') + '">' + w + '</i>'; });
    for (var i = 0; i < rows * 7; i++) {
      var d = new Date(Date.UTC(c.y, c.m, 1 - lead + i)), v = iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), col = i % 7;
      h += '<button type="button" data-calpick="' + v + '" class="' + (d.getUTCMonth() !== c.m ? 'o ' : '') + (col === 5 ? 'sa ' : col === 6 ? 'su ' : '') + (v === td ? 'td ' : '') + (v === t.date ? 'on' : '') + '">' + d.getUTCDate() + '</button>';
    }
    return '<div class="veil clear"></div><div class="calpop" role="dialog" aria-label="日付を選ぶ" style="left:' + c.x + 'px;top:' + c.y2 + 'px">' +
      '<div class="ch"><button type="button" data-calnav="-1" aria-label="前の月">‹</button><b>' + c.y + '年' + (c.m + 1) + '月</b><button type="button" data-calnav="1" aria-label="次の月">›</button></div>' +
      '<div class="cn">' + E(t.name) + '</div><div class="cg">' + h + '</div>' +
      '<div class="cf"><button type="button" data-caltoday="1">今日</button><button type="button" data-calclose="1">やめる</button></div></div>';
  }
  function openCal(id, btn) {
    var t = byId(id); if (!t) return;
    /* 日付を選ぶ共通の部品に替えた（2026-12-31）。描き直しでボタンが入れかわるので、場所だけ覚えて渡す */
    var r = btn.getBoundingClientRect(), mk = {};
    if (S.menu) { S.menu = null; render(); }
    if (t.deadline) mk[String(t.deadline).slice(0, 10)] = 'due';
    DP.open({ anchor: { getBoundingClientRect: function () { return r; }, setAttribute: function () {}, focus: function () { var R0 = root(), b = R0 && R0.querySelector('.k[data-id="' + String(id).replace(/"/g, '') + '"] [data-cal]'); if (b && b.getClientRects().length) b.focus({ preventScroll: true }); } },
      align: 'right', value: t.date || '', title: '実施予定', name: t.name, marks: mk, note: t.deadline ? '変わるのは実施予定だけです。期限はそのままです。' : '',
      onPick: function (v) { if (v) setDate(id, v); } });
  }
  function setDate(id, v) {
    var t = byId(id); S.cal = null;
    if (!t) { render(); return; }
    if (t.date === v) { render(); return; }
    var snap = taskSnap(t);
    t.date = v; t.period = null; t.time = null;
    syncWeekTask(t);
    Store.updateTask(t.id, { date: v });
    render();
    showToast('「' + t.name + '」を ' + md(v) + ' にしました', function () { restoreTask(t, snap); });
  }
  /* タスクの中身：やること（Notion の「タスク内容」）は全部、ページの本文は開いたときに読む（2026-12-30）。
     本文は getProjectBody（ページの本文を HTML にする今ある口）で読む。BODY[id] = { at, html }／読み込み中は { at, wait:1 }／読めなければ { at, fail:1 } */
  var NOTEICON = svg('<path d="M3.5 2.5h9v11h-9z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.6 5.6h4.8M5.6 8h4.8M5.6 10.4h2.8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>');
  var BODY = {}, BODY_KEEP = 120000;
  function loadBody(id, force) {
    var b = BODY[id];
    if (!force && b && (b.wait || Date.now() - b.at < BODY_KEEP)) return;
    if (typeof Store === 'undefined' || !Store.getProjectBody) return;
    BODY[id] = { at: Date.now(), wait: 1, html: b && b.html };
    function fin(v) { BODY[id] = v; if (S.open === id) render(); }
    try { Store.getProjectBody(id, function (res) { fin({ at: Date.now(), html: String((res && res.html) || '') }); }, function () { fin({ at: Date.now(), fail: 1 }); }); }
    catch (e) { fin({ at: Date.now(), fail: 1 }); }
  }
  function bodyHtml(t, full) {
    var b = BODY[t.id] || { wait: 1 }, h = '';
    if (full) h += '<div class="kl">やること</div><div class="knote">' + E(full) + '</div>';
    var page;
    if (b.html) page = '<div class="kl">ページの本文</div><div class="pj-body">' + b.html + '</div>';
    else if (b.wait) page = '<p class="kmsg">ページの本文を読み込み中…</p>';
    else if (b.fail) page = '<p class="kmsg">ページの本文は読めませんでした。<button type="button" class="klink" data-bodyretry="1">もう一度読む</button></p>';
    else page = full ? '<p class="kmsg">ページの本文は、書いてありません。</p>' : '<p class="kmsg">やることも、ページの本文も、書いてありません。</p>';
    return '<div class="kbody">' + h + '<div class="kpage">' + page + '</div>' +
      '<div class="kfoot"><button type="button" class="klink" data-edit="' + E(t.id) + '">やることを書く・直す</button></div></div>';
  }
  function card(t) {
    var c = viewCol(t), id = pid(t), pn = pname(id);
    var full = String(t.naiyo || '').trim(), memo = full.split('\n')[0];
    var inside = S.open === t.id;   /* 開いている間は、やることを全部と、ページの本文を出す（2026-12-30） */
    var note = !inside && ['DOING', 'REVIEW', 'WAITING'].indexOf(c) >= 0 && memo ? '<p class="memo" title="' + E(memo) + '">' + E(memo) + '</p>' : '';
    var hasnote = full ? '<span class="hasnote" role="img" aria-label="やることが書いてあります" title="やることが書いてあります（▸ で開くと読めます）">' + NOTEICON + '</span>' : '';
    var d = t.deadline;
    var cal = d ? '<span class="cal" role="img" tabindex="0" aria-label="期限 ' + md(d) + '" data-tip="期限 ' + md(d) + '"><s>' + (+d.slice(5, 7)) + '</s><b>' + (+d.slice(8, 10)) + '</b></span>' : '';
    var st = '';
    var a = aiFor(t), as = aiSaid(a);
    if (as === 'ask' && askHtml(a)) note = askHtml(a);
    else if (a && doneHtml(a)) note = doneHtml(a);
    if (asking(t)) note = '<div class="ansnote">うでまるにお願いしています…（届くまで少しかかります）</div>';
    var when = '';
    if (t.status !== 'Done' && t.date && isPlaced(t)) { var pp = t.period || periodAtMin(taskMin(t)); when = '<span class="when" title="時間に置いてあります">' + (t.date === today() ? '' : md(t.date) + ' ') + (pp ? '①②③④⑤⑥'.charAt(pp - 1) : '') + minToHm(taskMin(t)) + '</span>'; }
    else if (c === 'TODAY' && t.date && lastDayOf(t) < today()) when = LATE.kindOf(t, today()) === 'over' ? '<span class="when late" title="やる日 ' + md(t.date) + ' が過ぎています（期限切れに数えています）"><i>やる日 </i>' + md(t.date) + '</span>' : '<span class="when late"><i>積み残し </i>' + md(t.date) + '</span>';   /* 積み残しの印は late.js と同じ数え方 */
    var auto = viewLane(t) === 'auto';
    var open = S.open === t.id || S.menu === t.id || S.req === t.id || (S.pend && a && a.rk && S.pend.rk === a.rk);
    var dk = auto ? (as === 'ask' ? 'ask' : t.status === ST_REVIEW ? 'chk' : as === 'stop' || t.status === '中断' ? 'stop' : (as === 'run' || asking(t)) ? 'run' : t.status === 'In Progress' ? (waitsMe(t) ? 'hold' : 'run') : 'idle')
                  : (t.status === 'In Progress' ? 'go' : t.status === '中断' ? 'pause' : 'none');
    var age = c === 'WAITING' && ageDays(t) != null ? '<span class="age' + (ageDays(t) >= 10 ? ' old' : '') + '"><i>登録から</i>' + ageDays(t) + '日</span>' : '';
    var rv = !auto && t.status === ST_REVIEW ? '<span class="aitag t-ask">確認待ち</span>' : '';
    return '<div class="k ' + (open ? 'isopen ' : 'line ') + (as === 'ask' ? 'ask ' : '') + (as === 'stop' ? 'stop' : '') + '" data-id="' + E(t.id) + '">' +
      '<div class="r"><span class="grip" aria-hidden="true" title="つかんで動かす（上ほど優先）">⠿</span>' + dot(dk) + '<button class="nm" title="' + E(t.name) + '">' + E(t.name) + '</button>' + (a ? botFace(a.bot, a) : (asking(t) ? avatar({ ai: NAME.udemaru }) : (laneOf(t) === 'auto' ? avatar(t) : ''))) + fold(open, t.name) + '</div>' + note + (inside ? bodyHtml(t, full) : '') +
      '<div class="m">' + hasnote + aiTag(a) + rv + age + when + (t.dateEnd && t.date && t.dateEnd > t.date ? '<span class="sm">' + md(t.date) + '〜' + md(t.dateEnd) + '</span>' : '') +
      (t.mikomi ? '<span class="sm">~' + fmtMin(t.mikomi) + '</span>' : '') + (spentOf(t) > 0 ? '<span class="sm">計' + fmtMin(spentOf(t)) + '</span>' : '') + (pn ? '<span class="tag ' + pcolor(id) + '">' + E(pn) + '</span>' : '') + cal + st + (a ? days(a) : '') +
      '<span class="rt">' + (S.req === t.id ? '' : acts(t, c)) + (asking(t) || t.status === 'Done' ? '' : '<button type="button" class="mv cl" data-cal="1" aria-label="日付を変える" title="日付を変える">' + CALICON + '</button>') + (asking(t) ? '' : '<button class="mv" aria-label="ほかの列へ移す" title="ほかの列へ移す">⋯</button>') + '</span></div>' + (S.req === t.id ? acts(t, c) : '') +
      (S.menu === t.id ? moves(t) : '') + '</div>';
  }

  /* タスクの場所の「実際の幅」で、列の並べ方を決める（画面の幅ではなく。時間割を開くと、Mac でも場所は半分になる）。
     wmid＝せまい：左に自分と連絡待ち、右に AI の2つを上下に重ねる（iPad と同じ形）。名前は2行まで。wsm＝もっとせまい：1列に積む */
  var fitObs = null;
  function fitWidth(R) {
    var w = R.clientWidth;
    if (w) { R.classList.toggle('wmid', w < 900); R.classList.toggle('wsm', w < 460); }
    if (!fitObs && typeof ResizeObserver === 'function') { fitObs = new ResizeObserver(function () { var r = root(); if (r) fitWidth(r); }); fitObs.observe(R); }
  }
  function byHand(a, b) { return ((a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order)) || (a.deadline || '9').localeCompare(b.deadline || '9') || String(a.name).localeCompare(String(b.name), 'ja'); }

  function render() {
    var R = root(); if (!R) return;
    if (!wired) wire(R);
    fitWidth(R);
    loadProjects();
    loadAi();
    var before = {};
    [].forEach.call(R.querySelectorAll('.k'), function (e) { var r = e.getBoundingClientRect(); if (r.width) before[e.dataset.id] = r; });
    var T = all(), onBoard = T.filter(function (t) { return colOf(t); });
    if (S.menu && !byId(S.menu)) S.menu = null;

    /* PROJECT: 未完了のタスクがつながっているものを出す。今日・進行中・確認待ちがあれば「動いている」 */
    var open = {}, hot = {}, ord = ['REVIEW', 'DOING', 'TODAY', 'INBOX', 'WAITING'];
    onBoard.forEach(function (t) {
      var id = pid(t), c = colOf(t); if (!id || !pname(id) || c === 'DONE') return;
      (open[id] = open[id] || []).push(t);
      if (ord.indexOf(c) <= 2) hot[id] = 1;
    });
    var ids = Object.keys(open).filter(vis).sort(function (a, b) { return pname(a).localeCompare(pname(b), 'ja'); });
    var active = ids.filter(function (id) { return hot[id]; }), idle = ids.filter(function (id) { return !hot[id]; });
    /* 止まっている＝完了していないプロジェクトのうち、今日・進行中・確認待ちのタスクがないもの全部（タスクが1つもないものも出す） */
    (state.projects || []).forEach(function (p) {
      if (p.status !== 'Done' && !hot[p.id] && idle.indexOf(p.id) < 0 && vis(p.id)) idle.push(p.id);
    });
    idle.sort(function (a, b) { return pname(a).localeCompare(pname(b), 'ja'); });
    var boxIds = [];
    active.forEach(function (id) { var b = pjBoxId(id); if (boxIds.indexOf(b) < 0) boxIds.push(b); });
    boxIds.sort(function (a, b) { return !a - !b || pname(a).localeCompare(pname(b), 'ja'); });
    idle = idle.filter(function (id) { return !pjIsBox(pinfo(id)); });
    if (S.sel && active.indexOf(S.sel) < 0 && idle.indexOf(S.sel) < 0 && boxIds.indexOf(S.sel) < 0) S.sel = null;
    function next(id) { return open[id].slice().sort(function (a, b) { return ord.indexOf(colOf(a)) - ord.indexOf(colOf(b)); })[0]; }
    var info = '';
    if (S.sel) {
      var pq = pinfo(S.sel), pg = pq && pq.progress, pr = pg && pg.total ? Math.round(pg.done / pg.total * 100) : 0;
      info = '<div class="pinfo"><span class="tag ' + pcolor(S.sel) + '">' + E(pname(S.sel)) + '</span>　' + (pq ? (pq.goal ? 'GOAL：' + E(pq.goal) : 'GOALは未記入') : '') +
        (pg && pg.total ? '<div class="bar"><i style="width:' + pr + '%"></i></div>' + pg.done + '/' + pg.total : '') + '　<button class="link" data-more="1">詳しく見る</button></div>';
    }

    var count = {};
    function inCol(c) { return onBoard.filter(function (t) { return shown(t) && viewCol(t) === c; }).sort(byHand); }
    function list(c, lane) {
      return onBoard.filter(function (t) { return shown(t) && viewCol(t) === c && viewLane(t) === lane; })
        .sort(byHand);
    }
    var loose = S.sel ? [] : aiLoose(), stale = aiStale();
    COLS.forEach(function (c) {
      count[c] = onBoard.filter(function (t) { return shown(t) && viewCol(t) === c && (S.view === 'ALL' || viewLane(t) === (S.view === 'FOCUS' ? 'focus' : 'auto')); }).length +
        (S.view === 'FOCUS' ? 0 : loose.filter(function (a) { return looseCol(a) === c; }).length);
    });
    function nAi(k) { return aiItems().filter(function (a) { return aiState(a) === k; }).length; }
    var fresh = !AI.data ? 'AIの今は、まだ届いていません' : (dur(aiAge()) + '前の情報' + (stale ? '。今の状態は分かりません' : ''));
    var cols = NOW_COLS;
    if (cols.indexOf(S.cur) < 0) S.cur = 'TODAY';
    if (S.open && S.open.indexOf('a:') !== 0 && !byId(S.open)) S.open = null;
    if (S.open && S.open.indexOf('a:') !== 0) loadBody(S.open);
    function lane(k, label) {
      return '<div class="row lane ' + k + '"><div class="lb">' + (k === 'focus' ? '<img src="chara/nagira-face.png" alt="自分">' : '') + '<span class="en">' + label + '</span></div>' + cols.map(function (c) {
        var cards = list(c, k).map(card).concat(k === 'auto' ? loose.filter(function (a) { return looseCol(a) === c; }).map(aiCard) : []);
        var cap = (c in CAP) && !S.more[c] ? CAP[c] : cards.length, rest = cards.length - cap;
        return '<div class="cell ' + (S.cur === c ? 'cur' : '') + '" data-col="' + c + '" data-lane="' + k + '">' + cards.slice(0, cap).join('') +
          (rest > 0 ? '<button class="morebtn" data-more-col="' + c + '">' + (cap ? 'ほか ' + rest + ' 件' : rest + ' 件を見る') + ' ▾</button>' :
            ((c in CAP) && S.more[c] && cards.length > CAP[c] ? '<button class="morebtn" data-more-col="' + c + '">たたむ ▴</button>' : '')) + '</div>';
      }).join('') + '</div>';
    }
    /* 3列の板。列の中では流さない（1件1行）。AI の2列は C3CAP 件を超えたら「ほか○件」でたたむ */
    function c3() {
      var me = list('TODAY', 'focus').concat(list('DOING', 'focus'), list('REVIEW', 'focus')).sort(byHand);
      var rvT = list('REVIEW', 'auto'), rvA = loose.filter(function (a) { return looseCol(a) === 'REVIEW'; });
      var aiT = list('TODAY', 'auto').concat(list('DOING', 'auto')).sort(function (x, y) { return aiRank(x) - aiRank(y) || byHand(x, y); });
      var aiA = loose.filter(function (a) { var c = looseCol(a); return c === 'DOING' || c === 'TODAY' || (c === 'WAITING' && aiSaid(a) === 'stop'); });
      function aiRank(t) { var a = aiFor(t), st = aiSaid(a); return st === 'stop' || t.status === '中断' ? 0 : (st === 'run' || t.status === 'In Progress') ? (st !== 'run' && !asking(t) && waitsMe(t) ? 1.5 : 1) : 2; }
      var n = { me: me.length, rv: rvT.length + rvA.length, ai: aiT.length + aiA.length };
      function capped(key, cards) {
        var cap = S.more[key] ? cards.length : C3CAP, rest = cards.length - cap;
        return cards.slice(0, cap).join('') + (rest > 0 ? '<button class="morebtn" data-more-col="' + key + '">ほか ' + rest + ' 件を開く</button>' : (S.more[key] && cards.length > C3CAP ? '<button class="morebtn" data-more-col="' + key + '">たたむ ▴</button>' : ''));
      }
      function none(tx) { return '<p class="c3none">' + tx + '</p>'; }
      var wopen = S.drawer === 'WAITING', wshow = wopen ? waits : waits.slice(0, 3);
      var wait = '<div class="c3wait"><button type="button" class="c3sub" data-drawer="WAITING" data-col="WAITING" aria-expanded="' + wopen + '"><span>☎ 連絡待ち</span><em>' + waits.length + '</em>' +
        (waits.length > 3 ? '<i>' + (wopen ? 'たたむ' : 'ほか ' + (waits.length - 3) + ' 件を開く') + '</i>' : '') + '</button>' +
        '<div class="cell wcell" data-col="WAITING" data-lane="focus">' + (wshow.length ? wshow.map(card).join('') : none('連絡待ちはありません')) + '</div></div>';
      var cols = {
        me: '<section class="c3col me' + (S.cur === 'TODAY' ? ' cur' : '') + '"><h5 class="c3h"><img src="chara/nagira-face.png" alt=""><span>自分</span>' + (dayT() > today() ? '<b class="c3day">' + md(dayT()) + ' の分</b>' : '') + '<em>' + n.me + '</em><small>やる順。つかんで並べ替え</small></h5>' +
          '<div class="cell" data-col="*" data-lane="focus">' + (me.length ? me.map(card).join('') : none('今日の自分のタスクはありません')) + '</div>' + wait + '</section>',
        rv: '<section class="c3col rv' + (S.cur === 'REVIEW' ? ' cur' : '') + '"><h5 class="c3h"><span>AI：返事して・確認して</span><em>' + n.rv + '</em><small class="lg">' + ldot('ask') + '質問' + ldot('chk') + '確認して</small></h5>' +
          '<div class="cell" data-col="REVIEW" data-lane="auto">' + (n.rv ? rvT.map(card).concat(rvA.map(aiCard)).join('') : none('返事を待っているものはありません')) + '</div></section>',
        ai: '<section class="c3col ai' + (S.cur === 'DOING' ? ' cur' : '') + '"><h5 class="c3h"><span>AI：今日の仕事</span><em>' + n.ai + '</em><small class="lg">' + ldot('run') + '動いている' + ldot('hold') + '待ち' + ldot('idle') + 'まだ' + ldot('stop') + '止まっている</small></h5>' +
          '<div class="cell" data-col="*" data-lane="auto">' + (n.ai ? capped('ai', aiT.map(card).concat(aiA.map(aiCard))) : none('AIの今日の仕事はありません')) + '</div></section>'
      };
      var show = S.view === 'FOCUS' ? ['me'] : S.view === 'AUTOPILOT' ? ['rv', 'ai'] : ['me', 'rv', 'ai'];
      if (S.view === 'FOCUS') S.cur = 'TODAY'; else if (S.view === 'AUTOPILOT' && S.cur === 'TODAY') S.cur = 'REVIEW';
      var tabs = '<div class="tabs c3tabs">' + C3.filter(function (x) { return show.indexOf(x[1]) >= 0; }).map(function (x) { return '<button data-tab="' + x[0] + '" aria-pressed="' + (S.cur === x[0]) + '">' + (x[1] === 'me' && dayT() > today() ? md(dayT()) + ' ' : '') + x[2] + ' ' + n[x[1]] + '</button>'; }).join('') + '</div>';
      c3.n = n;
      return tabs + '<div class="c3 v-' + S.view.toLowerCase() + '">' + show.map(function (k) { return cols[k].replace('c3col ' + k + ' cur', 'c3col ' + k + ' cur').replace('class="c3col ' + k + '"', 'class="c3col ' + k + '"'); }).join('') + '</div>';
    }
    function seg(items, key, curv) {
      return '<span class="seg">' + items.map(function (f) { return '<button data-' + key + '="' + f + '" aria-pressed="' + (curv === f) + '">' + f + '</button>'; }).join('') + '</span>';
    }
    var later = T.filter(function (t) { return isLater(t) && shown(t); }).sort(function (a, b) { return a.date.localeCompare(b.date); });
    var some = T.filter(function (t) { return isSomeday(t) && shown(t); });
    function rows(l, withDate) {
      return '<ul class="rows">' + l.map(function (t) { return '<li><button class="link" data-edit="' + E(t.id) + '">' + (withDate ? md(t.date) + '　' : '') + E(t.name) + '</button></li>'; }).join('') + '</ul>';
    }
    var loading = state.loading || !state.week;
    var od = typeof overdueTasks === 'function' ? overdueTasks().length : 0;
    var waits = inCol('WAITING').slice().sort(function (x, y) { return (ageDays(y) == null ? -1 : ageDays(y)) - (ageDays(x) == null ? -1 : ageDays(x)) || byHand(x, y); });
    var drawers = [['INBOX', 'INBOX', inCol('INBOX')], ['LATER', '明日以降', later0()], ['SOME', 'いつかやる', T.filter(function (t) { return isSomeday(t) && shown(t); }).sort(byHand)], ['DONE', 'DONE', inCol('DONE')]];
    function later0() { return T.filter(function (t) { return isLater(t) && shown(t); }).sort(function (a, b) { return a.date.localeCompare(b.date) || byHand(a, b); }); }
    function drawer() {
      var open = drawers.filter(function (d) { return d[0] === S.drawer; })[0];
      var body = '';
      if (open) {
        var ai = loose.filter(function (a) { return looseCol(a) === open[0]; }).map(aiCard);
        var cards = open[2].map(card).concat(ai);
        body = '<div class="dbody"' + (open[0] === 'LATER' || open[0] === 'SOME' ? '' : ' data-col="' + open[0] + '"') + '>' + (cards.length ? cards.join('') : '<p class="dnone">ありません</p>') + '</div>';
      }
      return '<div class="drawer"><div class="dtabs">' + drawers.map(function (d) {
        var n = d[2].length + loose.filter(function (a) { return looseCol(a) === d[0]; }).length;
        return '<button type="button" data-drawer="' + d[0] + '"' + (d[0] === 'INBOX' || d[0] === 'WAITING' || d[0] === 'DONE' ? ' data-col="' + d[0] + '"' : '') + ' aria-expanded="' + (S.drawer === d[0]) + '">' + d[1] + '<b>' + n + '</b></button>';
      }).join('') + '</div>' + body + '</div>';
    }
    var sample = (typeof IS_GAS !== 'undefined' && !IS_GAS);
    var html =
      '<div class="pane"><div class="sh"><h4 class="en">PROJECT</h4>' + seg(['すべて', '仕事', 'プライベート'], 'fl', S.filter) +
      (sample ? '<span class="sample" data-tip="見本のデータです。動かしても Notion には書きません" tabindex="0">見本のデータ</span>' : '') + '<span class="ln"></span><div class="s">' +
      (stale ? '' : '<span>' + mark('ask', '返事待ち') + '<b>' + nAi('ask') + '</b></span><span>' + mark('run', '動いている') + '<b>' + nAi('run') + '</b></span><span>' + mark('stop', '止まっている') + '<b>' + nAi('stop') + '</b></span>') +
      '<span>' + mark('today', '今日やる') + '<b>' + onBoard.filter(function (t) { return colOf(t) === 'TODAY'; }).length + '</b></span>' +
      '<span class="fresh ' + (stale ? 'old' : '') + '" role="img" tabindex="0" aria-label="' + fresh + '" data-tip="' + fresh + '"></span></div></div>' +
      '<div class="ps">' + boxIds.map(function (b) {
        return '<div class="boxg">' + (b ? '<button class="bx" data-pj="' + b + '" aria-pressed="' + (S.sel === b) + '">' + E(pname(b)) + '</button>' : '') +
          active.filter(function (id) { return pjBoxId(id) === b; }).map(function (id) {
            return '<button class="pj" data-pj="' + id + '" aria-pressed="' + (S.sel === id) + '">' + (id === b ? '' : '<span class="tag ' + pcolor(id) + '">' + E(pname(id)) + '</span>') + E((id === b ? '直接：' : '') + next(id).name) + '</button>';
          }).join('') + '</div>';
      }).join('') + '</div>' + info +
      (idle.length ? '<details><summary>止まっている（' + idle.length + '）</summary><ul class="rows">' + idle.map(function (id) {
        return '<li><button class="link" data-pj="' + id + '">' + E(pname(id)) + '</button>' + (open[id] ? '' : '<span class="none">未完了のタスクなし</span>') + '</li>';
      }).join('') + '</ul></details>' : '') + '</div>' +
      '<div class="pane"><div class="sh"><h4 class="en">TASK</h4><button type="button" class="addbtn" data-add="1" aria-label="タスクを追加" title="タスクを追加" aria-expanded="' + R.classList.contains('adding') + '">＋</button><button type="button" class="pickbtn" data-pickopen="1">今日に入れるタスクを選ぶ</button><span class="ln"></span>' +
      (state.selectedDate && state.selectedDate !== dayT() ? '<span class="isnow">ボードは今日の分</span>' : '') +
      '<span class="late-chips gtd-late"></span>' + seg(['ALL', 'FOCUS', 'AUTOPILOT'], 'view', S.view) + '</div>' +
      '<div class="addslot"></div>' +
      (loading ? '<p class="gload">読み込んでいます…</p>' : '') +
      c3() + drawer() + '</div>';
    var main = R.querySelector('.gmain');
    if (!main) { R.innerHTML = '<div class="gmain"></div><div class="layer"></div>'; main = R.querySelector('.gmain'); }
    /* AUTOPILOT へ移すときは、どのAIかを選ぶ。担当が替わるだけで、AIへの依頼は出ない */
    R.querySelector('.layer').innerHTML = S.cal ? calHtml() : S.pick && byId(S.pick.id) ? '<div class="veil"></div><div class="dlg" role="dialog" aria-label="どのAIに任せるか"><button class="close">やめる</button><h5>どのAIに任せますか</h5>' +
      '<div>担当が替わるだけで、AIへの依頼は出ません。</div><div class="pick">' + Object.keys(NAME).filter(function (w) { return w !== 'udemaru'; }).map(function (w) {
        return '<button data-ai="' + w + '">' + (NOIMG[w] ? '<span class="noimg">' + NAME[w].charAt(0) + '</span>' : '<img src="chara/' + w + '.jpg" alt="">') + NAME[w] + '</button>';
      }).join('') + '</div></div>' : '';
    var wasOpen = [].map.call(main.querySelectorAll('details'), function (d) { return d.open; });
    var sc = {};
    [].forEach.call(main.querySelectorAll('.cell'), function (x) { if (x.scrollTop) sc[x.dataset.lane + x.dataset.col] = x.scrollTop; });
    var add = R.querySelector('.oneadd'), typing = add && add.contains(document.activeElement);
    var fa = document.activeElement, fk = null;
    if (fa && main.contains(fa)) {
      var fc = fa.closest('.k'), fkind = ['fold', 'nm', 'c3sub', 'pickbtn', 'morebtn'].filter(function (x) { return fa.classList.contains(x); })[0];
      if (fkind) fk = { kind: fkind, id: fc ? fc.dataset.id : null, ak: fc ? fc.dataset.ak : null, col: fa.dataset.moreCol || null };
    }
    main.innerHTML = html;
    if (window.LATE) LATE.fill(main);   /* 期限切れ・積み残しの札（late.js の同じ数） */
    if (fk) {
      var cards = [].filter.call(main.querySelectorAll('.k'), function (k) { return (fk.id && k.dataset.id === fk.id) || (fk.ak && k.dataset.ak === fk.ak); });
      var ft = cards.length ? cards[0].querySelector('.' + fk.kind) : (fk.id || fk.ak ? null : main.querySelector('.' + fk.kind + (fk.col ? '[data-more-col="' + fk.col + '"]' : '')));
      if (ft) { try { ft.focus({ preventScroll: true }); } catch (e3) {} }
    }
    var slot = main.querySelector('.addslot');
    if (add && slot) { slot.appendChild(add); if (typing) add.querySelector('input').focus(); }
    [].forEach.call(main.querySelectorAll('.cell'), function (x) { var v = sc[x.dataset.lane + x.dataset.col]; if (v) x.scrollTop = v; });
    [].forEach.call(main.querySelectorAll('details'), function (d, i) { if (wasOpen[i]) d.open = true; });
    prev = count;
    var openKey = S.menu ? 'm' + S.menu : S.req ? 'r' + S.req : S.pend ? 'p' + S.pend.rk + S.pend.qi : '';
    if (openKey && openKey !== S.openKey) { var om = main.querySelector('.c3 .menu, .c3 .reqcf, .c3 .anscf'); if (om) om.scrollIntoView({ block: 'nearest' }); }
    S.openKey = openKey;
    if (S.menu && !main.querySelector('.menu')) S.menu = null;
    if (S.req && !main.querySelector('.reqcf')) S.req = null;
    if (S.pend && !main.querySelector('.anscf')) S.pend = null;
    if (S.cal && !R.querySelector('.calpop')) S.cal = null;
    if (typeof checkNumbers === 'function') checkNumbers();   /* 返事を押したら、うでまるの所の数もすぐ合わせる */
    if (!window.matchMedia('(prefers-reduced-motion:reduce)').matches && main.animate) {
      [].forEach.call(R.querySelectorAll('.k'), function (e) {
        var a = before[e.dataset.id], b = e.getBoundingClientRect();
        if (!a || !b.width) return;
        var x = a.left - b.left, y = a.top - b.top;
        if (Math.abs(x) + Math.abs(y) < 2) return;
        e.animate([{ transform: 'translate(' + x + 'px,' + y + 'px)' }, { transform: 'none' }], { duration: 550, easing: 'cubic-bezier(.3,.8,.3,1)' });
      });
    }
  }

  /* 右へ＝列、上下＝担当。期限は変えない。書くのは status／実施予定日／タスク種別／担当／時間の記録だけ */
  function move(id, col, lane, ai) {
    var t = byId(id); if (!t) return;
    if (asking(t)) { S.menu = null; showToast('うでまるにお願いしている途中です'); render(); return; }
    if (lane === 'auto' && laneOf(t) !== 'auto' && !ai) { S.menu = null; S.pick = { id: id, col: col }; render(); return 'pick'; }   /* 先にどのAIかを選ぶ */
    var from = colOf(t), cc = col && col !== from, cl = lane && lane !== laneOf(t), oldAi = t.ai || null;
    var newAi = lane === 'focus' ? null : (ai ? NAME[ai] : oldAi), ca = newAi !== oldAi;
    S.menu = null; S.pick = null;
    if (!cc && !cl && !ca) { render(); return; }
    if (cc && col === 'DONE' && !cl && !ca) { finishTask(t); return; }   /* 完了はいつもの完了と同じ動き（演出・取り消しつき） */
    var snap = taskSnap(t), patch = {}, td = today();
    function settle() { if (t.status === 'In Progress') Object.assign(patch, settleSession(t)); }
    function toToday(to) { to = to || td; if (to > td ? t.date !== to : (!t.date || t.date > td)) { t.date = to; t.period = null; t.time = null; patch.date = to; } }
    if (cl) { t.assignee = lane === 'auto' ? 'AI' : '自分'; patch.assignee = t.assignee; }
    if (ca) { t.ai = newAi; patch.ai = newAi; }
    if (cc) {
      if ((from === 'WAITING' || t.kind === K_SOME) && col !== 'DONE') { t.kind = K_NEXT; patch.kind = K_NEXT; }
      if (col === 'INBOX') { settle(); t.status = 'Not Started'; t.date = null; t.period = null; t.time = null; patch.date = null; }
      else if (col === 'TODAY') { settle(); t.status = 'Not Started'; toToday(dayT()); }
      else if (col === 'DOING') { t.status = 'In Progress'; t.startedAt = Date.now(); patch.sessionStart = jstIso(t.startedAt); toToday(); }
      else if (col === 'REVIEW') { settle(); t.status = ST_REVIEW; }
      else if (col === 'WAITING') {
        if (t.status === 'In Progress') { settle(); t.status = '中断'; }
        else if (t.status === 'Done' || t.status === ST_REVIEW) t.status = 'Not Started';
        t.kind = K_WAIT; patch.kind = K_WAIT;
      }
      else if (col === 'DONE') { settle(); t.status = 'Done'; t.doneDate = td; }
      if (t.status !== snap.status) patch.status = t.status;
    }
    syncWeekTask(t);
    Store.updateTask(t.id, patch);
    render();
    var who = lane === 'focus' ? '自分' : (newAi || 'AI');
    showToast((cl || ca) ? '「' + t.name + '」の担当を' + who + 'へ' + (cc ? '、' + col + 'へ' : '') : '「' + t.name + '」を ' + col + ' へ', function () {
      if (ca) { var lt = byId(id); if (lt) lt.ai = oldAi; Store.updateTask(id, { ai: oldAi }); }
      restoreTask(t, snap);
    });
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
      if ((x = c('[data-tip]')) && !c('.k .nm')) { tip(x); return; }
      tip(null);
      if ((x = c('[data-cal]'))) { if (S.cal) { S.cal = null; render(); } else openCal(x.closest('.k').dataset.id, x); return; }
      if ((x = c('[data-calnav]'))) { var nm = S.cal.m + (+x.dataset.calnav); S.cal.y += Math.floor(nm / 12); S.cal.m = ((nm % 12) + 12) % 12; render(); return; }
      if ((x = c('[data-calpick]'))) { setDate(S.cal.id, x.dataset.calpick); return; }
      if (c('[data-caltoday]')) { setDate(S.cal.id, today()); return; }
      if (c('.calpop')) return;
      if (S.cal && c('.veil,[data-calclose]')) { S.cal = null; render(); return; }
      if (c('.veil,.close')) { S.pick = null; render(); return; }
      if ((x = c('[data-ai]'))) { var p = S.pick;
        if (p.slot) { S.pick = null; var pt = byId(p.id); if (pt) { var old = pt.ai || null, sn0 = taskSnap(pt); assignTaskToSlot(pt, p.slot.day, p.slot.p, 'ai', p.slot.min);
          if (pt.assignee === 'AI') { pt.ai = NAME[x.dataset.ai]; syncWeekTask(pt); Store.updateTask(pt.id, { ai: pt.ai });
            showToast('「' + pt.name + '」を' + pt.ai + 'に任せて、' + taskPlaceLabel(pt) + 'に置きました', function () { pt.ai = old; Store.updateTask(pt.id, { ai: old }); restoreTask(pt, sn0); }); } } render(); return; }
        move(p.id, p.col, 'auto', x.dataset.ai); if (p.after) p.after(); return; }
      if (c('.dlg')) return;
      if (c('[data-repick]')) { S.pick = { id: c('.k').dataset.id, col: null }; S.menu = null; render(); return; }
      if ((x = c('[data-golane]'))) { k = x.closest('.k'); move(k.dataset.id, null, x.dataset.golane); return; }
      if ((x = c('[data-to]'))) { k = x.closest('.k'); move(k.dataset.id, x.dataset.to); return; }
      if ((x = c('.mv'))) { var mid = x.closest('.k').dataset.id; S.menu = S.menu === mid ? null : mid; render(); return; }
      if (c('[data-fin]')) { move(c('.k').dataset.id, 'DONE'); return; }
      if (c('[data-start]')) { var sid = c('.k').dataset.id, st0 = byId(sid);
        if (st0 && viewCol(st0) === 'DOING') { var sn = taskSnap(st0); st0.status = 'In Progress'; st0.startedAt = Date.now(); syncWeekTask(st0); Store.updateTask(sid, { status: st0.status, sessionStart: jstIso(st0.startedAt) }); render(); showToast('「' + st0.name + '」を再開しました', function () { restoreTask(st0, sn); }); return; }
        move(sid, 'DOING'); return; }
      if (c('[data-pause]')) { var zid = c('.k').dataset.id, zt = byId(zid); if (zt) { var zs = taskSnap(zt); var zp = settleSession(zt); zt.status = '中断'; syncWeekTask(zt); Store.updateTask(zid, Object.assign({ status: '中断' }, zp)); render(); showToast('「' + zt.name + '」を中断しました', function () { restoreTask(zt, zs); }); } return; }
      if ((x = c('[data-at]'))) { var aid = c('.k').dataset.id, at0 = byId(aid); S.menu = null; if (at0) assignTaskToSlot(at0, state.selectedDate > today() ? state.selectedDate : today(), +x.dataset.at, at0.assignee === 'AI' ? 'ai' : 'me', null); render(); return; }
      if ((x = c('[data-drawer]'))) { S.drawer = S.drawer === x.dataset.drawer ? null : x.dataset.drawer; render(); return; }
      if ((x = c('[data-add]'))) { var on = R.classList.toggle('adding'); x.setAttribute('aria-expanded', on); var inp = R.querySelector('.oneadd input'); if (inp) { if (on) inp.focus(); else inp.value = ''; } return; }
      if (c('[data-carry]')) { if (typeof openTodayPicker === 'function') openTodayPicker(); return; }   /* Setup はなくした（2026-12-31）。積み残しは選ぶ一覧の先頭に出る */
      if (c('.grip')) return;
      if (c('[data-req]')) { S.req = c('.k').dataset.id; S.menu = null; render(); return; }
      if (c('[data-reqcancel]')) { S.req = null; render(); return; }
      if (c('[data-reqsend]')) {
        var rid = S.req; S.req = null; sendRequest(rid);
        return;
      }
      if (c('.acts,.reqcf')) return;
      if ((x = c('[data-ans]'))) { S.pend = { rk: x.dataset.ans, qi: +x.dataset.qi, oi: +x.dataset.oi }; S.menu = null; render(); return; }
      if (c('[data-anscancel]')) { S.pend = null; render(); return; }
      if (c('[data-anssend]')) { sendAnswer(); return; }
      if (c('.opts,.ansnote,.anscf')) return;
      /* 開いたカードの中身：読むだけの場所。押してもタスクの編集は開かない（文字を選べるように）。リンクとボタンだけ動く */
      if (c('.kbody')) {
        if (c('[data-bodyretry]')) { loadBody(c('.k').dataset.id, true); render(); return; }
        if ((x = c('[data-edit]'))) { openTaskEditor(x.dataset.edit); }
        return;
      }
      if (c('[data-pickopen]')) { if (typeof openTodayPicker === 'function') openTodayPicker(); return; }
      /* AI の行は、押すとその場で開く（質問とボタン）。開いた後は、名前を押すとタスクが開く */
      if ((x = c('.k')) && (c('[data-fold]') || (x.classList.contains('line') && x.closest('.c3col.rv, .c3col.ai')))) {
        var ok = x.dataset.id || x.dataset.ak; S.open = S.open === ok ? null : ok; S.menu = null; S.pend = null; render(); return; }
      if (c('.k.notask')) { if (!c('.nm')) return; showToast('このカードは開けません。選択肢のない返事は Orca でします'); return; }
      if ((x = c('.k'))) { S.menu = null; openTaskEditor(x.dataset.id); return; }
      if ((x = c('[data-edit]'))) { openTaskEditor(x.dataset.edit); return; }
      if ((x = c('[data-pj]'))) { S.sel = S.sel === x.dataset.pj ? null : x.dataset.pj; render(); return; }
      if ((x = c('[data-fl]'))) { S.filter = x.dataset.fl; S.sel = null; render(); return; }
      if (c('[data-only]')) { S.only = !S.only; try { localStorage.setItem('dc.gtdOnly', S.only ? '1' : '0'); } catch (e2) {} render(); return; }
      if ((x = c('[data-more-col]'))) { S.more[x.dataset.moreCol] = !S.more[x.dataset.moreCol]; render(); return; }
      if ((x = c('[data-view]'))) { S.view = x.dataset.view; render(); return; }
      if ((x = c('[data-tab]'))) { S.cur = x.dataset.tab; render(); return; }
      if (c('[data-more]')) { state.mode = 'project'; refresh(); }   /* プロジェクトの詳しい画面（GTD の中の画面） */
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && (S.menu || S.pick || S.pend || S.req || S.cal || S.open) && onScreen()) { if (S.menu || S.pick || S.pend || S.req || S.cal) S.menu = S.pick = S.pend = S.req = S.cal = null; else S.open = null; render(); } });
  }

  /* 開いている間は1分おきに読み直す */
  setInterval(function () { if (typeof state !== 'undefined' && onScreen() && !document.hidden && !drag) { loadAi(true); if (typeof IS_GAS !== 'undefined' && !IS_GAS && !S.pick && !S.menu && !S.req && !S.cal && !(window.DP && DP.isOpen())) render(); } }, 30000);

  /* 返事を送ったあとは、しばらく15秒おきに読み直す（届いたことを早く見せる） */
  setInterval(function () { if (Date.now() < AI.fast && typeof state !== 'undefined' && onScreen() && !document.hidden && typeof IS_GAS !== 'undefined' && IS_GAS) loadAi(true); }, 15000);

  window.renderGtdTab = render;
  window.gtdHeadline = function () { return ''; };
  /* 確認用（自動テストから使う） */
  window.GTD = { pid: pid, pname: pname, pcolor: pcolor, dayT: dayT, pick: function () { return S.sel; }, byId: byId, dragging: function (v) { drag = v; }, tip: tip, byHand: byHand, state: S, move: move, colOf: colOf, laneOf: laneOf, viewCol: viewCol, viewLane: viewLane, checkReqs: checkReqs, aiState: aiState, ai: AI, loadAi: loadAi, aiStale: aiStale,
    asks: function () { return aiStale() ? [] : aiItems().filter(function (a) { return aiState(a) === 'ask' && (a.title || (a.tasks || []).length); }); },
    showCol: function (c) { S.cur = c; S.view = 'ALL'; S.sel = null; S.filter = 'すべて'; if (onScreen()) render(); } };
})();
