/* ==== 空きコマへのタスク割り当て（Phase 2 後半） ====
   入口は2つ: ①空きコマ（.slot / SPの空き校時行）をクリック → ピッカーで選ぶ
             ②グリッド上のタスクカードをドラッグ → 別のコマへ落とす
   書き込みは 実施予定日 = その日 + 標準時刻（PERIOD_START の6値、+09:00 付き）。
   README §6 の通り、標準6値しか書かないので授業側の時刻のブレと衝突しない */

function periodTimeStr(p) {            /* '8:35' → '08:35'（ISO用にゼロ詰め） */
  var a = PERIOD_START[p - 1].split(':');
  return ('0' + a[0]).slice(-2) + ':' + a[1];
}

function assignTaskToSlot(t, day, p, lane, min) {
  t = liveTask(t);
  if (inMidPeriod(t, day) &&
      !confirm('「' + t.name + '」は ' + md(t.date) + '〜' + md(t.dateEnd) + ' の期間タスクです。ここに置くと、長さはそのままで ' + md(day) + ' 始まりにずれます。置きますか？')) {
    rerenderTasks();
    return;
  }
  var snap = taskSnap(t);
  shiftTaskDay(t, day);
  if (min != null) { t.time = minToHm(min); t.period = periodAtMin(min); p = t.period; }   /* 時刻で置く（7:00 など） */
  else { t.period = p; t.time = PERIOD_START[p - 1]; }
  var patch = null;
  if ((lane || pickerLane) === 'ai' && t.assignee !== 'AI') patch = 'AI';
  else if ((lane || pickerLane) === 'me' && t.assignee === 'AI') patch = '自分';
  if (patch) t.assignee = patch;
  syncWeekTask(t);
  Store.updateTask(t.id, patch ? { date: taskDateValue(t), assignee: patch } : { date: taskDateValue(t) },
                   verifyPlacement(t, { date: day, time: t.time }));
  closeTaskPicker();
  withTransition(refresh);
  showToast('「' + t.name + '」を' + mdw(day) + ' ' + taskPlaceLabel(t) + 'に置きました', function () { restoreTask(t, snap); });
}

/* ---- タスクの新規作成（2026-09-15）。名前だけ入れて Enter。種別は ▶次に取るべき行動リスト ----
   空きコマのピッカーからは その日＋その校時、右の「今日のタスク」欄からは その日の日付だけで作る。
   Notion のページ ID が返るまで操作できないよう、楽観更新はせず作成後に差し込む */
var NEW_TASK_KIND = '▶次に取るべき行動リスト';
function quickAddForm(placeholder, onSubmit) {
  var f = el('form', 'quickadd');
  var inp = document.createElement('input');
  inp.type = 'text';
  inp.placeholder = placeholder;
  inp.setAttribute('aria-label', placeholder);
  inp.enterKeyHint = 'done';
  var b = el('button', null, '追加');
  b.type = 'submit';
  f.appendChild(inp);
  f.appendChild(b);
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    inp.value = '';
    onSubmit(name);
  });
  return f;
}
function createNewTask(name, day, p, assignee, min) {
  if (assignee == null && (p || min != null)) assignee = pickerLane === 'ai' ? 'AI' : '自分';   /* AI の列から作ったらAI担当 */
  var tm = min != null ? minToHm(min) : (p ? PERIOD_START[p - 1] : null);
  var where = mdw(day) + (min != null ? ' ' + (periodAtMin(min) ? periodAtMin(min) + '校時' : tm) : (p ? ' ' + p + '校時' : ''));
  var date = taskDateValue({ date: day, time: tm, period: null });
  showToast('「' + name + '」を作成中…');
  Store.createTask({ name: name, date: date, kind: NEW_TASK_KIND, assignee: assignee || '自分' }, function (created) {
    if (!created || !created.id) return;
    if (!DUMMY_TASKS.some(function (x) { return x.id === created.id; })) DUMMY_TASKS.push(created);
    syncWeekTask(created);
    withTransition(refresh);
    showToast('「' + name + '」を' + where + 'に作りました', function () { removeNewTask(created); });
  });
}
function removeNewTask(t) {
  DUMMY_TASKS = DUMMY_TASKS.filter(function (x) { return x.id !== t.id; });
  if (state.week) state.week.tasks = (state.week.tasks || []).filter(function (x) { return x.id !== t.id; });
  Store.deleteTask(t.id);
  withTransition(refresh);
}

/* ---- ピッカー（候補 = 未完了・コマ未割り当てで、その日 / INBOX / 積み残し） ---- */
var pickerEl = null;
function closeTaskPicker() {
  if (!pickerEl) return;
  pickerEl.parentNode.removeChild(pickerEl);
  pickerEl = null;
  document.removeEventListener('pointerdown', pickerOutside, true);
}
function pickerOutside(e) {
  if (e.target && e.target.closest && e.target.closest('.dp-pop, .dp-veil')) return;   /* 日付を選ぶ板の上の押しでは閉じない（2026-12-31） */
  if (pickerEl && !pickerEl.contains(e.target)) closeTaskPicker();
}
var pickerLane = null;   /* Day の「自分／AI」レーンから開いたときの行き先（2026-10-23） */
function openTaskPicker(day, p, x, y, min) {
  closeTaskPicker();
  /* 候補＝その日に実施予定のタスクだけ（本人要望 2026-09-01: INBOX・積み残しは出さない） */
  var cands = DUMMY_TASKS.filter(function (t) {
    return isOpen(t) && (!isPlaced(t) || t.date !== day) && t.kind !== '🗑ゴミ箱' && onTodayList(t, day);
  });
  cands.sort(bySort);

  var pop = el('div', 'taskpicker card');
  pop.setAttribute('role', 'dialog');
  pop.appendChild(el('h3', null, mdw(day) + ' ' + (min != null ? minToHm(min) : p + '校時') + 'に割り当て'));

  /* このコマに置いてあるタスク（複数可）。「外す」で日付は残してコマだけ解除 */
  var placed = DUMMY_TASKS.filter(function (t) { return isOpen(t) && t.date === day && taskMin(t) === (min != null ? min : PERIOD_MIN[p - 1]); });
  if (placed.length) {
    var pl = el('div', 'tp-placed');
    placed.forEach(function (t) {
      var r = el('div', 'tp-placed-row');
      r.appendChild(el('span', 'tn', '☐ ' + t.name));
      var off = el('button', 'act', '外す');
      off.addEventListener('click', function () {
        setTaskDate(t, t.date);                        /* コマだけ外す（日付は維持） */
        openTaskPicker(day, p, x, y, min);             /* 開いたまま更新 */
      });
      r.appendChild(off);
      pl.appendChild(r);
    });
    pop.appendChild(pl);
  }

  var listEl = el('div', 'tp-list');
  if (!cands.length) listEl.appendChild(el('div', 'empty', placed.length ? '他に置けるタスクはありません' : mdw(day) + ' のタスクがありません（Setup のタスク管理で日付を付けると出ます）'));
  cands.forEach(function (t) {
    var b = el('button', 'tp-item');
    b.appendChild(el('span', 'tn', t.name));
    var m = [];
    if (t.mikomi) m.push('~' + fmtMin(t.mikomi));
    if (t.kind === '☎連絡待ち') m.push('連絡待ち');
    if (m.length) b.appendChild(el('span', 'meta', m.join(' ')));
    b.addEventListener('click', function () {
      assignTaskToSlot(t, day, p, null, min);
      /* 1つ置いたら閉じず、続けて置けるように開き直す（候補が尽きたら閉じる） */
      var rest = DUMMY_TASKS.some(function (x) { return isOpen(x) && !isPlaced(x) && x.kind !== '🗑ゴミ箱' && x.date === day; });
      if (rest) openTaskPicker(day, p, x, y, min);
    });
    listEl.appendChild(b);
  });
  pop.appendChild(listEl);

  /* 遠回りしなくて済むよう、INBOX・積み残しは折り畳みで出せる（既定では閉じる） */
  var more = DUMMY_TASKS.filter(function (t) {
    return isOpen(t) && !isPlaced(t) && t.kind !== '🗑ゴミ箱' && !onTodayList(t, day) && (!t.date || lastDayOf(t) < realToday());
  });
  if (more.length) {
    var moreBtn = el('button', 'tp-more', 'INBOX・積み残しから探す ▾（' + more.length + '）');
    moreBtn.addEventListener('click', function () {
      moreBtn.parentNode.removeChild(moreBtn);
      more.sort(bySort);
      more.forEach(function (t) {
        var b = el('button', 'tp-item');
        b.appendChild(el('span', 'tn', t.name));
        b.appendChild(el('span', 'meta', !t.date ? 'INBOX' : '積み残し ' + md(t.date)));
        b.addEventListener('click', function () { assignTaskToSlot(t, day, p, null, min); openTaskPicker(day, p, x, y, min); });
        listEl.appendChild(b);
      });
    });
    pop.appendChild(moreBtn);
  }

  /* タスクを新しく作ってこのコマに置く（2026-09-15） */
  pop.appendChild(quickAddForm('新しいタスクを作ってここに置く', function (name) {
    closeTaskPicker();
    createNewTask(name, day, p, undefined, min);
  }));

  /* 授業・予定の新規作成もここから（Phase 6） */
  var mk = el('button', 'tp-make', '＋ 授業・予定をつくる');
  mk.addEventListener('click', function () { openLessonEditor({ date: day, period: p }, x, y); });
  pop.appendChild(mk);

  document.body.appendChild(pop);

  /* クリック位置の近くに出し、画面からはみ出さないようクランプ */
  var W = pop.offsetWidth, H = pop.offsetHeight;
  var px = Math.min(Math.max(8, x - W / 2), window.innerWidth - W - 8);
  var py = y + 10;
  if (py + H > window.innerHeight - 8) py = Math.max(8, y - H - 10);
  pop.style.left = px + 'px';
  pop.style.top = py + 'px';
  pickerEl = pop;
  /* この起動クリック自身で即閉じないよう、外側クリック監視は次のティックから */
  setTimeout(function () { document.addEventListener('pointerdown', pickerOutside, true); }, 0);
}

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { if (e.isComposing || e.keyCode === 229) return; if (pickerEl && pickerEl.teGuard && pickerEl.teGuard()) return; closeTaskPicker(); hideToast(); return; }
  /* role=button を付けた div（空きコマ・授業カード・月セル・空き校時行）は Enter/Space で押せる */
  if ((e.key === 'Enter' || e.key === ' ') && document.activeElement &&
      document.activeElement.getAttribute('role') === 'button' && document.activeElement.tagName !== 'BUTTON') {
    e.preventDefault();
    document.activeElement.click();
  }
});
/* タブは ←→ で移動できる */
$('#tabs').addEventListener('keydown', function (e) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  var tabs = $all('#tabs button');
  var i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  var n = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[n].focus();
  tabs[n].click();
  e.preventDefault();
});

/* ---- グリッドの空きスロットをクリック → ピッカー ---- */
var suppressSlotClick = false;         /* ドラッグ直後の click を1回だけ無視する */
/* 時間帯の表でドラッグ中に「この校時に入る」を見せる影（1つを使い回す） */
var tlDropEl = null;
function showTlDrop(col, p) { showTlDropAt(col, PERIOD_MIN[p - 1], PERIOD_LEN, p + '校時'); }
function showTlDropAt(col, startMin, lenMin, label) {
  if (!tlDropEl) tlDropEl = el('div', 'tl-drop');
  if (tlMapCur && tlMapCur.lo === +col.dataset.lo) {
    tlDropEl.style.top = tlMapY(tlMapCur, startMin) + 'px';
    tlDropEl.style.height = Math.max(tlMapY(tlMapCur, startMin + lenMin) - tlMapY(tlMapCur, startMin), 18) + 'px';
  } else {
    tlDropEl.style.top = ((startMin - col.dataset.lo) * TL_PX_PER_MIN) + 'px';
    tlDropEl.style.height = (lenMin * TL_PX_PER_MIN) + 'px';
  }
  tlDropEl.textContent = label;
  if (tlDropEl.parentNode !== col) col.appendChild(tlDropEl);
}
function showTaskDrop(col, m) {          /* タスクを置く時刻の影。時刻だけ出す（2026-11-26） */
  showTlDropAt(col, m, 15, minToHm(m));
}
function hideTlDrop() { if (tlDropEl && tlDropEl.parentNode) tlDropEl.parentNode.removeChild(tlDropEl); }
$('#grid').addEventListener('click', function (e) {
  if (suppressSlotClick) return;
  if (e.target.closest('.lesson, .taskcard')) return;      /* カード自体のクリックは編集/ドラッグ側 */
  if (e.target.closest('.tl-admore')) {                  /* 終日帯の「＋N件」／「たたむ」 */
    tlAllDayOpen = !tlAllDayOpen;
    renderGrid();
    return;
  }
  var adc = e.target.closest('.tl-adc');                  /* 終日帯のチップ → 編集 */
  if (adc) {
    var arec = findLesson(adc.dataset.lid);
    if (arec) openLessonEditor({ rec: arec }, e.clientX, e.clientY);
    return;
  }
  /* 時間帯の表: 空いているところ → その時刻に近い校時のピッカー（2026-09-18） */
  var col = e.target.closest('.tl-col');
  if (col) {
    if (e.target.closest('.tl-ev')) return;
    pickerLane = col.dataset.lane || null;
    var cm = snapTaskMin(tlMinAt(col, e.clientY));
    openTaskPicker(col.dataset.day, nearestPeriod(cm), e.clientX, e.clientY, cm);
    return;
  }
  pickerLane = null;
  var s = e.target.closest('.slot, .cellbox');            /* 中身のあるコマにも複数置けるように */
  if (!s || !state.week || s.dataset.di == null) return;
  openTaskPicker(state.week.days[+s.dataset.di], +s.dataset.p, e.clientX, e.clientY);
});

/* ---- グリッド上のカード（タスク・授業）をドラッグして別のコマへ ---- */
$('#grid').addEventListener('pointerdown', function (e) {
  if (e.target.closest('.ck, .unplace, .go, .sci-link, .rel-link')) return;     /* ☐（完了ボタン）・「単元計画 ↗」はドラッグ開始にしない */
  var card = e.target.closest('.taskcard, .lesson');
  if (!card || !state.week) return;
  var isTask = card.classList.contains('taskcard');
  var t = isTask ? DUMMY_TASKS.find(function (x) { return x.id === card.dataset.tid; }) : null;
  var rec = isTask ? null : findLesson(card.dataset.lid);
  if (isTask ? !t : !rec) return;
  var isTouch = e.pointerType === 'touch';
  if (!isTouch) e.preventDefault();

  var sx = e.clientX, sy = e.clientY, moved = false, target = null;
  var r0 = card.getBoundingClientRect(), grabOffX = e.clientX - r0.left, grabOffY = e.clientY - r0.top, lastTx = 0, lastTy = 0;
  var lastEv = { clientX: e.clientX, clientY: e.clientY };
  var auto = dragAutoScroll(function () { onMove(lastEv); });
  /* タッチ（iPad 等）は 350ms 長押しでドラッグ開始。それまでに動いたら通常のスクロールに譲る */
  var armed = !isTouch, holdTimer = null;
  if (isTouch) holdTimer = setTimeout(function () { armed = true; try { card.setPointerCapture(e.pointerId); } catch (err) {} }, 350);

  function onMove(ev) {
    var dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!armed) {
      if (Math.hypot(dx, dy) > 8) { clearTimeout(holdTimer); cleanup(); }   /* スクロール中 */
      return;
    }
    if (!moved && Math.hypot(dx, dy) < 5) return;   /* 5px までは誤ドラッグ扱い */
    if (!moved) { moved = true; card.classList.add('drag-card'); }
    lastEv = { clientX: ev.clientX, clientY: ev.clientY };
    auto.move(ev.clientY);
    var rc0 = card.getBoundingClientRect();         /* スクロールで元の位置がずれても指に付いてくるよう実測で合わせる */
    lastTx = ev.clientX - grabOffX - (rc0.left - lastTx);
    lastTy = ev.clientY - grabOffY - (rc0.top - lastTy);
    card.style.transform = 'translate(' + lastTx + 'px,' + lastTy + 'px)';
    var below = document.elementFromPoint(ev.clientX, ev.clientY);
    var cell = below && below.closest ? below.closest('.slot, .cellbox, .tl-col') : null;
    if (target && target !== cell) target.classList.remove('drop-hint');
    target = (cell && (cell.dataset.di != null || cell.dataset.day)) ? cell : null;
    if (target && target.classList.contains('tl-col')) {
      /* 時間帯の表: 指の位置に近い校時を行き先にして、その枠を影で見せる */
      if (isTask) {
        target.dataset.m = snapTaskMin(tlMinAt(target, ev.clientY));
        target.dataset.p = nearestPeriod(+target.dataset.m);
        showTaskDrop(target, +target.dataset.m);
      } else {
        target.dataset.p = nearestPeriod(tlMinAt(target, ev.clientY));
        showTlDrop(target, +target.dataset.p);
      }
    } else hideTlDrop();
    if (target) target.classList.add('drop-hint');
  }
  function cleanup() {
    auto.stop();
    clearTimeout(holdTimer);
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  }
  function onUp() {
    cleanup();
    hideTlDrop();
    if (target) target.classList.remove('drop-hint');
    card.classList.remove('drag-card');
    card.style.transform = '';
    if (moved) {                        /* 直後の click（ピッカー・編集）を1回だけ抑止 */
      suppressSlotClick = true;
      suppressLessonClick = true;
      setTimeout(function () { suppressSlotClick = false; suppressLessonClick = false; }, 300);
    }
    if (moved && target) {
      var day = target.dataset.day || state.week.days[+target.dataset.di], p = +target.dataset.p;
      if (isTask) {
        var dl = target.dataset.lane;
        var laneChange = (dl === 'ai' && t.assignee !== 'AI') || (dl === 'me' && t.assignee === 'AI');
        var dm = target.dataset.m != null && target.classList.contains('tl-col') ? +target.dataset.m : null;
        var same = t.date === day && (dm != null ? taskMin(t) === dm : t.period === p);
        if (!same || laneChange) { assignTaskToSlot(t, day, p, dl, dm); return; }
      } else {
        var from = +card.dataset.runFrom, to = +card.dataset.runTo;
        if (!(rec.date === day && from === p)) {
          /* 複数校時はスパンの長さを保って移動（6校時で頭打ち）。
             行事・部活など非時限ラベルは保持する */
          var periods = [];
          for (var i = 0; i < (to - from + 1) && p + i <= 6; i++) periods.push(PERIOD_ONLY[p + i - 1]);
          var keep = (rec.periodLabels || []).filter(function (l) { return PERIOD_ONLY.indexOf(l) < 0; });
          var prev = { date: rec.date, periods: (rec.periodLabels || []).slice(),
                       time: rec.time || null, endTime: rec.endTime || null };
          Store.updateLesson(rec.id, { date: day, periods: periods.concat(keep) }, reloadWeek);
          rec.date = day;               /* 楽観更新（reload で確定） */
          rec.periodLabels = periods.concat(keep);
          /* 時間帯の表は時刻で置くので、サーバー（lessonProps_）と同じく標準時程の開始へ。
             同日の範囲は長さを保って一緒に動かす */
          var ns = PERIOD_MIN[p - 1];
          rec.endTime = (prev.time && prev.endTime) ? minToHm(ns + hmToMin(prev.endTime) - hmToMin(prev.time)) : null;
          rec.time = PERIOD_START[p - 1];
          withTransition(refresh);
          showToast('「' + rec.name + '」を' + mdw(day) + ' ' + p + '校時へ移動しました', function () {
            rec.date = prev.date; rec.periodLabels = prev.periods;
            rec.time = prev.time; rec.endTime = prev.endTime;
            /* 元に戻すは時刻も明示して送る（送らないと標準時程に置かれ、短縮日課の時刻が消える） */
            Store.updateLesson(rec.id, { date: prev.date, periods: prev.periods,
                                         time: prev.time, endTime: prev.endTime }, reloadWeek);
            withTransition(refresh);
          });
          return;
        }
      }
    }
    if (moved) withTransition(refresh);               /* 無効ドロップは元の位置へ */
  }
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
});

