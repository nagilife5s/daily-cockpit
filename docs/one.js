/* 一枚の画面（2026-12-24）：Main＝Day（時間）＋ボード（状況）。並べ替えはボードのカードで。
   GTD の中の「ボード」は Main に引っ越し、GTD を押すとタイムライン（ガント）が開く。
   時間割の「週」「学校全体」は押したときだけ。最初はいつも Day。区分のオンオフは設定の中 */
(function () {
  'use strict';
  var R = document.getElementById('gtd-root');
  var week = document.getElementById('tab-week');
  var side = document.querySelector('#pane-pc .week-side');
  var cols = document.querySelector('#pane-pc .week-cols');
  var phone = window.matchMedia('(max-width:700px)');
  state.gridMode = 'day';

  /* 指で使う端末（iPad・iPhone）。ボードのカードのボタンを ✓ ▶ ⋯ だけにして大きくする */
  var coarse = window.matchMedia('(pointer:coarse)');
  function setTouch() { document.body.classList.toggle('touch', coarse.matches || /[?&]touch=1/.test(location.search)); }
  if (coarse.addEventListener) coarse.addEventListener('change', setTouch); else coarse.addListener(setTouch);
  setTouch();

  /* 見出しのボタン */
  [['#gridmode-pc', { week: '週の時間割', school: '学校全体' }], ['#gridmode-sp', { school: '学校全体' }]].forEach(function (x) {
    Object.keys(x[1]).forEach(function (k) { var b = document.querySelector(x[0] + ' [data-gridmode="' + k + '"]'); if (b) b.textContent = x[1][k]; });
  });

  /* せまい画面は「ボード｜時間」を切り替える */
  var tabs = el('div', 'one-tabs');
  tabs.innerHTML = '<button type="button" data-pane="board">ボード</button><button type="button" data-pane="time">時間</button>';
  week.insertBefore(tabs, document.getElementById('pane-pc'));
  function setPane(p) {
    document.body.dataset.pane = p;
    [].forEach.call(tabs.children, function (b) { b.setAttribute('aria-pressed', String(b.dataset.pane === p)); });
  }
  tabs.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { setPane(b.dataset.pane); withTransition(refresh); } });
  setPane('board');

  /* せまい画面は、切り替えの上に「今日の予定」と「連絡」を2行。押すと日直と給食も出る（2026-12-24） */
  var brief = el('button', 'one-brief'), briefOpen = false, briefDate = '';
  brief.type = 'button';
  week.insertBefore(brief, tabs);
  function drawBrief(date) {
    date = briefDate = date || briefDate || realToday();
    var dd = dayData(date) || {}, j = dd.journal || {}, ev = [];
    visibleSchedule(dd.schedule || []).forEach(function (rec) {
      var c = classify(rec);
      if (!c.hidden && c.events.length) ev.push((rec.time ? rec.time + ' ' : '') + rec.name);
    });
    var none = dd.error ? '読めません' : dd.loading ? '…' : '—';
    var rows = [[date === realToday() ? '今日' : mdw(date), ev.length ? ev.join('・') : (dd.error ? '読めません' : dd.loading ? '…' : '行事・出張なし')], ['連絡', j.renraku || none], ['給食', j.kyushoku || none]];
    if (briefOpen) rows.push(['日直', j.nichoku || none]);
    brief.textContent = '';
    rows.forEach(function (r) { var d = el('span', 'br'); d.appendChild(el('b', null, r[0])); d.appendChild(el('span', null, r[1])); brief.appendChild(d); });
    var bm = el('i', 'bm', briefOpen ? 'たたむ' : '日直');
    brief.appendChild(bm);
    brief.classList.add('c3b');
    brief.classList.toggle('open', briefOpen);
    if (!briefOpen) requestAnimationFrame(function () {   /* 切れている行があるときだけ「続き」 */
      var cut = [].some.call(brief.querySelectorAll('.br > span'), function (x) { return x.scrollHeight > x.clientHeight + 2; });
      if (cut) bm.textContent = '続き';
    });
    brief.setAttribute('aria-expanded', String(briefOpen));
    try { if (window.DayBrief) DayBrief.brief(brief, date, briefOpen); } catch (e) {}   /* 授業の行と、勤務・確認の1行（2026-12-31） */
  }
  brief.addEventListener('click', function () { briefOpen = !briefOpen; drawBrief(); });
  var strip0 = renderDayStrip;
  /* 連絡と給食は、文字のままいつも出す。入りきらないときだけ「続き」で開く（2026-12-24 3列） */
  var stripAll = {};
  function stripMore(pane) {
    [].forEach.call(pane.querySelectorAll('.js-daystrip .ds'), function (d) {
      var kind = (d.className.match(/k-(\w+)/) || [])[1], sp = d.querySelector('span:not(.hicon)'), old = d.querySelector('.more');
      if (old) old.remove();
      d.classList.toggle('all', !!stripAll[kind]);
      if (!sp) return;
      if (!stripAll[kind] && sp.scrollHeight <= sp.clientHeight + 2) return;
      var b = el('button', 'more', stripAll[kind] ? 'たたむ' : '続き');
      b.type = 'button'; b.setAttribute('aria-expanded', String(!!stripAll[kind]));
      b.addEventListener('click', function () { stripAll[kind] = !stripAll[kind]; stripMore(pane); });
      d.appendChild(b);
    });
  }
  window.renderDayStrip = function (pane, date) {
    strip0(pane, date);
    try { drawBrief(date); } catch (e) {}
    requestAnimationFrame(function () { try { stripMore(pane); } catch (e) {} });
  };
  window.addEventListener('resize', function () { [].forEach.call(document.querySelectorAll('.pane, #pane-pc, #pane-sp'), function (p) { if (p.querySelector('.js-daystrip')) { try { stripMore(p); } catch (e) {} } }); });

  function place() {   /* ボードは1枚だけ。画面の幅で置き場所を移す */
    var box = phone.matches ? week : side, before = phone.matches ? document.getElementById('pane-pc') : null;
    if (R.parentNode !== box || (before && R.nextElementSibling !== before)) box.insertBefore(R, before);
  }
  function fit() {
    var day = state.mode === 'week' && state.gridMode === 'day';
    if (day && cols.offsetParent) {
      var top = cols.getBoundingClientRect().top + window.scrollY;
      document.documentElement.style.setProperty('--one-top', Math.round(top + 12) + 'px');
    }
  }
  function addBox() {
    if (R.querySelector('.oneadd') || !R.querySelector('.gmain')) return;
    var f = quickAddForm('タスクを追加（Enter）', addTask);
    f.classList.add('oneadd');
    (R.querySelector('.addslot') || R).appendChild(f);
    f.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); closeAdd(); } });
    f.addEventListener('submit', function () { if (!f.querySelector('input').value.trim()) closeAdd(); });
  }
  function closeAdd() {
    R.classList.remove('adding');
    var i = R.querySelector('.oneadd input'); if (i) i.value = '';
    var b = R.querySelector('.addbtn'); if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
  }
  function addTask(name) {
    var day = window.GTD.dayT(), sel = window.GTD.pick();
    var top = DUMMY_TASKS.reduce(function (m, t) { return t.order != null && t.order < m ? t.order : m; }, 0) - 1;
    showToast('「' + name + '」を作成中…');
    Store.createTask({ name: name, date: day, kind: NEW_TASK_KIND, assignee: '自分', projectIds: sel ? [sel] : [] }, function (c) {
      if (!c || !c.id) return;
      if (!DUMMY_TASKS.some(function (x) { return x.id === c.id; })) DUMMY_TASKS.push(c);
      c.order = top;
      var patch = { order: top };
      if (sel) { c.projectIds = [sel]; patch.projectIds = c.projectIds; }
      syncWeekTask(c); Store.updateTask(c.id, patch);
      withTransition(refresh);
      showToast('「' + name + '」を' + mdw(day) + 'に作りました', function () { removeNewTask(c); });
      setTimeout(function () { var k = R.querySelector('.k[data-id="' + c.id + '"]'); if (k) k.scrollIntoView({ block: 'nearest' }); }, 120);
    });
  }
  function board() {
    place();
    renderGtdTab();
    addBox();
  }

  /* 大きい時間割の列と、タスクの側を、それぞれしまう（広い画面だけ。せまい画面は「ボード｜時間」の切り替え） */
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function keep(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) {} }
  var open = { time: ls('dc.oneTime') === '1', task: ls('dc.oneTask') !== '0' };
  if (!open.time && !open.task) open.task = true;
  var fold = el('div', 'one-fold');
  fold.innerHTML = '<button type="button" data-fold="time"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12v10H2zM6.500 3v10" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>時間割</button>' +
    '<button type="button" data-fold="task"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12v10H2zM9.500 3v10" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>タスク</button>';
  cols.parentNode.insertBefore(fold, cols);
  function applyFold() {
    document.body.classList.toggle('one-notime', !open.time);
    document.body.classList.toggle('one-notask', !open.task);
    [].forEach.call(fold.children, function (b) {
      var on = open[b.dataset.fold], nm = b.dataset.fold === 'time' ? '時間割' : 'タスク';
      b.setAttribute('aria-pressed', String(on));
      b.title = nm + (on ? 'をしまう' : 'を開く（週・学校全体はここから）');
      if (b.dataset.fold === 'task') b.title = nm + (on ? 'をしまう' : 'を開く');
    });
  }
  function setFold(k, v) {
    open[k] = v;
    var other = k === 'time' ? 'task' : 'time';
    if (!v && !open[other]) open[other] = true;   /* 両方はしまわない */
    keep('dc.oneTime', open.time); keep('dc.oneTask', open.task);
    applyFold();
  }
  fold.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    setFold(b.dataset.fold, !open[b.dataset.fold]);
    withTransition(refresh);
  });
  applyFold();
  var jump0 = jumpToWeek;
  window.jumpToWeek = function (dd) { setFold('time', true); jump0(dd); };

  /* 時間割の AUTOPILOT の列は、ふだんは出さない（右のボードと二重になるので） */
  document.body.classList.toggle('one-ailane', ls('dc.oneAiLane') === '1');

  /* 時間に置いたタスクも、ボードのカードと同じ見た目（プロジェクトの札まで） */
  function tags() {
    var G = window.GTD;
    [].forEach.call(document.querySelectorAll('#grid .taskcard[data-tid]'), function (c) {
      var t = G.byId(c.dataset.tid), bd = c.querySelector('.bd');
      if (!t || !bd) return;
      c.classList.toggle('is-ai', t.assignee === 'AI');
      var id = G.pid(t), nm = G.pname(id), old = bd.querySelector('.one-tag');
      if (old) old.remove();
      if (nm) { var s = el('span', 'one-tag ' + G.pcolor(id), nm); s.title = nm; bd.appendChild(s); }
    });
  }

  /* 右の「今日のタスク」の代わりにボードを出す */
  window.renderDayTasks = function (pane) { if (pane.id === 'pane-pc' && state.gridMode === 'day') { board(); fit(); } };

  var sync0 = syncGridModeButtons;
  window.syncGridModeButtons = function () {
    sync0();
    document.body.classList.toggle('one-day', state.mode === 'week' && state.gridMode === 'day');
    document.body.classList.toggle('one-main', state.mode === 'week');
  };
  var grid0 = renderGrid;
  window.renderGrid = function () { TL_PX_PER_MIN = state.gridMode === 'day' ? 1.15 : 1.4; grid0(); if (state.gridMode === 'day') { board(); requestAnimationFrame(fit); } tags(); };

  var busy0 = quietBusy;
  window.quietBusy = function () {
    var g = window.GTD.state;
    return busy0() || (state.mode === 'project' && (!!state.projectId || !!document.querySelector('.g-shade, .g-dragging'))) || (state.mode === 'week' && !!(g.cal || g.menu || g.pick || g.req || g.pend));
  };

  document.addEventListener('click', function (e) {
    var b = e.target.closest('#tabs button[data-mode]');
    if (!b) return;
    if (b.dataset.mode === 'week') state.gridMode = 'day';
    if (b.dataset.mode === 'gtd') { e.stopPropagation(); state.mode = 'project'; window.scrollTo(0, 0); withTransition(refresh); }
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.mode === 'week' && state.gridMode !== 'day' && !settingsEl && !pickerEl) document.querySelector('#gridmode-pc [data-gridmode="day"]').click();
  });
  var mode0 = onGridModeClick;
  ['#gridmode-pc', '#gridmode-sp'].forEach(function (s) {
    document.querySelector(s).addEventListener('click', function () { document.body.classList.toggle('one-day', state.gridMode === 'day'); if (state.gridMode === 'day') withTransition(refresh); });
  });
  window.addEventListener('resize', function () { place(); fit(); });

  /* 区分のオンオフは設定の中 */
  var set0 = renderSettings;
  window.renderSettings = function () {
    set0();
    var panel = settingsEl.querySelector('.dc-settings');
    var h = el('h3', 'set-h', '時間割に出す予定'), box = el('div', 'one-kinds');
    [].forEach.call(document.querySelectorAll('#kindfilter-pc input[data-kind]'), function (src) {
      var l = el('label', 'set-tg'), cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = src.checked; cb.dataset.kind = src.dataset.kind;
      cb.addEventListener('change', function () { setKindFilter(cb.dataset.kind, cb.checked); dot(); });
      l.appendChild(cb); l.appendChild(document.createTextNode(src.parentNode.textContent.trim()));
      box.appendChild(l);
    });
    var al = el('label', 'set-tg'), ac = document.createElement('input');
    ac.type = 'checkbox'; ac.checked = document.body.classList.contains('one-ailane'); ac.dataset.ailane = '1';
    ac.addEventListener('change', function () { keep('dc.oneAiLane', ac.checked); document.body.classList.toggle('one-ailane', ac.checked); });
    al.appendChild(ac); al.appendChild(document.createTextNode('AUTOPILOTの列'));
    box.appendChild(al);
    var first = panel.querySelector('.set-h');
    panel.insertBefore(h, first); panel.insertBefore(box, first);
  };
  var DEF = { private: false };
  function dot() {   /* ふだんと違うオンオフにしている間は、設定ボタンに印 */
    var odd = [].some.call(document.querySelectorAll('#kindfilter-pc input[data-kind]'), function (c) { return c.checked !== (DEF[c.dataset.kind] !== false); });
    var b = document.getElementById('settings-btn');
    b.classList.toggle('has-filter', odd);
    b.title = odd ? '設定（時間割の予定を一部かくしています）' : '設定';
  }
  setTimeout(dot, 1000);

  /* ---- 手で並べる・動かす（マウスは札のどこでも、指は左の ⠿ から） ---- */
  var d = null, clicked = false;
  function applyOrder(ids, moved) {
    var T = DUMMY_TASKS, list = ids.map(window.GTD.byId).filter(Boolean);
    if (list.length < 2) return;
    var was = {}; T.forEach(function (t) { was[t.id] = t.order; });
    var i = list.map(function (t) { return t.id; }).indexOf(moved);
    var rest = list.filter(function (t) { return t.id !== moved; });
    var clean = i >= 0 && rest.every(function (t, k) { return t.order != null && (!k || t.order > rest[k - 1].order); });
    if (clean && rest.length) {   /* ほかの並びがそろっていれば、間の数を1枚にだけ付ける */
      var a = i > 0 ? list[i - 1].order : null, b = i < list.length - 1 ? list[i + 1].order : null;
      list[i].order = a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2;
    } else {   /* 番号が無い・同じ番号があるときは、この欄だけ振り直す */
      var have = list.map(function (t) { return t.order; }).filter(function (v) { return v != null; });
      var base = have.length ? Math.min.apply(null, have) : 0;
      list.forEach(function (t, k) { t.order = base + k; });
    }
    var changed = T.filter(function (t) { return t.order !== was[t.id]; }).map(function (t) { return { id: t.id, order: t.order }; });
    for (var j = 0; j < changed.length; j += 40) Store.updateOrders(changed.slice(j, j + 40));
    renderGtdTab();
  }
  function clear() {
    [].forEach.call(document.querySelectorAll('.one-ins'), function (n) { n.remove(); });
    [].forEach.call(document.querySelectorAll('.one-over'), function (n) { n.classList.remove('one-over'); });
    hideTlDrop();
  }
  function hit(x, y) {
    var u = document.elementFromPoint(x, y);
    if (!u) return null;
    var tc = u.closest('#grid .tl-col');
    if (tc && state.gridMode === 'day') return { time: tc, min: snapTaskMin(tlMinAt(tc, y)) };
    var dr = u.closest('#gtd-root [data-drawer][data-col]');
    if (dr) return { drawer: dr };
    var cell = u.closest('#gtd-root .cell, #gtd-root .dbody[data-col]');
    if (cell) {
      var next = [].filter.call(cell.querySelectorAll('.k[data-id]'), function (k) { var r = k.getBoundingClientRect(); return k.dataset.id !== d.id && y < r.top + r.height / 2; })[0];
      return { cell: cell, next: next || null };
    }
    return null;
  }
  function paint() {
    clear();
    d.to = hit(d.x, d.y);
    var to = d.to;
    if (!to) return;
    if (to.time) showTaskDrop(to.time, to.min);
    else if (to.drawer) to.drawer.classList.add('one-over');
    else {
      to.cell.classList.add('one-over');
      var line = el('div', 'one-ins');
      var more = to.cell.querySelector('.morebtn');
      to.cell.insertBefore(line, to.next || more || null);
    }
  }
  function scrollEdge() {   /* 端まで持っていくと、その欄が流れる */
    if (!d || !d.ghost) return;
    var u = document.elementFromPoint(d.x, d.y), box = u && u.closest('#gtd-root .lane.auto .cell');
    if (!box || box.scrollHeight <= box.clientHeight + 2) box = u && u.closest('.week-main, .week-side');
    var r = box && box.scrollHeight > box.clientHeight + 2 ? box.getBoundingClientRect() : null;
    var top = r ? r.top : 0, bot = r ? r.bottom : window.innerHeight, v = 0;
    if (d.y < top + 56) v = -10; else if (d.y > bot - 56) v = 10;
    if (v) { if (r) box.scrollTop += v; else window.scrollBy(0, v); paint(); }
    d.raf = requestAnimationFrame(scrollEdge);
  }
  function start() {
    var r = d.card.getBoundingClientRect();
    d.ghost = d.card.cloneNode(true);
    d.ghost.classList.add('one-ghost', 'dragging');
    d.ghost.style.width = r.width + 'px';
    R.appendChild(d.ghost);
    d.card.classList.add('one-src');
    window.GTD.dragging(d.id);
    window.GTD.tip(null);
    d.raf = requestAnimationFrame(scrollEdge);
  }
  function move(e) {
    if (!d || e.pointerId !== d.pid) return;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.ghost) { if (Math.abs(d.x - d.x0) + Math.abs(d.y - d.y0) < 6) return; start(); }
    e.preventDefault();
    d.ghost.style.left = (d.x - d.dx) + 'px'; d.ghost.style.top = (d.y - d.dy) + 'px';
    paint();
  }
  function end(e) {
    if (!d || e.pointerId !== d.pid) return;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    var x = d; d = null;
    if (!x.ghost) return;
    cancelAnimationFrame(x.raf);
    clear(); x.ghost.remove(); x.card.classList.remove('one-src');
    window.GTD.dragging(null);
    clicked = true; setTimeout(function () { clicked = false; }, 0);
    if (e.type === 'pointercancel' || !x.to) return;
    drop(x.id, x.to);
  }
  function drop(id, to) {
    var G = window.GTD, t = G.byId(id);
    if (!t) return;
    if (to.time) {
      if (t.status === 'Done') { showToast('完了したタスクは、時間に置けません'); return; }
      var lane = to.time.dataset.lane, day = to.time.dataset.day, p = nearestPeriod(to.min);
      if (lane === 'ai' && t.assignee !== 'AI') { G.state.pick = { id: id, slot: { day: day, p: p, min: to.min } }; renderGtdTab(); return; }   /* どのAIかを先に選ぶ */
      assignTaskToSlot(t, day, p, lane === 'ev' ? (t.assignee === 'AI' ? 'ai' : 'me') : lane, to.min);
      return;
    }
    if (to.drawer) { if (G.viewCol(t) !== to.drawer.dataset.col) G.move(id, to.drawer.dataset.col, null); return; }
    var col = to.cell.dataset.col, ln = to.cell.dataset.lane || G.viewLane(t);
    var ids = [].map.call(to.cell.querySelectorAll('.k[data-id]'), function (k) { return k.dataset.id; }).filter(function (i) { return i !== id; });
    var at = to.next ? ids.indexOf(to.next.dataset.id) : ids.length;
    ids.splice(at < 0 ? ids.length : at, 0, id);
    if (col === '*') col = ['TODAY', 'DOING', 'REVIEW'].indexOf(G.viewCol(t)) >= 0 ? G.viewCol(t) : 'TODAY';   /* 3列（2026-12-24）：TODAY と DOING をまとめた列 */
    if (col !== G.viewCol(t) || ln !== G.viewLane(t)) {
      if (G.move(id, col, ln) === 'pick') { G.state.pick.after = function () { applyOrder(ids, id); }; return; }
    }
    applyOrder(ids, id);
  }
  R.addEventListener('pointerdown', function (e) {
    if (e.button || d) return;
    var card = e.target.closest('.k[data-id]');
    if (!card) return;
    var grip = e.target.closest('.grip');
    if (!grip && (e.pointerType !== 'mouse' || e.target.closest('button:not(.nm), input, a, .menu, .opts, .anscf, .reqcf, .kbody'))) return;
    var r = card.getBoundingClientRect();
    d = { id: card.dataset.id, card: card, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, ghost: null, to: null };
    if (grip) e.preventDefault();
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
  R.addEventListener('click', function (e) { if (clicked) { e.stopPropagation(); e.preventDefault(); } }, true);

  /* 同じタスクは、ボードと時間の両方で光らせて結ぶ */
  var lit = [];
  document.addEventListener('mouseover', function (e) {
    var k = e.target.closest('#gtd-root .k[data-id]'), c = e.target.closest('#grid .taskcard[data-tid]');
    lit.forEach(function (n) { n.classList.remove('one-lit'); }); lit = [];
    var id = k ? k.dataset.id : c && c.dataset.tid;
    if (!id || d) return;
    var other = document.querySelector(k ? '#grid .taskcard[data-tid="' + id + '"]' : '#gtd-root .k[data-id="' + id + '"]');
    if (other) { other.classList.add('one-lit'); lit.push(other); }
  });

  /* 授業のふきだし：画面をおおう長い文をやめて、コマの横に小さく出す */
  var pop = null, popOn = null, popBy = '';
  function hidePop() { if (pop) pop.remove(); pop = popOn = null; popBy = ''; }
  /* 左の帯：タスクの札を押すとタスクが開く。コマを押すと（指でも）中身のふきだしが出る（2026-12-24 直し3回目） */
  document.addEventListener('click', function (e) {
    var k = e.target.closest('#side-day .sd-k');
    if (k) {
      hidePop();
      if (k.dataset.more) { var tb = document.querySelector('#tabs [data-mode="today"]'); if (tb) tb.click(); return; }
      if (typeof openTaskEditor === 'function') openTaskEditor(k.dataset.tid);
      return;
    }
    var b = e.target.closest('#side-day .sd-b[data-lid]');
    /* 乗せて出ていたものは、押すと「出したまま」にする。押して出したものをもう一度押すと閉じる */
    if (b) { if (popOn === b && popBy === 'click') hidePop(); else { if (popOn !== b) showPop(b); popBy = 'click'; } }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var b = e.target.closest && e.target.closest('#side-day .sd-b[data-lid]');
    if (b && e.target === b) { e.preventDefault(); b.click(); }
  });
  document.addEventListener('mouseover', function (e) {
    var card = e.target.closest('#grid .lesson[data-lid], #grid-school .lesson[data-lid], #side-day .sd-b[data-lid]');
    if (card === popOn) return;
    if (popOn && popOn.classList.contains('sd-b') && (popBy === 'click' || document.body.classList.contains('touch'))) { if (card && card !== popOn) { hidePop(); showPop(card); } return; }   /* 押して開いたものは、ほかへ移るまで残す */
    hidePop();
    if (!card || d) return;
    showPop(card);
  });
  function showPop(card) {
    hidePop();
    [card].concat([].slice.call(card.querySelectorAll('[title]'))).forEach(function (n) { if (n === card) n.removeAttribute('title'); });
    var side = card.classList.contains('sd-b'), rec = card.rec || null;
    if (!rec) allSchedules().some(function (l) { return (rec = l.filter(function (r) { return r.id === card.dataset.lid; })[0]); });
    if (!rec) return;
    popOn = card;
    pop = el('div', 'one-pop');
    pop.appendChild(el('b', null, rec.name));
    var tm = card.querySelector(side ? '.sd-t' : '.tm');
    var head = [tm ? tm.textContent : '', (rec.place || []).join('・')].filter(Boolean).join('　');
    if (head) pop.appendChild(el('div', 'h', head));
    if (rec.summary) pop.appendChild(el('p', 's', rec.summary));
    if (rec.memo) { pop.appendChild(el('div', 'l', 'メモ')); pop.appendChild(el('p', 'c', rec.memo)); }
    if (rec.feedback) { pop.appendChild(el('div', 'l', '振り返り')); pop.appendChild(el('p', 'c', rec.feedback)); }
    if (!side) pop.appendChild(el('div', 'more', 'コマを押すと全文'));
    document.body.appendChild(pop);
    var r = card.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    var x = r.right + 8 + w <= window.innerWidth ? r.right + 8 : Math.max(8, r.left - w - 8);
    pop.style.left = x + 'px';
    pop.style.top = Math.max(8, Math.min(r.top, window.innerHeight - h - 8)) + 'px';
  }
  document.addEventListener('pointerdown', function (e) { if (!(e.target.closest && e.target.closest('#side-day .sd-b[data-lid]'))) hidePop(); }, true);
  document.addEventListener('scroll', hidePop, true);

  window.ONE = { applyOrder: applyOrder, drop: drop, tags: tags, showBoard: function () { setPane('board'); } };
})();
