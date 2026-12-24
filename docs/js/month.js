/* ==== 月タブ（Phase 4。ナギレンダーの月カレンダー。表示のみ） ====
   行事・出張・休み・部活/放課後/進路をチップで、授業はセル右下に件数だけ。
   日付セルをクリックするとその週の週タブへ飛ぶ（SP はその日にフォーカス） */
function addMonthsYm(ym, n) {
  var a = ym.split('-');
  var m = (+a[1]) - 1 + n;
  var y = (+a[0]) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return y + '-' + String(m + 1).padStart(2, '0');
}
function mondayOfStrict(ymd) {          /* 月グリッド用: 土日も「その週の月曜」に */
  return addDays(ymd, -((dowOf(ymd) + 6) % 7));
}

function renderMonthTab() {
  var root = $('#month-root');
  root.textContent = '';
  var today = MOCK_TODAY || jstTodayString();
  if (!state.monthYm) state.monthYm = today.slice(0, 7);
  var ym = state.monthYm;
  /* 「月｜週」（2026-12-24）。週は月曜始まりの7日。2つの月にまたがる週は、両方の月を読む */
  var weekly = lsGetSafe('dc.monthView', 'month') === 'week';
  if (weekly && !state.monthWeek) state.monthWeek = mondayOfStrict(state.monthSel || (ym === today.slice(0, 7) ? today : ym + '-01'));
  var wkFrom = weekly ? state.monthWeek : null, wkTo = weekly ? addDays(wkFrom, 6) : null;
  var yms = weekly ? [wkFrom.slice(0, 7)] : [ym];
  if (weekly && wkTo.slice(0, 7) !== yms[0]) yms.push(wkTo.slice(0, 7));

  /* 月ナビ */
  var nav = el('div', 'mnav');
  var view = el('div', 'seg mview');
  view.setAttribute('role', 'group');
  [['month', '月'], ['week', '週']].forEach(function (v) {
    var b = el('button', null, v[1]);
    b.type = 'button';
    b.setAttribute('aria-pressed', String((v[0] === 'week') === weekly));
    b.addEventListener('click', function () {
      if ((v[0] === 'week') === weekly) return;
      if (v[0] === 'week') state.monthWeek = mondayOfStrict(state.monthSel || (ym === today.slice(0, 7) ? today : ym + '-01'));
      else state.monthYm = (state.monthSel || addDays(state.monthWeek, 3)).slice(0, 7);
      lsSetSafe('dc.monthView', v[0]);
      withTransition(renderMonthTab);
    });
    view.appendChild(b);
  });
  function step(n) {
    if (weekly) { state.monthWeek = addDays(state.monthWeek, n * 7); state.monthSel = null; state.monthYm = addDays(state.monthWeek, 3).slice(0, 7); }
    else state.monthYm = addMonthsYm(ym, n);
    withTransition(renderMonthTab);
  }
  var prev = el('button', null, '‹');
  prev.setAttribute('aria-label', weekly ? '前の週' : '前の月');
  prev.addEventListener('click', function () { step(-1); });
  var label = el('span', 'mlabel', weekly ? md(wkFrom) + '〜' + md(wkTo) : (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月');
  var next = el('button', null, '›');
  next.setAttribute('aria-label', weekly ? '次の週' : '次の月');
  next.addEventListener('click', function () { step(1); });
  var thisM = el('button', 'thismonth', weekly ? '今週' : '今月');
  thisM.disabled = weekly ? wkFrom === mondayOfStrict(today) : ym === today.slice(0, 7);
  thisM.addEventListener('click', function () {
    state.monthYm = today.slice(0, 7); state.monthWeek = mondayOfStrict(today); state.monthSel = null;
    withTransition(renderMonthTab);
  });
  var dn = el('span', 'mdn');
  dn.appendChild(prev); dn.appendChild(label); dn.appendChild(next); dn.appendChild(thisM);
  nav.appendChild(view);
  nav.appendChild(el('span', 'mnote', '日付を押すと詳しく見る・予定を足す'));
  var tk = monthTasks(today);
  nav.appendChild(monthNextDeadline(tk, today, weekly));
  nav.appendChild(dn);
  root.appendChild(nav);
  root.appendChild(buildKindFilterRow());   /* 区分フィルタ（2026-09-29 から月タブ専用） */

  var missing = yms.filter(function (k) { return state.months[k] === undefined; });
  if (missing.length) {   /* 未取得 → 取りに行く */
    missing.forEach(function (k) {
      state.months[k] = null;
      Store.getMonth(k, function (res) {
        state.months[res.ym] = (res && res.events) || [];
        if (state.mode === 'month') withTransition(renderMonthTab);
      }, function () {
        delete state.months[k];
        if (state.mode !== 'month') return;
        root.textContent = '';
        root.appendChild(nav);
        root.appendChild(buildKindFilterRow());
        var sb = el('div', 'stateband', '取得に失敗しました。');
        var rb = el('button', null, '再読み込み');
        rb.addEventListener('click', function () { renderMonthTab(); });
        sb.appendChild(rb);
        root.appendChild(sb);
      });
    });
  }
  if (yms.some(function (k) { return !state.months[k]; })) {   /* 取得中 */
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    return;
  }
  var seen = {}, events = [];
  yms.forEach(function (k) {
    state.months[k].forEach(function (r) {
      var key = r.id ? r.id + '|' + r.date : null;
      if (key && seen[key]) return;
      if (key) seen[key] = 1;
      events.push(r);
    });
  });

  /* 区分フィルタ（2026-09-18）。全部 OFF なら空カレンダーにせず、その旨を出して終わる */
  var mf = state.monthKindFilter;
  if (allKindsOff(mf)) {
    root.appendChild(el('div', 'stateband', '表示する区分が選ばれていません'));
    return;
  }
  /* 週の表示は「授業」の段があるので、教科の絞り込みに関わらず授業を出す（2026-12-24 直し3回目） */
  var visibleEvents = events.filter(function (rec) { return !rec.excluded && (mf[kindOf(rec)] || (weekly && MONTH_SUBJECTS.indexOf(kindOf(rec)) >= 0)); });

  /* 日別に整理。月タブは【全部見せる】方針（本人要望 2026-09-01）:
     行事系・放課後系はバンド色、授業は学年色、private も金色で出す */
  /* 2026-09-29: Googleカレンダーのように【全件を名前で】見せる。件数の上限は設けず、セルが縦に伸びる。
     複数日の予定（教育相談の期間など）は期間中の毎日に出す */
  var byDay = {};
  function pushChip(date, ch) { (byDay[date] = byDay[date] || { chips: [] }).chips.push(ch); }
  visibleEvents.forEach(function (rec) {
    var ch;
    if ((rec.periodLabels || []).indexOf('private') >= 0) {
      ch = { rec: rec, name: rec.name, color: 'private', time: rec.time };
    } else {
      var c = classify(rec);
      if (c.events.length || c.after.length) {
        ch = { rec: rec, name: rec.name, color: colorFor(rec, c), time: rec.time };
      } else if (c.runs.length) {
        ch = { rec: rec, name: rec.name, lesson: true, grade: rec.grade, time: rec.time, firstP: c.runs[0].from,
               periods: c.runs.map(function (r) { return r.from === r.to ? r.from + '校時' : r.from + '〜' + r.to + '校時'; }).join('・') };
      } else {
        ch = { rec: rec, name: rec.name, color: 'work', time: rec.time };   /* 時限が空の予定も落とさない */
      }
    }
    var endD = rec.endDate && rec.endDate > rec.date ? rec.endDate : rec.date;
    if (endD > rec.date) ch.span = true;
    for (var d = rec.date, n = 0; d <= endD && n < 62; d = addDays(d, 1), n++) pushChip(d, ch);
  });
  /* 並び: 終日（期間・行事）→ 時刻順。授業は校時の標準時刻で並べる */
  function chipKey(ch) {
    if (ch.time) return hmToMin(ch.time);
    if (ch.lesson && ch.firstP) return PERIOD_MIN[ch.firstP - 1];
    return -1;
  }
  Object.keys(byDay).forEach(function (k) {
    byDay[k].chips.sort(function (x, y) { return chipKey(x) - chipKey(y); });
  });

  /* スマホはタップで下にその日のリストを展開（セルの中も名前で出す） */
  var compact = window.matchMedia('(max-width: 700px)').matches;

  if (weekly) root.appendChild(monthWeekGrid(wkFrom, today, byDay, tk, compact));
  else {
  /* グリッド: 月曜始まり・6週分までで当月を覆う */
  var grid = el('div', 'mcal');
  ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) {
    var h = el('div', 'mch', w);
    if (i === 5) h.classList.add('sat');
    if (i === 6) h.classList.add('sun');
    grid.appendChild(h);
  });
  var first = ym + '-01';
  var last = addDays(addMonthsYm(ym, 1) + '-01', -1);
  var cur = mondayOfStrict(first);
  while (cur <= last) {
    for (var i = 0; i < 7; i++) {
      var date = addDays(cur, i);
      var cell = el('div', 'mc-cell');
      if (i >= 5) cell.classList.add('wk');
      if (date.slice(0, 7) !== ym) cell.classList.add('out');
      if (date === today) cell.classList.add('is-today');
      cell.appendChild(el('span', 'dn', String(+date.slice(8, 10))));
      cell.tabIndex = 0;
      cell.setAttribute('role', 'button');
      var dls = tk.dl[date] || [], dos = tk.todo[date] || [];
      cell.setAttribute('aria-label', mdw2(date) + (byDay[date] ? ' 予定' + byDay[date].chips.length + '件' : '') + (dls.length ? ' 締切' + dls.length + '件' : '') + (dos.length ? ' やる日のタスク' + dos.length + '件' : ''));
      if (state.monthSel === date) cell.classList.add('sel');
      var d = byDay[date];
      /* スマホも点ではなく名前で出す（2026-09-29）。タップで下に一覧も開く */
      if (d) d.chips.forEach(function (ch) { cell.appendChild(monthChip(ch)); });
      if (dls.length || dos.length) cell.appendChild(monthTaskFoot(dls, dos, date < today));
      (function (dd) {
        cell.addEventListener('click', function () {
          state.monthSel = dd; renderMonthTab();   /* 下にその日の詳細パネル（2026-10-23。週へはパネルのボタンから） */
        });
      })(date);
      grid.appendChild(cell);
    }
    cur = addDays(cur, 7);
  }
  root.appendChild(grid);
  }
  if (mf.shinro) root.appendChild(buildSchoolLegend());   /* 進路チェック中だけ学校色の凡例 */

  /* 選んだ日の詳細パネル（2026-10-23。PCもスマホも）。予定を押すと編集フォーム、「＋ 予定を追加」で新規 */
  if (state.monthSel) {
    var sel = state.monthSel;
    var panel = el('div', 'card mc-detail');
    var h3 = el('h3', null, mdw2(sel) + ' の予定');
    var shut = el('button', 'mc-close', '×');          /* スマホの下から出る板を閉じる（2026-12-24） */
    shut.type = 'button';
    shut.setAttribute('aria-label', '閉じる');
    shut.addEventListener('click', function () { state.monthSel = null; renderMonthTab(); });
    h3.appendChild(shut);
    panel.appendChild(h3);
    var items = (byDay[sel] || { chips: [] }).chips;
    if (!items.length) panel.appendChild(el('p', 'none', '予定はありません'));
    items.forEach(function (ch) {
      var r = el('div', 'row');
      var dot = el('i');
      if (ch.lesson) { dot.className = 'mc-lesson'; dot.dataset.grade = ch.grade || ''; }
      else dot.dataset.color = ch.color;
      r.appendChild(dot);
      r.appendChild(el('span', 'tm', ch.lesson ? (ch.periods || '') : (ch.time || '終日')));
      var nm = el('span', 'nm');
      nm.appendChild(el('b', null, ch.name));
      var rc = ch.rec || {};
      var sub = [];
      if (rc.place && rc.place.length) sub.push('場所: ' + rc.place.join('・'));
      if (rc.summary) sub.push(rc.summary);
      if (rc.memo) sub.push('メモ: ' + rc.memo);
      if (rc.feedback) sub.push('振り返り: ' + rc.feedback);
      sub.forEach(function (t) { nm.appendChild(el('div', 'mc-sub', t)); });
      r.appendChild(nm);
      if (ch.rec) {
        r.classList.add('clickable');
        r.title = 'クリックで編集';
        r.addEventListener('click', function (e) { openLessonEditor({ rec: ch.rec }, e.clientX, e.clientY); });
      }
      panel.appendChild(r);
    });
    monthTaskRows(panel, '締切のタスク', tk.dl[sel] || [], 'dl', sel < today);
    monthTaskRows(panel, 'この日にやるタスク', tk.todo[sel] || [], 'do', false);
    var acts = el('div', 'mc-acts');
    var add = el('button', 'pj-back', '＋ 予定を追加');
    add.addEventListener('click', function (e) {
      var bx = add.getBoundingClientRect();
      openLessonEditor({ date: sel }, bx.left + bx.width / 2, bx.top);
    });
    var go = el('button', 'pj-back', 'この週の週タブへ ›');
    go.addEventListener('click', function () { jumpToWeek(sel); });
    acts.appendChild(add); acts.appendChild(go);
    panel.appendChild(acts);
    root.appendChild(panel);
    if (!compact) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}
/* ---- タスクの締切とやる日（2026-12-24 直し3回目）。完了したものは数えない ---- */
var MONTH_SUBJECTS = ['rika', 'dotoku', 'gakkatsu', 'sogo'];
var MONTH_FLAG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14.5v-12M3.5 3h8l-2 3 2 3h-8" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function monthTasks(today) {
  var out = { dl: {}, todo: {}, next: null, over: [] };
  (typeof DUMMY_TASKS === 'undefined' ? [] : DUMMY_TASKS || []).forEach(function (t) {
    if (!t || t.status === 'Done' || t.kind === '🗑ゴミ箱') return;
    if (t.deadline) {
      var d = String(t.deadline).slice(0, 10);
      (out.dl[d] = out.dl[d] || []).push(t);
      if (d < today) out.over.push(t);
      else if (!out.next || d < String(out.next.deadline).slice(0, 10)) out.next = t;
    }
    if (t.date) { var x = String(t.date).slice(0, 10); (out.todo[x] = out.todo[x] || []).push(t); }
  });
  out.over.sort(function (a, b) { return a.deadline < b.deadline ? -1 : 1; });
  return out;
}
function monthDaysTo(today, d) { return Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000); }
/* 上の帯：次の締切まであと何日。押すとその日を開く */
function monthNextDeadline(tk, today, weekly) {
  var box = el('span', 'mnext');
  function go(date) {
    state.monthSel = date; state.monthYm = date.slice(0, 7); state.monthWeek = mondayOfStrict(date);
    withTransition(renderMonthTab);
  }
  if (tk.over.length) {
    var o = el('button', 'mnx over'); o.type = 'button';
    o.innerHTML = MONTH_FLAG;
    o.appendChild(el('span', null, '締切を過ぎた ' + tk.over.length + '件'));
    o.title = tk.over.map(function (t) { return md(String(t.deadline).slice(0, 10)) + ' ' + t.name; }).join('\n');
    o.addEventListener('click', function () { go(String(tk.over[0].deadline).slice(0, 10)); });
    box.appendChild(o);
  }
  if (tk.next) {
    var d = String(tk.next.deadline).slice(0, 10), n = monthDaysTo(today, d);
    var same = (tk.dl[d] || []).length;
    var b = el('button', 'mnx' + (n <= 1 ? ' soon' : '')); b.type = 'button';
    b.innerHTML = MONTH_FLAG;
    b.appendChild(el('span', 'lb', '次の締切'));
    b.appendChild(el('b', null, n === 0 ? '今日' : n === 1 ? '明日' : 'あと' + n + '日'));
    b.appendChild(el('span', 'nm', md(d) + ' ' + tk.next.name + (same > 1 ? ' ほか' + (same - 1) : '')));
    b.addEventListener('click', function () { go(d); });
    box.appendChild(b);
  } else if (!tk.over.length) box.appendChild(el('span', 'mnx none', '締切のあるタスクはありません'));
  return box;
}
/* 月のマスの下：締切の旗（名前つき、2件まで）と、やる日の件数 */
function monthTaskFoot(dls, dos, past) {
  var f = el('div', 'mc-tk');
  dls.slice(0, 2).forEach(function (t) {
    var x = el('span', 'mc-dl' + (past ? ' over' : ''));
    x.innerHTML = MONTH_FLAG; x.appendChild(document.createTextNode(t.name)); x.title = '締切: ' + t.name;
    f.appendChild(x);
  });
  if (dls.length > 2) f.appendChild(el('span', 'mc-dl more' + (past ? ' over' : ''), '締切 ほか' + (dls.length - 2) + '件'));
  if (dos.length) { var c = el('span', 'mc-do', 'やる日 ' + dos.length + '件'); c.title = dos.map(function (t) { return t.name; }).join('\n'); f.appendChild(c); }
  return f;
}
/* 選んだ日の板に出す、タスクの行。押すとタスクを開く */
function monthTaskRows(panel, title, list, kind, past) {
  if (!list.length) return;
  panel.appendChild(el('h4', 'mc-th', title + ' ' + list.length + '件'));
  list.forEach(function (t) {
    var r = el('div', 'row clickable tk');
    var i = el('i', 'mc-ti ' + kind + (past ? ' over' : ''));
    if (kind === 'dl') i.innerHTML = MONTH_FLAG;
    r.appendChild(i);
    r.appendChild(el('span', 'tm', kind === 'dl' ? (past ? '過ぎた' : '締切') : (t.time || (t.period ? t.period + '校時' : 'やる日'))));
    var nm = el('span', 'nm'); nm.appendChild(el('b', null, t.name));
    var sub = [];
    if (t.assignee === 'AI') sub.push('AIが担当');
    if (kind === 'dl' && t.date) sub.push('やる日: ' + md(String(t.date).slice(0, 10)));
    if (kind === 'do' && t.deadline) sub.push('締切: ' + md(String(t.deadline).slice(0, 10)));
    sub.forEach(function (x) { nm.appendChild(el('div', 'mc-sub', x)); });
    r.appendChild(nm);
    r.title = 'クリックでタスクを開く';
    r.addEventListener('click', function () { if (typeof openTaskEditor === 'function') openTaskEditor(t.id); });
    panel.appendChild(r);
  });
}
/* 1週間：予定・授業・部活・放課後・タスクの段に分けて、曜日ごとに並べる。せまい画面では縦に7日 */
var MONTH_ROWS = [['ev', '予定'], ['les', '授業'], ['buk', '部活'], ['aft', '放課後'], ['tk', 'タスク']];
function monthRowOf(ch) {
  if (ch.lesson) return 'les';
  var rc = ch.rec || {};
  if (kindOf(rc) === 'bukatsu') return 'buk';
  var c = (rc.periodLabels || []).indexOf('private') >= 0 ? null : classify(rc);
  if (c && c.after.length && !c.events.length) return 'aft';
  return 'ev';
}
function monthWeekChip(ch) {
  var c = monthChip(ch);
  var rc = ch.rec || {};
  if (ch.lesson && ch.periods) c.insertBefore(el('span', 'mc-tm', ch.periods), c.firstChild);
  var sub = [rc.place && rc.place.length ? rc.place.join('・') : '', rc.summary || ''].filter(Boolean).join('　');
  if (sub) c.appendChild(el('span', 'mw-sub', sub));
  return c;
}
function monthWeekTasks(box, dls, dos, past) {
  dls.forEach(function (t) {
    var x = el('span', 'mc-dl' + (past ? ' over' : ''));
    x.innerHTML = MONTH_FLAG; x.appendChild(document.createTextNode(t.name)); x.title = '締切: ' + t.name;
    box.appendChild(x);
  });
  dos.slice(0, 4).forEach(function (t) { var x = el('span', 'mw-do', t.name); if (t.assignee === 'AI') x.classList.add('ai'); box.appendChild(x); });
  if (dos.length > 4) box.appendChild(el('span', 'mw-do more', 'ほか' + (dos.length - 4) + '件'));
}
function monthWeekGrid(from, today, byDay, tk, compact) {
  var days = [];
  for (var i = 0; i < 7; i++) {
    var date = addDays(from, i), rows = { ev: [], les: [], buk: [], aft: [] };
    ((byDay[date] || { chips: [] }).chips).forEach(function (ch) { rows[monthRowOf(ch)].push(ch); });
    days.push({ date: date, i: i, rows: rows, dl: tk.dl[date] || [], todo: tk.todo[date] || [], n: ((byDay[date] || { chips: [] }).chips).length });
  }
  function has(day, key) { return key === 'tk' ? day.dl.length + day.todo.length > 0 : day.rows[key].length > 0; }
  function fill(box, day, key) {
    if (key === 'tk') monthWeekTasks(box, day.dl, day.todo, day.date < today);
    else day.rows[key].forEach(function (ch) { box.appendChild(monthWeekChip(ch)); });
  }
  function head(day, tag) {
    var h = el(tag, 'mw-head');
    if (tag === 'button') h.type = 'button';
    h.setAttribute('aria-label', mdw2(day.date) + ' 予定' + day.n + '件' + (day.dl.length ? ' 締切' + day.dl.length + '件' : ''));
    h.appendChild(el('span', 'w', '月火水木金土日'.charAt(day.i)));
    h.appendChild(el('b', null, md(day.date)));
    return h;
  }
  function mark(node, day) {
    if (day.i === 5) node.classList.add('sat');
    if (day.i === 6) node.classList.add('sun');
    if (day.date === today) node.classList.add('is-today');
    if (state.monthSel === day.date) node.classList.add('sel');
    node.addEventListener('click', function () { state.monthSel = day.date; renderMonthTab(); });
  }
  var wrap = el('div', 'mweek');
  if (compact) {           /* せまい画面：1日ずつ縦に。中身のある段だけ、小さい見出しを付けて出す */
    days.forEach(function (day) {
      var d = el('div', 'mw-day'); mark(d, day);
      d.appendChild(head(day, 'button'));
      var body = el('div', 'mw-body'), any = false;
      MONTH_ROWS.forEach(function (r) {
        if (!has(day, r[0])) return;
        any = true;
        var sec = el('div', 'mw-sec'); sec.dataset.row = r[0];
        sec.appendChild(el('span', 'mw-lab', r[1]));
        var box = el('div', 'mw-box'); fill(box, day, r[0]); sec.appendChild(box);
        body.appendChild(sec);
      });
      if (!any) body.appendChild(el('span', 'mw-none', '—'));
      d.appendChild(body);
      wrap.appendChild(d);
    });
    return wrap;
  }
  /* 広い画面：段を横にそろえる。予定のほかは、その週に1件も無い段を出さない */
  wrap.classList.add('rows');
  wrap.appendChild(el('span', 'mw-corner'));
  days.forEach(function (day) { var h = head(day, 'button'); h.classList.add('mw-h'); mark(h, day); wrap.appendChild(h); });
  MONTH_ROWS.forEach(function (r) {
    if (r[0] !== 'ev' && !days.some(function (day) { return has(day, r[0]); })) return;
    var lab = el('span', 'mw-rlab', r[1]); lab.dataset.row = r[0]; wrap.appendChild(lab);
    days.forEach(function (day) {
      var c = el('div', 'mw-cell'); c.dataset.row = r[0]; mark(c, day);
      fill(c, day, r[0]);
      if (!has(day, r[0])) c.appendChild(el('span', 'mw-none', '—'));
      wrap.appendChild(c);
    });
  });
  return wrap;
}
/* 土日も含めた曜日付き表示（月タブ用） */
/* 月セルの予定1件。時刻があれば頭に付ける。名前は折り返して全文見せる */
function monthChip(ch) {
  var c = el('div', 'mc-chip' + (ch.lesson ? ' mc-lesson' : '') + (ch.span ? ' mc-span' : ''));
  if (ch.lesson) c.dataset.grade = ch.grade || '';
  else c.dataset.color = ch.color;
  if (ch.time) c.appendChild(el('span', 'mc-tm', ch.time));
  c.appendChild(document.createTextNode(ch.name));
  c.title = (ch.time ? ch.time + ' ' : (ch.periods ? ch.periods + ' ' : '')) + ch.name;
  return c;
}
function mdw2(ymd) { return mdw(ymd); }   /* 旧・土日対応版。mdw が7曜に対応したので同じ（2026-09-18） */
function jumpToWeek(dd) {
  state.mode = 'week';
  pendingFocus = dd;
  loadWeek(mondayOf(dd));               /* 土日は翌週月曜へ丸める（週タブの流儀） */
}

