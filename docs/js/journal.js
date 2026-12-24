/* ==========================================================================
   Journal タブ（2026-11-20）。Daily Journaling all の「Journaling」（その日の日記）を
   月のカレンダーで一覧する。日付を押すと全文と Notion へのリンク。表示のみ
   ========================================================================== */
var DUMMY_JOURNAL = [
  ['2026-11-02', '行事が明けて、授業が再開した初日。朝は打ち合わせと集会があり、提出物の締め切りが今日だという連絡があった。'],
  ['2026-11-05', '図書室の新刊と、新しい道具が届いた日\n11/5（木）\n\n理科は2年の気温と湿度、1年の光の導入、3年の慣性の実験。放課後は図書室で新刊の並べ方を相談し、夕方に注文していた道具が届いた。\n\n■授業\n・2年：乾湿計の読み取りを練習した\n・1年：光の進み方を煙で確かめた\n\n■メモ\n・道具の使い方は週末に試す'],
  ['2026-11-06', '天気記号と、作り直した教材\n11/6（金）\n\n朝は2年の天気の教材を作り直し、授業では雲量と天気記号、16方位と風力を練習した。'],
  ['2026-11-07', '川原の焼きいもと、落ち葉の道\n11/7（土）\n\n朝は来週の予定を確かめてから、川原まで散歩した。昼は焼きいもを作り、帰りに落ち葉を拾って標本用に持ち帰った。\n\n■メモ\n・落ち葉は新聞紙にはさんで乾かす'],
  ['2026-11-08', '本棚の整理と、夜の煮込みうどん\n11/8（日）\n\n出勤のない日曜。昼前に本棚を整理し、読まなくなった本を箱に分けた。夜は煮込みうどんを作って、早めに休んだ。'],
  ['2026-11-09', '気圧と紙飛行機、夜の読書\n11/9（月）\n\n朝はワークシートの作り直しから始まり、2年は気圧、1年は反射の作図。放課後は紙飛行機で空気の流れを試し、夜は読みかけの本を進めた。'],
  ['2026-11-10', '鏡の半分、会議、夜の片付け\n11/10（火）\n\n午前は会議と書類の確認。午後は1年に「全身を映す鏡は身長の半分でよい」ことを作図で確かめさせ、夜は机まわりを片付けた。\n\n■授業\n・1年：鏡の作図は補助線の引き方でつまずく'],
  ['2026-11-11', '〈屈折と、実験道具の点検〉\n11/11（水）\n\n朝は集会から始まり、1年は光の屈折の実験。放課後は実験道具を点検し、足りないものを書き出した。\n\n■授業\n・1年：半円形レンズで入射角と屈折角を測った\n\n■メモ\n・光源装置の電球を2個注文する'],
  ['2026-11-12', '調理実習の見学と、新しい練習問題\n11/12（木）\n\n昼まで3年の調理実習を見学し、午後は練習問題の新しい形を考えた。夜に試作を1つ作った。'],
  ['2026-11-13', '水圧の噴水と、霧の朝\n11/13（金）\n\n3年に水圧、2年に気圧・雲・湿度、1年に屈折と全反射。朝は霧が濃く、露点の話をそのまま授業の導入に使った。'],
  ['2026-11-14', '〈部活の練習試合と、静かな夜〉\n11/14（土）\n\n午前は合同の練習試合、午後は道具の手入れ。夜は温かいお茶を飲みながら来週の準備をして、早めに休んだ。\n\n■メモ\n・サーブの記録を次回から付ける'],
  ['2026-11-15', '〈雨の日曜、パン作りと、夜の書類〉\n11/15（日）\n\n雨の朝は家でパンを焼き、昼は野菜のスープを作った。夜は書類を1つ仕上げ、来週の持ち物をそろえた。\n\n■メモ\n・発酵は室温が低いと時間がかかる'],
  ['2026-11-16', '〈浮力の実験と、動き出した新しい仕組み〉\n11/16（月）\n\n朝は新しい仕組みの使い方を確かめ、3年は浮力の実験。ばねばかりの値が水中で小さくなることを全班が確かめた。']
].map(function (r) { return { date: r[0], url: '#', text: r[1] }; });

/* 本文を 題・要約・残り に分ける。1行目が題（〈〉は外す）、日付だけの行は飛ばす */
function jrParse(text) {
  var lines = String(text || '').split('\n');
  var i = 0, title = '', summary = '';
  while (i < lines.length && !lines[i].trim()) i++;
  var first = (lines[i] || '').trim();
  var hasTitle = first && first.length <= 40 && !/[。]$/.test(first);
  if (hasTitle) { title = first.replace(/^[〈〔【]|[〉〕】]$/g, ''); i++; }
  while (i < lines.length && (!lines[i].trim() || /^\d{1,2}\/\d{1,2}[（(]/.test(lines[i].trim()))) i++;
  var para = [];
  while (i < lines.length && lines[i].trim() && !/^[■・]/.test(lines[i].trim())) { para.push(lines[i].trim()); i++; }
  summary = para.join('');
  return { title: title, summary: summary };
}

/* ---- 一覧（既定）: 新しい日から下へ、毎日の日記を続けて読む。下まで来たら前の月を足す ---- */
function jrEnsureMonth(ym, cb) {
  if (state.jrMonths[ym] !== undefined) { if (state.jrMonths[ym]) cb(); return; }
  state.jrMonths[ym] = null;
  Store.getJournalMonth(ym, function (res) { state.jrMonths[ym] = res || []; cb(); },
    function () { delete state.jrMonths[ym]; });
}
function jrEntry(rec) {
  var art = el('article', 'jr-entry' + (rec.date === realToday() ? ' today' : ''));
  art.id = 'jr-' + rec.date;
  var head = el('div', 'jr-ehead');
  head.appendChild(el('span', 'jr-edate', mdw(rec.date)));
  var pz = jrParse(rec.text);
  if (pz.title) head.appendChild(el('span', 'jr-etitle', pz.title));
  if (rec.url) {
    var a = document.createElement('a');
    a.className = 'pj-open'; a.href = rec.url; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = 'Notion で開く ↗';
    head.appendChild(a);
  }
  art.appendChild(head);
  var body = rec.text.replace(/^\s*/, '');
  if (pz.title) body = body.replace(/^[^\n]*\n?/, '');
  body = body.replace(/^\s*\d{1,2}\/\d{1,2}[（(][^\n]*\n?/, '').replace(/^\s+/, '');
  var open = !!state.jrOpen[rec.date];
  var tx = el('div', 'jr-text' + (open ? '' : ' clamp'), body);
  art.appendChild(tx);
  if (body.length > 220) {
    var more = el('button', 'jr-more', open ? '▴ たたむ' : '▾ 続きを読む');
    more.addEventListener('click', function () { state.jrOpen[rec.date] = !open; renderTodayTab(); });
    art.appendChild(more);
  }
  return art;
}
function renderJournalList(root) {
  var curYm = (MOCK_TODAY || jstTodayString()).slice(0, 7);
  if (!state.jrUntil) state.jrUntil = curYm;      /* ここまで（古い側）の月を読み込み済み */
  var months = [];
  for (var m = curYm; m >= state.jrUntil; m = addMonthsYm(m, -1)) months.push(m);
  var missing = months.filter(function (m) { return state.jrMonths[m] === undefined; });
  if (missing.length) {
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    missing.forEach(function (m) { jrEnsureMonth(m, function () { if (jrShown()) renderJournalTab(); }); });
    return;
  }
  var today = realToday();
  var list = [];
  months.forEach(function (m) { (state.jrMonths[m] || []).forEach(function (r) { if (r.date <= today && (r.text || '').trim()) list.push(r); }); });
  list.sort(function (a, b) { return b.date.localeCompare(a.date); });
  if (state.jrQuery) {
    var q = state.jrQuery;
    list = list.filter(function (r) { return r.text.indexOf(q) >= 0; });
  }

  var feed = el('div', 'jr-feed');
  var lastYm = '';
  list.forEach(function (r) {
    var ym = r.date.slice(0, 7);
    if (ym !== lastYm) { feed.appendChild(el('h2', 'jr-mhead', (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月')); lastYm = ym; }
    feed.appendChild(jrEntry(r));
  });
  if (!list.length) feed.appendChild(el('div', 'stateband', state.jrQuery ? '見つかりませんでした' : '日記がまだありません'));
  root.appendChild(feed);

  /* さらに前の月（下まで来たら自動で読む。ボタンでも） */
  var more = el('button', 'jr-older', '▾ ' + (+addMonthsYm(state.jrUntil, -1).slice(5, 7)) + '月の日記を読み込む');
  more.addEventListener('click', jrLoadOlder);
  root.appendChild(more);
  if (window.IntersectionObserver) {
    if (renderJournalList._io) renderJournalList._io.disconnect();
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); jrLoadOlder(); } }, { rootMargin: '400px' });
    io.observe(more);
    renderJournalList._io = io;
  }
}
function jrLoadOlder() {
  if (state.jrUntil <= '2026-04') return;          /* R8 年度より前は無い */
  state.jrUntil = addMonthsYm(state.jrUntil, -1);
  renderJournalTab();
}

function jrShown() { return state.mode === 'today' && state.todayView === 'journal'; }
function renderJournalTab() {
  var root = $('#journal-root');
  var y = window.scrollY;
  root.textContent = '';
  /* 見方の切り替え（一覧が既定）と、本文の検索 */
  var bar = el('div', 'jr-bar');
  var view = state.jrView || 'list';
  var vseg = el('div', 'seg'); vseg.setAttribute('role', 'group');
  bar.appendChild(vseg);
  [['list', '一覧'], ['cal', 'カレンダー']].forEach(function (v) {
    var b = el('button', null, v[1]);
    b.type = 'button'; b.setAttribute('aria-pressed', String(view === v[0]));
    b.addEventListener('click', function () { state.jrView = v[0]; window.scrollTo(0, 0); renderJournalTab(); });
    vseg.appendChild(b);
  });
  if (view === 'list') {
    var inp = document.createElement('input');
    inp.type = 'search'; inp.className = 'jr-search'; inp.placeholder = '日記の中を検索（読み込んだ月）';
    inp.value = state.jrQuery || '';
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { state.jrQuery = inp.value.trim(); renderJournalTab(); } });
    inp.addEventListener('search', function () { state.jrQuery = inp.value.trim(); renderJournalTab(); });
    bar.appendChild(inp);
  }
  root.appendChild(bar);
  if (view === 'list') { renderJournalList(root); window.scrollTo(0, y); return; }
  renderJournalCal(root);
}
function renderJournalCal(root) {
  var curYm = (MOCK_TODAY || jstTodayString()).slice(0, 7);
  if (!state.jrYm) state.jrYm = curYm;
  var ym = state.jrYm;

  var nav = el('div', 'mnav');
  var prev = el('button', null, '‹');
  prev.addEventListener('click', function () { state.jrYm = addMonthsYm(ym, -1); state.jrSel = null; withTransition(renderJournalTab); });
  var label = el('span', 'mlabel', (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月');
  var next = el('button', null, '›');
  next.addEventListener('click', function () { state.jrYm = addMonthsYm(ym, 1); state.jrSel = null; withTransition(renderJournalTab); });
  var thisM = el('button', 'thismonth', '今月');
  thisM.disabled = ym === curYm;
  thisM.addEventListener('click', function () { state.jrYm = curYm; state.jrSel = null; withTransition(renderJournalTab); });
  nav.appendChild(prev); nav.appendChild(label); nav.appendChild(next); nav.appendChild(thisM);
  nav.appendChild(el('span', 'mnote', '日付を押すと全文'));
  root.appendChild(nav);

  var data = state.jrMonths[ym];
  if (data === undefined) {
    state.jrMonths[ym] = null;
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    Store.getJournalMonth(ym, function (res) {
      state.jrMonths[ym] = res || [];
      if (jrShown() && state.jrYm === ym) withTransition(renderJournalTab);
    }, function () {
      delete state.jrMonths[ym];
      if (state.mode !== 'journal') return;
      root.appendChild(el('div', 'stateband', '取得に失敗しました。'));
    });
    return;
  }
  if (data === null) { root.appendChild(el('div', 'stateband', '読み込み中…')); return; }

  var byDate = {};
  data.forEach(function (d) { byDate[d.date] = d; });
  var written = data.filter(function (d) { return (d.text || '').trim(); }).length;
  root.appendChild(el('div', 'jr-count', '日記 ' + written + '日分'));

  var wrap = el('div', 'jr-wrap');
  /* カレンダー（月曜始まり） */
  var grid = el('div', 'jr-grid');
  ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) { grid.appendChild(el('div', 'jr-dow' + (i >= 5 ? ' we' : ''), w)); });
  var first = ym + '-01';
  var start = mondayOfStrict(first);
  var lastDay = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  var end = ym + '-' + ('0' + lastDay).slice(-2);
  var today = realToday();
  for (var d = start; d <= end || dowOf(d) !== 1; d = addDays(d, 1)) {
    var inMonth = d.slice(0, 7) === ym;
    var rec = byDate[d];
    var hasText = rec && (rec.text || '').trim();
    var cell = el('button', 'jr-cell' + (inMonth ? '' : ' out') + (hasText ? ' has' : '') + (d === today ? ' today' : '') + (state.jrSel === d ? ' sel' : ''));
    cell.appendChild(el('span', 'jr-day', String(+d.slice(8, 10))));
    if (hasText && inMonth) {
      var pz = jrParse(rec.text);
      if (pz.title) cell.appendChild(el('span', 'jr-title', pz.title));
      if (pz.summary) cell.appendChild(el('span', 'jr-sum', pz.summary));
    }
    (function (dd) {
      cell.addEventListener('click', function () { state.jrSel = state.jrSel === dd ? null : dd; renderJournalTab(); });
    })(d);
    grid.appendChild(cell);
    if (d > end && dowOf(d) === 0) break;
  }
  wrap.appendChild(grid);

  /* 選んだ日の全文 */
  var sel = state.jrSel && byDate[state.jrSel];
  if (state.jrSel) {
    var pane = el('div', 'jr-pane');
    var h = el('div', 'jr-phead');
    h.appendChild(el('b', null, mdw(state.jrSel)));
    var close = el('button', 'jr-close', '×');
    close.addEventListener('click', function () { state.jrSel = null; renderJournalTab(); });
    if (sel && sel.url) {
      var a = document.createElement('a');
      a.className = 'pj-open'; a.href = sel.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Notion で開く ↗';
      h.appendChild(a);
    }
    h.appendChild(close);
    pane.appendChild(h);
    if (sel && (sel.text || '').trim()) {
      var pz2 = jrParse(sel.text);
      if (pz2.title) pane.appendChild(el('h3', 'jr-ptitle', pz2.title));
      /* 題と日付の行は見出しに出したので、本文からは外す */
      var body = sel.text.replace(/^\s*/, '');
      if (pz2.title) body = body.replace(/^[^\n]*\n?/, '');
      body = body.replace(/^\s*\d{1,2}\/\d{1,2}[（(][^\n]*\n?/, '').replace(/^\s+/, '');
      pane.appendChild(el('div', 'jr-text', body));
    } else {
      pane.appendChild(el('div', 'pj-none', sel ? 'この日の日記はまだありません' : 'この日の Daily Journaling ページがありません'));
    }
    wrap.appendChild(pane);
  }
  root.appendChild(wrap);
}

/* うでまるの帯: 今いちばん大事なことを1つだけ言う（2026-12-18） */
/* うでまるのひとこと（2026-12-18 増やした）。言えることを大事な順に並べ、2つ以上あれば10秒ごとに順番に言う。
   AIからの確認／次の予定まであと何分／AIの返事待ち／止まっているAI／今日のタスクの残り。分かっていないことは言わない */
var udeTurn = 0, udeAct = null;
function udeLines() {
  var L = [], td = realToday();
  var g = (typeof gtdHeadline === 'function') ? gtdHeadline() : '';
  if (g) L.push({ t: g });
  var now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
  var rows = (sideDayCache.date === td ? sideDayCache.rows : []).filter(function (r) { return r.time && hmToMin(r.time) > nm; })
    .sort(function (a, b) { return hmToMin(a.time) - hmToMin(b.time); });
  if (rows.length) {
    var d = hmToMin(rows[0].time) - nm;
    if (d <= 120) L.push({ t: '次は ' + rows[0].time + ' から「' + rows[0].name + '」。あと ' + (d >= 60 ? Math.floor(d / 60) + ' 時間 ' + (d % 60 ? (d % 60) + ' 分' : '') : d + ' 分') + 'だよ' });
  }
  if (window.GTD && GTD.loadAi) {
    GTD.loadAi();
    var its = GTD.aiStale() ? [] : ((GTD.ai.data && GTD.ai.data.items) || []);
    var stop = its.filter(function (a) { return GTD.aiState(a) === 'stop'; }).length;
    if (stop) L.push({ t: '止まっているAIがいるよ（' + stop + '件）', act: 'week', tip: '押すと、ボードを開きます' });
  }
  var left = DUMMY_TASKS.filter(function (t) { return onTodayList(t, td) && t.status !== 'Done'; }).length;
  if (left) L.push({ t: '今日のタスクは、あと' + left + '件だよ' });
  else if (!L.length) L.push({ t: '今日のタスクは全部おわり。おつかれさま' });
  return L;
}
function udeSay() {
  var loading = state.loading || !state.week, n = (typeof checkCount === 'function') ? checkCount() : 0;
  var L = loading ? [{ t: 'いま読み込んでいるよ' }] : udeLines();   /* 分かっていないことは言わない */
  var m = L[udeTurn % L.length];
  udeAct = m.act || null;
  var e = $('#ude-say'); if (e) { e.textContent = m.t; e.disabled = !m.act; e.title = m.tip || ''; }
  if (typeof checkNumbers === 'function') checkNumbers();   /* 確認の数は、ひとことと別に、いつも同じ場所に出す */
}

/* うでまるを浮かせる（2026-12-18）。広い画面では画面の上に浮いていて、つかんで好きな所へ動かせる。
   置いた場所は端末に覚える。うでまるを押すと、ふきだしを出し入れ。2回続けて押すと元の場所（左下）に戻る */
(function () {
  var u = $('#ude'), who = $('#ude-who'), home = u.parentNode, next = u.nextSibling, mq = window.matchMedia('(min-width:1000px)');
  var pos = null, quiet = false, drag = null;
  var slot = document.createElement('div'); slot.className = 'ude-slot'; home.insertBefore(slot, next);   /* 元の場所（左下）にいる間は、メニューにその分の場所を空けておく */
  try { pos = JSON.parse(localStorage.getItem('dc.udePos') || 'null'); quiet = localStorage.getItem('dc.udeQuiet') === '1'; } catch (e) {}
  function put() {
    u.classList.toggle('quiet', quiet);
    slot.style.display = u.classList.contains('float') && !pos ? 'block' : 'none';
    var nb = $('#ude-n');
    slot.style.height = ((quiet ? 64 : 124) + (nb && !nb.hidden ? 46 : 0)) + 'px';
    if (!u.classList.contains('float')) { u.style.left = u.style.top = ''; return; }
    var w = 56, x = pos ? pos.x : 20, y = pos ? pos.y : window.innerHeight - 56 - 62;
    x = Math.max(4, Math.min(window.innerWidth - w - 4, x)); y = Math.max(4, Math.min(window.innerHeight - w - 4, y));
    u.style.left = x + 'px'; u.style.top = y + 'px';
    u.classList.toggle('to-l', x > window.innerWidth - 240);   /* 右はしでは、ふきだしを左へ伸ばす */
    u.classList.toggle('to-b', y < 110 + (nb && !nb.hidden ? 46 : 0));                        /* 上はしでは、ふきだしを下に出す */
  }
  function place() {
    if (mq.matches) { if (u.parentNode !== document.body) document.body.appendChild(u); u.classList.add('float'); }
    else { if (u.parentNode !== home) home.insertBefore(u, next); u.classList.remove('float'); }
    put();
  }
  who.addEventListener('pointerdown', function (e) {
    if (!u.classList.contains('float') || e.button) return;
    var r = u.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
    try { who.setPointerCapture(e.pointerId); } catch (e2) {}
    e.preventDefault();
  });
  who.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 5) return;
    drag.moved = true; u.classList.add('dragging');
    pos = { x: e.clientX - drag.dx, y: e.clientY - drag.dy }; put();
  });
  function end() {
    if (!drag) return;
    var moved = drag.moved; drag = null; u.classList.remove('dragging');
    if (moved) { pos = { x: parseFloat(u.style.left), y: parseFloat(u.style.top) }; try { localStorage.setItem('dc.udePos', JSON.stringify(pos)); } catch (e) {} }
    else { quiet = !quiet; try { localStorage.setItem('dc.udeQuiet', quiet ? '1' : '0'); } catch (e) {} put(); }
  }
  who.addEventListener('pointerup', end);
  who.addEventListener('pointercancel', function () { drag = null; u.classList.remove('dragging'); });
  who.addEventListener('dblclick', function () { pos = null; quiet = false; try { localStorage.removeItem('dc.udePos'); localStorage.setItem('dc.udeQuiet', '0'); } catch (e) {} put(); });
  if (mq.addEventListener) mq.addEventListener('change', place); else mq.addListener(place);
  window.addEventListener('resize', put);
  place();
  window.udeFloat = { put: put, set: function (p) { pos = p; put(); } };
})();
setInterval(function () { if (!document.hidden) { udeTurn++; udeSay(); } }, 10000);

/* 左のメニューの「今日の予定」（2026-12-18）。どのタブにいても、次が何時間目の何かが分かるように。
   読み込んだ週に今日が入っているときに控えておき、別の週を見ていても今日の分を出す */
var sideDayCache = { date: '', rows: [] };
function sideDay() {
  var box = $('#side-day'); if (!box) return;
  var td = realToday();
  if (state.week && state.week.schedule && (state.week.days || []).concat(state.week.weekend || []).indexOf(td) >= 0) {
    sideDayCache = { date: td, rows: state.week.schedule.filter(function (r) { return r.date === td && !r.excluded; }) };
  }
  var all = sideDayCache.date === td ? sideDayCache.rows : [];
  var rows = all.filter(function (r) { return r.time; }).sort(function (a, b) { return hmToMin(a.time) - hmToMin(b.time); });
  var allDay = all.filter(function (r) { return !r.time; });
  /* 時間割に置いたタスク（今日・時刻かコマのあるもの）。小さい札でコマに重ねる（2026-12-24 直し3回目） */
  var placed = (typeof DUMMY_TASKS === 'undefined' ? [] : DUMMY_TASKS || []).filter(function (t) {
    return t && t.date === td && (t.time || t.period) && t.kind !== '🗑ゴミ箱';
  }).map(function (t) {
    var st = t.time ? hmToMin(t.time) : PERIOD_MIN[t.period - 1];
    return { t: t, st: st };
  }).filter(function (x) { return typeof x.st === 'number' && !isNaN(x.st); }).sort(function (a, b) { return a.st - b.st; });
  box.hidden = !all.length && !placed.length;
  box.textContent = '';
  if (!all.length && !placed.length) return;
  allDay.forEach(function (r) { var c = el('div', 'sd-all', r.name); c.title = '終日　' + r.name; box.appendChild(c); });
  /* 時間の軸（Main の Day と同じ見方）。8時〜17時を基本に、予定がはみ出す日は広げる */
  var spans = rows.map(function (r, i) {
    var st = hmToMin(r.time), en = r.endTime ? hmToMin(r.endTime) : st + 50;
    return { r: r, st: st, en: Math.max(en, st + 20) };
  });
  var lo = 480, hi = 1020;
  spans.forEach(function (x) { lo = Math.min(lo, Math.floor(x.st / 60) * 60); hi = Math.max(hi, Math.ceil(x.en / 60) * 60); });
  /* 朝早くや夜のタスクで帯を引きのばさない（授業がつぶれる）。帯の外の札は、端に寄せて出す */
  placed.forEach(function (x) { x.at = Math.max(lo, Math.min(hi - 20, x.st)); });
  function pos(m) { return ((m - lo) / (hi - lo) * 100).toFixed(2) + '%'; }
  var tl = el('div', 'sd-tl');
  for (var h = lo; h <= hi; h += 60) {
    var g = el('div', 'sd-hr'); g.style.top = pos(h);
    g.appendChild(el('span', null, String(h / 60)));
    tl.appendChild(g);
  }
  PERIOD_MIN.forEach(function (m, i) {
    if (m < lo || m > hi) return;
    var p = el('span', 'sd-p', String(i + 1)); p.style.top = pos(m); tl.appendChild(p);
  });
  var d = new Date(), now = MOCK_TODAY ? -1 : d.getHours() * 60 + d.getMinutes();
  spans.forEach(function (x) {
    var bl = el('div', 'sd-b' + (now >= x.en ? ' past' : (now >= x.st ? ' now' : '')));
    if (x.r.id) { bl.dataset.lid = x.r.id; bl.rec = x.r; }
    bl.style.top = pos(x.st); bl.style.height = ((x.en - x.st) / (hi - lo) * 100).toFixed(2) + '%';
    if (placed.some(function (y) { return y.at >= x.st - 14 && y.at < x.en; })) bl.classList.add('has-k');
    if (x.r.id) { bl.tabIndex = 0; bl.setAttribute('role', 'button'); bl.setAttribute('aria-label', x.r.time + '　' + x.r.name + '（押すと中身）'); }
    bl.appendChild(el('span', 'sd-n', x.r.name));
    bl.appendChild(el('span', 'sd-t', x.r.time + (x.r.endTime ? '〜' + x.r.endTime : '')));
    if (!x.r.id) bl.title = x.r.time + (x.r.endTime ? '〜' + x.r.endTime : '') + '　' + x.r.name;
    tl.appendChild(bl);
  });
  /* タスクの札。同じ時刻に重なるときは、下へずらして並べる。押すとタスクが開く */
  /* 時刻の近いもの（30分以内）は1つの山にして、下へずらして並べる。山に3件より多いときは「ほかn件」 */
  var groups = [];
  placed.forEach(function (x) {
    var g = groups[groups.length - 1];
    if (g && x.at - g.at < 30) g.list.push(x); else groups.push({ at: x.at, list: [x] });
  });
  groups.forEach(function (g) {
    var half = spans.some(function (y) { return g.at >= y.st - 14 && g.at < y.en; });     /* コマと重なる所は右半分、空いている所は帯いっぱい */
    g.list.forEach(function (x, i) {
      if (i > 2) return;
      var t = x.t, rest = i === 2 && g.list.length > 3;
      var k = el('button', 'sd-k' + (half ? ' half' : '') + (rest ? ' more' : (t.status === 'Done' ? ' done' : '') + (t.assignee === 'AI' ? ' ai' : '')));
      k.type = 'button';
      k.style.top = 'calc(' + pos(g.at) + ' + ' + (i * 16 + 1) + 'px)';
      if (rest) {            /* 残りは Day の一覧で見る */
        var names = g.list.slice(2).map(function (y) { return y.t.name; });
        k.dataset.more = '1';
        k.appendChild(el('span', null, 'ほか' + names.length + '件'));
        k.title = names.join('\n'); k.setAttribute('aria-label', 'ほかのタスク ' + names.length + '件を Day で見る');
      } else {
        k.dataset.tid = t.id;
        k.appendChild(el('span', null, t.name));
        k.title = (t.time || (t.period + '校時')) + '　' + t.name + (t.status === 'Done' ? '（完了）' : '');
        k.setAttribute('aria-label', 'タスク ' + k.title);
      }
      tl.appendChild(k);
    });
  });
  if (now >= lo && now <= hi) { var nl = el('div', 'sd-now'); nl.style.top = pos(now); tl.appendChild(nl); }
  box.appendChild(tl);
  /* 背の低い枠は名前だけ出す（時刻は左の目盛りで分かる） */
  $all('.sd-b', tl).forEach(function (n) { if (n.offsetHeight >= 30) n.classList.add('tall'); });
}
setInterval(sideDay, 60000);

/* --- 全体 refresh --- */
function refresh() {
  $('#shell').dataset.mode = state.mode;
  syncGridModeButtons();                            /* Main タブ「Day／Week／学校全体」の出し分け（2026-09-09・09-18） */
  document.body.dataset.mode = state.mode;         /* 週ナビの出し分け（Week 以外は隠す）に使う */
  $all('#tabs button').forEach(function (b) {
    /* Projects の詳しい画面と Check は GTD の中の画面（2026-12-18） */
    var m = (state.mode === 'project' || state.mode === 'check') ? 'gtd' : state.mode;
    b.setAttribute('aria-selected', String(b.dataset.mode === m));
  });
  var pv = window.Gantt ? lsGetSafe('dc.pjView', 'time') : 'card';
  $all('#gtd-sub button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.gmode === state.mode && (!b.dataset.pjview || b.dataset.pjview === pv))); });
  var gsn = $('#gtd-sub-n'), gcn = (typeof checkCount === 'function') ? checkCount() : 0;
  if (gsn) gsn.textContent = gcn ? gcn + '件' : '';
  udeSay();
  sideDay();
  /* ヘッダー（週レンジ・バナーの筆文字）はどのタブでも最新にしておく */
  /* 週レンジはヘッダーと表の見出し行の両方に出す（.js-wk-range。2026-09-09） */
  var rangeTxt = state.weekStart ? md(state.weekStart) + '〜' + md(addDays(state.weekStart, 4)) : '—';
  var relLab = null, relNow = false;
  if (state.weekStart) {                              /* 今週／来週／再来週… の相対ラベル（見落とし防止） */
    var diff = Math.round((Date.parse(state.weekStart + 'T00:00:00Z') - Date.parse(mondayOf(realToday()) + 'T00:00:00Z')) / 604800000);
    relLab = { '0': '今週', '1': '来週', '2': '再来週', '-1': '先週' }[String(diff)];
    if (relLab == null) relLab = (diff > 0 ? '+' : '') + diff + '週';
    relNow = (diff === 0);
  }
  $all('.js-wk-range').forEach(function (n) {         /* rel は要素なので節ごとに作り直す */
    n.textContent = rangeTxt;
    if (relLab != null) n.appendChild(el('b', 'rel' + (relNow ? ' now' : ''), relLab));
  });
  $('#banner-quote').textContent = (state.week && state.week.kokoroe) || '';

  if (window.Gantt && state.mode !== 'project') Gantt.close();   /* タイムラインの小窓は持ち越さない */
  if (state.mode === 'today') { renderTodayTab(); return; }
  if (state.mode === 'science') { renderScienceTab(); return; }
  if (state.mode === 'project') { renderProjectTab(); return; }
  if (state.mode === 'month') { renderMonthTab(); return; }
  if (state.mode === 'gtd') { renderGtdTab(); return; }
  if (state.mode === 'often') { renderDocsTab(); return; }
  if (state.mode === 'check') { renderCheckTab(); return; }
  syncCheckBadge();
  if (state.mode !== 'week') return;

  var wk = state.week;

  var paneP = $('#pane-pc'), paneS = $('#pane-sp');
  var err = $('#state-err');
  err.hidden = !state.error;
  $('#state-err-msg').textContent = '取得に失敗しました。' +
    (state.errorMsg ? '（' + state.errorMsg + '）' : '電波状況を確認してください。');
  paneP.classList.toggle('skeleton', state.loading);
  paneS.classList.toggle('skeleton', state.loading);

  var isThisWeek = state.weekStart === mondayOf(MOCK_TODAY || jstTodayString());
  $all('.js-wk-this').forEach(function (b) { b.disabled = isThisWeek; });

  syncKindFilterUI();       /* 区分フィルタ（2026-09-18）。Main と月タブで state を共有 */
  syncSchoolLegend();
  renderGrid();
  renderDayPane();          /* PC・SP 共通: 帯・日直等・今日のタスク・今日の情報を選択日で描く（2026-09-09） */
  renderWeekend(paneP);
  renderLinks(paneP);
  renderWeekend(paneS);
  renderLinks(paneS);
  ensureSchoolWide();       /* gridMode='school' のときだけ校内コマDBを取りに行く（キャッシュ済みなら再描画のみ） */
}

