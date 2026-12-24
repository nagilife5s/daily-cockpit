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
  var visibleEvents = events.filter(function (rec) { return !rec.excluded && mf[kindOf(rec)]; });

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

  if (weekly) root.appendChild(monthWeekGrid(wkFrom, today, byDay));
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
      cell.setAttribute('aria-label', mdw2(date) + (byDay[date] ? ' 予定' + byDay[date].chips.length + '件' : ''));
      if (state.monthSel === date) cell.classList.add('sel');
      var d = byDay[date];
      /* スマホも点ではなく名前で出す（2026-09-29）。タップで下に一覧も開く */
      if (d) d.chips.forEach(function (ch) { cell.appendChild(monthChip(ch)); });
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
/* 1週間：曜日ごとの欄に、時刻と中身を省かず並べる。せまい画面では縦に7日 */
function monthWeekGrid(from, today, byDay) {
  var wrap = el('div', 'mweek');
  ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) {
    var date = addDays(from, i);
    var day = el('div', 'mw-day');
    if (i === 5) day.classList.add('sat');
    if (i === 6) day.classList.add('sun');
    if (date === today) day.classList.add('is-today');
    if (state.monthSel === date) day.classList.add('sel');
    var list = (byDay[date] || { chips: [] }).chips;
    var head = el('button', 'mw-head');
    head.type = 'button';
    head.setAttribute('aria-label', mdw2(date) + ' 予定' + list.length + '件');
    head.appendChild(el('span', 'w', w));
    head.appendChild(el('b', null, md(date)));
    day.appendChild(head);
    var body = el('div', 'mw-body');
    list.forEach(function (ch) {
      var c = monthChip(ch);
      var rc = ch.rec || {};
      if (ch.lesson && ch.periods) c.insertBefore(el('span', 'mc-tm', ch.periods), c.firstChild);
      var sub = [rc.place && rc.place.length ? rc.place.join('・') : '', rc.summary || ''].filter(Boolean).join('　');
      if (sub) c.appendChild(el('span', 'mw-sub', sub));
      body.appendChild(c);
    });
    if (!list.length) body.appendChild(el('span', 'mw-none', '—'));
    day.appendChild(body);
    day.addEventListener('click', function () { state.monthSel = date; renderMonthTab(); });
    wrap.appendChild(day);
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

