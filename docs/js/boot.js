/* ==========================================================================
   8. 週ロード・タブ・スワイプ・起動
   ========================================================================== */
function hush() {}
function withTransition(fn) {
  if (!document.startViewTransition) { fn(); return; }
  var vt = document.startViewTransition(fn);
  /* 連打で AbortError が飛ぶ。3本とも握りつぶす（行事予定入力アプリの教訓） */
  vt.ready.catch(hush); vt.finished.catch(hush); vt.updateCallbackDone.catch(hush);
}

var pendingFocus = null;   /* 月タブの日付クリック → 週タブでその日にフォーカスする */
/* 開き直した直後の待ちをなくす（2026-12-08）: 前回の週データを localStorage に置き、起動時はそれを即表示して裏で最新に替える。
   置くのは表示に要る分（週 payload ＋ 全タスク ＋ プロジェクト名・リレーション名）だけ。版・週・形が違えば使わない。
   書き込みの巻き戻り対策（writeEpoch / writeQueue）はそのまま。キャッシュ表示中に操作すれば、裏の応答は捨てて書き込み後に読み直す */
var WEEK_CACHE_VER = 1;
var WEEK_CACHE_MAX_AGE = 7 * 86400000;
var weekIsReal = false;                       /* state.week が本物（取得済みかキャッシュ）か。スケルトン・失敗時は false */
var loadSeq = 0;                              /* 新しい loadWeek が始まったら、古い読み込みの続き（待ち合わせ）を捨てる */
function weekCacheKey() { return IS_GAS ? 'dc.weekCache' : 'dc.weekCache.mock'; }
function saveWeekCache() {
  if (!weekIsReal || state.loading || state.error || !state.week || state.week.weekStart !== state.weekStart) return;
  if (state.weekStart !== mondayOf(realToday())) return;   /* 起動時に開くのは今週だけ。ほかの週を見ても上書きしない */
  var w = state.week, wk = {};
  Object.keys(w).forEach(function (k) { if (k !== 'allTasks' && k !== 'projectNames' && k !== 'relationTitles') wk[k] = w[k]; });
  var s;
  try {
    s = JSON.stringify({ v: WEEK_CACHE_VER, savedAt: Date.now(), weekStart: state.weekStart, week: wk, tasks: DUMMY_TASKS,
                         projectNames: state.projectNames || {}, relationTitles: state.relationTitles || {} });
  } catch (e) { return; }
  try { localStorage.setItem(weekCacheKey(), s); }
  catch (e) { try { localStorage.removeItem(weekCacheKey()); } catch (e2) {} }   /* 容量超過: 古いのを残さず諦める */
}
function readWeekCache(ws) {
  if (IS_GAS && !dcLs('dc.key')) return null;   /* 合言葉が無い端末では出さない */
  var raw = dcLs(weekCacheKey());
  if (!raw) return null;
  try {
    var c = JSON.parse(raw);
    if (!c || c.v !== WEEK_CACHE_VER || c.weekStart !== ws || !(Date.now() - c.savedAt < WEEK_CACHE_MAX_AGE)) return null;
    var w = c.week;
    if (!w || w.weekStart !== ws || !Array.isArray(w.days) || !Array.isArray(w.schedule) || !Array.isArray(c.tasks)) throw new Error('bad');
    return c;
  } catch (e) { dcLsSet(weekCacheKey(), null); return null; }   /* 壊れている */
}
/* 画面の中身に効くところだけで比べる。同じなら差し替えない（行が掴んでいるタスクを古くしないため） */
function weekSig(w, tasks, names) {
  return JSON.stringify([w && w.schedule, w && w.journal, w && w.kokoroe, w && w.links, tasks, names]);
}
/* opts.cache: 前回のデータがあれば即表示して裏で読む（起動時）。opts.quiet: 今の画面を消さずに読み直す（タブに戻ったとき） */
function loadWeek(weekStart, opts) {
  opts = opts || {};
  var seq = ++loadSeq;
  var quiet = !!opts.quiet && weekIsReal && state.week && state.weekStart === weekStart && !state.loading && !state.error;
  if (!quiet && opts.cache) {
    var c = readWeekCache(weekStart);
    if (c) {
      try {
        state.weekStart = weekStart;
        state.week = c.week;
        DUMMY_TASKS = c.tasks;
        noteServerTasks(c.tasks);
        state.projectNames = c.projectNames || {};
        state.relationTitles = c.relationTitles || {};
        state.loading = false; state.error = false; state.errorMsg = '';
        if (!state.selectedDate) state.selectedDate = initialViewDate();
        weekIsReal = true;
        refresh();
        quiet = true;
      } catch (e) {                            /* キャッシュで描けなければ捨てて普通に読む */
        dcLsSet(weekCacheKey(), null);
        weekIsReal = false;
      }
    }
  }
  state.weekStart = weekStart;
  state.refreshing = quiet;
  if (!quiet) {
    state.loading = true;
    state.error = false;
    weekIsReal = false;
    /* スケルトン: 空 week を仮置きして枠と日付を即描く。
       week/selectedDate が null のまま描画に入ると mdw(null) で落ちる */
    state.week = emptyWeek(weekStart);
    /* ★週送りで表示日は動かさない（2026-09-18）。初回だけ今日に置く */
    if (!state.selectedDate) state.selectedDate = initialViewDate();
    refresh();
  }
  var fetchWeek = function () {
  if (seq !== loadSeq) return;
  var ep = writeEpoch;                         /* 読み込み中に書き込みが入ったら、この応答は古いので捨てて読み直す */
  Store.getWeek(weekStart, function (payload) {
    if (seq !== loadSeq || payload.weekStart !== state.weekStart) return;   /* 連打で古い応答が来たら捨てる */
    applyWhenIdle(payload, ep);
  }, function (err) {
    if (seq !== loadSeq || weekStart !== state.weekStart) return;
    state.refreshing = false;
    if (quiet) {                               /* 画面は前のまま。次の1分ごとの読み直しに任せる */
      showToast('最新の内容を読めませんでした（前回の内容を表示中）' + ((err && err.message) ? '：' + err.message : ''));
      return;
    }
    state.loading = false;
    state.error = true;
    state.errorMsg = (err && err.message) ? String(err.message) : '';
    state.week = emptyWeek(weekStart);
    if (!state.selectedDate) state.selectedDate = initialViewDate();   /* 失敗しても表示日は動かさない */
    refresh();
  });
  };
  /* 画面を消さない読み直しでは、入力中・ドラッグ中なら終わるまで待って差し替える */
  var applyWhenIdle = function (payload, ep) {
    if (seq !== loadSeq || payload.weekStart !== state.weekStart) return;
    if (ep !== writeEpoch) { Store.flush(fetchWeek); return; }
    if (quiet && quietBusy()) { setTimeout(function () { applyWhenIdle(payload, ep); }, 1000); return; }
    checkWorkerVersion(payload);
    noteServerTasks(payload.allTasks);
    var names = payload.projectNames || (IS_GAS ? {} : dummyProjectNames());
    var tasks = payload.allTasks || DUMMY_TASKS;
    var same = quiet && weekSig(state.week, DUMMY_TASKS, state.projectNames) === weekSig(payload, tasks, names);
    if (!same) {
      state.week = payload;
      /* GAS では週 payload に全タスク（未完了全部＋この週の完了分）が同梱される。
         ダミーの器をそのまま実データに差し替える（タスクタブ・今日のタスク欄の元） */
      if (payload.allTasks) DUMMY_TASKS = payload.allTasks;
      state.projectNames = names;
    }
    state.relationTitles = payload.relationTitles || {};
    state.loading = false;
    state.refreshing = false;
    state.errorMsg = '';
    weekIsReal = true;
    lastLoadAt = Date.now();
    /* 週を取り直しても表示日はそのまま（2026-09-18）。月タブからの pendingFocus だけが日を動かす */
    if (pendingFocus) { state.selectedDate = pendingFocus; pendingFocus = null; same = false; }
    if (!state.selectedDate) state.selectedDate = initialViewDate();
    if (quiet) refreshAsideQuietly();
    ensureDay(state.selectedDate);          /* 表示日が新しい週の外なら単日を取りに行く */
    if (!quiet) withTransition(refresh);
    else if (!same) refresh();
    saveWeekCache();
  };
  Store.flush(fetchWeek);                      /* 書き込み中なら終わるのを待ってから読む */
}
/* 画面を消さない読み直しのついでに、週の外の日・学校全体も、表示を残したまま取り直す */
function refreshAsideQuietly() {
  var old = state.days, keep = {};
  [state.selectedDate, state.tlOpen].forEach(function (d) {
    if (d && old[d] && !old[d].loading && !old[d].error) keep[d] = old[d];
  });
  state.days = keep;
  Object.keys(keep).forEach(function (d) { ensureDay(d, true); });
  if (state.mode === 'week' && state.gridMode === 'school' && state.schoolWide) {
    var ws = state.schoolWide.weekStart;
    Store.getSchoolWide(ws, function (payload) {
      if (!state.schoolWide || state.schoolWide.weekStart !== ws || ws !== mondayOf(state.selectedDate)) return;
      state.schoolWide = payload;
      if (!quietBusy()) renderSchoolWideBoth();
    }, hush);
  } else {
    state.schoolWide = null;                   /* 次に学校全体を開いたときに取り直す */
  }
}
var lastLoadAt = 0;
/* 画面を開いたまま、Claude などが Notion 側でタスクを完了にしたのを拾う（2026-11-26 本人要望）。
   表示中だけ1分ごとに週を読み直す。スケルトンは出さず、中身が変わったときだけ描き直す。
   入力中・ポップアップ・ドラッグ中・書き込み待ちは見送る（次の回に回す） */
var SILENT_RELOAD_MS = 60000;
function quietBusy() {
  if (pickerEl || (window.DP && DP.isOpen()) || document.querySelector('.dragging, .drag-card')) return true;
  var a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable)) return true;
  if ($all('.quickadd input').some(function (i) { return i.value; })) return true;   /* 入力途中のタスク名を消さない */
  var g = state.mode === 'gtd' && window.GTD && window.GTD.state;   /* GTD でカレンダー・メニュー・確認を開いている間は描き直さない */
  if (g && (g.cal || g.menu || g.pick || g.req || g.pend)) return true;
  return false;
}
function silentReloadWeek() {
  if (document.visibilityState !== 'visible' || !state.weekStart || state.loading || state.error || state.refreshing) return;
  if (state.mode !== 'week' && state.mode !== 'today' && state.mode !== 'gtd' && state.mode !== 'project') return;   /* GTD でも読み直す（2026-12-21 反映が遅いとの指摘） */
  if (Date.now() - lastLoadAt < (state.mode === 'gtd' || (state.mode === 'week' && state.gridMode === 'day') ? 25000 : SILENT_RELOAD_MS - 5000) || quietBusy()) return;
  var ws = state.weekStart, ep = writeEpoch;
  lastLoadAt = Date.now();                     /* 応答待ちの間に二重に走らないように先に進める */
  Store.flush(function () {
    Store.getWeek(ws, function (payload) {
      if (payload.weekStart !== state.weekStart || ep !== writeEpoch || quietBusy() || state.refreshing) return;   /* 間に操作が入ったら捨てる */
      var tasks = payload.allTasks || DUMMY_TASKS;
      var names = payload.projectNames || state.projectNames;
      noteServerTasks(payload.allTasks);
      state.relationTitles = payload.relationTitles || state.relationTitles;
      /* ★中身が同じなら差し替えない（2026-12-08）。差し替えて描き直さないと、画面の行が古いタスクを掴んだままになり、
         次の「今日」「完了」などが画面に出なかった（Notion への書き込みは行く） */
      if (weekSig(state.week, DUMMY_TASKS, state.projectNames) === weekSig(payload, tasks, names)) return;
      state.week = payload;
      if (payload.allTasks) DUMMY_TASKS = payload.allTasks;
      state.projectNames = names;
      rerenderTasks();
      saveWeekCache();
    }, function () { /* 失敗は黙って次の回に */ });
  });
}
setInterval(silentReloadWeek, 15000);          /* 15秒ごとに見て、前回の読み込みから1分（GTD は25秒）たっていれば読む */
/* 画面幅が変わるとカードの折り返しが変わり、時間の高さがずれるので Day は描き直す */
var resizeTimer = null;
window.addEventListener('resize', function () {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(function () { if (state.mode === 'week' && state.gridMode === 'day' && state.week) renderGrid(); }, 250);
});

/* Worker が古い（time を返さない）と、7:00 など標準の校時以外に置いたタスクが再読込で消える。
   気づけるよう、週データにタスクがあるのに time の項目が無ければ警告する（1回だけ） */
var workerWarned = false;
function warnOldWorker() {
  if (workerWarned) return;
  workerWarned = true;
  alert('サーバー（Worker）が古いままです。時刻で置いたタスクが、再読込すると消えて見えます。\n' +
        'web/worker で「wrangler deploy」を実行してください（Notion のデータは壊れていません）。');
}
function checkWorkerVersion(payload) {
  if (!IS_GAS) return;
  var a = payload && payload.allTasks;
  if (a && a.length && !('time' in a[0])) warnOldWorker();
}
/* タスクの置き場所を書いたあと、Notion が実際に持っている値と照合する。違えば画面を Notion に合わせて知らせる */
function verifyPlacement(t, exp) {
  return function (res) {
    if (!IS_GAS) return;
    var got = res && res.task;
    if (!got) { warnOldWorker(); return; }
    var okTime = (got.time || null) === (exp.time || null);
    if (got.date !== exp.date || !okTime) {
      showToast('「' + t.name + '」の保存結果が Notion と違います（' + (got.date || '日付なし') + ' ' + (got.time || '時刻なし') + '）。画面を読み直します');
      reloadWeek();
    }
  };
}

/* 画面に戻ってきたら取り直す（ホーム画面追加のスマホには更新ボタンが無い） */
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState !== 'visible') { saveWeekCache(); return; }   /* 離れるときに今の画面（楽観更新込み）を残す */
  if (!state.weekStart) return;
  if (Date.now() - lastLoadAt > 60000 && !state.refreshing && !state.loading) {
    /* 画面を消さず（スケルトン・読み込み中にせず）に読み直す（2026-12-08）。失敗表示中だけは従来どおり */
    if (weekIsReal && !state.error) loadWeek(state.weekStart, { quiet: true });
    else { state.schoolWide = null; reloadWeek(); }
  }
  loadChecks(state.mode === 'check');   /* Check の件数（ホーム画面のバッジも）を今に合わせる */   /* 週外の日のキャッシュも捨てる（2026-09-18） */
});


function openCheck(sec) {
  if (typeof sec === 'string') { checks.open[sec] = true; checks.goto = sec; }
  state.mode = 'check'; loadChecks(true); window.scrollTo(0, 0); withTransition(refresh);
}
if ($('#ude-n')) $('#ude-n').addEventListener('click', function (e) { var b = e.target.closest('button[data-sec]'); if (b) openCheck(b.dataset.sec); });
$('#check-banner').addEventListener('click', openCheck);
$('#ude-say').addEventListener('click', function () {
  if (udeAct === 'week') { var w = document.querySelector('#tabs button[data-mode="week"]'); if (w) w.click(); if (window.ONE) ONE.showBoard(); }
  else if (udeAct === 'gtd') { var b = document.querySelector('#tabs button[data-mode="gtd"]'); if (b) b.click(); }
});
setTimeout(function () { loadChecks(true); }, 1500);   /* 週の読み込みを先に通す */

/* タブ */
$('#tabs').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-mode]');
  if (!b) return;
  if (b.dataset.mode === state.mode) {             /* 同じタブの再タップ = 一覧に戻って先頭へ */
    state.projectId = null; state.docOpenId = null;
    window.scrollTo(0, 0);
    withTransition(refresh);
    return;
  }
  state.mode = b.dataset.mode;
  /* Today: 開いた時刻で既定を選ぶ（昼前=Setup / 13時以降=Close）。
     「今どっちを開くか」を毎回考えさせないためで、上のセグメントでいつでも切り替えられる */
  if (state.mode === 'today') {
    if (!state.selectedDate) state.selectedDate = realToday();
    state.tlOpen = null;
    state.todayView = (new Date().getHours() >= 13) ? 'close' : 'setup';
  }
  if (state.mode === 'project') { state.projects = null; state.projectBodies = {}; state.projectDetail = {}; state.pjAddOpen = false; }  /* タブに入るたび Notion から取り直す */
  if (state.mode === 'month') { state.months = {}; state.monthYm = null; state.monthSel = null; state.monthWeek = null; }   /* 〃（今月に戻す） */
  if (state.mode === 'check') loadChecks(true);   /* タブに入るたび取り直す（2026-11-11） */
  if (state.mode === 'often') { state.docsHome = null; state.docResults = null; state.docQuery = ''; state.docOpenId = null; state.docKinds = {}; state.docKindOpen = null; state.docBodies = {}; }  /* 〃 */
  if (state.mode === 'science') { state.science = null; state.sciError = ''; state.sciDetail = {}; state.sciLessons = null; state.sciNowKey = undefined; state.sciLessonsError = ''; state.sciSel = null; }  /* 〃 */
  withTransition(refresh);
});

/* GTD の中の画面の切り替え（タブを押したときと同じ読み直しをする） */
$('#gtd-sub').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-gmode]');
  if (!b) return;
  var pv = b.dataset.pjview;
  if (pv) {
    var same = b.dataset.gmode === state.mode && lsGetSafe('dc.pjView', 'time') === pv && !state.projectId;
    lsSetSafe('dc.pjView', pv); state.projectId = null;
    if (same) return;
    if (state.mode === 'project') { refresh(); return; }
  } else if (b.dataset.gmode === state.mode) return;
  if (b.dataset.gmode === 'check') { openCheck(); return; }
  state.mode = b.dataset.gmode;
  if (state.mode === 'project') { state.projects = null; state.projectBodies = {}; state.projectDetail = {}; state.pjAddOpen = false; }
  withTransition(refresh);
});

/* Today タブ内のビュー切替（Setup / Close） */
$('#today-seg').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-tview]');
  if (!b || b.dataset.tview === state.todayView) return;
  if (b.dataset.tview === 'list') { openTodayList(); return; }
  state.todayView = b.dataset.tview;
  if (state.todayView === 'journal') { state.jrMonths = {}; state.jrUntil = null; state.jrQuery = ''; }   /* 入るたび取り直す */
  withTransition(renderTodayTab);
});

/* 週ナビ（表の見出し行。PC・SP 共通ハンドラ。2026-09-09 にヘッダーからここへ移した） */
$all('.gridweeknav').forEach(function (nav) {
  nav.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-wk]');
    if (!b || b.disabled) return;
    loadWeek(b.dataset.wk === 'today' ? mondayOf(MOCK_TODAY || jstTodayString())
                                      : addDays(state.weekStart, +b.dataset.wk));
  });
});
$('#btn-retry').addEventListener('click', function () { loadWeek(state.weekStart); });

/* 日送り（PC・SP 共通ロジック。PC は帯・日直等・今日のタスク・今日の情報だけを動かし、
   週グリッドは常に週表示のまま＝別状態。週境界を跨いだら loadWeek で週データごと切り替える（2026-09-09） */
/* 任意の日へ飛ぶ（カレンダー選択。2026-09-09）。
   ★2026-09-18: 週グリッドは動かさない。週の外の日でも、その日だけ取りに行って表示する
   （週を合わせたいときは、グリッド下の注記の「この日の週へ」を押す） */
function goToDate(d) { setViewDate(d); }

/* 日送り。週をまたいでも週グリッドは動かない（週境界を跨いだら loadWeek で切り替えるのは別経路）。
   ★2026-09-18: 以前は平日だけを送っていた（土日を飛ばして次の平日へ）が、土日にもタスクがある
   実運用に合わせて、土日も含めた全ての日を行き来できるようにした（本人指摘） */
function moveDay(delta) {
  var d = state.selectedDate || resolveToday().date;
  setViewDate(addDays(d, delta > 0 ? 1 : -1));
}
function goToToday() { setViewDate(resolveToday().date); }
$('#sp-prev').addEventListener('click', function () { moveDay(-1); });
$('#sp-next').addEventListener('click', function () { moveDay(1); });
$('#sp-head').addEventListener('click', goToToday);   /* 見出しタップ=今日に戻る */
$('#pc-prev').addEventListener('click', function () { moveDay(-1); });
$('#pc-next').addEventListener('click', function () { moveDay(1); });
$('#pc-today').addEventListener('click', goToToday);
$('#pc-cal-btn').innerHTML = ICON_CAL;
/* カレンダーから任意の日へ（2026-09-09）。週をまたぐ日でも goToDate が週ごと連れて行く */
/* 日付を選ぶ共通の部品（月曜始まり）に替えた（2026-12-31） */
$('#pc-date').addEventListener('click', function () {
  var b = this;
  DP.open({ anchor: b, align: 'right', value: b.value || '', title: '見る日', onPick: function (v) { if (v) goToDate(v); } });
});

/* Day／Week／学校全体トグル（PC・SP 共通ハンドラ。2026-09-09、2026-09-18 に3択へ）。
   SP は Day（従来の日送りリスト）と学校全体の2択なので、Week を選んでいるときは Day を点ける */
function syncGridModeButtons() {
  $('#shell').dataset.gridmode = state.gridMode;
  $all('#gridmode-pc [data-gridmode]').forEach(function (btn) {
    btn.setAttribute('aria-selected', String(btn.dataset.gridmode === state.gridMode));
  });
  $all('#gridmode-sp [data-gridmode]').forEach(function (btn) {
    btn.setAttribute('aria-selected', String((btn.dataset.gridmode === 'school') === (state.gridMode === 'school')));
  });
}
function onGridModeClick(e) {
  var b = e.target.closest('button[data-gridmode]');
  if (!b || b.dataset.gridmode === state.gridMode) return;
  state.gridMode = b.dataset.gridmode;
  try { localStorage.setItem('dc.gridMode', state.gridMode); } catch (err) {}
  withTransition(function () {
    syncGridModeButtons();
    renderGrid();          /* Day ⇄ Week は同じ #grid に描き分ける */
    ensureSchoolWide();
  });
}

/* 絵だけのボタンの名前を確かめる（指の端末は長押し。マウスは title で出る。2026-12-23） */
(function () {
  var t = null, tip = null, held = false;
  function hide() { clearTimeout(t); if (tip) { tip.remove(); tip = null; } }
  document.addEventListener('pointerdown', function (e) {
    held = false;
    var b = e.pointerType !== 'mouse' && e.target.closest && e.target.closest('[data-name]');
    if (!b) return;
    t = setTimeout(function () {
      held = true;
      var r = b.getBoundingClientRect();
      tip = document.createElement('div'); tip.className = 'nametip'; tip.textContent = b.dataset.name;
      document.body.appendChild(tip);
      tip.style.left = Math.max(4, Math.min(innerWidth - tip.offsetWidth - 4, r.left + r.width / 2 - tip.offsetWidth / 2)) + 'px';
      tip.style.top = (r.bottom + 6) + 'px';
    }, 450);
  }, true);
  ['pointerup', 'pointercancel', 'scroll'].forEach(function (k) { document.addEventListener(k, function () { clearTimeout(t); setTimeout(hide, 900); }, true); });
  /* 長押しで名前を見ただけのときは、押したことにしない */
  document.addEventListener('click', function (e) { if (held && e.target.closest('[data-name]')) { e.stopPropagation(); e.preventDefault(); } held = false; }, true);
})();
