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

/* カレンダーの本体（年・月・週・日）は cal.js に移した（2026-12-31。2段目）。ここには、予定を日ごとの札にする所と、
   週の表・札・締切の帯などの部品を残す */
/* 予定の一覧 → 日ごとの札。weekly=true（週・日）は、教科の絞り込みに関わらず授業を出す */
function monthBuildByDay(events, weekly) {
  var mf = state.monthKindFilter;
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

  return byDay;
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
  function go(date) { calGo(date); }
  box.appendChild(LATE.chips());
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
  }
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

