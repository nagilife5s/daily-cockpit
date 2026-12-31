/* ==== プロジェクトのタイムライン（2026-12-23） ====
   GTD › Projects の中で、今までのカード一覧と切り替える。書き込むのは「実施予定日」だけ（右のパネルと、棒を動かす操作。setTaskDate / setTaskRange）。
   Notion から足して読むのは、見えている月の予定（月タブと同じ getMonth。state.months を共用）だけ。
   日の計算は js/caldays.js（日本時間）。 */
var Gantt = (function () {
  'use strict';
  var D = window.DT;
  var md = D.md, mdw = D.mdw, dow = D.dow, monday = D.monday, date = D.date, iso = D.iso, WD = D.WD;

  /* 国民の祝日（2026〜2028）と、学校の冬休み・閉庁日。年度が変わるときに足す */
  var HOLIDAYS = {};
  ('2026-01-01 2026-01-12 2026-02-11 2026-02-23 2026-03-20 2026-04-29 2026-05-03 2026-05-04 2026-05-05 2026-05-06 2026-07-20 2026-08-11 2026-09-21 2026-09-22 2026-09-23 2026-10-12 2026-11-03 2026-11-23 ' +
   '2027-01-01 2027-01-11 2027-02-11 2027-02-23 2027-03-21 2027-03-22 2027-04-29 2027-05-03 2027-05-04 2027-05-05 2027-07-19 2027-08-11 2027-09-20 2027-09-23 2027-10-11 2027-11-03 2027-11-23 ' +
   '2028-01-01 2028-01-10 2028-02-11 2028-02-23 2028-03-20 2028-04-29 2028-05-03 2028-05-04 2028-05-05 2028-07-17 2028-08-11 2028-09-18 2028-09-22 2028-10-09 2028-11-03 2028-11-23')
    .split(' ').forEach(function (d) { HOLIDAYS[d] = '祝日'; });
  var BREAKS = [['2026-12-26', '2027-01-08']];
  var CLOSED = [['2026-12-29', '2027-01-03']];
  window.DC_OFF = { holidays: HOLIDAYS, breaks: BREAKS, closed: CLOSED };   /* Close の「次の出勤日」も同じ表を使う（2026-12-24） */

  var S = { weeks: 0, offset: 0, flag: null, open: {}, boxOpen: {}, fold: { stuck: true }, mopen: {}, tray: false, sheet: null, mtab: 'day', mday: null, done: false };
  try { S.done = localStorage.getItem('dc.ganttDone') === '1'; } catch (e) {}
  var seen = function (t) { return S.done || !t.done; };       /* 表に出すタスク（完了は切り替えで） */
  var box = null;                   /* 描く場所（#project-root の中） */
  var M = null;                     /* 今の描画で使うデータ */

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in (attrs || {})) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    [kids].flat(Infinity).forEach(function (c) {
      if (c == null || c === false) return;
      e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    });
    return e;
  }
  var svg = function (p, cls) { return h('span', { class: 'gi ' + (cls || ''), 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16">' + p + '</svg>' }); };
  var I = {
    cal: '<rect x="2.3" y="3.3" width="11.4" height="10.2" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2.5 6.6h11M5.3 1.9v2.6M10.7 1.9v2.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
    flag: '<path d="M4 1.5v13" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M4.6 2.2h8.6l-2.4 3 2.4 3H4.6z" fill="currentColor"/>',
    ev: '<path d="M8 1.6 14.4 8 8 14.4 1.6 8z" fill="none" stroke="currentColor" stroke-width="2"/>',
    moon: '<path d="M10.5 1.8a6.4 6.4 0 1 0 3.9 10.1A5.6 5.6 0 0 1 10.500 1.8z" fill="currentColor"/>',
    q: '<circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.6 2"/><path d="M8 4.8v6.4M4.8 8h6.4" stroke="currentColor" stroke-width="1.8"/>',
    tray: '<path d="M2 9.5 4 3h8l2 6.5V13H2z M2 9.5h3.5l1 1.8h3l1-1.8H14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    check: '<path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    play: '<path d="M4.500 2.500 13 8l-8.500 5.500z" fill="currentColor"/>',
    all: '<path d="M8 2 14.500 5.500 8 9 1.500 5.500z M2 8.600 8 11.800l6-3.200 M2 11.200 8 14.400l6-3.200" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round"/>',
    work: '<path d="M2 5.500h12v8H2z M5.800 5.500V3h4.400v2.500 M2 9h12" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round"/>',
    home: '<path d="M2 7.500 8 2.500l6 5 M3.800 6.500V13.500h8.400V6.500" fill="none" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round" stroke-linecap="round"/>'
  };
  var isPhone = function () { return innerWidth < 700; };
  var tail = function (s) { return String(s || '').split('｜').pop() || String(s || ''); };
  var kindOfFilter = function () { return lsGetSafe('dc.pjKind', 'all'); };

  /* ---------- コックピットのデータを、画面で使う形にする ---------- */
  function months(a, b) {
    var out = [];
    for (var n = a; n <= b; n++) { var ym = iso(n).slice(0, 7); if (out.indexOf(ym) < 0) out.push(ym); }
    return out;
  }
  /* 予定は月ごとに1回だけ読む（月タブと同じ置き場）。まだ無い月は読みに行き、届いたら描き直す */
  var asked = {};
  function monthEvents(yms) {
    var all = [], wait = 0, failed = 0;
    yms.forEach(function (ym) {
      var ev = state.months[ym];
      if (ev) { all = all.concat(ev); return; }
      if (asked[ym] === 'failed') { failed++; return; }
      wait++;
      if (asked[ym]) return;
      asked[ym] = 'wait';
      Store.getMonth(ym, function (res) {
        delete asked[ym];
        state.months[ym] = (res && res.events) || [];
        redraw();
      }, function () { asked[ym] = 'failed'; redraw(); });
    });
    return { list: all, wait: wait, failed: failed };
  }

  function build(from, days) {
    var today = D.parse(todayStr());
    var kf = kindOfFilter();
    var projects = state.projects.filter(function (p) { return p.status !== 'Done'; }).map(function (p) {
      var pr = p.progress || {};
      return { id: p.id, name: p.name, kind: p.kind || '仕事', icon: p.icon || '・', goal: p.goal || '', box: pjIsBox(p), up: pjIsBox(p) ? '' : pjBoxId(p.id),
        created: D.parse(p.created), lastDone: D.parse(pr.lastDone), done: pr.done || 0, total: pr.total || 0 };
    });
    var P = {}; projects.forEach(function (p) { P[p.id] = p; });
    projects.forEach(function (p) { if (p.up && !P[p.up]) p.up = ''; });
    var tasks = DUMMY_TASKS.map(function (t) {
      var s = D.parse(t.date);
      return { id: t.id, name: t.name, p: (t.projectIds || []).filter(function (x) { return P[x]; })[0] || null,
        other: !!(t.projectIds || []).length, s: s, e: s == null ? null : Math.max(s, D.parse(t.dateEnd) || s), due: D.parse(t.deadline),
        done: t.status === 'Done', doing: t.status === 'In Progress', ai: t.assignee === 'AI', lk: LATE.kindOf(t, todayStr()), time: t.time, what: t.naiyo || '' };
    }).filter(function (t) { return t.p || !t.other; });   /* 終わったプロジェクトのタスクは出さない */
    var T = {}; tasks.forEach(function (t) { T[t.id] = t; });

    var got = monthEvents(months(Math.min(from, today), Math.max(from + days - 1, today + 13)));
    var events = [], used = {}, lessons = {}, off = {}, seen = {};
    got.list.forEach(function (r) {
      if (r.excluded || seen[r.id]) return;
      seen[r.id] = 1;
      var labels = r.periodLabels || [];
      if (labels.indexOf('private') >= 0) return;       /* プライベートの予定は出さない（月タブの初期と同じ） */
      var a = D.parse(r.date), b = Math.max(a, D.parse(r.endDate) || a);
      var rel = (r.relations || []).filter(function (x) { return P[x.id]; })[0];
      var periods = labels.filter(function (l) { return /^[1-6]校時$/.test(l); });
      var band = labels.filter(function (l) { return l === '行事' || l === '出張' || l === '休み' || l === '部活' || l === '放課後' || l === '進路'; });
      if (band.length || rel) events.push({ id: r.id, s: a, e: b, title: r.name, p: rel ? rel.id : null, time: r.time });
      for (var n = a; n <= b && n < a + 62; n++) {
        periods.forEach(function (l) { (used[n] = used[n] || {})[l] = 1; });
        if (periods.length) lessons[n] = (lessons[n] || 0) + 1;
        if (labels.indexOf('出張') >= 0 || (labels.indexOf('休み') >= 0 && !periods.length)) off[n] = 1;
      }
    });
    var cal = D.make({ holidays: HOLIDAYS, breaks: BREAKS, closed: CLOSED, events: [], lessons: {} });
    return { today: today, projects: projects, P: P, tasks: tasks, T: T, events: events, used: used, off: off, lessons: lessons, cal: cal,
      wait: got.wait, failed: got.failed, kf: kf, loadedMonths: got };
  }

  var homeOf = function (t) { return !!t.p && M.P[t.p].kind === 'プライベート'; };
  var days = function (t) { return t.s == null ? 1 : M.cal.days(t.s, t.e, homeOf(t)); };
  var rangeText = function (s, e) { return s === e ? mdw(s) : md(s) + '〜' + md(e); };
  var dcls = function (n) { var c = M.cal.color(n); return (c ? ' ' + c : '') + (n === M.today ? ' today' : '') + (n < M.today ? ' past' : ''); };
  var kindCls = function (t) { return homeOf(t) ? ' home' : ' work'; };
  /* 期限: 今日か過ぎた＝赤、3日以内＝黄。予定日だけが過ぎた物は「持ち越し」（灰） */
  var dueState = function (t) { return t.done || t.due == null ? '' : t.due <= M.today ? 'late' : t.due <= M.today + 3 ? 'soon' : ''; };
  var carried = function (t) { return t.lk === 'carry'; };   /* 数え方は late.js と同じ（期限切れに入る物は持ち越しに入れない。2026-12-31） */
  var overPast = function (t) { return t.lk === 'over' && t.s != null && t.e < M.today; };   /* 期限切れで、やる日も過ぎた物 */

  var inBox = function (t, p) { return t.p === p.id || (!!p.box && !!t.p && M.P[t.p].up === p.id); };
  function info(p, deep) {
    var o = M.tasks.filter(function (t) { return (deep ? inBox(t, p) : t.p === p.id) && !t.done; });
    var dated = o.filter(function (t) { return t.s != null; }).sort(function (a, b) { return a.s - b.s; });
    var last = Math.max(p.lastDone || 0, p.created || 0);
    var idle = last ? M.today - last : 0;
    return { open: o, next: dated[0] || null, undated: o.filter(function (t) { return t.s == null && t.p === p.id; }),
      late: o.filter(function (t) { return dueState(t) === 'late'; }).length,
      soon: o.filter(function (t) { return dueState(t) === 'soon'; }).length,
      none: !p.box && !o.length, idle: idle,
      /* 30日、終えた物がなく、これからの予定日もない */
      stale: !p.box && idle >= 30 && !dated.some(function (t) { return t.e >= M.today - 30; }) };
  }
  function trouble(i) {
    if (i.late) return { k: 'late', icon: I.flag, label: '期限が今日か過ぎた ' + i.late + '件', text: i.late };
    if (i.soon) return { k: 'soon', icon: I.flag, label: '期限が3日以内 ' + i.soon + '件', text: i.soon };
    if (i.none) return { k: 'none', icon: I.q, label: '次の一手がない', text: '' };
    if (i.stale) return { k: 'stale', icon: I.moon, label: i.idle + '日動いていない', text: '' };
    return null;
  }
  var group = function (i) { return i.late || i.soon ? 'hot' : i.stale || i.none ? 'stuck' : i.next ? 'run' : 'nodate'; };
  var GROUPS = [['hot', '要注意', I.flag], ['run', '進行中', I.play], ['nodate', '日付がまだ', I.tray], ['stuck', '止まっている', I.moon]];
  var kindOk = function (p) { return M.kf === 'all' || p.kind === M.kf; };
  var visible = function () { return M.projects.filter(function (p) { return kindOk(p) && (!S.flag || group(info(p)) === S.flag); }); };

  /* その日の混み具合。自分のタスクだけ。学校の日は仕事だけ、休みの日は全部。しぼり込みに関係なく数える */
  function load(n) {
    var school = M.cal.school(n);
    var list = M.tasks.filter(function (t) { return !t.done && !t.ai && t.s != null && M.cal.works(t.s, t.e, homeOf(t), n); });
    var count = list.filter(function (t) { return !school || !homeOf(t); }).length;
    var used = Object.keys(M.used[n] || {}).length;
    var slots = M.off[n] ? 0 : Math.max(0, 6 - used);
    var known = !!state.months[iso(n).slice(0, 7)];
    return { tasks: list, count: count, slots: slots, over: known ? Math.max(0, count - slots) : 0, known: known, used: used,
      events: M.events.filter(function (e) { return e.s <= n && n <= e.e; }) };
  }

  /* 予定は1件につき1つ。◇は始まりの日（表示より前に始まった物は、表示の最初の日）だけに付ける。毎日付けると大事な日が埋もれる */
  var startsOn = function (n, first) { return M.events.filter(function (e) { return Math.max(e.s, first) === n && e.e >= first; }); };
  var evName = function (e) { return e.title + (e.e > e.s ? '（' + md(e.s) + '〜' + md(e.e) + '）' : ''); };
  /* 期間の予定の帯。タスクの棒と違い、細い線で、押しても動かせない */
  function evSpan(e, cls, text) {
    var a = Math.max(e.s, M.from), b = Math.min(e.e, M.from + M.N - 1);
    return h('span', { class: 'g-span' + (cls ? ' ' + cls : '') + (e.s >= M.from ? ' from' : '') + (e.e <= M.from + M.N - 1 ? ' to' : ''), style: pos(a, b), title: '予定 ' + evName(e) + '（ここからは動かせません）' },
      /* 帯が短いと文字が帯を隠すので、そのときは右（右端が近ければ左）に出す */
      text ? h('b', b - a + 1 >= (M.weekly ? 7 : 4) ? {} : { class: M.from + M.N - 1 - b >= (M.weekly ? 7 : 4) ? 'right' : 'left' }, '予定 ' + md(e.s) + '〜' + md(e.e)) : null);
  }
  var evMark = function (e) { return h('span', { class: 'g-evm in', style: pos(e.s, e.s), title: e.title }, svg(I.ev)); };

  /* ---------- 部品 ---------- */
  function mark(i) {
    var x = trouble(i);
    return x ? h('span', { class: 'bd ' + x.k, title: x.label, role: 'img', 'aria-label': x.label }, [svg(x.icon), x.text]) : null;
  }
  function seg(cur, list, on) {
    return h('div', { class: 'seg', role: 'group' }, list.map(function (x) {
      return h('button', { 'aria-pressed': String(cur === x[0]), onclick: function () { on(x[0]); redraw(); } }, x[1]);
    }));
  }
  var kindSeg = function () {
    return h('div', { class: 'seg g-kinds', role: 'group', 'aria-label': '種類' }, [['all', 'すべて', I.all], ['仕事', '仕事', I.work], ['プライベート', '家', I.home]].map(function (x) {
      var on = M.kf === x[0];
      return h('button', { 'aria-pressed': String(on), 'aria-label': x[1], title: x[1], 'data-name': x[1], onclick: function () { lsSetSafe('dc.pjKind', x[0]); redraw(); } }, [svg(x[2]), h('span', { class: 'lb' }, x[1])]);
    }));
  };
  var doneBtn = function () {
    var label = S.done ? '完了したタスクも表示中（押すと隠す）' : '完了したタスクは隠しています（押すと出す）';
    return h('button', { class: 'g-btn g-donebtn' + (S.done ? ' on' : ''), title: label, 'aria-label': label, 'data-name': S.done ? '完了も表示中' : '完了を表示', 'aria-pressed': String(S.done),
      onclick: function () { S.done = !S.done; lsSetSafe('dc.ganttDone', S.done ? '1' : '0'); redraw(); } }, [svg(I.check), h('span', { class: 'lb' }, '完了')]);
  };
  function flagChips() {
    var all = M.projects.filter(kindOk).map(info);
    return h('div', { class: 'g-flags' }, [['hot', I.flag, '要注意'], ['stuck', I.moon, '止まっている']].map(function (f) {
      var n = all.filter(function (i) { return group(i) === f[0]; }).length;
      return h('button', { class: 'g-flag ' + f[0] + (S.flag === f[0] ? ' on' : ''), title: f[2], 'data-name': f[2], 'aria-label': f[2] + ' ' + n + '件', 'aria-pressed': String(S.flag === f[0]),
        onclick: function () { S.flag = S.flag === f[0] ? null : f[0]; if (S.flag) S.fold[S.flag] = false; if (isPhone() && S.flag) S.mtab = 'pj'; redraw(); } }, [svg(f[1]), h('span', { class: 'lb' }, f[2]), h('b', {}, n)]);
    }));
  }
  var undatedCount = function () { return M.projects.filter(kindOk).reduce(function (s, p) { return s + info(p).undated.length; }, 0); };

  function controls() {
    var ranges = [[2, '2週'], [4, '4週']]; if (innerWidth >= 1000) ranges.push([8, '8週']);
    var nUn = undatedCount();
    return h('div', { class: 'g-bar' }, [kindSeg(), flagChips(), doneBtn(),
      h('button', { class: 'g-btn g-traybtn' + (S.tray ? ' on' : ''), title: '日付がまだのタスク', 'data-name': '日付がまだ', 'aria-label': '日付がまだ ' + nUn + '件', 'aria-pressed': String(S.tray), onclick: function () { S.tray = !S.tray; redraw(); } }, [svg(I.tray), h('span', { class: 'lb' }, '日付がまだ'), h('b', {}, nUn)]),
      h('div', { class: 'g-range' }, [
        h('div', { class: 'g-nav' }, [
          h('button', { class: 'g-btn', 'aria-label': '前の週', onclick: function () { S.offset--; redraw(); } }, '‹'),
          h('button', { class: 'g-btn', 'aria-label': '次の週', onclick: function () { S.offset++; redraw(); } }, '›'),
          h('button', { class: 'g-btn g-now', onclick: function () { S.offset = 0; redraw(); } }, '今日')
        ]), seg(M.N / 7, ranges, function (v) { S.weeks = v; })])
    ]);
  }

  function todayStrip() {
    var vis = {}; visible().forEach(function (p) { vis[p.id] = 1; });
    var mine = M.tasks.filter(function (t) { return !t.done && !t.ai && (t.p ? vis[t.p] : M.kf !== 'プライベート' && !S.flag); });
    var today = mine.filter(function (t) { return t.s != null && M.cal.works(t.s, t.e, homeOf(t), M.today); });
    var late = mine.filter(function (t) { return dueState(t) === 'late'; }).length;
    var old = mine.filter(carried).length;
    var by = {}; today.forEach(function (t) { var k = t.p || ''; by[k] = (by[k] || 0) + 1; });
    return h('section', { class: 'g-card g-today' }, [
      h('b', { class: 'g-tl' }, 'TODAY'), h('em', {}, mdw(M.today)),
      today.length ? h('span', { class: 'g-tsum' }, '自分のタスク ' + today.length + '件') : null,
      typeof openTodayPicker === 'function' ? h('button', { class: 'g-pick', type: 'button', onclick: function () { openTodayPicker(); } }, '＋ 今日に入れるタスクを選ぶ') : null,
      h('div', { class: 'g-tchips' }, Object.keys(by).map(function (k) {
        var p = M.P[k], label = (p ? p.name : 'プロジェクトなし') + ' ' + by[k] + '件';
        var short = p ? String(p.name).replace(/^R\d+(-R\d+)?[｜|\s]*/, '') : 'その他';
        return h('button', { class: 'g-tchip', title: label, 'aria-label': label, onclick: function () { openSheet(p ? { type: 'project', id: p.id } : { type: 'day', n: M.today }); } },
          [p && p.icon ? h('span', {}, p.icon) : null, h('span', { class: 'g-tn' }, short), h('b', {}, by[k] + '件')]);
      })),
      !today.length ? h('span', { class: 'g-none' }, '今日のタスクはありません') : null,
      late ? h('span', { class: 'bd late', title: '期限が今日か過ぎた ' + late + '件' }, [svg(I.flag), late]) : null,
      old ? h('span', { class: 'bd carry', title: '予定日が過ぎた ' + old + '件' }, '持ち越し ' + old) : null,
    ]);
  }
  function notice() {
    if (M.failed) return h('div', { class: 'g-notice' }, ['予定を読めませんでした（混み具合と◇は出ていません）', h('button', { class: 'g-btn', onclick: function () { asked = {}; redraw(); } }, '読み直す')]);
    if (M.wait) return h('div', { class: 'g-notice' }, '予定を読み込み中…');
    return null;
  }

  /* ---------- タイムライン（Mac・iPad） ---------- */
  function pos(a, b) { var s = Math.max(a, M.from), e = Math.min(b, M.from + M.N - 1); return 'left:' + ((s - M.from) / M.N * 100) + '%;width:' + ((e - s + 1) / M.N * 100) + '%'; }
  var inView = function (s, e) { return e >= M.from && s < M.from + M.N; };
  function goWeek(n) { S.weeks = 2; S.offset = Math.round((monday(n) - monday(M.today - 1)) / 7); redraw(); }
  function loadCell(n) {
    var l = load(n);
    var label = mdw(n) + ' 予定のコマ' + l.used + ' 使える枠' + l.slots + ' タスク' + l.count + (l.over ? ' はみ出し' + l.over : '');
    return h('button', { class: 'g-ld' + dcls(n), 'data-day': n, style: pos(n, n), title: label, 'aria-label': label, onclick: function () { openSheet({ type: 'day', n: n }); } },
      l.over ? h('span', { class: 'over' }, '+' + l.over) : l.count ? h('i', { class: 'use', style: 'height:' + Math.min(14, 3 + l.count * 2) + 'px' }) : null);
  }
  function header() {
    var key = h('span', { class: 'g-key' }, [h('i', { class: 'k-bar' }), 'やる日', svg(I.flag), '期限', svg(I.ev, 'evc'), '予定']);
    var daysRow = [], loads = [], evs = [];
    if (M.weekly) {
      for (var w = 0; w < M.N; w += 7) (function (n) {
        var over = 0, ne = 0;
        for (var k = n; k < n + 7; k++) { over += load(k).over; ne += startsOn(k, M.from).length; }
        daysRow.push(h('button', { class: 'g-dh' + (n <= M.today && M.today < n + 7 ? ' today' : ''), style: pos(n, n + 6), title: md(n) + 'の週を2週表示で開く', onclick: function () { goWeek(n); } }, [h('small', {}, '週'), h('b', {}, md(n))]));
        loads.push(h('button', { class: 'g-ld', style: pos(n, n + 6), 'aria-label': md(n) + 'の週 はみ出し' + over, onclick: function () { goWeek(n); } }, over ? h('span', { class: 'over' }, '+' + over) : null));
        if (ne) evs.push(h('button', { class: 'g-evm', style: pos(n, n + 6), 'aria-label': md(n) + 'の週の予定 ' + ne + '件', onclick: function () { goWeek(n); } }, [svg(I.ev), h('span', {}, ne)]));
      })(M.from + w);
    } else {
      for (var j = 0; j < M.N; j++) (function (n, j) {
        var d = date(n), first = j === 0 || d.getUTCDate() === 1;
        daysRow.push(h('button', { class: 'g-dh' + dcls(n), 'data-day': n, style: pos(n, n), title: mdw(n) + (M.cal.holiday(n) ? ' 祝日' : ''), onclick: function () { openSheet({ type: 'day', n: n }); } }, [
          h('small', {}, first ? (d.getUTCMonth() + 1) + '月' : WD[dow(n)]), h('b', {}, d.getUTCDate())]));
        loads.push(loadCell(n));
        var list = startsOn(n, M.from);
        if (list.length) {
          var names = list.map(evName).join('・');
          evs.push(h('button', { class: 'g-evm', style: pos(n, n), title: mdw(n) + ' ' + names, 'aria-label': mdw(n) + ' 予定 ' + names, onclick: function () { openSheet({ type: 'day', n: n }); } },
            [svg(I.ev), M.N <= 14 ? h('span', {}, list.length > 1 ? list[0].title.slice(0, 3) + '+' + (list.length - 1) : list[0].title) : null]));
        }
      })(M.from + j, j);
    }
    return h('div', { class: 'g-head' }, [
      h('div', { class: 'g-row days' }, [h('div', { class: 'g-lab' }, h('span', { class: 'g-htitle' }, 'TIMELINE')), h('div', { class: 'g-track' }, daysRow)]),
      h('div', { class: 'g-row loads' }, [h('div', { class: 'g-lab' }, h('span', { class: 'g-key', title: '使える枠（6コマ−授業と予定のコマ）に入りきらないタスクの数' }, '枠からはみ出し')), h('div', { class: 'g-track' }, loads)]),
      h('div', { class: 'g-row evs' }, [h('div', { class: 'g-lab' }, key), h('div', { class: 'g-track' }, evs)])
    ]);
  }
  /* 棒の中の「やらない日」（休み・週末）は抜いて見せる */
  function gaps(t) {
    var a = Math.max(t.s, M.from), b = Math.min(t.e, M.from + M.N - 1), out = [];
    for (var n = a; n <= b; n++) {
      if (M.cal.works(t.s, t.e, homeOf(t), n)) continue;
      var m = n;
      while (m < b && !M.cal.works(t.s, t.e, homeOf(t), m + 1)) m++;
      out.push(h('span', { class: 'gap', style: 'left:' + ((n - a) / (b - a + 1) * 100) + '%;width:' + ((m - n + 1) / (b - a + 1) * 100) + '%' }));
      n = m;
    }
    return out;
  }
  function marker(t, compact) {
    var out = [], ds = dueState(t), dueIn = t.due != null && !t.done && inView(t.due, t.due);
    if (t.s != null) {
      var label = t.name + ' ' + rangeText(t.s, t.e) + (t.due != null ? ' 期限' + md(t.due) : '') + (t.done ? ' 完了' : carried(t) ? ' 持ち越し' : '');
      var cls = 'g-bar2' + kindCls(t) + (t.done ? ' done' : carried(t) ? ' carried' : ds === 'late' ? ' late' : '') + (t.doing && !t.done ? ' doing' : '') + (compact ? ' mini' : '');
      if (inView(t.s, t.e)) {
        /* 動かせるのは、開いた行の終わっていない1件の棒だけ（閉じた行は棒が重なり名前も出ないので、取り違える） */
        var move = !compact && !t.done, size = move && t.e > t.s;
        out.push(h('button', { class: cls + (move ? ' drag' : ''), style: pos(t.s, t.e), title: label, 'aria-label': label, 'data-task': t.id,
          onclick: function (e) { e.stopPropagation(); openSheet({ type: 'task', id: t.id }); } }, [t.done ? svg(I.check) : null, gaps(t),
          size && t.s >= M.from ? h('span', { class: 'g-hd l' }) : null, size && t.e <= M.from + M.N - 1 ? h('span', { class: 'g-hd r' }) : null]));
      } else if (!compact) {
        var before = t.e < M.from, style = null;
        /* 期間の外の日付の文字は、同じはしにある期限の旗をよける */
        if (dueIn) {
          var col = t.due - M.from, near = Math.ceil(56 / (M.trackW / M.N));
          if (before && col < near) style = 'left:calc(' + ((col + 1) / M.N * 100) + '% + 2px)';
          if (!before && M.N - 1 - col < near) style = 'right:calc(' + ((M.N - col) / M.N * 100) + '% + 2px)';
        }
        out.push(h('button', { class: 'g-off ' + (before ? 'l' : 'r'), style: style, onclick: function () { goWeek(t.s); } }, before ? '‹ ' + md(t.e) : md(t.s) + ' ›'));
      }
    }
    if (dueIn) out.push(h('span', { class: 'g-due ' + ds, style: pos(t.due, t.due), title: '期限 ' + mdw(t.due) }, svg(I.flag)));
    return out;
  }
  function weekCounts(list, p) {
    var out = [];
    for (var w = 0; w < M.N; w += 7) (function (n) {
      var here = list.filter(function (t) { return t.s <= n + 6 && t.e >= n; });
      var flag = here.some(function (t) { return t.due != null && t.due >= n && t.due <= n + 6 && dueState(t) === 'late'; });
      if (here.length) out.push(h('button', { class: 'g-wk' + kindCls(here[0]) + (flag ? ' late' : ''), style: pos(n, n + 6), 'aria-label': p.name + ' ' + md(n) + 'の週 ' + here.length + '件', onclick: function () { S.open[p.id] = true; goWeek(n); } }, here.length));
    })(M.from + w);
    return out;
  }
  function taskRow(t, sub) {
    return h('div', { class: 'g-row task' + (t.done ? ' done' : '') + (sub ? ' sub' : '') }, [
      h('div', { class: 'g-lab' }, [h('button', { class: 'g-tname', title: t.name, onclick: function () { openSheet({ type: 'task', id: t.id }); } }, tail(t.name))]),
      h('div', { class: 'g-track' }, marker(t, false))
    ]);
  }
  var rowTasks = function (p, deep) {
    return M.tasks.filter(function (t) { return (deep ? inBox(t, p) : t.p === p.id) && seen(t) && (t.s != null || (t.due != null && !t.done)); })
      .sort(function (a, b) { return (a.s == null ? a.due : a.s) - (b.s == null ? b.due : b.s); });
  };
  /* 通年の箱。閉じているときは中の全部を小さな棒で、開くと「箱に直接」と中の仕事を開いて並べる */
  function boxRows(b, works) {
    var i = info(b, true), open = S.boxOpen[b.id] != null ? S.boxOpen[b.id] : !!S.flag;
    var toggle = function () { S.boxOpen[b.id] = !open; redraw(); };
    var all = rowTasks(b, true), direct = rowTasks(b, false);
    var dated = all.filter(function (t) { return t.s != null; });
    var track = [];
    if (!open) track = M.weekly ? weekCounts(dated.filter(function (t) { return !t.done; }), b) : all.map(function (t) { return marker(t, true); });
    var rows = [h('div', { class: 'g-row pj box' + (open ? ' open' : ''), 'data-pj': b.id }, [
      h('div', { class: 'g-lab' }, [
        h('button', { class: 'g-car', 'aria-expanded': String(open), 'aria-label': b.name + (open ? ' を閉じる' : ' を開く'), onclick: toggle }, open ? '▾' : '▸'),
        h('button', { class: 'g-pjbtn', title: b.name, onclick: function () { openSheet({ type: 'project', id: b.id }); } }, [
          h('b', {}, [h('span', { class: 'g-ic' }, b.icon), b.name]), h('small', {}, '仕事 ' + works.length + '・タスク ' + i.open.length)]),
        mark(i)
      ]),
      h('div', { class: 'g-track', onclick: toggle }, track)
    ])];
    if (!open) return rows;
    if (!M.weekly) {
      var shown = direct.filter(function (t) { return !t.done || (t.s != null && inView(t.s, t.e)); });
      if (shown.length) rows.push(h('div', { class: 'g-row task direct' }, [h('div', { class: 'g-lab' }, h('span', { class: 'g-none' }, '箱に直接')), h('div', { class: 'g-track' })]));
      shown.forEach(function (t) { rows.push(taskRow(t, true)); });
      M.events.filter(function (e) { return e.p === b.id && inView(e.s, e.e); }).forEach(function (e) {
        rows.push(h('div', { class: 'g-row task ev sub', 'data-ev': e.id }, [
          h('div', { class: 'g-lab' }, [svg(I.ev, 'evc'), h('span', { class: 'g-tname', title: evName(e) }, e.title)]),
          h('div', { class: 'g-track' }, e.e > e.s ? evSpan(e, '', true) : evMark(e))
        ]));
      });
    }
    works.forEach(function (w) { rows = rows.concat(projectRows(w)); });
    return rows;
  }
  function projectRows(p) {
    var i = info(p), want = S.open[p.id] != null ? S.open[p.id] : !!p.up, open = want && !M.weekly, rows = [];
    var toggle = function () { S.open[p.id] = !want; redraw(); };
    var sub = i.next ? '→ ' + tail(i.next.name) : i.none ? '次の一手がない' : '日付がまだ';
    var mine = rowTasks(p, false);
    var dated = mine.filter(function (t) { return t.s != null; });
    var evs = M.events.filter(function (e) { return e.p === p.id && inView(e.s, e.e); }).sort(function (a, b) { return a.s - b.s; });
    var track = [];
    if (M.weekly) track = weekCounts(dated.filter(function (t) { return !t.done; }), p);
    else if (!open) {
      mine.forEach(function (t, k) {
        track.push(marker(t, true));
        if (t.s == null || t.done || !inView(t.s, t.e)) return;
        if (dated.some(function (u) { return mine.indexOf(u) < k && u.e === t.e; })) return;
        var after = t.e + 1, stop = M.from + M.N;
        mine.forEach(function (u) { if (u !== t && u.s != null && u.s >= after) stop = Math.min(stop, u.s); if (u.due != null && u.due >= after) stop = Math.min(stop, u.due); });
        evs.forEach(function (e) { if (e.e === e.s && e.s >= after) stop = Math.min(stop, e.s); });
        if (dated.some(function (u) { return u !== t && u.s < after && u.e >= after; })) return;
        var room = (stop - after) * (M.trackW / M.N) - 8;
        if (room >= 52 && after >= M.from) track.push(h('span', { class: 'g-blabel', style: 'left:calc(' + ((after - M.from) / M.N * 100) + '% + 4px);max-width:' + Math.floor(room) + 'px' }, tail(t.name)));
      });
      evs.forEach(function (e) { track.push(e.e > e.s ? evSpan(e, 'low') : evMark(e)); });
    }
    rows.push(h('div', { class: 'g-row pj' + (p.up ? ' child' : '') + (open ? ' open' : ''), 'data-pj': p.id }, [
      h('div', { class: 'g-lab' }, [
        h('button', { class: 'g-car', 'aria-expanded': String(open), 'aria-label': p.name + (open ? ' を閉じる' : ' を開く'), disabled: M.weekly, onclick: toggle }, open ? '▾' : '▸'),
        h('button', { class: 'g-pjbtn', title: p.name, onclick: function () { openSheet({ type: 'project', id: p.id }); } }, [
          h('b', {}, [h('span', { class: 'g-ic' }, p.icon), p.name]), h('small', {}, sub)]),
        mark(i)
      ]),
      h('div', { class: 'g-track', onclick: function () { if (!M.weekly) toggle(); } }, track)
    ]));
    if (open) {
      var shown = mine.filter(function (t) { return !t.done || (t.s != null && inView(t.s, t.e)); });
      shown.forEach(function (t) { rows.push(taskRow(t, !!p.up)); });
      evs.forEach(function (e) {
        rows.push(h('div', { class: 'g-row task ev', 'data-ev': e.id }, [
          h('div', { class: 'g-lab' }, [svg(I.ev, 'evc'), h('span', { class: 'g-tname', title: evName(e) }, e.title)]),
          h('div', { class: 'g-track' }, e.e > e.s ? evSpan(e, '', true) : evMark(e))
        ]));
      });
      if (!shown.length) rows.push(h('div', { class: 'g-row task' }, [h('div', { class: 'g-lab' }, h('span', { class: 'g-none' }, '日付のあるタスクはありません')), h('div', { class: 'g-track' })]));
    }
    return rows;
  }
  function undatedList(cls) {
    return visible().filter(function (p) { return info(p).undated.length; }).map(function (p) {
      return h('div', { class: 'g-trayg' }, [h('h3', {}, [h('span', { class: 'g-ic' }, p.icon), p.name]),
        info(p).undated.map(function (t) { return h('button', { class: 'g-un' + kindCls(t), title: t.name, onclick: function () { openSheet({ type: 'task', id: t.id }); } }, tail(t.name)); })]);
    });
  }
  function tray() {
    return h('aside', { class: 'g-card g-tray', 'aria-label': '日付がまだのタスク' }, [
      h('h2', { class: 'g-h' }, [h('span', {}, '日付まだ'), h('em', {}, undatedCount()), h('i'), h('button', { class: 'g-x', 'aria-label': '閉じる', onclick: function () { S.tray = false; redraw(); } }, '×')]),
      h('div', { class: 'g-traylist' }, undatedList())
    ]);
  }
  function empty(msg, reset) {
    return h('div', { class: 'g-empty' }, [h('img', { src: 'chara/nagira-wave.png', alt: '' }), h('p', {}, msg), reset ? h('button', { class: 'g-btn', onclick: reset }, 'しぼり込みを外す') : null]);
  }
  var order = function (a, b) {
    var x = info(a), y = info(b);
    return (y.late - x.late) || ((x.next ? x.next.s : 1e9) - (y.next ? y.next.s : 1e9)) || a.name.localeCompare(b.name, 'ja');
  };
  /* 出す箱と、その中の仕事。仕事の箱が先、家のことの箱が後。旗のしぼり込み中は、当てはまる中身がある箱だけ */
  function boxes() {
    var vis = visible(), seenIds = {};
    vis.forEach(function (p) { seenIds[p.id] = 1; });
    return M.projects.filter(function (p) { return p.box && kindOk(p); })
      .sort(function (a, b) { return (a.kind === 'プライベート') - (b.kind === 'プライベート') || a.name.localeCompare(b.name, 'ja'); })
      .map(function (b) { return { box: b, works: vis.filter(function (p) { return p.up === b.id; }).sort(order) }; })
      .filter(function (x) { return !S.flag || x.works.length || seenIds[x.box.id]; });
  }
  function timeline() {
    var vis = visible(), rows = [];
    var bx = boxes();
    bx.forEach(function (x) { rows = rows.concat(boxRows(x.box, x.works)); });
    var loose = bx.length ? vis.filter(function (p) { return !p.box && !p.up; }) : vis;
    GROUPS.forEach(function (g) {
      var list = loose.filter(function (p) { return group(info(p)) === g[0]; });
      if (!list.length) return;
      list.sort(order);
      var folded = !!S.fold[g[0]];
      rows.push(h('button', { class: 'g-group ' + g[0], 'aria-expanded': String(!folded), onclick: function () { S.fold[g[0]] = !folded; redraw(); } },
        [h('span', { class: 'car' }, folded ? '▸' : '▾'), svg(g[2]), h('b', {}, g[1]), h('em', {}, list.length),
          folded ? h('span', { class: 'peek' }, list.map(function (p) { return p.icon; }).join(' ')) : null]));
      if (!folded) list.forEach(function (p) { rows = rows.concat(projectRows(p)); });
    });
    var cols = [];
    for (var k = 0; k < M.N; k++) {
      var n = M.from + k;
      if (M.weekly) { if (k % 7 === 0) cols.push(h('i', { class: 'g-col wk' + (n <= M.today && M.today < n + 7 ? ' today' : ''), style: pos(n, n + 6) })); }
      else cols.push(h('i', { class: 'g-col' + dcls(n) + (dow(n) === 1 ? ' wk' : ''), 'data-col': n, style: pos(n, n) }));
    }
    var grid = h('section', { class: 'g-card g-grid' + (M.weekly ? ' weekly' : '') }, [
      h('div', { class: 'g-cols' }, cols), header(), h('div', { class: 'g-rows' }, rows),
      !rows.length ? empty('条件に合うプロジェクトはありません', function () { S.flag = null; lsSetSafe('dc.pjKind', 'all'); redraw(); }) : null
    ]);
    var wheel = 0;
    grid.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      wheel += e.deltaX;
      if (Math.abs(wheel) > 120) { S.offset += wheel > 0 ? 1 : -1; wheel = 0; redraw(); }
    }, { passive: false });
    return h('div', { class: 'g-wrap' + (S.tray ? ' with-tray' : '') }, [grid, S.tray ? tray() : null]);
  }

  /* ---------- iPhone ---------- */
  function goDay(n) {
    S.mday = n; S.mtab = 'day'; S.mopen[n] = true; redraw();
    var x = box.querySelector('[data-mday="' + n + '"]');
    if (x) scrollTo(0, x.getBoundingClientRect().top + scrollY - (box.querySelector('.g-strip').offsetHeight + 8));
  }
  function weekStrip() {
    var first = monday(S.mday), cells = [];
    for (var n = first; n < first + 7; n++) (function (n) {
      var l = load(n);
      cells.push(h('button', { class: 'g-wd' + dcls(n) + (n === S.mday ? ' sel' : ''), 'data-day': n, 'aria-label': mdw(n) + ' タスク' + l.count + (l.over ? ' はみ出し' + l.over : ''), onclick: function () { goDay(n); } }, [
        h('small', {}, WD[dow(n)]), h('b', {}, date(n).getUTCDate()), l.over ? h('span', { class: 'over' }, '+' + l.over) : h('i', { class: 'use', style: l.count ? '' : 'visibility:hidden' })
      ]));
    })(n);
    return h('div', { class: 'g-strip g-card' }, [
      h('button', { class: 'g-arrow', 'aria-label': '前の週', onclick: function () { S.mday -= 7; redraw(); } }, '‹'),
      h('div', { class: 'g-week' }, cells),
      h('button', { class: 'g-arrow', 'aria-label': '次の週', onclick: function () { S.mday += 7; redraw(); } }, '›')
    ]);
  }
  function mtask(t) {
    var p = t.p ? M.P[t.p] : null, ds = dueState(t), k = days(t);
    return h('div', { class: 'g-mt' + kindCls(t) + (t.done ? ' done' : ''), 'data-task': t.id }, [
      h('button', { class: 'g-mtmain', onclick: function () { openSheet({ type: 'task', id: t.id }); } }, [
        h('b', {}, tail(t.name)),
        h('small', {}, [h('span', { class: 'g-pn' }, p ? p.icon + ' ' + p.name : 'プロジェクトなし'),
          k > 1 ? h('span', { class: 'g-when' }, k + '日') : null,
          carried(t) || overPast(t) ? h('span', { class: 'g-when' }, md(t.s) + 'から') : null,
          t.due != null && !t.done ? h('span', { class: 'bd ' + (ds || 'carry') }, [svg(I.flag), md(t.due)]) : null])
      ])
    ]);
  }
  function mDay() {
    var vis = {}; visible().forEach(function (p) { vis[p.id] = 1; });
    var ok = function (t) { return t.p ? vis[t.p] : M.kf !== 'プライベート' && !S.flag; };
    var first = monday(S.mday), out = [];
    var old = M.tasks.filter(function (t) { return ok(t) && !t.ai && carried(t); });
    var fold = function (key, head, body, cls, attrs) {
      var open = S.mopen[key] != null ? S.mopen[key] : (key === M.today || key === M.today + 1);
      return h('div', Object.assign({ class: 'g-mday ' + cls + (open ? ' open' : '') }, attrs), [
        h('button', { class: 'g-mhead', 'aria-expanded': String(open), onclick: function () { S.mopen[key] = !open; redraw(); } }, head),
        open ? body() : null
      ]);
    };
    /* 期限切れでやる日も過ぎた物は、日の並びに出ないので、持ち越しの上に別の組で出す */
    var past = M.tasks.filter(function (t) { return ok(t) && !t.ai && overPast(t); });
    if (past.length && first <= M.today) out.push(fold('over', [h('b', {}, '期限切れ'), h('span', { class: 'g-cnt' }, past.length + '件'), h('span', { class: 'g-sp' }), h('span', { class: 'bd late', title: '期限を過ぎた' }, [svg(I.flag), past.length])], function () { return past.map(mtask); }, 'old'));
    var oldLate = old.filter(function (t) { return dueState(t) === 'late'; }).length;
    if (old.length && first <= M.today) out.push(fold('old', [h('b', {}, '持ち越し'), h('span', { class: 'g-cnt' }, old.length + '件'), h('span', { class: 'g-sp' }),
      oldLate ? h('span', { class: 'bd late', title: '期限が今日' }, [svg(I.flag), oldLate]) : null], function () { return old.map(mtask); }, 'old'));
    for (var n = first; n < first + 14; n++) {
      if (n < M.today && first <= M.today) continue;
      (function (n) {
        var l = load(n), ts = l.tasks.filter(ok).filter(seen), evs = startsOn(n, Math.max(first, first <= M.today ? M.today : first));
        out.push(fold(n, [h('b', { class: dcls(n) }, mdw(n)), n === M.today ? h('span', { class: 'now' }, '今日') : null, M.cal.holiday(n) ? h('small', {}, '祝日') : null, h('span', { class: 'g-sp' }),
          evs.length ? h('span', { class: 'g-cnt ev' }, [svg(I.ev), evs.length]) : null,
          ts.length ? h('span', { class: 'g-cnt' }, ts.length + '件') : null, l.over ? h('span', { class: 'over' }, '+' + l.over) : null],
        function () { return [evs.map(function (e) { return h('div', { class: 'g-mev' }, [svg(I.ev), evName(e)]); }), ts.map(mtask)]; }, dcls(n), { 'data-mday': n }));
      })(n);
    }
    return h('div', { class: 'g-mlist' }, out);
  }
  function mProjects() {
    var out = [], vis = visible();
    var card = function (p, deep) {
      var i = info(p, deep);
      return h('button', { class: 'g-mpj g-card' + (p.kind === 'プライベート' ? ' home' : ' work') + (p.up ? ' child' : ''), onclick: function () { openSheet({ type: 'project', id: p.id }); } }, [
        h('span', { class: 'txt' }, [h('b', {}, [h('span', { class: 'g-ic' }, p.icon), p.name]), h('small', {}, i.next ? '→ ' + md(i.next.s) + ' ' + tail(i.next.name) : i.none ? '次の一手がない' : '日付がまだ')]),
        mark(i)
      ]);
    };
    var bx = boxes();
    bx.forEach(function (x) {
      var b = x.box, open = S.boxOpen[b.id] != null ? S.boxOpen[b.id] : !!S.flag;
      out.push(h('button', { class: 'g-group box', 'aria-expanded': String(open), 'data-pj': b.id, onclick: function () { S.boxOpen[b.id] = !open; redraw(); } },
        [h('span', { class: 'car' }, open ? '▾' : '▸'), h('span', { class: 'g-ic' }, b.icon), h('b', {}, b.name), h('em', {}, info(b, true).open.length), mark(info(b, true))]));
      if (!open) return;
      var direct = info(b).open.filter(seen);
      if (direct.length) out.push(card(b, false));
      direct.forEach(function (t) { out.push(mtask(t)); });
      x.works.forEach(function (w) { out.push(card(w)); });
    });
    var loose = bx.length ? vis.filter(function (p) { return !p.box && !p.up; }) : vis;
    GROUPS.forEach(function (g) {
      var list = loose.filter(function (p) { return group(info(p)) === g[0]; });
      if (!list.length) return;
      var folded = !!S.fold[g[0]];
      out.push(h('button', { class: 'g-group ' + g[0], 'aria-expanded': String(!folded), onclick: function () { S.fold[g[0]] = !folded; redraw(); } }, [h('span', { class: 'car' }, folded ? '▸' : '▾'), svg(g[2]), h('b', {}, g[1]), h('em', {}, list.length)]));
      if (folded) return;
      list.forEach(function (p) {
        var i = info(p);
        out.push(h('button', { class: 'g-mpj g-card' + (p.kind === 'プライベート' ? ' home' : ' work'), onclick: function () { openSheet({ type: 'project', id: p.id }); } }, [
          h('span', { class: 'txt' }, [h('b', {}, [h('span', { class: 'g-ic' }, p.icon), p.name]), h('small', {}, i.next ? '→ ' + md(i.next.s) + ' ' + tail(i.next.name) : i.none ? '次の一手がない' : '日付がまだ')]),
          mark(i)
        ]));
      });
    });
    return h('div', { class: 'g-mlist' }, out.length ? out : empty('条件に合うプロジェクトはありません', function () { S.flag = null; lsSetSafe('dc.pjKind', 'all'); redraw(); }));
  }
  function phone() {
    var tab = function (k, label, icon, al) {
      return h('button', { 'aria-pressed': String(S.mtab === k), 'aria-label': al, onclick: function () { S.mtab = k; redraw(); } }, [icon ? svg(icon) : null, label]);
    };
    return [
      weekStrip(),
      h('div', { class: 'g-mbar' }, [
        h('div', { class: 'seg g-mtabs' }, [tab('day', '日'), tab('pj', 'プロジェクト'), tab('tray', '日付がまだ ' + undatedCount(), null, '日付がまだ')]),
        h('button', { class: 'g-btn', onclick: function () { S.mopen = {}; goDay(M.today); } }, '今日')
      ]),
      h('div', { class: 'g-bar' }, [kindSeg(), flagChips(), doneBtn()]),
      notice(),
      S.mtab === 'day' ? mDay() : S.mtab === 'pj' ? mProjects() : h('div', { class: 'g-mlist' }, undatedList())
    ];
  }

  /* ---------- 小窓（読むだけ。直すときはプロジェクトの画面か Board で） ---------- */
  function openSheet(s) { S.from = document.activeElement; S.sheet = s; S.saveError = null; drawSheet(); }
  function close() { if (!S.sheet && !document.querySelector('.g-shade')) return; S.sheet = null; drawSheet(); }
  function openProject(id) { S.sheet = null; drawSheet(); state.projectId = id; window.scrollTo(0, 0); withTransition(renderProjectTab); }
  /* 予定日を変える。終了日と時刻は setTaskDate と保存側が保つ。期限は触らない */
  function moveTask(id, n) {
    var t = DUMMY_TASKS.find(function (x) { return x.id === id; });
    if (!t || t.date === iso(n)) return;
    S.saveError = null;
    setTaskDate(t, iso(n), false, function (snap) {
      S.saveError = { id: id, text: '保存できませんでした。予定日は ' + (snap.date ? mdw(D.parse(snap.date)) : 'なし') + ' のままです。' };
      redraw();
    });
  }
  /* カレンダーは、どの画面とも同じ部品（datepick.js。月曜始まり）で開く（2026-12-31）。
     混み具合の線は残した：細い線＝その日に自分のタスクがある、太い線＝はみ出し。期限は旗、今の期間は帯 */
  function calendar(t) {
    var open = function (e) {
      var lines = {};
      for (var n = M.today - 62; n <= M.today + 400; n++) { var l = load(n); if (l.over) lines[iso(n)] = 'over'; else if (l.count) lines[iso(n)] = 'load'; }
      var marks = {}; if (t.due != null) marks[iso(t.due)] = 'due';
      DP.open({ anchor: e.currentTarget, value: t.s != null ? iso(t.s) : null, title: '予定日', name: t.name,
        range: t.s != null && t.e > t.s ? [iso(t.s), iso(t.e)] : null, marks: marks, lines: lines,
        note: '予定日だけを変えます。期限は変わりません。',
        onPick: function (d) { if (d) moveTask(t.id, D.parse(d)); } });
    };
    return h('button', { class: 'g-btn g-calbtn', 'data-act': 'cal', 'aria-haspopup': 'dialog', onclick: open }, [svg(I.cal), 'カレンダーから選ぶ']);
  }
  function quick(t) {
    return h('div', { class: 'g-quick' }, [['今日', M.today], ['明日', M.today + 1], ['来週月', monday(M.today) + 7]].map(function (q) {
      return h('button', { class: 'g-btn' + (t.s === q[1] ? ' on' : ''), 'data-quick': q[0], onclick: function () { moveTask(t.id, q[1]); } }, [q[0], h('small', {}, md(q[1]))]);
    }));
  }
  /* 完了は Board と同じ道（finishTask。完了日も残り、元に戻せる）。編集は今の編集画面を開く（閉じるとタイムラインの同じ場所） */
  function completeTask(id) {
    var t = DUMMY_TASKS.find(function (x) { return x.id === id; });
    if (!t || t.status === 'Done') return;
    close();
    finishTask(t, false);
  }
  function editTask(id) { close(); openTaskEditor(id); }
  function sheetTask(t) {
    var p = t.p ? M.P[t.p] : null, ds = dueState(t);
    return [
      p ? h('button', { class: 'g-pjlink' + kindCls(t), onclick: function () { openSheet({ type: 'project', id: p.id }); } }, [h('span', { class: 'g-ic' }, p.icon), p.name, ' ›']) : null,
      h('h2', {}, tail(t.name)),
      h('dl', {}, [
        h('dt', {}, '予定日'), h('dd', {}, t.s == null ? 'まだ' : rangeText(t.s, t.e) + (days(t) > 1 ? '（' + days(t) + '日）' : '') + (t.time ? ' ' + t.time : '')),
        h('dt', {}, '期限'), h('dd', {}, t.due != null ? h('span', { class: ds ? 'bd ' + ds : '' }, mdw(t.due) + (t.done ? '' : t.due < M.today ? ' 過ぎた' : t.due === M.today ? ' 今日' : ' あと' + (t.due - M.today) + '日')) : 'なし'),
        t.done || t.doing ? [h('dt', {}, '状態'), h('dd', {}, t.done ? '完了' : '進行中')] : null,
        t.ai ? [h('dt', {}, '担当'), h('dd', {}, 'AI')] : null,
        t.what ? [h('dt', {}, '内容'), h('dd', { class: 'pre' }, t.what)] : null
      ]),
      S.saveError && S.saveError.id === t.id ? h('p', { class: 'g-saveerr', role: 'alert' }, S.saveError.text) : null,
      h('div', { class: 'g-acts' }, [
        t.done ? null : h('button', { class: 'g-done', 'data-act': 'done', onclick: function () { completeTask(t.id); } }, [svg(I.check), '完了']),
        h('button', { class: 'g-btn', 'data-act': 'edit', onclick: function () { editTask(t.id); } }, '編集')
      ]),
      t.done ? null : [quick(t), calendar(t)],
      p ? h('button', { class: 'g-btn g-open', onclick: function () { openProject(p.id); } }, 'プロジェクトを開く') : null
    ];
  }
  function sheetProject(p) {
    var i = info(p, true), x = trouble(i), next = i.next || i.undated[0];
    var row = function (t) { return h('div', { class: 'g-srow' }, [h('button', { class: 'tn', onclick: function () { openSheet({ type: 'task', id: t.id }); } }, tail(t.name)),
      p.box && t.p !== p.id ? h('button', { class: 'g-in', onclick: function () { openSheet({ type: 'project', id: t.p }); } }, M.P[t.p].name) : null,
      h('span', { class: 'g-when' }, t.s != null ? md(t.s) : '日付まだ')]); };
    var rest = i.open.filter(function (t) { return t !== next; }).sort(function (a, b) { return (a.s == null) - (b.s == null) || a.s - b.s; });
    var mine = p.box ? M.projects.filter(function (w) { return w.up === p.id; }).concat(p) : [p];
    var total = mine.reduce(function (s, w) { return s + w.total; }, 0), fin = mine.reduce(function (s, w) { return s + w.done; }, 0);
    var up = p.up ? M.P[p.up] : null;
    return [
      up ? h('button', { class: 'g-pjlink', onclick: function () { openSheet({ type: 'project', id: up.id }); } }, [h('span', { class: 'g-ic' }, up.icon), up.name, ' ›']) : null,
      h('h2', {}, [h('span', { class: 'g-ic' }, p.icon), p.name]),
      h('div', { class: 'g-phead' }, [h('span', { class: 'g-ring', style: '--r:' + Math.round(total ? fin / total * 100 : 0) }, h('i', {}, i.open.length)),
        h('span', {}, '完了 ' + fin + '/' + total + '・残り ' + i.open.length), x ? h('span', { class: 'bd ' + x.k }, [svg(x.icon), x.label]) : null]),
      p.goal ? h('dl', {}, [h('dt', {}, 'GOAL'), h('dd', { class: 'pre' }, p.goal)]) : null,
      h('h3', {}, '次の一手'),
      next ? row(next) : h('p', { class: 'g-none' }, 'まだありません'),
      rest.length ? [h('h3', {}, 'ほかのタスク'), rest.map(row)] : null,
      h('button', { class: 'g-done', onclick: function () { openProject(p.id); } }, 'プロジェクトを開く')
    ];
  }
  function sheetDay(n) {
    var l = load(n);
    var fact = function (label, v, cls) { return h('div', { class: 'g-fact ' + (cls || '') }, [h('small', {}, label), h('b', {}, v)]); };
    return [
      h('h2', { class: dcls(n) }, mdw(n) + (M.cal.holiday(n) ? ' 祝日' : M.cal.school(n) ? '' : ' 休み')),
      h('div', { class: 'g-facts' }, [fact('予定のコマ', l.known ? l.used : '―'), fact('使える枠', l.known ? l.slots : '―'), fact('タスク', l.count), fact('はみ出し', l.over ? '+' + l.over : 0, l.over ? 'over' : '')]),
      l.events.map(function (e) { return h('div', { class: 'g-mev' }, [svg(I.ev), evName(e)]); }),
      l.tasks.filter(seen).map(function (t) {
        return h('div', { class: 'g-srow' }, [h('button', { class: 'tn', onclick: function () { openSheet({ type: 'task', id: t.id }); } }, [h('span', { class: 'g-ic' }, t.p ? M.P[t.p].icon : '・'), tail(t.name)])]);
      }),
      !l.tasks.length ? h('p', { class: 'g-none' }, 'タスクはありません') : null
    ];
  }
  function drawSheet() {
    var old = document.querySelector('.g-shade'), keep = old ? old.querySelector('.g-sheet').scrollTop : 0;
    if (old) old.remove();
    var s = S.sheet;
    if (s && ((s.type === 'task' && !M.T[s.id]) || (s.type === 'project' && !M.P[s.id]))) s = S.sheet = null;
    /* 小窓の間は、後ろに触れないようにする */
    [].forEach.call(document.body.children, function (c) {
      if (c.dataset.gInert) { c.inert = false; delete c.dataset.gInert; }
      if (s && !c.inert && c.tagName !== 'SCRIPT' && !c.classList.contains('toast')) { c.inert = true; c.dataset.gInert = '1'; }
    });
    if (!s) { if (S.from && S.from.isConnected) S.from.focus({ preventScroll: true }); return; }
    var body = s.type === 'task' ? sheetTask(M.T[s.id]) : s.type === 'project' ? sheetProject(M.P[s.id]) : sheetDay(s.n);
    var sheet = h('div', { class: 'g-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': s.type === 'task' ? tail(M.T[s.id].name) : s.type === 'project' ? M.P[s.id].name : mdw(s.n), tabindex: '-1' },
      [h('button', { class: 'g-x', 'aria-label': '閉じる', onclick: close }, '×'), body]);
    var shade = h('div', { class: 'g-shade g-root' + (old ? ' still' : ''), onclick: function (e) { if (e.target === shade) close(); } }, sheet);
    document.body.appendChild(shade);
    sheet.scrollTop = keep;
    sheet.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', function (e) {
    if (!S.sheet) return;
    if (e.key === 'Escape') { close(); return; }
    if (e.key !== 'Tab') return;
    var f = [].slice.call(document.querySelectorAll('.g-sheet button:not([disabled])'));
    var i = f.indexOf(document.activeElement), next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
    e.preventDefault(); if (f[next]) f[next].focus();
  });

  /* ---------- 描く ---------- */
  /* ---------- 棒を動かす（3段目） ----------
     マウスは横に5px動かすと始まる。指とペンは長押し（0.45秒）してから。動かす前に指がずれたら画面の送り。
     行き先の日付を出し、離したら保存する。枠の外で離す・Esc・途中の取り消しでは何も保存しない */
  var drag = null, noClickUntil = 0;
  var span = function (s, e) { return s === e ? mdw(s) : mdw(s) + '〜' + mdw(e) + '（' + (e - s + 1) + '日）'; };
  function tip(x, y) {
    var el = drag.tip || (drag.tip = document.body.appendChild(h('div', { class: 'g-dragtip', role: 'status' })));
    el.textContent = drag.out ? 'ここで離すと、動かしません'
      : (drag.mode === 'start' ? '始まり ' : drag.mode === 'end' ? '終わり ' : '→ ') + span(drag.ns, drag.ne);
    el.style.left = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, x - el.offsetWidth / 2)) + 'px';
    el.style.top = Math.max(6, y - (drag.touch ? 76 : 44)) + 'px';
  }
  function liftDrag() {
    if (!drag || drag.on || !drag.bar.isConnected) return;
    drag.on = true;
    drag.bar.classList.add('dragging');
    document.body.classList.add('g-dragging');
    tip(drag.x, drag.y);
  }
  /* 見た目を元に戻す。指やボタンが離れるまで drag は残す（離したときに右のパネルが開かないように） */
  function cancelDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    if (drag.on) {
      drag.bar.style.cssText = drag.css;
      drag.bar.classList.remove('dragging');
      document.body.classList.remove('g-dragging');
      if (drag.tip) drag.tip.remove();
      drag.cancelled = true;
    } else drag = null;
  }
  function endDrag() { cancelDrag(); drag = null; }
  document.addEventListener('pointerdown', function (e) {
    if (drag) { endDrag(); return; }                 /* 2本目の指は取り消し */
    var bar = e.target.closest && e.target.closest('.g-bar2.drag');
    if (!bar || e.button > 0) return;
    var t = M.T[bar.dataset.task];
    if (!t) return;
    var r = bar.getBoundingClientRect(), touch = e.pointerType !== 'mouse', mode = 'move';
    var edge = Math.min(touch ? 22 : 8, r.width * 0.3);
    if (bar.querySelector('.g-hd.l') && e.clientX - r.left <= edge) mode = 'start';
    else if (bar.querySelector('.g-hd.r') && r.right - e.clientX <= edge) mode = 'end';
    drag = { bar: bar, css: bar.style.cssText, id: t.id, s: t.s, e: t.e, ns: t.s, ne: t.e, mode: mode, pid: e.pointerId,
      x: e.clientX, y: e.clientY, touch: touch, on: false, moved: false, out: false, colW: bar.parentNode.getBoundingClientRect().width / M.N };
    if (touch) drag.timer = setTimeout(liftDrag, 450);
    else try { bar.setPointerCapture(e.pointerId); } catch (err) {}
  });
  document.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.pid || drag.cancelled) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (drag.touch) { if (Math.abs(dx) > 8 || Math.abs(dy) > 8) endDrag(); return; }
      if (Math.abs(dx) <= 5) return;
      liftDrag();
      if (!drag.on) return;
    }
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true;
    var tr = drag.bar.parentNode.getBoundingClientRect(), gr = drag.bar.closest('.g-grid').getBoundingClientRect();
    drag.out = e.clientX < tr.left || e.clientX > tr.right || e.clientY < Math.max(0, gr.top) || e.clientY > Math.min(innerHeight, gr.bottom);
    var d = drag.out ? 0 : Math.round(dx / drag.colW);
    drag.ns = drag.mode === 'end' ? drag.s : drag.mode === 'start' ? Math.min(drag.s + d, drag.e) : drag.s + d;
    drag.ne = drag.mode === 'start' ? drag.e : drag.mode === 'end' ? Math.max(drag.e + d, drag.s) : drag.e + d;
    drag.bar.style.cssText = pos(drag.ns, drag.ne);
    tip(e.clientX, e.clientY);
  });
  document.addEventListener('pointerup', function (e) {
    if (!drag || e.pointerId !== drag.pid) return;
    var g = drag, cancelled = !!g.cancelled;         /* 後片付けの前に、途中で取り消されたかを覚える */
    endDrag();
    if (!g.on) return;
    if (!g.moved && !cancelled) return;              /* 長く押しただけなら、今までどおりパネルが開く */
    noClickUntil = Date.now() + 400;
    if (cancelled || g.out || (g.ns === g.s && g.ne === g.e)) return;
    var t = DUMMY_TASKS.find(function (x) { return x.id === g.id; });
    if (!t) return;
    if (g.mode === 'move') setTaskDate(t, iso(g.ns));
    else setTaskRange(t, iso(g.ns), iso(g.ne));
  });
  document.addEventListener('pointercancel', function (e) { if (drag && e.pointerId === drag.pid) endDrag(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drag && drag.on) { e.stopPropagation(); cancelDrag(); } }, true);
  document.addEventListener('click', function (e) { if (Date.now() < noClickUntil && e.target.closest && e.target.closest('.g-grid')) { e.stopPropagation(); e.preventDefault(); } }, true);
  /* 持ち上げた後は、指を動かしても画面を送らない（iPad は、この形でないと止まらない） */
  document.addEventListener('touchmove', function (e) { if (drag && drag.on && !drag.cancelled) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', function (e) { if (e.target.closest && e.target.closest('.g-bar2.drag')) e.preventDefault(); });
  addEventListener('blur', cancelDrag);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'visible') endDrag(); });

  function draw() {
    if (drag) cancelDrag();                          /* 描き直すと棒が入れ替わるので、途中の操作はやめる */
    var width = box.clientWidth || innerWidth;
    var weeks = S.weeks || (innerWidth >= 1100 ? 4 : 2);
    if (weeks === 8 && innerWidth < 1000) weeks = 4;
    var N = weeks * 7, today = D.parse(todayStr());
    if (S.mday == null) S.mday = today;
    var from = monday(today - 1) + S.offset * 7;
    var first = isPhone() ? monday(S.mday) : from;
    M = build(first, isPhone() ? 14 : N);
    M.N = N; M.from = from; M.weekly = weeks === 8;
    var narrow = innerWidth < 1000;
    M.trackW = width - (narrow ? 224 : 272) - (S.tray && !narrow ? 234 : 0);
    var tr = box.querySelector('.g-traylist'), trayY = tr ? tr.scrollTop : 0;
    var kids = isPhone() ? phone() : [controls(), notice(), todayStrip(), timeline()];
    var root = h('div', { class: 'g-root' + (isPhone() ? ' phone' : '') }, kids.flat(Infinity));
    box.textContent = '';
    box.appendChild(root);
    var tr2 = box.querySelector('.g-traylist'); if (tr2) tr2.scrollTop = trayY;
    if (S.sheet) drawSheet();
  }
  function redraw() {
    if (!box || !box.isConnected || state.mode !== 'project' || state.projectId || !state.projects) return;
    var y = scrollY;
    draw();
    scrollTo({ top: y, behavior: 'instant' });
  }
  function render(el_) {
    box = el_;
    if (state.loading) { box.textContent = ''; box.appendChild(h('div', { class: 'stateband' }, '読み込み中…')); return; }
    /* タブに入り直したら、予定も読み直す（月タブと同じ扱い） */
    if (render.seen !== state.projects) { render.seen = state.projects; state.months = {}; asked = {}; }
    draw();
  }
  var lastW = innerWidth, timer;
  addEventListener('resize', function () { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(timer); timer = setTimeout(redraw, 150); });

  return { render: render, close: close, load: function (n) { return load(n); }, data: function () { return M; }, state: S };
})();
