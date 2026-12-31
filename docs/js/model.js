/* ==========================================================================
   5. classify — periodLabels（生値）→ 行き先。純関数。時刻は見ない。
   ========================================================================== */
function classify(rec) {
  var labels = rec.periodLabels || [];
  /* private は区分フィルタの「プライベート」がオフのときだけ隠す（2026-09-29 修正）。
     以前は常に隠していたので、チェックを入れても Day/Week の時間軸に出なかった（9/28 17:00 歯医者） */
  var isPrivate = labels.indexOf('private') >= 0;
  if (isPrivate && !(state.kindFilter && state.kindFilter.private)) return { hidden: true, runs: [], events: [], after: [] };

  var periods = [];
  var events = [], after = [];
  labels.forEach(function (l) {
    var idx = PERIOD_LABELS.indexOf(l);
    if (idx >= 0) periods.push(idx + 1);                 /* 1..6 */
    else if (BAND_EVENTS[l]) events.push(BAND_EVENTS[l]);
    else if (BAND_AFTER[l])  after.push(BAND_AFTER[l]);
    /* 未知の値は黙って無視（Notion 側に選択肢が増えても壊れない） */
  });
  periods.sort(function (a, b) { return a - b; });        /* multi_select の順序は保証されない */

  /* 非連続校時（4,6校時など）は連続区間ごとにカード分割。min-max スパンで嘘をつかない */
  var runs = [];
  periods.forEach(function (p) {
    var last = runs[runs.length - 1];
    if (last && last.to === p - 1) last.to = p;
    else runs.push({ from: p, to: p });
  });
  if (isPrivate) events.unshift('private');                 /* 金色の帯・箱にする */
  return { hidden: false, runs: runs, events: events, after: after };
}

/* ==========================================================================
   5-b. 区分フィルタ（2026-09-18 新設。GTDエージェント引き継ぎ「区分フィルタ｜引き継ぎ.md」）
   --------------------------------------------------------------------------
   1レコード → 1区分。優先順位で1つに決める（private > 部活 > 進路 > 仕事）。
   classify() はレコード→行き先（校時／行事バンド／放課後バンド）を決める純関数のままにし、
   区分フィルタは呼び出し側で「表示する schedule 配列」を絞るだけにする（classify は触らない）。
   ========================================================================== */
/* 2026-09-29: 「仕事」を 学校（行事・出張・会議など）／理科／道徳／学活／総合 に分けた。
   教科はナギレンダーの `種別`（select）が正。まだ空の行が多いので、空なら名前の頭
   （「理科【2年】④」「道徳【3年】③」等）で補う。キー 'work' は「学校」のまま流用（保存済みの設定を生かす） */
var SUBJECT_KINDS = { '理科': 'rika', '道徳': 'dotoku', '学活': 'gakkatsu', '総合': 'sogo' };
function subjectOf(rec) {
  if (rec && rec.shubetsu && SUBJECT_KINDS[rec.shubetsu]) return SUBJECT_KINDS[rec.shubetsu];
  var m = String((rec && rec.name) || '').match(/^(理科|道徳|学活|総合)/);
  return m ? SUBJECT_KINDS[m[1]] : null;
}
function kindOf(rec) {
  var labels = (rec && rec.periodLabels) || [];
  if (labels.indexOf('private') >= 0) return 'private';
  if (labels.indexOf('部活') >= 0) return 'bukatsu';
  if (labels.indexOf('進路') >= 0) return 'shinro';
  return subjectOf(rec) || 'work';
}
/* localStorage に保存した区分フィルタを読む。保存に無いキーは def の値（var 巻き上げで state より先に呼べる） */
function loadKindFilter(key, def) {
  try {
    var v = JSON.parse(localStorage.getItem(key) || 'null');
    if (v && typeof v === 'object') Object.keys(def).forEach(function (k) { if (k in v) def[k] = !!v[k]; });
  } catch (e) {}
  return def;
}
/* state.kindFilter で ON になっている区分だけを残す。呼ぶ側は元の schedule 配列を書き換えない */
function visibleSchedule(schedule) {
  var f = state.kindFilter;
  return (schedule || []).filter(function (rec) { return !!(f && f[kindOf(rec)]); });
}
function allKindsOff(f) {
  f = f || state.kindFilter;
  return !KIND_FILTER_DEFS.some(function (d) { return f[d.key]; });
}
/* 進路の学校別色（3-3）。名前の接頭辞（東高｜/明誠｜/県立｜）で判定。
   PROJECT リレーションでも引けるが getMonth が relationTitles を解決していないため接頭辞にする。
   当たらない進路（旧データ等）は null を返し、呼び出し側は既定の 'roster'（紫）に落とす */
function schoolColorOf(rec) {
  var pref = String((rec && rec.name) || '').split('｜')[0];
  if (pref === '東高') return 'sch-higashi';
  if (pref === '明誠') return 'sch-meisei';
  if (pref === '県立') return 'sch-kenritsu';
  return null;
}
/* classify() の結果から「その1件の色」を1つ決める（events 優先、無ければ after）。
   進路（after=roster）だけ学校別色に差し替える。それ以外（出張＋進路 等）は今まで通り */
function colorFor(rec, c) {
  var color = (c.events && c.events[0]) || (c.after && c.after[0]);
  if (color === 'roster' && kindOf(rec) === 'shinro') return schoolColorOf(rec) || 'roster';
  return color;
}
/* classify() の events/after を「その日のドット集合」用にまとめる版（複数色ぶん）。同じ差し替えを適用 */
function colorKeysFor(rec, c) {
  var keys = (c.events || []).concat(c.after || []);
  if (kindOf(rec) !== 'shinro') return keys;
  var sch = schoolColorOf(rec);
  return keys.map(function (k) { return (k === 'roster' && sch) ? sch : k; });
}
/* 「放課後」バンド専用: after[0] だけを見て学校別色に差し替える（events と混同しない） */
function afterColorFor(rec, key) {
  if (key === 'roster' && kindOf(rec) === 'shinro') return schoolColorOf(rec) || 'roster';
  return key;
}

/* ==========================================================================
   6. state
   ========================================================================== */
var state = {
  mode: 'week',
  setupTaskView: 'adjust',   /* Setup の中のタスク欄のビュー（2026-09-29）。朝は調整から入る */   /* タスクタブ内のビュー: today | adjust | all */
  /* Today タブ内のビュー: setup（朝）| close（夜）。タブに入るたび時刻で既定を選び直す（2026-09-18） */
  todayView: 'journal',   /* Setup・Close・一覧はなくした（2026-12-31）。このタブは Journal だけ */
  tlOpen: null,        /* 一覧で中身を開いている日 */
  tlYm: null,          /* 一覧の表示月 'YYYY-MM' */
  weekStart: null,
  week: null,          /* Store から来た payload */
  /* ★2026-09-18: 週グリッド（weekStart）と、帯・日直等・その日のタスク・その日の情報が見ている日
     （selectedDate）は完全に独立。週送りで日は動かず、日送りで週も動かない */
  selectedDate: null,  /* PC・SP 共通の表示日。表示週の外でもよい */
  days: {},            /* 表示週の外の日のデータ {date: {schedule, journal, loading, error}}（2026-09-18） */
  relationTitles: {},  /* コマのリレーション先 {id: {title, url}}。週 payload と getDay の分をここに集める */
  loading: false,
  projects: null,      /* プロジェクトタブ: 取得済み一覧（タブに入るたび取り直す） */
  projectId: null,     /* 選択中プロジェクト（null なら一覧表示） */
  projectBodies: {},   /* 本文キャッシュ {id: html|null(読み込み中)}。一覧と一緒に破棄 */
  monthYm: null,       /* 月タブ: 表示中の 'YYYY-MM' */
  months: {},          /* 月タブ: {ym: events|null(読み込み中)}。タブに入るたび破棄 */
  science: null,       /* Science タブ: {units, today, next} | null(未取得)。タブに入るたび取り直す */
  sciGrade: null,      /* Science タブ: 表示中の学年 '1年'|'2年'|'3年' */
  sciGroup: null,      /* Science タブ: 開いている単元グループ（学年|単元名） */
  sciLessons: null,    /* Science 左ペイン: 今年度の理科の授業（ナギレンダー）| null(未取得)。タブに入るたび取り直す */
  sciLessonsError: '',
  sciSel: null,        /* 左ペインで選んでいる授業（ナギレンダーのページID）。右の本時の「← 紐づけ」の対象 */
  sciPane: 'lessons',  /* 狭い画面で見ているペイン: lessons | units */
  sciPast: false,
  sciClass: null,      /* 左ペイン: クラス（1組…）で絞る。null=すべて。クラスが入っている学年にだけ選択肢を出す */
  sciDesc: (function () { try { return localStorage.getItem('dc.sciDesc') === '1'; } catch (e) { return false; } })(),   /* 左ペインの並び: 日付の新しい順 */
  sciScrollToday: false,      /* 左ペイン: 1週間より前の授業も出す */
  sciFocus: null,      /* 理科授業カードの「単元計画 ↗」から来たときの対象（単元計画DBのページID）。初期表示で1回だけ使う */
  sciOpenId: null,     /* Science タブ: 展開中の本時（単元計画DBのページID） */
  sciDetail: {},       /* 展開時だけ取る関連ページ名 {id: detail|null(読み込み中)|'error'} */
  sciError: '',
  docs: null,          /* Docs タブ: 頻出書類の一覧。タブに入るたび取り直す */
  docOpenId: null,     /* Docs タブ: 展開中の書類 */
  docQuery: '',        /* Docs タブ: 検索語 */
  docResults: null,    /* Docs タブ: 検索結果（null=非表示） */
  projectNames: {},
  projectDetail: {},
  jrYm: null, jrSel: null, jrMonths: {}, jrView: 'list', jrUntil: null, jrOpen: {}, jrQuery: '',   /* Journal タブ（2026-11-20） */
  docsHome: null, docKinds: {}, docKindOpen: null, docBodies: {},   /* Docs タブ（2026-11-17） */   /* {projectId: {tasks, docs, schedule}}（2026-11-17） */
  pjAddOpen: false, pjDocsAll: null, pjShowDone: false,    /* {projectId: 名前}。タスク行のプロジェクトチップ用（週 payload 同梱） */
  /* Main タブの表: 'day'(表示日の1列) | 'week'(表示週) | 'school'(学校全体)。
     2026-09-18 に 'mine'(自分) を Week に改名し Day を追加。最後に選んだものを覚える */
  gridMode: (function () {
    try { var v = localStorage.getItem('dc.gridMode'); if (v === 'day' || v === 'week' || v === 'school') return v; } catch (e) {}
    return 'week';
  })(),
  schoolWide: null,    /* 学校全体表示: {weekStart, items} | null(未取得)。gridMode='school' に切替えたときに取得しキャッシュ */
  schoolWideLoading: false,
  schoolWideError: '',
  /* 区分フィルタ（2026-09-18）。Main（Day・Week）と月タブで共有。既定は プライベートだけ OFF
     （Main は元々 private を常に隠していたので、既定のままなら見え方は変わらない） */
  /* 月タブ専用の区分フィルタ（2026-09-29 本人要望で Main と切り離した）。
     月は行事の見通し用なので、既定は授業（理科・道徳・学活・総合）を OFF にする */
  monthKindFilter: loadKindFilter('dc.monthKindFilter',
    { work: true, rika: false, dotoku: false, gakkatsu: false, sogo: false,
      shinro: true, private: false, bukatsu: true }),
  kindFilter: (function () {
    var def = { work: true, rika: true, dotoku: true, gakkatsu: true, sogo: true,
                shinro: true, private: false, bukatsu: true };
    try {
      var v = JSON.parse(localStorage.getItem('dc.kindFilter') || 'null');
      if (v && typeof v === 'object') {
        /* 保存に無いキー（2026-09-29 に増やした教科）は既定値で補う */
        Object.keys(def).forEach(function (k) { if (k in v) def[k] = !!v[k]; });
      }
    } catch (e) {}
    return def;
  })()
};
function dummyProjectNames() {
  var m = {};
  DUMMY_PROJECTS.forEach(function (p) { m[p.id] = p.name; });
  return m;
}

/* ==========================================================================
   7. 描画
   ========================================================================== */
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* ==========================================================================
   7-a. 区分フィルタ UI（2026-09-18）。Main（静的 HTML の #kindfilter-pc / -sp）と
   月タブ（毎回作り直す DOM）の両方から呼ぶ。state.kindFilter が唯一の正で、
   ここは常にそれを描くだけ（チェックボックス側から state を書き換えるのは setKindFilter だけ）
   ========================================================================== */
var KIND_FILTER_DEFS = [
  { key: 'work',     label: '学校',       color: 'work' },
  { key: 'rika',     label: '理科',       color: 'work' },
  { key: 'dotoku',   label: '道徳',       color: 'work' },
  { key: 'gakkatsu', label: '学活',       color: 'work' },
  { key: 'sogo',     label: '総合',       color: 'work' },
  { key: 'shinro',  label: '進路',       color: 'roster' },
  { key: 'private', label: 'プライベート', color: 'private' },
  { key: 'bukatsu', label: '部活',       color: 'roster' }
];
/* 月タブ用: 毎回 DOM を作り直す。Main（PC/SP）は静的 HTML 側にあるので syncKindFilterUI で同期するだけ */
/* 2026-09-29: 月タブは state.monthKindFilter を使う（Main とは連動させない） */
function buildKindFilterRow() {
  var wrap = el('div', 'kindfilter kf-month');
  KIND_FILTER_DEFS.forEach(function (def) {
    var label = el('label', 'kf-item');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.dataset.kind = def.key;
    cb.checked = !!state.monthKindFilter[def.key];
    cb.addEventListener('change', function () {
      state.monthKindFilter[def.key] = cb.checked;
      try { localStorage.setItem('dc.monthKindFilter', JSON.stringify(state.monthKindFilter)); } catch (e) {}
      withTransition(renderMonthTab);
    });
    var dot = el('i', 'kf-dot');
    dot.dataset.color = def.color;
    label.appendChild(cb);
    label.appendChild(dot);
    label.appendChild(document.createTextNode(def.label));
    wrap.appendChild(label);
  });
  return wrap;
}
/* Main（PC/SP）・月タブのチェックボックスを state.kindFilter に合わせる */
function syncKindFilterUI() {
  $all('.kindfilter:not(.kf-month) input[data-kind]').forEach(function (cb) {
    cb.checked = !!state.kindFilter[cb.dataset.kind];
  });
}
function setKindFilter(key, val) {
  state.kindFilter[key] = !!val;
  try { localStorage.setItem('dc.kindFilter', JSON.stringify(state.kindFilter)); } catch (e) {}
  syncKindFilterUI();
  withTransition(refresh);
}
/* 進路の学校別色の凡例（3-3）。進路がチェックされているときだけ呼び出し側で出す */
var SCHOOL_LEGEND_DEFS = [
  { key: 'sch-higashi',  label: '東高' },
  { key: 'sch-meisei',   label: '明誠' },
  { key: 'sch-kenritsu', label: '県立' }
];
function buildSchoolLegend() {
  var wrap = el('div', 'sch-legend');
  wrap.appendChild(el('b', 'sch-legend-h', '進路の色'));
  SCHOOL_LEGEND_DEFS.forEach(function (s) {
    var item = el('span', 'sch-legend-item');
    var dot = el('i', 'sch-legend-dot');
    dot.dataset.color = s.key;
    item.appendChild(dot);
    item.appendChild(document.createTextNode(s.label));
    wrap.appendChild(item);
  });
  return wrap;
}
/* Main（PC/SP）の凡例プレースホルダ（#sch-legend-pc / -sp）を state に合わせる。refresh() から呼ぶ */
function syncSchoolLegend() {
  ['#sch-legend-pc', '#sch-legend-sp'].forEach(function (sel) {
    var host = $(sel);
    if (!host) return;
    host.textContent = '';
    host.hidden = !state.kindFilter.shinro;
    if (!host.hidden) host.appendChild(buildSchoolLegend());
  });
}

/* 実日付。★2026-09-18 に意味を変えた: 以前は「表示週に今日が無ければ週の月曜を今日の代わりに返す」
   という代替日つきだったが、週と日付を独立させた（日ペインは state.selectedDate をそのまま見る）ので
   代替日は要らなくなった。date は常に実日付、inWeek は「表示中の週グリッドに今日が含まれるか」だけを表す
   （グリッドの今日列の色付け用）。日ペイン側の「今日かどうか」は date === today.date だけで判定する */
function resolveToday() {
  var real = MOCK_TODAY || jstTodayString();
  return { date: real, inWeek: !!(state.week && state.week.days.indexOf(real) >= 0) };
}

/* 今なに校時か / 次のコマ。実日付についての情報なので、呼ぶ側で
   「今日を見ているか（グリッドなら today.inWeek、日ペインなら date === today.date）」を確かめること */
function nowPeriodInfo() {
  var now = jstNowMinutes();
  for (var p = 1; p <= 6; p++) {
    var s = PERIOD_MIN[p - 1];
    if (now < s) return { next: p, now: null };
    if (now < s + PERIOD_LEN) return { next: p < 6 ? p + 1 : null, now: p };
  }
  return { next: null, now: null };
}

