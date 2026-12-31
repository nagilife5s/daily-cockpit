/* カレンダー（年・月・週・日）。2026-12-31 作り直し2段目。
   ・上の帯（切り替え・前後・今日・期限切れの札・区分）は動かない。下だけが流れる。
   ・月：月曜始まりの週の行が、上にも下にも続く。月の変わり目は線と色と「9月1日」で分かる。
        予定は月ごとに1回だけ読み、読んだ月は覚えておく（流している間は読まず、止まった所の月だけ読む）。
   ・年：小さい月を12個（混み具合を色の濃さで）。横長（1行＝1か月）にも切り替えられる。1月始まり／4月始まり。
   ・週：前からある段の表（month.js の monthWeekGrid）。
   ・日：Main の時間軸と同じ部品（timelineItems・timelineBox）で1日を縦に出す。
   予定を日ごとの札にする所・札・締切の帯は month.js、数える所は late.js。 */
var CAL_VIEWS = [['year', '年'], ['month', '月'], ['week', '週'], ['day', '日']];
var CAL = { ver: 0, memo: {}, sc: null, fail: {}, wantTimer: 0, raf: 0, yq: [] };
var CAL_BACK = 52, CAL_AHEAD = 78, CAL_MORE = 26;   /* 月の表で先に作っておく週の数（前・後）と、端で足す数 */

function calView() { var v = lsGetSafe('dc.monthView', 'month'); return /^(year|month|week|day)$/.test(v) ? v : 'month'; }
function calToday() { return MOCK_TODAY || jstTodayString(); }
function calYearStart() { return lsGetSafe('dc.calYearStart', '4') === '1' ? 1 : 4; }
function calYearOf(date) { var y = +date.slice(0, 4), m = +date.slice(5, 7); return calYearStart() === 4 && m < 4 ? y - 1 : y; }
function calJp(date) { return (+date.slice(5, 7)) + '月' + (+date.slice(8, 10)) + '日（' + DOW_LABELS[dowOf(date)] + '）'; }

/* ---- 予定を読む（月ごとに1回。読んだ月は state.months に覚える） ---- */
function calLoad(ym) {
  if (state.months[ym] !== undefined) return;
  state.months[ym] = null;
  delete CAL.fail[ym];
  Store.getMonth(ym, function (res) {
    state.months[(res && res.ym) || ym] = (res && res.events) || [];
    CAL.ver++;
    if (state.mode === 'month') { calOnMonth((res && res.ym) || ym); calFailBand(); }
  }, function () {
    delete state.months[ym];
    state.months[ym] = undefined; delete state.months[ym];
    CAL.fail[ym] = 1;
    if (calView() === 'year') { CAL.yq = CAL.yq.filter(function (k) { return k !== ym; }); calYearPump(); }
    if (state.mode === 'month') calFailBand();
  });
}
function calLoaded(ym) { return !!state.months[ym]; }
function calByDay(weekly) {
  var key = (weekly ? 'w' : 'm') + CAL.ver + '|' + Object.keys(state.months).filter(calLoaded).join(',') + '|' + JSON.stringify(state.monthKindFilter);
  if (CAL.memo[weekly ? 'w' : 'm'] && CAL.memo[weekly ? 'w' : 'm'].key === key) return CAL.memo[weekly ? 'w' : 'm'].v;
  var seen = {}, events = [];
  Object.keys(state.months).forEach(function (k) {
    (state.months[k] || []).forEach(function (r) {
      var id = r.id ? r.id + '|' + r.date : null;
      if (id && seen[id]) return;
      if (id) seen[id] = 1;
      events.push(r);
    });
  });
  var v = monthBuildByDay(events, weekly);
  CAL.memo[weekly ? 'w' : 'm'] = { key: key, v: v };
  return v;
}
function calFailBand() {
  var top = $('#month-root .cal-top'); if (!top) return;
  var old = $('.cal-fail', top); if (old) old.remove();
  var yms = Object.keys(CAL.fail); if (!yms.length) return;
  var sb = el('div', 'stateband cal-fail', yms.map(function (k) { return (+k.slice(5)) + '月'; }).join('・') + ' の予定を読めませんでした。');
  var rb = el('button', null, 'もう一度読む');
  rb.addEventListener('click', function () { CAL.fail = {}; renderMonthTab(); });
  sb.appendChild(rb);
  top.appendChild(sb);
  calFit();
}

/* ---- 見ている所（どの表示でも同じ日を軸にする） ---- */
function calFocus() {
  var td = calToday(), v = calView();
  if (state.monthSel) return state.monthSel;
  if (v === 'day' && state.calDay) return state.calDay;
  if (v === 'week' && state.monthWeek) return td >= state.monthWeek && td <= addDays(state.monthWeek, 6) ? td : state.monthWeek;
  if (v === 'year' && state.calYear != null) return calYearOf(td) === state.calYear ? td : state.calYear + '-' + ('0' + calYearStart()).slice(-2) + '-01';
  var ym = state.monthYm || td.slice(0, 7);
  /* 月末は、今日のいる週の月の名前が次の月になる（8/31 の週は「9月」）。その週を見ているときも今日を軸にする */
  return ym === td.slice(0, 7) || ym === addDays(mondayOfStrict(td), 3).slice(0, 7) ? td : ym + '-01';
}
function calAim(date) {
  state.monthYm = date.slice(0, 7); state.monthWeek = mondayOfStrict(date); state.calDay = date; state.calYear = calYearOf(date);
  CAL.jump = date;
}
function calSetView(v, date) {
  calAim(date || calFocus());
  lsSetSafe('dc.monthView', v);
  withTransition(renderMonthTab);
}
/* 「次の締切」などから、その日へ行く。月はその週へ流して選ぶ。年のときは月へ降りる */
function calGo(date) {
  state.monthSel = date;
  calAim(date);
  if (calView() === 'year') lsSetSafe('dc.monthView', 'month');
  withTransition(renderMonthTab);
}
function calStep(n) {
  var v = calView(), td = calToday();
  if (v === 'month') { calMonthTo(addMonthsYm(state.monthYm || td.slice(0, 7), n) + '-01'); return; }
  state.monthSel = null;
  if (v === 'year') state.calYear = (state.calYear == null ? calYearOf(td) : state.calYear) + n;
  else if (v === 'week') { state.monthWeek = addDays(state.monthWeek || mondayOfStrict(td), n * 7); state.monthYm = addDays(state.monthWeek, 3).slice(0, 7); state.calDay = null; }
  else { state.calDay = addDays(state.calDay || td, n); state.monthYm = state.calDay.slice(0, 7); state.monthWeek = mondayOfStrict(state.calDay); }
  CAL.keepTop = null;
  withTransition(renderMonthTab);
}
function calTodayBtn() {
  var td = calToday();
  state.monthSel = null;
  if (calView() === 'month') { $all('#month-root .sel').forEach(function (x) { x.classList.remove('sel'); }); state.monthYm = td.slice(0, 7); calDetailDraw(); calMonthTo(td, true); return; }
  calAim(td);
  CAL.keepTop = null;
  withTransition(renderMonthTab);
}

/* ---- 全体を描く ---- */
function renderMonthTab() {
  var root = $('#month-root'), today = calToday(), view = calView();
  /* 流していた所を覚える（タスクや区分を変えて描き直しても、同じ所に戻す） */
  var keep = null;
  if (CAL.sc && CAL.sc.isConnected && root.dataset.view === view && !CAL.jump) {
    if (view === 'month') keep = calMonthAnchor();
    else if (CAL.keepKey === calKey(view)) keep = { top: CAL.sc.scrollTop };
  }
  if (!state.monthYm) state.monthYm = today.slice(0, 7);
  if (!state.monthWeek) state.monthWeek = mondayOfStrict(calFocus());
  if (!state.calDay) state.calDay = calFocus();
  if (state.calYear == null) state.calYear = calYearOf(calFocus());
  root.textContent = '';
  root.className = 'cal calv-' + view;
  root.dataset.view = view;
  var compact = window.matchMedia('(max-width: 700px)').matches;
  CAL.compact = compact;
  var tk = monthTasks(today);

  /* 上の帯（動かない） */
  var top = el('div', 'cal-top');
  var nav = el('div', 'mnav');
  var seg = el('div', 'seg mview');
  seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '表示の切り替え');
  CAL_VIEWS.forEach(function (v) {
    var b = el('button', null, v[1]);
    b.type = 'button'; b.dataset.cview = v[0];
    b.setAttribute('aria-pressed', String(v[0] === view));
    b.addEventListener('click', function () { if (v[0] !== view) calSetView(v[0]); });
    seg.appendChild(b);
  });
  var dn = el('span', 'mdn');
  var unit = { year: '年', month: '月', week: '週', day: '日' }[view];
  var prev = el('button', 'cal-prev', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', '前の' + unit);
  prev.addEventListener('click', function () { calStep(-1); });
  var next = el('button', 'cal-next', '›'); next.type = 'button'; next.setAttribute('aria-label', '次の' + unit);
  next.addEventListener('click', function () { calStep(1); });
  var label = el('span', 'mlabel');
  var thisM = el('button', 'thismonth', '今日'); thisM.type = 'button';
  thisM.addEventListener('click', calTodayBtn);
  dn.appendChild(prev); dn.appendChild(label); dn.appendChild(next); dn.appendChild(thisM);
  nav.appendChild(seg);
  nav.appendChild(dn);
  nav.appendChild(monthNextDeadline(tk, today, view === 'week'));
  /* 区分。せまい画面は、押したときだけ出す */
  var kf = buildKindFilterRow();
  var kfBtn = el('button', 'cal-kfbtn', '区分'); kfBtn.type = 'button';
  var off = KIND_FILTER_DEFS.filter(function (d) { return !state.monthKindFilter[d.key]; }).length;
  if (off) kfBtn.appendChild(el('i', null, KIND_FILTER_DEFS.length - off + '/' + KIND_FILTER_DEFS.length));
  kfBtn.setAttribute('aria-expanded', String(!!CAL.kfOpen));
  kfBtn.addEventListener('click', function () { CAL.kfOpen = !CAL.kfOpen; top.classList.toggle('kf-open', CAL.kfOpen); kfBtn.setAttribute('aria-expanded', String(CAL.kfOpen)); calFit(); });
  nav.appendChild(kfBtn);
  top.classList.toggle('kf-open', !!CAL.kfOpen);
  top.appendChild(nav);
  top.appendChild(kf);
  root.appendChild(top);

  if (allKindsOff(state.monthKindFilter)) {
    label.textContent = calLabel(view);
    root.appendChild(el('div', 'stateband', '表示する区分が選ばれていません'));
    CAL.sc = null; CAL.jump = null;
    return;
  }

  var main = el('div', 'cal-main');
  var sc = el('div', 'cal-scroll'); sc.tabIndex = -1;
  main.appendChild(sc);
  root.appendChild(main);
  CAL.sc = sc; CAL.label = label; CAL.main = main; CAL.today = today; CAL.compact = compact; CAL.tk = tk;
  CAL.keepKey = calKey(view);
  calFit();

  if (view === 'month') calDetailDraw();   /* 右のパネルは先に置く（後から置くと、表の幅が変わって行の高さが変わり、位置がずれる） */
  if (view === 'year') calYearDraw(sc, top);
  else if (view === 'month') calMonthDraw(sc, top, keep);
  else if (view === 'week') calWeekDraw(sc);
  else calDayDraw(sc);
  label.textContent = calLabel(view);
  if (view !== 'month') {
    if (keep && keep.top != null) sc.scrollTop = keep.top;
    sc.addEventListener('scroll', function () { CAL.keepTop = sc.scrollTop; }, { passive: true });
  }
  if (view !== 'day' && view !== 'month') calDetailDraw();
  calFailBand();
  CAL.jump = null;
}
function calKey(view) { return view + '|' + (view === 'year' ? state.calYear + '|' + calYearStart() : view === 'week' ? state.monthWeek : view === 'day' ? state.calDay : ''); }
function calLabel(view) {
  if (view === 'year') return state.calYear + (calYearStart() === 4 ? '年度' : '年');
  if (view === 'week') { var a = state.monthWeek, b = addDays(a, 6); return (CAL.compact ? '' : (+a.slice(0, 4)) + '年 ') + md(a) + '〜' + md(b); }
  if (view === 'day') return (CAL.compact ? '' : (+state.calDay.slice(0, 4)) + '年 ') + calJp(state.calDay);
  var ym = state.monthYm; return (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月';
}
/* 下の流れる所の高さを、画面の残りに合わせる（上の帯は動かない） */
function calFit() {
  var sc = CAL.sc; if (!sc || !sc.isConnected) return;
  var r = sc.getBoundingClientRect(), bottom = 10;
  var tabs = document.getElementById('tabs');
  if (tabs) { var tr = tabs.getBoundingClientRect(); if (tr.height && tr.top > window.innerHeight * 0.6 && tr.width > window.innerWidth * 0.6) bottom = window.innerHeight - tr.top + 6; }
  var h = Math.max(240, Math.round(window.innerHeight - r.top - bottom));
  CAL.main.style.height = h + 'px';
}
window.addEventListener('resize', function () {
  if (state.mode !== 'month' || !CAL.sc) return;
  if (window.matchMedia('(max-width: 700px)').matches !== CAL.compact) { renderMonthTab(); return; }
  calFit(); if (calView() === 'month') calMonthSync();
});

/* ---- 月：週の行が上にも下にも続く ---- */
function calMkWeek(mon) {
  var row = el('div', 'cal-week'); row.dataset.w = mon;
  var today = CAL.today;
  for (var i = 0; i < 7; i++) {
    var date = addDays(mon, i), dnum = +date.slice(8, 10), mnum = +date.slice(5, 7);
    var cell = el('div', 'mc-cell');
    cell.dataset.d = date;
    if (i >= 5) cell.classList.add('wk');
    if (i === 5) cell.classList.add('sat');
    if (i === 6) cell.classList.add('sun');
    if (((+date.slice(0, 4)) * 12 + mnum) % 2) cell.classList.add('alt');
    if (dnum <= 7) cell.classList.add('m-top');
    if (dnum === 1 && i > 0) cell.classList.add('m-left');
    if (date === today) cell.classList.add('is-today');
    if (date < today) cell.classList.add('past');
    if (window.DC_OFF && DC_OFF.holidays && DC_OFF.holidays[date]) cell.classList.add('hol');
    if (state.monthSel === date) cell.classList.add('sel');
    var dn = el('span', 'dn' + (dnum === 1 ? ' m1' : ''), dnum === 1 ? mnum + '月1日' : String(dnum));
    cell.appendChild(dn);
    cell.tabIndex = date === (state.monthSel || today) ? 0 : -1;   /* Tab で止まるのは1マスだけ。ほかは矢印で動く */
    cell.setAttribute('role', 'button');
    cell.setAttribute('aria-label', mdw(date));
    row.appendChild(cell);
  }
  return row;
}
function calFillWeek(row, byDay, tk) {
  var mon = row.dataset.w, today = CAL.today, wait = false;
  for (var i = 0; i < 7; i++) {
    var date = addDays(mon, i), cell = row.children[i], ym = date.slice(0, 7);
    while (cell.children.length > 1) cell.removeChild(cell.lastChild);
    if (!calLoaded(ym)) { wait = true; if (state.months[ym] === undefined) CAL.want[ym] = 1; }
    var d = byDay[date];
    if (d) d.chips.forEach(function (ch) { cell.appendChild(monthChip(ch)); });
    var dls = tk.dl[date] || [], dos = tk.todo[date] || [];
    if (dls.length || dos.length) cell.appendChild(monthTaskFoot(dls, dos, date < today));
    cell.setAttribute('aria-label', mdw(date) + (d ? ' 予定' + d.chips.length + '件' : '') + (dls.length ? ' 締切' + dls.length + '件' : '') + (dos.length ? ' やる日のタスク' + dos.length + '件' : ''));
  }
  row.classList.toggle('wait', wait);
  row.dataset.fill = wait ? CAL.fillKey + '|w' : CAL.fillKey;
}
function calMonthDraw(sc, top, keep) {
  var dow = el('div', 'cal-dow');
  ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) { dow.appendChild(el('span', i === 5 ? 'sat' : i === 6 ? 'sun' : null, w)); });
  sc.appendChild(dow);                 /* 曜日の行は、流れる所の上にくっつけておく（右にパネルが出ても、列がずれない） */
  var today = CAL.today;
  var aim = CAL.jump || (keep && keep.w) || (state.monthSel && state.monthSel.slice(0, 7) === state.monthYm ? state.monthSel : null) ||
            (state.monthYm === today.slice(0, 7) ? today : state.monthYm + '-01');
  var base = mondayOfStrict(aim);
  var box = el('div', 'cal-weeks');
  for (var i = -CAL_BACK; i < CAL_AHEAD; i++) box.appendChild(calMkWeek(addDays(base, i * 7)));
  sc.appendChild(box);
  CAL.box = box; CAL.want = {};
  CAL.fillKey = CAL.ver + '|' + JSON.stringify(state.monthKindFilter) + '|' + Date.now();
  sc.addEventListener('scroll', function () {
    if (CAL.raf) return;
    CAL.raf = requestAnimationFrame(function () { CAL.raf = 0; calMonthSync(true); });
  }, { passive: true });
  sc.addEventListener('click', function (e) {
    var cell = e.target.closest('.mc-cell'); if (!cell || !box.contains(cell)) return;
    calSelect(cell.dataset.d);
  });
  sc.addEventListener('keydown', function (e) {
    var cell = e.target.closest && e.target.closest('.mc-cell'); if (!cell) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); calSelect(cell.dataset.d); return; }
    var step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    var n = box.querySelector('.mc-cell[data-d="' + addDays(cell.dataset.d, step) + '"]');
    if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest' }); }
  });
  if (keep && keep.w && !CAL.jump) calMonthPlace(keep.w, keep.off);
  else calMonthPlace(base, aim === today || CAL.jump ? -calRowPeek() : 0, !!CAL.jump || aim !== today);
}
/* 今日の週の上に、前の週を少しだけ見せる（続いていることが分かるように） */
function calRowPeek() { return CAL.compact ? 30 : 44; }
function calMonthAnchor() {
  var sc = CAL.sc, rows = CAL.box ? CAL.box.children : [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.offsetTop + r.offsetHeight > sc.scrollTop + CAL.box.offsetTop) return { w: r.dataset.w, off: sc.scrollTop + CAL.box.offsetTop - r.offsetTop };
  }
  return null;
}
function calMonthPlace(mon, off, keepLabel) {
  var sc = CAL.sc, row = CAL.box.querySelector('.cal-week[data-w="' + mon + '"]');
  if (!row) return;
  CAL.placing = true;
  var head = CAL.box.offsetTop;         /* 曜日の行の高さ */
  sc.scrollTop = Math.max(0, row.offsetTop - head + (off || 0));
  calMonthSync();                       /* 見える所を埋める（高さが変わる） */
  sc.scrollTop = Math.max(0, row.offsetTop - head + (off || 0));
  calMonthSync();
  CAL.placing = false;
  CAL.quiet = Date.now() + 300;         /* 置いた直後に遅れて届く「流れた」の知らせでは、月の名前を変えない */
  if (!keepLabel) calMonthLabel();
}
/* 上の帯の「○年○月」。見えている所の上から4割あたりの週の、木曜の月 */
function calMonthLabel() {
  var sc = CAL.sc, box = CAL.box, rows = box.children, line = sc.scrollTop + box.offsetTop + (sc.clientHeight - box.offsetTop) * 0.4;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].offsetTop + rows[i].offsetHeight > line) {
      var ym = addDays(rows[i].dataset.w, 3).slice(0, 7);
      if (ym !== state.monthYm || !CAL.label.textContent) { state.monthYm = ym; CAL.label.textContent = calLabel('month'); }
      return;
    }
  }
}
/* その日のある週へ流す。作ってある範囲の外なら、そこを中心に作り直す */
function calMonthTo(date, peek) {
  var mon = mondayOfStrict(date);
  state.monthYm = date.slice(0, 7);
  if (!CAL.box || !CAL.box.querySelector('.cal-week[data-w="' + mon + '"]')) { CAL.jump = date; renderMonthTab(); return; }
  calMonthPlace(mon, peek ? -calRowPeek() : 0, !peek);   /* 前後の月へ動かしたときは、行き先の月の名前を保つ */
  if (CAL.label) CAL.label.textContent = calLabel('month');
}
/* 見えている所（と少し先）を埋め、要る月を読み、上の月の名前を合わせ、端に近づいたら週を足す */
function calMonthSync(fromScroll) {
  if (fromScroll && !CAL.placing) CAL.scrolled = Date.now();
  var sc = CAL.sc, box = CAL.box;
  if (!sc || !box || !box.isConnected) return;
  var rows = box.children, top = sc.scrollTop + box.offsetTop, H = sc.clientHeight - box.offsetTop, pad = 700;   /* top＝曜日の行のすぐ下 */
  var byDay = null, tk = null, delta = 0, grown = 0, mid = null, wantAny = false;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i], rt = r.offsetTop - grown, rh = r.offsetHeight;   /* rt＝埋める前の位置 */
    if (rt + rh < top - pad) continue;
    if (rt > top + H + pad) break;
    if (!mid && rt + rh > top + H * 0.4) mid = r;
    if (r.dataset.fill === CAL.fillKey) continue;
    if (r.dataset.fill === CAL.fillKey + '|w') { wantAny = true; continue; }   /* 読み込み待ち。月が読めたら fillKey が変わって埋め直す */
    if (!byDay) { byDay = calByDay(false); tk = CAL.tk; }
    calFillWeek(r, byDay, tk);
    var d = r.offsetHeight - rh;
    grown += d;
    if (d && rt + rh <= top + 1) delta += d;          /* 見えている所より上が伸び縮みした分は、位置をずらして打ち消す */
  }
  if (delta) sc.scrollTop = sc.scrollTop + delta;
  if (fromScroll && !CAL.placing && Date.now() > (CAL.quiet || 0)) calMonthLabel();   /* ボタンで動かしたときは、行き先の月の名前を保つ */
  /* 要る月を読む。流している間は読まず、止まってから */
  if (wantAny || Object.keys(CAL.want).length) {
    clearTimeout(CAL.wantTimer);
    /* 流している途中に前の月の返事が届いて描き直すときも、止まるまで待つ（待たないと、通り過ぎる月を次々に読む） */
    CAL.wantTimer = setTimeout(calMonthWant, fromScroll || Date.now() - (CAL.scrolled || 0) < 220 ? 220 : 0);
  }
  /* 端に近づいたら足す。上に足した分は、位置をずらして打ち消す */
  if (!CAL.placing) {
    if (sc.scrollHeight - (sc.scrollTop + sc.clientHeight) < 1500) {
      var last = rows[rows.length - 1].dataset.w;
      for (var k = 1; k <= CAL_MORE; k++) box.appendChild(calMkWeek(addDays(last, k * 7)));
    }
    if (sc.scrollTop < 1500) {
      var first = rows[0].dataset.w, h0 = box.offsetHeight, frag = document.createDocumentFragment();
      for (var j = CAL_MORE; j >= 1; j--) frag.appendChild(calMkWeek(addDays(first, -j * 7)));
      box.insertBefore(frag, box.firstChild);
      sc.scrollTop += box.offsetHeight - h0;
    }
  }
}
function calMonthWant() {
  /* 今、見えている週の月だけを読む（流して通り過ぎた月は読まない） */
  var sc = CAL.sc, box = CAL.box; if (!sc || !box || !box.isConnected) return;
  var rows = box.children, top = sc.scrollTop + box.offsetTop, H = sc.clientHeight - box.offsetTop, need = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r.offsetTop + r.offsetHeight < top - 200) continue;
    if (r.offsetTop > top + H + 200) break;
    need[r.dataset.w.slice(0, 7)] = 1; need[addDays(r.dataset.w, 6).slice(0, 7)] = 1;
  }
  CAL.want = {};
  Object.keys(need).forEach(calLoad);
}
function calOnMonth(ym) {
  var v = calView();
  if (v === 'month') {
    if (!CAL.box || !CAL.box.isConnected) return;
    CAL.fillKey = CAL.ver + '|' + JSON.stringify(state.monthKindFilter) + '|' + Date.now();
    calMonthSync();
    if (state.monthSel) calDetailDraw();
  } else if (v === 'year') calYearPaint(ym);
  else if (CAL.waiting && CAL.waiting[ym]) renderMonthTab();
}
/* 日を選ぶ。月の表は描き直さず、選んだ印とその日のパネルだけ変える（流している位置を動かさない） */
function calSelect(date) {
  state.monthSel = date;
  var row = null, off = 0, had = CAL.main && CAL.main.classList.contains('has-detail');
  if (CAL.box && CAL.box.isConnected) {
    var old = CAL.box.querySelector('.mc-cell.sel'); if (old) old.classList.remove('sel');
    var c = CAL.box.querySelector('.mc-cell[data-d="' + date + '"]');
    if (c) { c.classList.add('sel'); row = c.parentNode; off = CAL.sc.scrollTop - row.offsetTop; }
  }
  calDetailDraw();
  if (row && !had) calMonthKeep(row, off);
  if (row && window.matchMedia('(max-width: 899px)').matches) {   /* 下から出る板に隠れるときは、その週を上のほうへ */
    var q = CAL.sc.getBoundingClientRect(), b = row.getBoundingClientRect(), limit = Math.min(q.bottom, window.innerHeight * 0.48);
    if (b.bottom > limit) calMonthKeep(row, -CAL.box.offsetTop - 4);
  }
}
/* パネルの出し入れで表の幅が変わると、行の高さが変わる。その週が同じ所に見えるように置き直す */
function calMonthKeep(row, off) {
  if (!row || !row.isConnected) return;
  CAL.placing = true;
  CAL.sc.scrollTop = Math.max(0, row.offsetTop + off);
  calMonthSync();
  CAL.sc.scrollTop = Math.max(0, row.offsetTop + off);
  CAL.placing = false;
  CAL.quiet = Date.now() + 300;
}

/* ---- 選んだ日のパネル（広い画面は右、せまい画面は下から出る板） ---- */
function calDetailDraw() {
  var main = CAL.main; if (!main || !main.isConnected) return;
  var old = $('.mc-detail', main); if (old) old.remove();
  main.classList.toggle('has-detail', !!state.monthSel);
  if (!state.monthSel) return;
  main.appendChild(calDetail(state.monthSel, calView() === 'week', true));
}
function calDetail(sel, weekly, closable) {
  var today = CAL.today, tk = CAL.tk, byDay = calByDay(weekly);
  var panel = el('div', 'card mc-detail');
  var h3 = el('h3', null, mdw2(sel) + ' の予定');
  if (closable) {
    var shut = el('button', 'mc-close', '×');
    shut.type = 'button';
    shut.setAttribute('aria-label', '閉じる');
    shut.addEventListener('click', function () {
      state.monthSel = null;
      var o = $('#month-root .sel'), row = o && CAL.box && CAL.box.contains(o) ? o.parentNode : null, off = row ? CAL.sc.scrollTop - row.offsetTop : 0;
      $all('#month-root .sel').forEach(function (x) { x.classList.remove('sel'); });
      calDetailDraw();
      if (calView() === 'month') calMonthKeep(row, off);
    });
    h3.appendChild(shut);
  }
  panel.appendChild(h3);
  var items = (byDay[sel] || { chips: [] }).chips;
  if (!calLoaded(sel.slice(0, 7))) { panel.appendChild(el('p', 'none', '読み込み中…')); calLoad(sel.slice(0, 7)); }
  else if (!items.length) panel.appendChild(el('p', 'none', '予定はありません'));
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
  add.addEventListener('click', function () {
    var bx = add.getBoundingClientRect();
    openLessonEditor({ date: sel }, bx.left + bx.width / 2, bx.top);
  });
  acts.appendChild(add);
  if (calView() !== 'day') {
    var day = el('button', 'pj-back', '日で見る ›');
    day.addEventListener('click', function () { state.monthSel = null; calSetView('day', sel); });
    acts.appendChild(day);
  }
  var go = el('button', 'pj-back', 'Main の週で開く ›');
  go.addEventListener('click', function () { jumpToWeek(sel); });
  acts.appendChild(go);
  panel.appendChild(acts);
  return panel;
}

/* ---- 週：前からある段の表 ---- */
function calWeekDraw(sc) {
  var from = state.monthWeek, to = addDays(from, 6), yms = [from.slice(0, 7)];
  if (to.slice(0, 7) !== yms[0]) yms.push(to.slice(0, 7));
  CAL.waiting = {};
  if (yms.some(function (k) { return !calLoaded(k); })) {
    yms.forEach(function (k) { if (!calLoaded(k)) { CAL.waiting[k] = 1; calLoad(k); } });
    sc.appendChild(el('div', 'stateband', '読み込み中…'));
    return;
  }
  sc.appendChild(monthWeekGrid(from, CAL.today, calByDay(true), CAL.tk, CAL.compact));
  if (state.monthKindFilter.shinro) sc.appendChild(buildSchoolLegend());
}

/* ---- 日：Main の時間軸と同じ部品で、1日を縦に ---- */
function calDayDraw(sc) {
  var date = state.calDay, ym = date.slice(0, 7), today = CAL.today, tk = CAL.tk;
  CAL.waiting = {};
  if (!calLoaded(ym)) { CAL.waiting[ym] = 1; calLoad(ym); sc.appendChild(el('div', 'stateband', '読み込み中…')); return; }
  var chips = (calByDay(true)[date] || { chips: [] }).chips;
  var recs = [], seen = {};
  chips.forEach(function (ch) { if (ch.rec && !seen[ch.rec.id || ch.name]) { seen[ch.rec.id || ch.name] = 1; recs.push(ch); } });
  /* その日に始まる予定は時間軸へ。前の日から続いている予定と、時刻のない予定は上の「終日」へ */
  var sched = recs.filter(function (ch) { return ch.rec.date === date; }).map(function (ch) { return ch.rec; });
  var data = timelineItems([date], sched, DUMMY_TASKS);
  var allDay = recs.filter(function (ch) { return ch.rec.date !== date; }).concat(
    recs.filter(function (ch) { return data.allDay[0].some(function (a) { return a.rec === ch.rec; }); }));
  var wrap = el('div', 'cal-day');
  var left = el('div', 'cd-left');
  var ad = el('div', 'cd-allday');
  ad.appendChild(el('span', 'cd-lab', '終日'));
  var adb = el('div', 'cd-adbox');
  allDay.forEach(function (ch) {
    var c = monthChip(ch);
    c.classList.add('clickable');
    c.addEventListener('click', function (e) { openLessonEditor({ rec: ch.rec }, e.clientX, e.clientY); });
    adb.appendChild(c);
  });
  if (!allDay.length) adb.appendChild(el('span', 'mw-none', '—'));
  ad.appendChild(adb);
  left.appendChild(ad);
  var items = data.perDay[0];
  var range = timelineRange([items]), lo = range[0], hi = range[1], H = (hi - lo) * TL_PX_PER_MIN;
  var tl = el('div', 'cd-tl tl-day');
  var axis = el('div', 'cd-axis'); axis.style.height = H + 'px';
  for (var m = lo; m <= hi; m += 60) { var hr = el('span', 'hr', (m / 60) + ':00'); hr.style.top = ((m - lo) * TL_PX_PER_MIN) + 'px'; axis.appendChild(hr); }
  var col = el('div', 'cd-col'); col.style.height = H + 'px';
  for (var m2 = lo; m2 <= hi; m2 += 60) { var ln = el('i', 'ln'); ln.style.top = ((m2 - lo) * TL_PX_PER_MIN) + 'px'; col.appendChild(ln); }
  if (date === today) {   /* 今の時刻の線は、Main と同じく予定の箱の後ろを通す（字に重ねない）。左の丸だけ手前に出す */
    var now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
    if (nm >= lo && nm <= hi) { var nl = el('i', 'now'); nl.style.top = ((nm - lo) * TL_PX_PER_MIN) + 'px'; col.appendChild(nl); var nd = el('i', 'now-dot'); nd.style.top = nl.style.top; col.appendChild(nd); }
  }
  items.forEach(function (it) { col.appendChild(timelineBox(it, lo)); });
  if (!items.length) col.appendChild(el('span', 'cd-none', '時刻のある予定はありません'));
  tl.appendChild(axis); tl.appendChild(col);
  left.appendChild(tl);
  wrap.appendChild(left);
  var side = calDetail(date, true, false);
  side.classList.add('cd-side');
  wrap.appendChild(side);
  sc.appendChild(wrap);
}

/* ---- 年：小さい月を12個（混み具合を色の濃さで）／横長（1行＝1か月） ---- */
function calYearMonths() {
  var out = [], ym = state.calYear + '-' + ('0' + calYearStart()).slice(-2);
  for (var i = 0; i < 12; i++) out.push(addMonthsYm(ym, i));
  return out;
}
function calLevel(n) { return n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4; }
function calYearCell(date, byDay, tk, loaded) {
  var today = CAL.today, ev = (byDay[date] || { chips: [] }).chips.length, dl = (tk.dl[date] || []).length;
  var b = el('button', 'cy-d l' + (loaded ? calLevel(ev + dl) : 0), String(+date.slice(8, 10)));
  b.type = 'button'; b.dataset.d = date;
  var dw = dowOf(date);
  if (dw === 6) b.classList.add('sat');
  if (dw === 0 || (window.DC_OFF && DC_OFF.holidays && DC_OFF.holidays[date])) b.classList.add('sun');
  if (date === today) b.classList.add('is-today');
  if (dl) b.classList.add('has-dl');
  b.title = mdw(date) + (loaded ? '　予定' + ev + '件' + (dl ? '・締切' + dl + '件' : '') : '');
  b.setAttribute('aria-label', b.title);
  return b;
}
function calYearDraw(sc, top) {
  var form = lsGetSafe('dc.calYearForm', 'mini') === 'wide' ? 'wide' : 'mini', start = calYearStart();
  var opts = el('div', 'cal-yopts');
  function seg(items, cur, fn, label) {
    var s = el('div', 'seg mview'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label);
    items.forEach(function (it) {
      var b = el('button', null, it[1]); b.type = 'button';
      b.setAttribute('aria-pressed', String(it[0] === cur));
      b.addEventListener('click', function () { if (it[0] !== cur) fn(it[0]); });
      s.appendChild(b);
    });
    return s;
  }
  opts.appendChild(seg([['mini', '12か月'], ['wide', '横長']], form, function (v) { lsSetSafe('dc.calYearForm', v); renderMonthTab(); }, '年の形'));
  opts.appendChild(seg([[4, '4月始まり'], [1, '1月始まり']], start, function (v) {
    var f = calFocus(); lsSetSafe('dc.calYearStart', String(v)); state.calYear = calYearOf(f); renderMonthTab();
  }, '年の始まり'));
  var lg = el('span', 'cy-legend');
  lg.appendChild(el('span', null, '少ない'));
  [0, 1, 2, 3, 4].forEach(function (n) { lg.appendChild(el('i', 'cy-d l' + n)); });
  lg.appendChild(el('span', null, '多い'));
  var dl = el('i', 'cy-d l0 has-dl'); lg.appendChild(dl); lg.appendChild(el('span', null, '締切'));
  opts.appendChild(lg);
  top.appendChild(opts);
  calFit();
  var months = calYearMonths();
  var box = el('div', 'cal-year y' + form);
  CAL.ybox = box; CAL.yform = form;
  if (form === 'wide') {
    var hd = el('div', 'cy-row cy-hd');
    hd.appendChild(el('span', 'cy-m'));
    for (var d = 1; d <= 31; d++) hd.appendChild(el('span', 'cy-n', String(d)));
    box.appendChild(hd);
  }
  months.forEach(function (ym) { box.appendChild(calYearMonth(ym)); });
  sc.appendChild(box);
  box.addEventListener('click', function (e) {
    var d = e.target.closest('.cy-d[data-d]');
    if (d) { state.monthSel = null; calSetView('day', d.dataset.d); return; }
    var m = e.target.closest('.cy-m[data-ym]');
    if (m) { state.monthSel = null; calSetView('month', m.dataset.ym === CAL.today.slice(0, 7) ? CAL.today : m.dataset.ym + '-01'); }
  });
  /* 12か月分を、2つずつ順に読む（読んだ月は覚えているので、2回目からは読まない） */
  CAL.yq = months.filter(function (ym) { return state.months[ym] === undefined; });
  calYearPump();
}
function calYearPump() {
  var running = Object.keys(state.months).filter(function (k) { return state.months[k] === null; }).length;
  while (running < 2 && CAL.yq.length) {
    var ym = CAL.yq.shift();
    if (state.months[ym] !== undefined) continue;
    running++;
    calLoad(ym);
  }
}
function calYearMonth(ym) {
  var wide = CAL.yform === 'wide', loaded = calLoaded(ym), byDay = calByDay(false), tk = CAL.tk;
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7), last = +addDays(addMonthsYm(ym, 1) + '-01', -1).slice(8, 10);
  var isNow = ym === CAL.today.slice(0, 7);
  var title = el('button', 'cy-m' + (isNow ? ' now' : ''), m + '月');
  title.type = 'button'; title.dataset.ym = ym;
  title.setAttribute('aria-label', y + '年' + m + '月を開く');
  if (m === 1 || m === calYearStart()) title.appendChild(el('i', null, String(y)));
  var node, i;
  if (wide) {
    node = el('div', 'cy-row' + (loaded ? '' : ' loading'));
    node.appendChild(title);
    for (i = 1; i <= 31; i++) {
      if (i > last) node.appendChild(el('span', 'cy-x'));
      else node.appendChild(calYearCell(ym + '-' + ('0' + i).slice(-2), byDay, tk, loaded));
    }
  } else {
    node = el('div', 'cy-mon' + (loaded ? '' : ' loading') + (isNow ? ' now' : ''));
    node.appendChild(title);
    var g = el('div', 'cy-g');
    ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, k) { g.appendChild(el('span', 'cy-w' + (k === 5 ? ' sat' : k === 6 ? ' sun' : ''), w)); });
    var lead = (dowOf(ym + '-01') + 6) % 7;
    for (i = 0; i < lead; i++) g.appendChild(el('span', 'cy-x'));
    for (i = 1; i <= last; i++) g.appendChild(calYearCell(ym + '-' + ('0' + i).slice(-2), byDay, tk, loaded));
    node.appendChild(g);
  }
  node.dataset.ym = ym;
  return node;
}
function calYearPaint(ym) {
  calYearPump();
  var box = CAL.ybox; if (!box || !box.isConnected) return;
  var old = box.querySelector('[data-ym="' + ym + '"]:not(.cy-m)');
  if (old) box.replaceChild(calYearMonth(ym), old);
}
