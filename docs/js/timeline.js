/* ==========================================================================
   6-b. 週と日付の独立（2026-09-18）
   --------------------------------------------------------------------------
   週グリッドは state.weekStart、日ペイン（帯・日直等・その日のタスク・その日の情報）は
   state.selectedDate を見る。選択日が表示週の中なら週 payload から切り出すだけ（往復ゼロ）、
   外に出たときだけ getDay で単日を取りに行き state.days にキャッシュする。
   タスクは週に依存しない（DUMMY_TASKS ＝ 未完了全部）ので、ここでは持たない。
   ========================================================================== */
function dayInWeek(date) {
  return !!(date && state.week && state.week.days.indexOf(date) >= 0);
}
function dayData(date) {
  if (!date) return { schedule: [], journal: null, loading: false, error: '' };
  if (dayInWeek(date)) {
    var wk = state.week;
    return {
      schedule: wk.schedule.filter(function (r) { return r.date === date; }),
      journal: (wk.journal && wk.journal[date]) || null,
      loading: state.loading,
      error: ''
    };
  }
  var d = state.days[date];
  if (!d) return { schedule: [], journal: null, loading: true, error: '' };   /* ensureDay 待ち */
  return { schedule: d.schedule || [], journal: d.journal || null,
           loading: !!d.loading, error: d.error || '' };
}
/* 週外の日を1日ぶんだけ取りに行く。取得済み・取得中・失敗済みは触らない
   （失敗の再試行は週の取り直し＝reloadWeek でキャッシュごと捨ててから） */
function ensureDay(date, quiet) {
  if (!date || dayInWeek(date)) return;
  var prev = state.days[date];
  if (prev && !(quiet && !prev.loading)) return;
  /* quiet（2026-12-08）: 取得済みの中身を出したまま取り直す。失敗しても前の中身を残す */
  if (!prev) state.days[date] = { schedule: [], journal: null, loading: true, error: '' };
  Store.getDay(date, function (payload) {
    if (quiet && state.days[date] !== prev) return;   /* その間に捨てられた・取り直された */
    state.days[date] = { schedule: payload.schedule || [], journal: payload.journal || null, tasks: payload.tasks || [],
                         loading: false, error: '' };
    var rt = payload.relationTitles;
    if (rt) Object.keys(rt).forEach(function (k) { state.relationTitles[k] = rt[k]; });
    if (quiet && (quietBusy() || JSON.stringify([prev.schedule, prev.journal, prev.tasks]) ===
                  JSON.stringify([state.days[date].schedule, state.days[date].journal, state.days[date].tasks]))) return;   /* 変わらない・入力中なら描かない */
    if (state.mode === 'today' && (state.todayView === 'list' ? state.tlOpen : state.selectedDate) === date) { withTransition(renderTodayTab); return; }
    if (state.selectedDate === date && state.mode === 'week') withTransition(function () {
      renderDayPane();
      if (state.gridMode === 'day') renderGrid();
    });
  }, function (err) {
    if (quiet) return;
    state.days[date] = { schedule: [], journal: null, loading: false,
                         error: (err && err.message) ? String(err.message) : '取得に失敗しました' };
    if (state.mode === 'today' && (state.todayView === 'list' ? state.tlOpen : state.selectedDate) === date) { renderTodayTab(); return; }
    if (state.selectedDate === date && state.mode === 'week') renderDayPane();
  });
}
/* 起動時の表示日。平日ならその日、土日なら表示週の月曜（週グリッドは月〜金なので、
   土日に開いたときに空の土曜を見せない＝2026-09-18 以前のフォールバックの挙動を残す）。
   起動後は「今日」ボタンやカレンダーで土日も見られる */
function initialViewDate() {
  var t = resolveToday().date;
  var dw = dowOf(t);
  return (dw >= 1 && dw <= 5) ? t : mondayOf(t);
}

/* 表示日を変える唯一の入口。週グリッドには触らない（＝週は動かない） */
function setViewDate(d) {
  if (!d || state.selectedDate === d) return;
  state.selectedDate = d;
  ensureDay(d);
  withTransition(function () {
    renderDayPane();
    if (state.gridMode === 'day') renderGrid();   /* Day の表は表示日について動く */
    else renderWeekNote();      /* 「表の週の外の日を見ています」の出し分け */
  });
}
/* 週グリッドとの関係を1行で言う。嘘をつかず、1タップで揃えられるようにする */
function renderWeekNote() {
  var n = $('#weeknote');
  if (!n) return;
  n.textContent = '';
  var d = state.selectedDate;
  if (state.gridMode === 'day') return;    /* Day は表示日そのものを出しているので、ずれようがない */
  if (!d || !state.week || dayInWeek(d)) return;
  var ws = mondayOf(d);
  if (ws === state.weekStart) {            /* 表示週に付いている土日（グリッドは月〜金なので外） */
    n.textContent = '表示中の日（' + mdw(d) + '）は土日なので、表（月〜金）には出ません';
    return;
  }
  n.appendChild(document.createTextNode('表示中の日（' + mdw(d) + '）は、この表の週の外です'));
  var b = el('button', null, 'この日の週へ');
  b.type = 'button';
  b.addEventListener('click', function () { loadWeek(ws); });
  n.appendChild(b);
}

/* 開いている全ての日のコマ配列（週＋週外キャッシュ）。コマの検索・編集反映に使う */
function allSchedules() {
  var out = [];
  if (state.week && state.week.schedule) out.push(state.week.schedule);
  Object.keys(state.days).forEach(function (k) {
    if (state.days[k] && state.days[k].schedule) out.push(state.days[k].schedule);
  });
  return out;
}

/* ==========================================================================
   6-c. 時間帯軸（2026-09-18 大改修。README §12「次の大改修の予告」「時間帯軸」）
   --------------------------------------------------------------------------
   表の縦を「校時」から「時刻」に変えた（Googleカレンダー型）。時刻の正は
   ナギレンダーの `日付` の時刻そのもの（日課パターン方式は不採用）。
   ・開始: rec.time。無ければ 時限 から標準時程で仮置きし、推定（点線＋「時刻未登録」）にする
   ・終了: rec.endTime（`日付` の範囲の終わり）。無ければ時限から計算する
   ・時刻のない行事・出張・休み → 上の終日帯
   ・タスクは 標準時程の位置（DB_TASK の書き込み仕様は変えない）。空白のクリック・ドロップは近い校時へ
   ・表示は Day（表示日の1列）と Week（表示週の月〜金）。学校全体は校時グリッドのまま
   ========================================================================== */
var MAIN_AXIS = 'time';            /* 'time' | 'period'。'period' にすると Week が旧・校時マトリクスに戻る（Day は常に時間帯） */
var TL_FLOOR = [8 * 60, 17 * 60];  /* 自動伸縮の下限。予定の薄い週でも 8:00〜17:00 は必ず見せる */
var TL_PX_PER_MIN = 1.4;           /* 50分の授業 ≒ 70px。時刻＋名前2行が入る高さ */
var TL_MIN_H = 22;                 /* 短い予定でも名前1行は読める高さ(px) */
var TL_SHORT_MIN = 30;             /* これより短い箱は名前1行だけ */
var TL_COMPACT_MIN = 60;           /* Week でこれ以下の箱は概要を出さない（途中で切れた行を見せない） */
var PERIOD_GAP = 10;               /* 標準時程の校時間の休み（分）。短縮日課の終了の計算に使う */
var EVENT_DEFAULT_LEN = 50;        /* 終了時刻のない行事の仮の長さ（分） */
/* Day で「長い予定」とみなす長さ（分）と、それを寄せる左の帯の幅（%）。
   職場体験（1〜6校時）が列いっぱいに広がると、横にタスクを置く場所が見えない（2026-09-18 本人指摘） */
var TL_LONG_MIN = 120;
var TL_LONG_ZONE = 35;
var TL_ALLDAY_MAX = 2;             /* Week の終日帯に1日で見せる件数。超えた分は「＋N件」 */
var tlAllDayOpen = false;          /* 「＋N件」を押して全件開いているか（週をまたいで保つ） */

function hmToMin(hm) { var a = String(hm).split(':'); return (+a[0]) * 60 + (+a[1]); }
function minToHm(m) { m = Math.round(m); return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }

/* 時刻（分）→ いちばん近い校時（1〜6）。空白クリック・ドロップの行き先に使う */
function nearestPeriod(m) {
  var best = 1, bestD = Infinity;
  PERIOD_MIN.forEach(function (s, i) {
    var d = m < s ? s - m : (m < s + PERIOD_LEN ? 0 : m - (s + PERIOD_LEN));
    if (d < bestD) { bestD = d; best = i + 1; }
  });
  return best;
}

/* コマ1件 → タイムラインに置く箱の配列（連続区間ごと）。純関数。
   Notion の `日付` は時刻を1つしか持てないので、非連続校時（4,6校時など）の2つ目以降は
   標準時程に置く（1つ目が標準時程と違う時刻＝短縮日課なら推定扱い） */
function lessonSpans(rec, c) {
  var t0 = rec.time ? hmToMin(rec.time) : null;
  var firstStd = c.runs.length ? PERIOD_MIN[c.runs[0].from - 1] : null;
  return c.runs.map(function (run, i) {
    var stdS = PERIOD_MIN[run.from - 1], stdE = PERIOD_MIN[run.to - 1] + PERIOD_LEN;
    if (i > 0 || t0 == null) {
      return { run: run, start: stdS, end: stdE, est: t0 == null || t0 !== firstStd };
    }
    var n = run.to - run.from + 1, e;
    if (rec.endTime && c.runs.length === 1) e = hmToMin(rec.endTime);   /* 範囲で登録された変則日 */
    else if (t0 === stdS) e = stdE;                                       /* 標準時程（昼休みもそのまま） */
    else e = t0 + n * PERIOD_LEN + (n - 1) * PERIOD_GAP;                  /* 短縮日課など: 長さから計算 */
    if (!(e > t0)) e = t0 + n * PERIOD_LEN;                               /* 範囲が逆転している入力ミス */
    return { run: run, start: t0, end: e, est: false };
  });
}

/* 日の配列＋コマ＋タスク → 日ごとの箱の配列 ＋ 終日帯。Day（1日）も Week（5日）もこれ1つ */
function timelineItems(days, schedule, tasks) {
  var perDay = days.map(function () { return []; });
  var allDay = days.map(function () { return []; });
  schedule.forEach(function (rec) {
    if (rec.excluded) return;                     /* 関係なし＝出さない（2026-09-09） */
    var di = days.indexOf(rec.date);
    if (di < 0) return;
    var c = classify(rec);
    if (c.hidden) return;
    if (c.runs.length) {                          /* 校時を持つもの（職場体験のような 行事＋1〜6校時 もここ） */
      lessonSpans(rec, c).forEach(function (sp) {
        perDay[di].push({ kind: 'lesson', rec: rec, run: sp.run, start: sp.start, end: sp.end, est: sp.est });
      });
      return;
    }
    var color = colorFor(rec, c);
    if (!color) return;
    if (!rec.time) { allDay[di].push({ rec: rec, color: color }); return; }
    var s = hmToMin(rec.time);
    var e = rec.endTime ? hmToMin(rec.endTime) : null;
    perDay[di].push({ kind: 'lesson', rec: rec, run: null, color: color, start: s,
                      end: (e > s) ? e : s + EVENT_DEFAULT_LEN, noEnd: !(e > s) });
  });
  (tasks || []).forEach(function (task) {
    var di = days.indexOf(task.date);
    if (di < 0 || !isPlaced(task)) return;
    if (task.status === 'Done') return;           /* 完了したら時間割からは消す（2026-09-15） */
    var s = taskMin(task);
    perDay[di].push({ kind: 'task', task: task, start: s, end: s + PERIOD_LEN });
  });
  perDay.forEach(packColumns);
  return { perDay: perDay, allDay: allDay };
}

/* 重なりの並べ方（Googleカレンダーと同じ考え方。2026-09-18 に作り直し）。
   ・開始が TL_CASCADE_MIN 分以内の重なり（同じ校時の授業とタスク等）→ 横に並べる（列に割る）
   ・それより後から始まる重なり → 横に割らず、右へ字下げして上に重ねる（it.level）
   ★以前は重なりを全部横に割っていたので、職場体験（8:35〜15:20）が終わり際の 15:00 の会議と
     重なっただけで一日中半分の幅になり、14:30 の授業と 15:00 の会議も細い2列に割れて読めなかった
     （2026-09-18 本人指摘「週の予定で見にくい部分がある」）
   結果は it.x / it.w（0〜1。列の中の左端と幅）、it.cols（横に並んだ数）、it.level（重ねた段） */
var TL_CASCADE_MIN = 30;
var TL_INDENT = 0.22;      /* 1段重ねるごとの字下げ（列幅に対する割合） */
function packColumns(items) {
  var minLen = TL_MIN_H / TL_PX_PER_MIN;
  items.forEach(function (it) { it.visEnd = Math.max(it.end, it.start + minLen); });
  items.sort(function (a, b) {
    return a.start - b.start || (b.end - b.start) - (a.end - a.start) ||
           (a.kind === b.kind ? 0 : a.kind === 'lesson' ? -1 : 1);   /* 同じ時刻なら授業を左、タスクを右 */
  });
  function overlaps(a, b) { return a.start < b.visEnd && b.start < a.visEnd; }
  /* 1) 横に並べる組: 重なっていて、開始の差が TL_CASCADE_MIN 未満のもの同士 */
  var groups = [];
  items.forEach(function (it) {
    var g = groups.find(function (g) {
      return g.items.some(function (o) { return it.start - o.start < TL_CASCADE_MIN && overlaps(it, o); });
    });
    if (g) g.items.push(it); else groups.push({ start: it.start, items: [it] });
  });
  groups.forEach(function (g, gi) {
    g.end = Math.max.apply(null, g.items.map(function (it) { return it.visEnd; }));
    /* 2) 段: 先に始まっていて時間の重なる組より1段上（最大3段） */
    g.level = 0;
    groups.slice(0, gi).forEach(function (h) {
      if (h.start < g.end && g.start < h.end) g.level = Math.max(g.level, h.level + 1);
    });
    g.level = Math.min(g.level, 3);
    /* 3) 組の中で列に割る。右の列が空いている時間なら広げる（span） */
    var colEnds = [];
    g.items.forEach(function (it) {
      var col = colEnds.findIndex(function (e) { return e <= it.start; });
      if (col < 0) { col = colEnds.length; colEnds.push(it.visEnd); } else colEnds[col] = it.visEnd;
      it.col = col;
    });
    var n = colEnds.length, left = g.level * TL_INDENT, avail = 1 - left;
    g.items.forEach(function (it) {
      var span = 1;
      for (var c = it.col + 1; c < n; c++) {
        if (g.items.some(function (o) { return o.col === c && overlaps(o, it); })) break;
        span++;
      }
      it.cols = n;
      it.level = g.level;
      it.x = left + avail * it.col / n;
      it.w = avail * span / n;
    });
  });
}

/* Day 用の並べ直し。長い予定（TL_LONG_MIN 以上）は左の帯（TL_LONG_ZONE%）に寄せ、
   それと時間が重なる予定・タスクは右の残りに並べる。長い予定と重ならないものは全幅のまま。
   結果は it.zoneL / it.zoneW（%）に入れ、timelineBox がその中で col/cols/span を割る */
function layoutDayZones(items) {
  var longs = items.filter(function (it) { return it.kind === 'lesson' && it.end - it.start >= TL_LONG_MIN; });
  if (!longs.length) return;
  var others = items.filter(function (it) { return longs.indexOf(it) < 0; });
  packColumns(longs);
  packColumns(others);
  longs.forEach(function (it) { it.zoneL = 0; it.zoneW = TL_LONG_ZONE; });
  others.forEach(function (it) {
    var under = longs.some(function (l) { return l.start < it.visEnd && it.start < l.visEnd; });
    it.zoneL = under ? TL_LONG_ZONE : 0;
    it.zoneW = under ? 100 - TL_LONG_ZONE : 100;
  });
}

/* 表示レンジ（分）。中身の最早〜最遅を正時に丸め、下限 8:00〜17:00 は必ず含める */
function timelineRange(perDay) {
  var lo = TL_FLOOR[0], hi = TL_FLOOR[1];
  perDay.forEach(function (items) {
    items.forEach(function (it) { lo = Math.min(lo, it.start); hi = Math.max(hi, it.end); });
  });
  return [Math.floor(lo / 60) * 60, Math.ceil(hi / 60) * 60];
}

/* 箱1つ（授業・行事・タスク）。カードは校時グリッドと同じ lessonCard / taskCard を使うので、
   クリック編集・☐完了・ドラッグはそのまま効く */
function timelineBox(it, lo) {
  var box = el('div', 'tl-ev');
  var len = it.end - it.start;
  box.dataset.s = it.start; box.dataset.e = it.end;      /* 可変スケール（reflowDayLanes）が位置を取り直すときの元の時刻 */
  box.style.top = ((it.start - lo) * TL_PX_PER_MIN) + 'px';
  box.style.height = Math.max(len * TL_PX_PER_MIN, TL_MIN_H) + 'px';
  var zl = it.zoneL || 0, zw = it.zoneW || 100;      /* Day の左右の帯（layoutDayZones）。Week は全幅 */
  box.style.left = (zl + zw * it.x) + '%';
  box.style.width = (zw * it.w) + '%';
  if (it.level) { box.classList.add('is-nested'); box.style.zIndex = String(1 + it.level); }
  if (len < TL_SHORT_MIN) box.classList.add('is-short');
  if (len <= TL_COMPACT_MIN) box.classList.add('is-compact');
  var card;
  if (it.kind === 'task' && it.flow) {   /* Day のタスクレーン: 高さは中身まかせ。位置は reflowTaskLanes が決める */
    box.classList.add('tl-flow');
    box.style.height = '';
    card = taskCard(it.task, { timer: true });
    var run = spentOf(it.task);                   /* 実績があれば、置いた時刻から実績の長さだけ帯を引く（reflowDayLanes が描く） */
    if (run > 0) box.dataset.run = run;
    var fbd = card.querySelector('.bd');
    if (fbd) fbd.insertBefore(el('div', 'tm', minToHm(it.start) + (run > 0 ? '〜' + minToHm(it.start + run) + '（' + fmtMin(run) + '）' : '')), fbd.firstChild);
    box.appendChild(card);
    return box;
  }
  if (it.kind === 'taskgroup') {       /* 同じ校時に重なったタスクは横に割らず、枠の中で縦に積む（2026-10-23） */
    box.classList.add('tl-group');
    box.style.setProperty('--h', box.style.height);
    it.tasks.forEach(function (t) { box.appendChild(taskCard(t)); });
    if (it.tasks.length > 1) {
      var gn = el('span', 'grp-n', String(it.tasks.length));
      box.appendChild(gn);
    }
    return box;
  } else if (it.kind === 'task') {
    card = taskCard(it.task);
  } else {
    card = lessonCard(it.rec, it.run || { from: 0, to: 0 });
    if (it.color) card.dataset.color = it.color;
    if (it.est) box.classList.add('is-est');
    /* 時刻は名前の上に1行で（タスクは校時に置くだけで時刻を持たないので出さない） */
    var tm = el('div', 'tm', minToHm(it.start) + (it.noEnd ? '〜' : '〜' + minToHm(it.end)));
    if (it.est) tm.appendChild(el('span', 'est', '時刻未登録'));
    card.insertBefore(tm, card.firstChild);
    card.title = minToHm(it.start) + (it.noEnd ? '〜（終了未登録）' : '〜' + minToHm(it.end)) +
                 (it.est ? '（時刻未登録・標準時程で仮置き）' : '') + '\n' + card.title;
  }
  box.appendChild(card);
  return box;
}

/* --- タイムライン本体（PC）。Day は表示日の1列、Week は表示週の月〜金 --- */
function renderTimeline(view) {
  tlMapCur = null;
  var g = $('#grid');
  g.textContent = '';
  g.className = 'grid tl tl-' + view;
  var wk = state.week;
  var today = resolveToday();
  var days, schedule;
  if (view === 'day') {
    days = [state.selectedDate];
    schedule = dayData(state.selectedDate).schedule;
  } else {
    days = wk ? wk.days : [0, 1, 2, 3, 4].map(function (i) { return addDays(state.weekStart || mondayOf(realToday()), i); });
    schedule = wk ? wk.schedule : [];
  }
  schedule = visibleSchedule(schedule);   /* 区分フィルタ（2026-09-18）。以降のこの関数の中は全部これを見る */
  var isTodayCol = function (day) { return day === today.date && (view === 'day' || today.inWeek); };
  /* タスクは全件（週外の日も出せるように）。GAS では allTasks、モックでは DUMMY_TASKS */
  var data = timelineItems(days, schedule, DUMMY_TASKS);
  if (view === 'day') data.perDay.forEach(layoutDayZones);
  var range = timelineRange(data.perDay);
  var lo = range[0], H = (range[1] - range[0]) * TL_PX_PER_MIN;
  /* Day: 予定／Focus／Autopilot の3レーンに分ける。タスクのレーンは時刻の位置を基準に、重なったら下へずらして
     1件ずつ全部見せる（縦に長くなってよい。2026-11-05）。高さは描いたあとに実測して詰め直す（下の reflowTaskLanes） */
  var dayLanes = null;
  if (view === 'day') {
    var all0 = data.perDay[0];
    dayLanes = [
      all0.filter(function (it) { return it.kind !== 'task'; }),
      all0.filter(function (it) { return it.kind === 'task' && it.task.assignee !== 'AI'; }),
      all0.filter(function (it) { return it.kind === 'task' && it.task.assignee === 'AI'; })
    ];
    [1, 2].forEach(function (li) {
      dayLanes[li].sort(function (a, b) { return (a.start - b.start) || bySort(a.task, b.task); });
    });
  }
  var hasAllDay = data.allDay.some(function (a) { return a.length; });
  g.classList.toggle('no-allday', !hasAllDay);
  var bodyRow = hasAllDay ? '3' : '2';
  g.style.setProperty('--hour', (60 * TL_PX_PER_MIN) + 'px');

  /* 1行目: 日付ヘッダ（帯ドット付き） */
  g.appendChild(el('div', 'ph'));
  days.forEach(function (day, d) {
    var h = el('div', 'gh');
    h.style.gridColumn = String(d + 2);
    h.style.gridRow = '1';
    if (view === 'day') {
      h.appendChild(el('span', null, mdw(day)));
      if (day === today.date) h.appendChild(el('span', 'd', '今日'));
    } else {
      h.appendChild(el('span', null, DAY_LABELS[d]));
      h.appendChild(el('span', 'd', md(day)));
    }
    var kinds = [];
    schedule.forEach(function (rec) {
      if (rec.date !== day) return;
      var c = classify(rec);
      if (c.hidden) return;
      colorKeysFor(rec, c).forEach(function (k) { if (kinds.indexOf(k) < 0) kinds.push(k); });
    });
    if (kinds.length) {
      var dots = el('span', 'dots');
      kinds.forEach(function (k) { var i = el('i'); i.dataset.color = k; dots.appendChild(i); });
      h.appendChild(dots);
    }
    if (isTodayCol(day)) h.classList.add('is-today');
    g.appendChild(h);
  });
  /* Day は「予定｜自分のタスク｜AIのタスク」の3レーン（2026-10-23）。日付ヘッダーは予定レーンの上、残り2つは見出し */
  if (view === 'day') {
    [['Focus', 3], ['Autopilot', 4]].forEach(function (L) {
      var lh = el('div', 'gh lane-h' + (L[1] === 4 ? ' ai' : ''));
      lh.style.gridColumn = String(L[1]); lh.style.gridRow = '1';
      lh.appendChild(el('span', null, L[0]));
      g.appendChild(lh);
    });
  }

  /* 2行目: 終日帯（時刻のない行事・出張・休み・放課後）。行の見出しが「終日」なので、チップには時刻欄を出さない */
  if (hasAllDay) {
    var adh = el('div', 'tl-adh', '終日');
    adh.style.gridColumn = '1'; adh.style.gridRow = '2';
    g.appendChild(adh);
    data.allDay.forEach(function (list, d) {
      var cell = el('div', 'tl-ad');
      cell.style.gridColumn = view === 'day' ? '2 / 5' : String(d + 2); cell.style.gridRow = '2';
      if (isTodayCol(days[d])) cell.classList.add('is-today');
      var cap = (view === 'day' || tlAllDayOpen) ? list.length : TL_ALLDAY_MAX;
      if (list.length === cap + 1) cap++;          /* 「＋1件」のボタンで1行使うなら、そのまま出したほうが早い */
      list.slice(0, cap).forEach(function (x) {
        var ch = el('button', 'tl-adc');
        ch.type = 'button';
        ch.dataset.color = x.color;
        ch.dataset.lid = x.rec.id;                  /* クリックで編集フォーム（下の委任ハンドラ） */
        ch.textContent = x.rec.name;
        ch.title = x.rec.name + '（クリックで編集）';
        cell.appendChild(ch);
      });
      if (list.length > cap) {
        var more = el('button', 'tl-admore', '＋' + (list.length - cap) + '件');
        more.type = 'button';
        more.title = list.slice(cap).map(function (x) { return x.rec.name; }).join('\n');
        cell.appendChild(more);
      } else if (tlAllDayOpen && view === 'week' && list.length > TL_ALLDAY_MAX + 1) {
        var less = el('button', 'tl-admore', 'たたむ');
        less.type = 'button';
        cell.appendChild(less);
      }
      g.appendChild(cell);
    });
  }

  /* 3行目: 時刻軸＋各日の列 */
  var nowMin = jstNowMinutes();
  var axis = el('div', 'tl-axis');
  axis.style.gridColumn = '1'; axis.style.gridRow = bodyRow; axis.style.height = H + 'px';
  for (var m = lo; m < range[1]; m += 60) {
    var hr = el('span', 'hr', minToHm(m));
    hr.dataset.m = m;
    hr.style.top = ((m - lo) * TL_PX_PER_MIN) + 'px';
    axis.appendChild(hr);
  }
  var anyToday = days.some(isTodayCol);
  PERIOD_MIN.forEach(function (pm, i) {
    var mk = el('span', 'pm', String(i + 1));
    mk.style.top = ((pm - lo) * TL_PX_PER_MIN) + 'px';
    mk.dataset.m = pm;
    mk.title = (i + 1) + '校時（標準 ' + PERIOD_START[i] + '〜）';
    if (anyToday && nowMin >= pm && nowMin < pm + PERIOD_LEN) mk.classList.add('is-now');
    axis.appendChild(mk);
  });
  g.appendChild(axis);

  var splitDays = {};
  /* Day は予定／Focus／Autopilot の3レーン。Week は従来どおり日ごとに1列 */
  var colSets = [];
  if (view === 'day') {
    var lanes = dayLanes;
    lanes.forEach(function (l, li) {
      l.forEach(function (it) { it.zoneL = 0; it.zoneW = 100; it.level = 0; if (li > 0) { it.x = 0; it.w = 1; it.cols = 1; } });
      if (li === 0) packColumns(l);
    });
    layoutDayZones(lanes[0]);                       /* 長い予定を左の帯へ寄せるのは予定レーンだけ */
    colSets = lanes.map(function (l, i) { return { items: l, day: days[0], lane: ['ev', 'me', 'ai'][i], gc: i + 2 }; });
  } else {
    colSets = data.perDay.map(function (items, d) { return { items: items, day: days[d], lane: null, gc: d + 2, d: d }; });
  }
  colSets.forEach(function (cs) {
    var col = el('div', 'tl-col');
    col.style.gridColumn = String(cs.gc); col.style.gridRow = bodyRow; col.style.height = H + 'px';
    col.dataset.day = cs.day;                     /* 空白クリック・ドロップの行き先 */
    col.dataset.lo = lo;
    if (cs.lane) { col.dataset.lane = cs.lane; col.classList.add('lane-' + cs.lane); }
    col.title = 'クリックでタスクを割り当て（クリックした時刻に置きます）';
    if (isTodayCol(cs.day)) col.classList.add('is-today');
    cs.items.forEach(function (it) {
      if (cs.lane === 'me' || cs.lane === 'ai') it.flow = true;
      if (it.cols > 1 && cs.d != null) splitDays[cs.d] = true;
      col.appendChild(timelineBox(it, lo));
    });
    if (isTodayCol(cs.day) && nowMin >= lo && nowMin <= range[1]) {
      var nl = el('div', 'tl-now');
      nl.style.top = ((nowMin - lo) * TL_PX_PER_MIN) + 'px';
      nl.dataset.m = nowMin;
      col.appendChild(nl);
    }
    g.appendChild(col);
  });
  /* Week で横に割れた日は列を広げる（校時グリッドの2列化と同じ理由。SPLIT_COL_FR） */
  g.style.gridTemplateColumns = view === 'day' ? '52px minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr)' : '52px ' + [0, 1, 2, 3, 4].map(function (i) {
    return (splitDays[i] ? SPLIT_COL_FR : 1) + 'fr';
  }).join(' ');

  if (view === 'day') reflowDayLanes(g, H);

  /* 現在地の1行（時刻で判定。短縮日課の日も実際の時刻で「今／次」を出す） */
  var nlp = $('#nowline');
  nlp.textContent = '';
  var tdi = days.indexOf(today.date);
  if (tdi >= 0 && isTodayCol(today.date)) {
    var list = data.perDay[tdi].filter(function (it) { return it.kind === 'lesson'; });
    var cur = list.filter(function (it) { return it.start <= nowMin && nowMin < it.end; })[0];
    var nxt = list.filter(function (it) { return it.start > nowMin; })
                  .sort(function (a, b) { return a.start - b.start; })[0];
    var hit = cur || nxt;
    if (hit) {
      nlp.appendChild(el('span', null, (cur ? '今' : '次') + ':'));
      nlp.appendChild(el('b', null, hit.rec.name));
      nlp.appendChild(el('span', null, '（' + minToHm(hit.start) + (hit.noEnd ? '〜' : '〜' + minToHm(hit.end)) +
                                       (hit.est ? ' 目安' : '') + '）'));
    }
  }
  return days;
}

/* Day の時間軸は「タスクが多い時間帯だけ縦に伸ばす」可変スケール（2026-11-05 本人要望）。
   タスクのカードは1件ずつ全部見せたいので、その時間帯の高さを、カードを積んだ高さまで広げる。
   時刻の目盛り・授業の枠・現在線・ドロップの影も同じ変換（tlMapCur）で動かすので、左右の時刻がずれない。
   カードの高さは描画後に実測する（名前が折り返す分）。Week は従来の一定スケール */
var tlMapCur = null;               /* { lo, tops[], hs[] } 時間（時）ごとの上端と高さ(px)。Day だけ */
var TL_GAP = 4;
var TL_SEG = 15;                   /* 伸縮の単位（分）。1時間単位だと 11:35 のカードのために 11:00 からの空白まで伸びたので15分に（2026-11-26） */
function tlMapY(M, m) {
  var n = M.hs.length;
  var hi = Math.min(n - 1, Math.max(0, Math.floor((m - M.lo) / TL_SEG)));
  return M.tops[hi] + (m - M.lo - hi * TL_SEG) / TL_SEG * M.hs[hi];
}
function tlMapMin(M, y) {
  var n = M.hs.length, hi = 0;
  for (var i = 0; i < n; i++) if (M.tops[i] <= y) hi = i;
  return M.lo + hi * TL_SEG + (y - M.tops[hi]) / M.hs[hi] * TL_SEG;
}
function reflowDayLanes(g, H0) {
  var cols = $all('.tl-col', g);
  if (!cols.length) return;
  var lo = +cols[0].dataset.lo, base = TL_SEG * TL_PX_PER_MIN, n = Math.max(1, Math.round(H0 / base));
  var hs = [], tops = [], i;
  for (i = 0; i < n; i++) hs[i] = base;
  var lanes = [];
  $all('.tl-col.lane-me, .tl-col.lane-ai', g).forEach(function (col) {      /* 時間ごとにカードの高さを実測して、その時間の高さを決める */
    var byH = {};
    $all('.tl-ev.tl-flow', col).forEach(function (box) {
      var st = +box.dataset.s, hi = Math.min(n - 1, Math.max(0, Math.floor((st - lo) / TL_SEG)));
      (byH[hi] = byH[hi] || []).push({ box: box, h: box.offsetHeight, frac: (st - lo - hi * TL_SEG) / TL_SEG });
    });
    Object.keys(byH).forEach(function (k) {
      /* カードを自分の時刻(frac)の位置に置いたまま収まる高さまで、その時間を伸ばす（2026-11-26。
         以前は合計の高さだけ取って、はみ出す分を上へ押し上げていたので 11:35 のカードが 11:00 に出ていた） */
      byH[k].sort(function (a, b) { return a.frac - b.frac; });
      var H = hs[k];
      for (var it = 0; it < 20; it++) {
        var cur = 0;
        byH[k].forEach(function (x) { cur = Math.max(x.frac * H, cur) + x.h + TL_GAP; });
        if (cur <= H + 0.5) break;
        H = cur;
      }
      hs[k] = Math.max(hs[k], H);
    });
    lanes.push(byH);
  });
  var acc = 0;
  for (i = 0; i < n; i++) { tops[i] = acc; acc += hs[i]; }
  var M = tlMapCur = { lo: lo, tops: tops, hs: hs };
  lanes.forEach(function (byH) {                                            /* カードは自分の時刻に置き、重なる分は下へ。時間の枠からはみ出さない */
    Object.keys(byH).forEach(function (k) {
      var arr = byH[k], Hh = hs[k], cur = 0;
      arr.forEach(function (x) {
        var top = Math.max(x.frac * Hh, cur);       /* 同じ時刻のカードは下へ積む（上へは押し上げない） */
        x.box.style.top = (tops[k] + top) + 'px';
        cur = top + x.h + TL_GAP;
      });
    });
  });
  $all('.tl-ev.tl-flow[data-run]', g).forEach(function (box) {             /* タスクの実施時間の帯（開始した時刻〜今／実績の長さ） */
    var st = +box.dataset.s, en = st + +box.dataset.run;
    var band = el('div', 'tl-run' + (box.querySelector('.taskcard.is-doing') ? ' doing' : ''));
    band.style.top = tlMapY(M, st) + 'px';
    band.style.height = Math.max(tlMapY(M, en) - tlMapY(M, st), 3) + 'px';
    box.parentNode.insertBefore(band, box.parentNode.firstChild);
  });
  $all('.tl-ev:not(.tl-flow)', g).forEach(function (box) {                  /* 授業・行事の枠も同じ目盛りで */
    var st = +box.dataset.s, en = +box.dataset.e;
    box.style.top = tlMapY(M, st) + 'px';
    box.style.height = Math.max(tlMapY(M, en) - tlMapY(M, st), TL_MIN_H) + 'px';
  });
  $all('.tl-axis .hr, .tl-axis .pm, .tl-now', g).forEach(function (n2) { n2.style.top = tlMapY(M, +n2.dataset.m) + 'px'; });
  cols.forEach(function (col) {                                             /* 1時間ごとの罫線 */
    for (var k = 0; k < n; k += 60 / TL_SEG) {
      var hl = el('div', 'tl-hl');
      hl.style.top = tops[k] + 'px';
      col.insertBefore(hl, col.firstChild);
    }
  });
  g.classList.add('mapped');
  $all('.tl-col, .tl-axis', g).forEach(function (c) { c.style.height = acc + 'px'; });
}

/* タイムラインの列の中の y 座標 → 分 */
function tlMinAt(col, clientY) {
  var y = clientY - col.getBoundingClientRect().top;
  if (tlMapCur && tlMapCur.lo === +col.dataset.lo) return tlMapMin(tlMapCur, y);   /* Day は伸縮した目盛りで逆算 */
  return +col.dataset.lo + y / TL_PX_PER_MIN;
}

/* 表のエリアの入口。state.gridMode が 'day' | 'week'（'school' は別の要素に描くのでここでは Week を描いておく） */
function renderGrid() {
  var days;
  if (state.gridMode === 'day') days = renderTimeline('day');
  else if (MAIN_AXIS === 'time') days = renderTimeline('week');
  else { renderPeriodGrid(); days = state.week ? state.week.days : []; }
  renderGridNotes(days);
}

