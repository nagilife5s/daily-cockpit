/**
 * daily-cockpit — Cloudflare Worker（サーバー側。gas/Code.gs からの移植 2026-09-29）
 *
 * 役割: Notion REST API との中継。トークンはここ（Worker の Secret）にだけ置き、
 *       画面（GitHub Pages）には一切渡さない。
 *
 * 呼び方: POST /api/<関数名>  body: {"args": [...]}  ヘッダー X-Cockpit-Key: <合言葉>
 *         → 200 {"result": ...} | 4xx/5xx {"error": "..."}
 *
 * ★Secret / 変数（wrangler secret put / wrangler.toml の [vars]）:
 *     NOTION_TOKEN   … Notion 内部インテグレーションのトークン（必須・Secret）
 *     COCKPIT_KEY    … 合言葉（必須・Secret）
 *     KOKOROE        … 「心得」バナーの筆文字（任意）
 *     ALLOWED_ORIGIN … 画面の置き場所（例 https://xxx.github.io）。カンマ区切りで複数可
 *
 * ★GAS 版との違い
 *   ・全部 async（UrlFetchApp → fetch）
 *   ・CacheService → isolate 内のメモリキャッシュ（消えても取り直すだけなので害はない）
 *   ・Utilities.formatDate → +9h して UTC ゲッターで読む（JST は夏時間なし）
 *   ・apiMode_ / bodyBudget_ は同時実行で混ざらないよう、リクエストごとの closure に閉じ込めた
 *   ・getWeek の読み取りは並列化（GAS では直列だった）
 */

/* ==========================================================================
   設定
   ========================================================================== */
const NOTION_DS = {
  nagi:    { ds: '2fff65e9-08f1-47f5-9a95-fe1ecaceef4c', db: '42ab1f2b-4da2-461b-8715-c3488ab3238e' }, /* ナギレンダー */
  task:    { ds: '7c381178-e506-4a1c-92d9-5c1c00eb90ac', db: '1acf8b3f-ee98-432a-94ac-e6ae995ca054' }, /* DB_TASK */
  journal: { ds: 'ccb037b8-598c-44e0-8bcd-e8d4861f671d', db: '7ec62929-9b34-4c6a-bbc9-1aa99ac37ef4' }, /* Daily Journaling all */
  project: { ds: '99a09b07-4c76-40ad-979e-afc575f48e5d', db: 'fd510c02-94e0-4a6d-bd0a-aadb8ebc97d6' }, /* DB_PROJECT */
  docs:    { ds: '0068f743-83db-4ad5-8053-03471d41f74d', db: 'b7ce3056-a78e-4fe1-a86e-47f0dcb44580' }, /* 書類DB */
  links:   { ds: 'e119857b-6daf-42e5-b9b9-4fb48cf37544', db: 'de46b30d-ba46-422b-b78e-fb1aa27a6623' }, /* クイックリンク */
  schoolwide: { ds: 'f1ce0ada-3655-40ea-94df-6a3ef1c769bb', db: 'ea362d48-3d91-43b4-a4c4-ea19d70cd592' }, /* 校内コマDB */
  sciunit: { ds: 'ec95f0af-f9db-4c18-a16d-fa278b567ed5', db: '5bc1c070-bf59-4e8a-8526-522e9372df8d' }, /* R8 理科単元計画 */
  yobina:  { ds: 'd41d5cf4-bd63-4d90-8cc2-7a982cf706b9', db: '81541b29-c33f-4fe5-bc91-9bd9a2fc9e77' }, /* 呼び名確認DB（Check タブ。2026-11-11） */
  teian:   { ds: '43fe4566-4273-46d3-87fa-2224c98ba715', db: 'fec103c7-665d-4f93-9fbc-cc2223331c74' }  /* 提案DB（Check タブ。2026-11-11） */
};

/* 標準時刻。実施予定日の時刻がこの6値に一致したときだけ「校時割り当て」とみなす */
const PERIOD_START_STD = ['8:35', '9:35', '10:35', '11:35', '13:30', '14:30'];

const LESSON_REL_PROPS = [
  { prop: '書類DB',       kind: '書類' },
  { prop: 'PROJECT',      kind: 'プロジェクト' },
  { prop: 'TASK',         kind: 'タスク' },
  { prop: '理科単元計画', kind: '単元計画' },
  { prop: '道徳',         kind: '道徳' }
];
const SCHOOL_REL_PROPS = [
  { prop: '書類DB',       kind: '書類' },
  { prop: 'PROJECT',      kind: 'PJ' },
  { prop: 'スケジュール', kind: '自分' }
];
/* Daily Journaling all の改名吸収（読みは新旧どちらでも拾う。書きは実在する方へ） */
const JOURNAL_ALIASES = {
  gyouji:     ['学校行事',   '行事'],
  shucchou:   ['出張｜全員', '出張'],
  kyuka:      ['休暇｜全員', '休暇'],
  kyukaKanri: ['休暇管理｜my', '休暇管理'],
  renraku:    ['連絡事項',   '連絡'],
  shukkin:    ['出勤｜my',   '出勤']
};

const BODY_MAX_BLOCKS = 200;

/* 画面から呼んでよい関数（これ以外は 404） */
const PUBLIC_FNS = [
  'getAiNow',
  'answerAi',
  'requestAi',
  'getWeek', 'getDay', 'getMonth', 'getSchoolWideTimetable', 'getScienceUnits', 'getScienceUnitDetail', 'getScienceLessons', 'setLessonSeqs', 'updateUnitPlan', 'getProjects', 'getProjectBody', 'getProjectDetail', 'updateProject',
  'updateLesson', 'createLesson', 'deleteLesson',
  'getDocs', 'searchDocs', 'updateDoc', 'getDocsHome', 'getDocsByKind', 'getDocBody', 'getJournalMonth',
  'updateTask', 'updateOrders', 'updateTasks', 'createTask', 'deleteTask',
  'updateJournalDay',
  'getChecks', 'checkAck', 'checkMerge', 'checkTrash', 'checkUndoSupplement', 'checkAnswerYobina', 'checkAnswerTeian', 'checkAccess'
];

/* ==========================================================================
   メモリキャッシュ（CacheService の代わり。isolate が生きている間だけ）
   ========================================================================== */
const memCache = new Map();
function cacheGet(key) {
  const hit = memCache.get(key);
  if (!hit) return null;
  if (hit.exp < Date.now()) { memCache.delete(key); return null; }
  return hit.v;
}
function cachePut(key, v, sec) {
  if (memCache.size > 2000) memCache.clear();
  memCache.set(key, { v, exp: Date.now() + sec * 1000 });
}

/* ==========================================================================
   HTTP 入口
   ========================================================================== */
export default {
  async fetch(request, env) {
    const cors = corsHeaders_(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    const m = url.pathname.match(/^\/api\/([A-Za-z]+)$/);
    if (request.method === 'GET' && url.pathname === '/') {
      return json_({ ok: true, app: 'daily-cockpit' }, 200, cors);
    }
    /* AIの今（2026-12-18）。Mac の小さなプログラムが数分おきに送ってくる。専用の鍵（AINOW_KEY）で受け、
       最新の1回分だけ KV に置く（履歴はためない）。読むのは getAiNow（合言葉の内側）だけ */
    if (request.method === 'POST' && url.pathname === '/ainow') {
      if (!env.AINOW_KEY || !env.AINOW) return json_({ error: 'not configured' }, 500, cors);
      if (!safeEqual_(request.headers.get('X-Ainow-Key') || '', env.AINOW_KEY)) return json_({ error: 'unauthorized' }, 401, cors);
      let body = null;
      try { body = await request.json(); } catch (e) {}
      const clean = cleanAiNow_(body);
      if (!clean) return json_({ error: 'bad payload' }, 400, cors);
      await env.AINOW.put('latest', JSON.stringify(clean));
      return json_({ ok: true, count: clean.items.length }, 200, cors);
    }
    /* コックピットで押された返事（合い札・質問の番号・選択肢の番号だけ）を Mac が取りに来る。ack で渡したものは消す */
    if (request.method === 'POST' && url.pathname === '/ainow/answers') {
      if (!env.AINOW_KEY || !env.AINOW) return json_({ error: 'not configured' }, 500, cors);
      if (!safeEqual_(request.headers.get('X-Ainow-Key') || '', env.AINOW_KEY)) return json_({ error: 'unauthorized' }, 401, cors);
      let body = null;
      try { body = await request.json(); } catch (e) {}
      const ack = body && Array.isArray(body.ack) ? body.ack.map(String) : [];
      let list = await loadAns_(env);
      if (ack.length) {
        /* 「おねがい」の結果。届いたものだけ Notion を書き換える（届かなければ何も変えない）。
           書き換えに失敗したものは残しておき、次に Mac が来たときにもう一度やる */
        const done = (body && body.done) || {}, stay = [];
        for (const a of list) {
          if (!a.task || ack.indexOf(a.id) < 0) continue;
          const ok = done[a.id] === true;
          try {
            if (ok) await createApi(env).takeRequest_(a.task);
            await addReqResult_(env, { id: a.id, task: a.task, ok: ok, at: Date.now() });
          } catch (e) { console.error('[takeRequest] ' + String((e && e.message) || e)); stay.push(a.id); }
        }
        list = await loadAns_(env);   /* Notion を書いている間に押された分を、消さないように読み直す（2026-12-24） */
        const left = list.filter(function (a) { return ack.indexOf(a.id) < 0 || stay.indexOf(a.id) >= 0; });
        if (left.length !== list.length) { await env.AINOW.put('answers', JSON.stringify(left)); list = left; }
      }
      return json_({ answers: list }, 200, cors);
    }
    /* AIの仕事の開始と終わりの時刻（2026-12-24）。Mac が「タスクのページIDと時刻」だけを送る。
       担当が AI で、欄が空のときだけ、DB_TASK の開始日時・終了日時に書く */
    if (request.method === 'POST' && url.pathname === '/ainow/times') {
      if (!env.AINOW_KEY || !env.NOTION_TOKEN) return json_({ error: 'not configured' }, 500, cors);
      if (!safeEqual_(request.headers.get('X-Ainow-Key') || '', env.AINOW_KEY)) return json_({ error: 'unauthorized' }, 401, cors);
      let body = null;
      try { body = await request.json(); } catch (e) {}
      if (!body || !Array.isArray(body.times) || body.times.length > 10) return json_({ error: 'bad payload' }, 400, cors);
      const api = createApi(env), results = [];
      for (const row of body.times) results.push(await api.stampTimes_(row));
      return json_({ results: results }, 200, cors);
    }
    if (!m || request.method !== 'POST') return json_({ error: 'not found' }, 404, cors);

    if (!env.COCKPIT_KEY || !env.NOTION_TOKEN) {
      return json_({ error: 'Worker の設定が未完了です（NOTION_TOKEN / COCKPIT_KEY）' }, 500, cors);
    }
    let key = request.headers.get('X-Cockpit-Key') || '';
    try { key = decodeURIComponent(key); } catch (e) {}   /* 画面側は encodeURIComponent して送る（日本語の合言葉対策） */
    if (!safeEqual_(key, env.COCKPIT_KEY)) {
      return json_({ error: 'unauthorized', code: 'unauthorized' }, 401, cors);
    }

    const fn = m[1];
    if (PUBLIC_FNS.indexOf(fn) < 0) return json_({ error: 'unknown function: ' + fn }, 404, cors);

    let args = [], guard = null, dedupe = null;
    try {
      const body = await request.json();
      if (body && Array.isArray(body.args)) args = body.args;
      if (body && body.guard) guard = body.guard;
      if (body && body.dedupe) dedupe = body.dedupe;
    } catch (e) { /* 引数なし */ }

    try {
      const api = createApi(env);
      /* 送り直し（2026-12-24）: 失敗したあとに別の所で変わったページには、古い内容を書かない */
      if (guard && await api.changedSince_(guard)) return json_({ result: { conflict: true } }, 200, cors);
      /* 追加の送り直し: 実はもう作られていたら、2つ目を作らない */
      let result = dedupe && (fn === 'createTask' || fn === 'createLesson') ? await api.findCreated_(fn, args[0], dedupe) : null;
      if (!result) result = await api[fn](...args);
      return json_({ result: result === undefined ? null : result }, 200, cors);
    } catch (e) {
      console.error('[' + fn + '] ' + String((e && e.message) || e));   /* wrangler tail で原因を追えるように */
      return json_({ error: String((e && e.message) || e).slice(0, 1000) }, 500, cors);
    }
  }
};

function corsHeaders_(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = allowed.indexOf(origin) >= 0 ||
             /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);   /* 手元での確認用 */
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Cockpit-Key',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  if (ok) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function json_(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {})
  });
}

function safeEqual_(a, b) {
  a = String(a); b = String(b);
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ==========================================================================
   純関数（日付・プロパティ getter・HTML 変換）
   ========================================================================== */
function addDays_(ymd, n) {
  const a = ymd.split('-');
  const d = new Date(Date.UTC(+a[0], +a[1] - 1, +a[2]) + n * 86400000);
  return d.getUTCFullYear() + '-' +
    ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' +
    ('0' + d.getUTCDate()).slice(-2);
}
function addMonths_(ym, n) {
  const a = ym.split('-');
  let m = (+a[1]) - 1 + n;
  const y = (+a[0]) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return y + '-' + ('0' + (m + 1)).slice(-2);
}
/* Notion の date.start → JST の {date:"YYYY-MM-DD", time:"H:mm"|null} */
function toJst_(iso) {
  if (!iso) return null;
  if (String(iso).length <= 10) return { date: String(iso), time: null };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const j = new Date(d.getTime() + 9 * 3600000);
  return {
    date: j.getUTCFullYear() + '-' + ('0' + (j.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + j.getUTCDate()).slice(-2),
    time: j.getUTCHours() + ':' + ('0' + j.getUTCMinutes()).slice(-2)
  };
}
function firstPeriod_(labels) {
  let first = null;
  (labels || []).forEach(l => {
    const i = ['1校時', '2校時', '3校時', '4校時', '5校時', '6校時'].indexOf(l);
    if (i >= 0 && (first === null || i < first)) first = i;
  });
  return first;
}
function hmToMin_(hm) { const a = String(hm).split(':'); return (+a[0]) * 60 + (+a[1]); }
function minToHm_(m) { m = Math.max(0, Math.min(23 * 60 + 59, m)); return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }
function jstIso_(date, hm) {
  const a = String(hm).split(':');
  return date + 'T' + ('0' + a[0]).slice(-2) + ':' + ('0' + a[1]).slice(-2) + ':00+09:00';
}

/* 全角数字を半角へ。単元計画DBの学年は「１年」（全角）、ナギレンダーは「1年」（半角） */
function normGrade_(g) {
  return g ? String(g).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)) : null;
}
function propFiles_(p) { return p && p.files ? p.files.map(f => f.name || '') .filter(Boolean) : []; }
function todayJst_() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }

function plain_(rt) { return (rt || []).map(x => x.plain_text || '').join(''); }
function propTitle_(p)    { return p && p.title ? plain_(p.title) : ''; }
function propText_(p)     { return p && p.rich_text ? plain_(p.rich_text) : ''; }
function propSelect_(p)   { return p && p.select ? p.select.name : null; }
function propStatus_(p)   { return p && p.status ? p.status.name : null; }
function propMulti_(p)    { return p && p.multi_select ? p.multi_select.map(o => o.name) : []; }
function propNumber_(p)   { return p && typeof p.number === 'number' ? p.number : null; }
function propDateRaw_(p)  { return p && p.date ? p.date.start : null; }
function propRelation_(p) { return p && p.relation ? p.relation.map(r => r.id) : []; }
function propCheckbox_(p) { return !!(p && p.checkbox === true); }

function propAny_(props, names) {
  for (const n of names) if (props && Object.prototype.hasOwnProperty.call(props, n)) return props[n];
  return null;
}
function propNameAny_(props, names) {
  for (const n of names) if (props && Object.prototype.hasOwnProperty.call(props, n)) return n;
  return names[0];
}
function noContent_(s) {
  const t = String(s == null ? '' : s).trim();
  return (t === 'No content' || t === 'no content') ? '' : String(s == null ? '' : s);
}

function assertId_(id) {
  if (!/^[0-9a-f-]{32,36}$/i.test(String(id))) throw new Error('ページIDが不正です: ' + id);
  return String(id);
}
function assertYmd_(v, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw new Error(label + ' が不正です: ' + v);
}

function safeHref_(u) { return /^(https?:|mailto:)/i.test(String(u || '')); }
function esc_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function rt2html_(arr) {
  return (arr || []).map(t => {
    let s = esc_(t.plain_text || '').replace(/\n/g, '<br>');
    const a = t.annotations || {};
    if (a.code)          s = '<code>' + s + '</code>';
    if (a.bold)          s = '<b>' + s + '</b>';
    if (a.italic)        s = '<i>' + s + '</i>';
    if (a.strikethrough) s = '<s>' + s + '</s>';
    if (a.underline)     s = '<u>' + s + '</u>';
    if (t.href && safeHref_(t.href)) s = '<a href="' + esc_(t.href) + '" target="_blank" rel="noopener">' + s + '</a>';
    return s;
  }).join('');
}

function relIds_(p) {
  const out = [];
  LESSON_REL_PROPS.forEach(r => propRelation_(p[r.prop]).forEach(id => out.push({ id, kind: r.kind })));
  return out;
}
function schoolRelIds_(p) {
  const out = [];
  SCHOOL_REL_PROPS.forEach(r => propRelation_(p[r.prop]).forEach(id => out.push({ id, kind: r.kind })));
  return out;
}
function collectRelIds_(rows) {
  const acc = [];
  rows.forEach(r => (r.relations || []).forEach(x => acc.push(x.id)));
  return acc;
}

function mapLesson_(pg) {
  const p = pg.properties || {};
  const d = toJst_(propDateRaw_(p['日付']));
  if (!d) return null;
  const e = (p['日付'] && p['日付'].date && p['日付'].date.end) ? toJst_(p['日付'].date.end) : null;
  const endTime = (d.time && e && e.time && e.date === d.date) ? e.time : null;
  return {
    id: pg.id,
    name: propTitle_(p['Name']),
    date: d.date,
    time: d.time,
    endTime,
    /* 複数日の予定の最終日（2026-09-29。月タブで期間中の毎日に出す）。1日だけなら null */
    endDate: (e && e.date > d.date) ? e.date : null,
    periodLabels: propMulti_(p['時限']),
    grade: propMulti_(p['学年'])[0] || null,
    place: propMulti_(p['場所']),
    summary: propText_(p['概要']),
    memo: propText_(p['詳細メモ']),
    feedback: propText_(p['フィードバック']),
    excluded: propCheckbox_(p['関係なし']),
    shubetsu: propSelect_(p['種別']),   /* 理科／道徳／学活／総合… 区分フィルタの教科判定に使う（2026-09-29） */
    relations: relIds_(p)
  };
}

function mapSchoolLesson_(pg) {
  const p = pg.properties || {};
  const raw = propDateRaw_(p['日付']);
  return {
    date: raw ? String(raw).slice(0, 10) : null,
    period: propSelect_(p['校時']),
    grade: propText_(p['学年・クラス']),
    subject: propText_(p['教科']),
    relations: schoolRelIds_(p)
  };
}

/* AIの今: 決まった項目だけ残す（ボット名・仕事の名前・質問文・状態・時刻・タスクのリンク）。ほかは捨てる */
function cleanAiNow_(b) {
  if (!b || !Array.isArray(b.items)) return null;
  const S = function (v, n) { return String(v == null ? '' : v).slice(0, n); };
  const items = b.items.slice(0, 60).map(function (x) {
    x = x || {};
    return {
      bot: S(x.bot, 40), title: S(x.title, 120), q: S(x.q, 400),
      rk: S(x.rk, 32).toLowerCase().replace(/[^0-9a-f]/g, ''),   /* 返事用の合い札（Mac だけが、どの会話のことか知っている） */
      qs: (Array.isArray(x.qs) ? x.qs : []).slice(0, 4).map(function (y) {
        y = y || {};
        const o = { q: S(y.q, 200), opts: (Array.isArray(y.opts) ? y.opts : []).slice(0, 5).map(function (o) { return S(o, 60); }) };
        if (Number.isInteger(y.sent) && y.sent >= 0 && y.sent < o.opts.length) o.sent = y.sent;   /* もう返事を届けた選択肢 */
        if (y.fail === true) o.fail = true;   /* 届けられなかった */
        return o;
      }),
      state: ['run', 'ask', 'wait', 'stop'].indexOf(x.state) >= 0 ? x.state : 'stop',
      since: Number(x.since) || 0,
      tasks: (Array.isArray(x.tasks) ? x.tasks : []).slice(0, 5).map(function (t) { return S(t, 32).toLowerCase().replace(/[^0-9a-f]/g, ''); }).filter(function (t) { return t.length === 32; })
    };
  });
  return { at: Date.now(), items };
}
/* まだ Mac が取りに来ていない返事（1時間より古いものは捨てる） */
async function loadAns_(env) {
  let list = [];
  try { list = JSON.parse((await env.AINOW.get('answers')) || '[]'); } catch (e) {}
  const lim = Date.now() - 3600000;
  return (Array.isArray(list) ? list : []).filter(function (a) { return a && a.at > lim; });
}
/* 「おねがい」の結果（届いた／届かなかった）。画面が読んで表示を決める。1時間で捨てる */
async function loadReqResults_(env) {
  let list = [];
  try { list = JSON.parse((await env.AINOW.get('reqs')) || '[]'); } catch (e) {}
  const lim = Date.now() - 3600000;
  return (Array.isArray(list) ? list : []).filter(function (a) { return a && a.at > lim; });
}
async function addReqResult_(env, r) {
  const list = (await loadReqResults_(env)).filter(function (a) { return a.id !== r.id; });
  list.push(r);
  await env.AINOW.put('reqs', JSON.stringify(list.slice(-20)));
}
const AI_NAMES = ['ブキヤさん', 'ジーティーくん', 'ポストちゃん', 'ラボくん', 'こよみさん', 'スライドくん', 'ミチルベさん', 'たよりくん', 'こころさん', 'こばんくん', 'もぐもぐさん', 'アンテナくん', 'こだまさん', 'うでまる'];
/* ---- まとめる（承認カード。2026-12-22） ---- */
const MERGE_BLOCKS_ = new Set(['paragraph', 'bulleted_list_item', 'numbered_list_item', 'heading_1', 'heading_2', 'heading_3', 'quote']);
/* 1つのブロックに改行で何行も入っていることがあるので、行ごとに見る */
function blockLines_(b) {
  const out = [{ text: '', links: '' }];
  for (const x of (b[b.type] || {}).rich_text || []) {
    String(x.plain_text || '').split('\n').forEach((part, i) => {
      if (i) out.push({ text: '', links: '' });
      const line = out[out.length - 1];
      line.text += part;
      if (x.href) line.links += ' ' + x.href;
    });
  }
  return out;
}
function isHintLine_(line) { return /^\s*まとめ先候補\s*[:：]/.test(line.text); }
/* 「まとめ先候補」の行だけを除いた本文（同じブロックのほかの行は残す） */
function textNoHint_(b) { return blockLines_(b).filter(l => !isHintLine_(l)).map(l => l.text).join('\n'); }
/* 「まとめ先候補: <NotionのURL>」のページID。無ければ null */
function hintIdOf_(blocks) {
  for (const b of blocks) {
    const line = blockLines_(b).find(isHintLine_);
    if (!line) continue;
    const s = line.links + ' ' + line.text;
    const ids = s.replace(/[?#]\S*/g, '').match(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi);
    return ids ? ids[0].replace(/-/g, '') : null;
  }
  return null;
}
/* まとめる先にできない理由。できるなら '' */
function mergeBlocker_(db, newId, dst) {
  const N = x => String(x || '').replace(/-/g, '').toLowerCase();
  const p = dst.properties || {};
  if (N(dst.id) === N(newId)) return '同じページです';
  if (dst.archived || dst.in_trash) return 'まとめる先は、もうありません';
  if (db === 'task' && propSelect_(p['担当']) === 'AI') return 'AIが担当のタスクには、まとめません';
  if (db === 'task' && propStatus_(p['status']) === 'Done') return '終わったタスクには、まとめません';
  return '';
}
/* 画面で選び直した日付。'' と null は「日付なし」 */
function checkYmd_(v) {
  if (v === null || v === '') return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || addDays_(String(v), 0) !== String(v)) throw new Error('日付の形が違います: ' + v);
  return String(v);
}
/* 予定の日だけを動かす。時刻と長さ（終わりの日時）はそのまま */
function shiftDate_(date, ymd) {
  const from = toJst_(date.start).date;
  const days = Math.round((Date.parse(ymd) - Date.parse(from)) / 86400000);
  const move = v => {
    if (String(v).length <= 10) return addDays_(v, days);
    const t = toJst_(new Date(Date.parse(v) + days * 86400000).toISOString());
    return jstIso_(t.date, t.time);
  };
  const out = { start: move(date.start) };
  if (date.end) out.end = move(date.end);
  return out;
}
/* prop の日付を ymd にする書き込み。同じ日なら null（時刻を消さないため書かない） */
function dateChange_(db, prop, cur, ymd) {
  if (!ymd) {
    if (db !== 'task') throw new Error('予定の日付は空にできません');
    return cur ? { date: null } : null;
  }
  if (cur && toJst_(cur.start).date === ymd) return null;
  return { date: !cur ? { start: ymd } : shiftDate_(cur, ymd) };
}

/* まとめ先や近い日の予定を、画面に渡す形にする */
function briefOf_(db, pg) {
  const p = pg.properties || {};
  if (db === 'task') {
    const t = mapTask_(pg);
    return { id: t.id, name: t.name, date: t.date, time: t.time, deadline: t.deadline, status: t.status, assignee: t.assignee, projectIds: t.projectIds };
  }
  const d = toJst_(propDateRaw_(p['日付']));
  return { id: pg.id, name: propTitle_(p['Name']), date: d ? d.date : null, time: d ? d.time : null, created: pg.created_time };
}

/* タスクの実施予定日の書き込み（2026-12-23）。終了日があれば、期間の長さを保って一緒に動かす。
   value は 'YYYY-MM-DD' か時刻つき。keepTime = 別の日へ移すだけ（今の時刻を残す）。
   dateEnd は「日付なし」から元に戻すときの最後の日。今の値と同じなら null（書かない） */
function taskDate_(cur, value, keepTime, dateEnd) {
  const to = toJst_(value);
  if (!to) throw new Error('日付の形が違います: ' + value);
  let start = String(value);
  if (!cur || !cur.start) {
    const out = { start: start };
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateEnd || '')) && dateEnd > to.date) out.end = to.time ? jstIso_(dateEnd, to.time) : String(dateEnd);
    return { date: out };
  }
  const from = toJst_(cur.start);
  if (keepTime && !to.time && from.time) start = jstIso_(to.date, from.time);
  const next = toJst_(start);
  if (next.date === from.date && next.time === from.time) return null;
  const out = { start: start };
  if (cur.end) {
    const end = toJst_(cur.end);
    const days = Math.round((Date.parse(next.date) - Date.parse(from.date)) / 86400000);
    /* 0時ちょうどに終わる物の最後の日は、前の日 */
    const last = addDays_(end.time === '0:00' ? addDays_(end.date, -1) : end.date, days);
    if (next.time && from.time && end.time) {
      const t = toJst_(new Date(Date.parse(cur.end) + Date.parse(start) - Date.parse(cur.start)).toISOString());
      out.end = jstIso_(t.date, t.time);
    } else if (last > next.date) {
      out.end = next.time ? jstIso_(last, next.time) : last;
    }
  }
  return { date: out };
}

/* タイムラインで棒の端を動かしたとき（2026-12-23）。予定日と最後の日を指定どおりに書く。時刻はそれぞれ残す。
   last が予定日と同じ日（か空）なら1日だけのタスクになる。変わらなければ null */
function taskRange_(cur, value, last) {
  const to = toJst_(value);
  if (!to) throw new Error('日付の形が違います: ' + value);
  const end = String(last || to.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < to.date) throw new Error('終了日の形が違います: ' + last);
  const from = cur && cur.start ? toJst_(cur.start) : null;
  const old = cur && cur.end ? toJst_(cur.end) : null;
  const time = from && from.time;
  const out = { start: time ? jstIso_(to.date, time) : to.date };
  if (!time) { if (end > to.date) out.end = end; }
  else {
    const endTime = old && old.time ? old.time : time;
    const minutes = hm => +hm.split(':')[0] * 60 + +hm.split(':')[1];
    /* 0時ちょうどに終わる物は、次の日の0時と書く（その前の日が最後の日） */
    if (endTime === '0:00') { if (end > to.date || (old && old.time === '0:00')) out.end = jstIso_(addDays_(end, 1), endTime); }
    else if (end > to.date || (old && minutes(endTime) > minutes(time))) out.end = jstIso_(end, endTime);
  }
  const at = v => { const j = v ? toJst_(v) : null; return j ? j.date + ' ' + j.time : ''; };
  if (from && at(out.start) === at(cur.start) && at(out.end) === at(cur.end)) return null;
  return { date: out };
}

/* 期間の最後の日（その日を含む）。日本時間の0時ちょうどに終わる物は前の日まで */
function endDay_(prop, start) {
  const raw = prop && prop.date && prop.date.end;
  if (!raw || !start) return null;
  const e = toJst_(raw);
  let day = e.date;
  if (e.time === '0:00' || e.time === '00:00') day = addDays_(day, -1);
  return day > start.date ? day : null;
}

function mapTask_(pg) {
  const p = pg.properties || {};
  const d = toJst_(propDateRaw_(p['実施予定日']));
  let period = null;
  if (d && d.time) {
    const idx = PERIOD_START_STD.indexOf(d.time);
    if (idx >= 0) period = idx + 1;
  }
  const status = propStatus_(p['status']) || 'Not Started';
  let startedAt = null;
  if (status === 'In Progress') {
    const raw = propDateRaw_(p['セッション開始']);
    if (raw && String(raw).length > 10) {
      const ms = new Date(raw).getTime();
      if (!isNaN(ms)) startedAt = ms;
    }
  }
  const deadline = toJst_(propDateRaw_(p['期限']));
  return {
    id: pg.id,
    name: propTitle_(p['名前']),
    status,
    date: d ? d.date : null,
    dateEnd: endDay_(p['実施予定日'], d),   /* 期間のあるタスクの最後の日（タイムライン。1日だけなら null） */
    period,
    time: d && d.time ? d.time : null,   /* 校時に限らず、置いた時刻（7:00 など）をそのまま返す */
    deadline: deadline ? deadline.date : null,
    kind: propSelect_(p['タスク種別']),
    assignee: propSelect_(p['担当']) === 'AI' ? 'AI' : '自分',
    ai: propSelect_(p['担当AI']),   /* どのAIに任せたか（2026-12-18） */
    mikomi: propNumber_(p['だいたい見込み時間']),
    spentMin: propNumber_(p['累積実績(分)']) || 0,
    order: propNumber_(p['並び順']),
    naiyo: propText_(p['タスク内容']),
    doneDate: (toJst_(propDateRaw_(p['完了日'])) || {}).date || null,   /* 完了にした日（2026-12-18） */   /* GTDタブのカードに1行目を出す（2026-12-18） */
    startedAt,
    projectIds: propRelation_(p['PROJECT'])
  };
}

function mapDoc_(pg) {
  const p = pg.properties || {};
  const deadline = toJst_(propDateRaw_(p['〆切']));
  const jisshi = toJst_(propDateRaw_(p['実施日']));
  return {
    id: pg.id,
    url: pg.url || null,
    name: propTitle_(p['名前']),
    memo: propText_(p['メモ']),
    shinchoku: propText_(p['進捗状況']),
    deadline: deadline ? deadline.date : null,
    jisshi: jisshi ? jisshi.date : null,
    kinds: propMulti_(p['種類']),
    years: propMulti_(p['年度']),
    files: (p['添付'] && p['添付'].files || []).map(f => f.name || ''),
    hinshutsu: !!(p['頻出'] && p['頻出'].checkbox),
    shori: !!(p['処理'] && p['処理'].checkbox),
    projectIds: propRelation_(p['DB_PROJECT']),
    created: pg.created_time ? String(pg.created_time).slice(0, 10) : null
  };
}

function mapJournal_(pg) {
  const p = pg.properties || {};
  const club = p['部活時間'] && p['部活時間'].date ? p['部活時間'].date : null;
  const cs = club ? toJst_(club.start) : null;
  const ce = club && club.end ? toJst_(club.end) : null;
  return {
    nichoku:  noContent_(propText_(p['日直'])),
    renraku:  noContent_(propText_(propAny_(p, JOURNAL_ALIASES.renraku))),
    kyushoku: noContent_(propText_(p['給食'])),
    tsuin:    noContent_(propText_(p['通院予定'])),
    donnahi:  noContent_(propText_(p['今日はどんな日'])),
    cheerup:  noContent_(propText_(p['CheerUp'])),
    gyouji:     noContent_(propText_(propAny_(p, JOURNAL_ALIASES.gyouji))),
    shucchou:   noContent_(propText_(propAny_(p, JOURNAL_ALIASES.shucchou))),
    kyuka:      noContent_(propText_(propAny_(p, JOURNAL_ALIASES.kyuka))),
    kyukaKanri: noContent_(propText_(propAny_(p, JOURNAL_ALIASES.kyukaKanri))),
    gakki:      propSelect_(p['学期']),
    shukkin:    propMulti_(propAny_(p, JOURNAL_ALIASES.shukkin)),
    gtdfb:      noContent_(propText_(p['GTDフィードバック'])),
    setupDone:  propCheckbox_(p['セットアップ済']),
    closeDone:  propCheckbox_(p['クローズ済']),
    club:       propSelect_(p['部活従事']),
    clubStart:  cs && cs.time ? cs.time : null,
    clubEnd:    ce && ce.time ? ce.time : null
  };
}

/* existing = 現物の 日付（{start, end}）、existingPeriods = 現物の 時限（updateLesson のときだけ渡る） */
function lessonProps_(data, existing, existingPeriods) {
  const props = {};
  if ('name' in data) props['Name'] = { title: [{ text: { content: String(data.name || '').slice(0, 2000) } }] };
  if ('periods' in data) props['時限'] = { multi_select: (data.periods || []).map(l => ({ name: l })) };
  if ('date' in data) {
    const firstP = firstPeriod_(data.periods);
    const ex = existing && existing.start ? toJst_(existing.start) : null;
    /* 日も先頭校時も変わっていない（＝動かしていない）なら 日付 には一切触らない */
    const moved = !(ex && existingPeriods && ex.date === data.date && firstPeriod_(existingPeriods) === firstP);
    if ('time' in data) {
      const tObj = { start: data.time ? jstIso_(data.date, data.time) : data.date };
      if (data.time && data.endTime) tObj.end = jstIso_(data.date, data.endTime);
      props['日付'] = { date: tObj };
    } else if (moved) {
      let start = data.date;
      if (firstP !== null) start = jstIso_(data.date, PERIOD_START_STD[firstP]);
      else if (ex && ex.time) start = jstIso_(data.date, ex.time);
      const dateObj = { start };
      const exEnd = existing && existing.end ? toJst_(existing.end) : null;
      if (exEnd && exEnd.time && ex && ex.time && exEnd.date === ex.date) {
        if (start.length > 10) dateObj.end = jstIso_(data.date, minToHm_(hmToMin_(start.slice(11, 16)) + hmToMin_(exEnd.time) - hmToMin_(ex.time)));
      } else if (existing && existing.end && String(existing.end).slice(0, 10) >= data.date) {
        dateObj.end = existing.end;
      }
      props['日付'] = { date: dateObj };
    }
  }
  if ('grade' in data) props['学年'] = { multi_select: data.grade ? [{ name: data.grade }] : [] };
  if ('place' in data) props['場所'] = { multi_select: (data.place || []).map(p => ({ name: p })) };
  if ('summary' in data)  props['概要']           = { rich_text: data.summary  ? [{ text: { content: String(data.summary).slice(0, 2000) } }]  : [] };
  if ('memo' in data)     props['詳細メモ']       = { rich_text: data.memo     ? [{ text: { content: String(data.memo).slice(0, 2000) } }]     : [] };
  if ('feedback' in data) props['フィードバック'] = { rich_text: data.feedback ? [{ text: { content: String(data.feedback).slice(0, 2000) } }] : [] };
  if ('excluded' in data) props['関係なし']       = { checkbox: !!data.excluded };
  return props;
}

/* ==========================================================================
   API 本体（リクエストごとに作る。apiMode / bodyBudget を他リクエストと混ぜない）
   ========================================================================== */
function createApi(env) {
  let apiMode = null;      /* 'ds'（新: data_sources）| 'db'（旧: databases） */
  let bodyBudget = 0;

  /* 429/5xx は少し待って最大3回 */
  async function request_(url, method, payload, version) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const resp = await fetch(url, {
        method: method.toUpperCase(),
        headers: {
          'Authorization': 'Bearer ' + env.NOTION_TOKEN,
          'Notion-Version': version,
          'Content-Type': 'application/json'
        },
        body: payload ? JSON.stringify(payload) : undefined
      });
      const code = resp.status;
      const text = await resp.text();
      let js = null;
      try { js = JSON.parse(text); } catch (e) {}
      last = { ok: code >= 200 && code < 300, code, text, json: js };
      if (code !== 429 && code < 500) return last;
      /* 作成(POST /v1/pages)は非冪等なので 5xx ではリトライしない（二重作成防止） */
      if (code >= 500 && method === 'post' && /\/v1\/pages$/.test(url)) return last;
      await new Promise(r => setTimeout(r, 700 * (attempt + 1)));
    }
    return last;
  }

  function shouldFallback_(r) {
    if (r.code === 404) return true;
    const c = r.json && r.json.code;
    return r.code === 400 && (c === 'invalid_request_url' || c === 'object_not_found');
  }

  async function queryOnce_(dbKey, body) {
    const d = NOTION_DS[dbKey];
    const label = { nagi: 'ナギレンダー', task: 'DB_TASK', journal: 'Daily Journaling all', project: 'DB_PROJECT', docs: '書類DB', links: 'クイックリンク', schoolwide: '校内コマDB', sciunit: 'R8 理科単元計画', yobina: '呼び名確認DB', teian: '提案DB' }[dbKey] || dbKey;
    const hint = '（404 なら Notion 側でこの DB にインテグレーションを接続し忘れている可能性が高い）';
    if (apiMode !== 'db') {
      const r = await request_('https://api.notion.com/v1/data_sources/' + d.ds + '/query', 'post', body, '2025-09-03');
      if (r.ok) { apiMode = 'ds'; return r.json; }
      if (apiMode === 'ds' || !shouldFallback_(r)) {
        throw new Error('Notion query 失敗 [' + label + '] (' + r.code + ') ' + hint + ': ' + String(r.text).slice(0, 300));
      }
    }
    const r2 = await request_('https://api.notion.com/v1/databases/' + d.db + '/query', 'post', body, '2022-06-28');
    if (r2.ok) { apiMode = 'db'; return r2.json; }
    throw new Error('Notion query 失敗 [' + label + '] (' + r2.code + ') ' + hint + ': ' + String(r2.text).slice(0, 300));
  }

  async function queryAll_(dbKey, body, limit) {
    let results = [];
    let cursor = null;
    do {
      const b = JSON.parse(JSON.stringify(body || {}));
      b.page_size = limit ? Math.min(100, limit) : 100;
      if (cursor) b.start_cursor = cursor;
      const res = await queryOnce_(dbKey, b);
      results = results.concat(res.results || []);
      cursor = res.has_more ? res.next_cursor : null;
      if (limit && results.length >= limit) break;
    } while (cursor);
    return limit ? results.slice(0, limit) : results;
  }

  function dateRange_(prop, lo, hi) {
    return { and: [
      { property: prop, date: { on_or_after: lo } },
      { property: prop, date: { on_or_before: hi } }
    ] };
  }

  async function fetchPageOf_(id, dbKey, label) {
    assertId_(id);
    const r = await request_('https://api.notion.com/v1/pages/' + id, 'get', null, '2022-06-28');
    if (!r.ok) throw new Error(label + 'の取得に失敗しました (' + r.code + ')');
    const pg = r.json || {};
    const parent = pg.parent || {};
    const pid = String(parent.database_id || parent.data_source_id || '').replace(/-/g, '');
    const d = NOTION_DS[dbKey];
    const okIds = [d.db, d.ds].map(x => x.replace(/-/g, ''));
    if (okIds.indexOf(pid) < 0) throw new Error(label + 'ではないページです（' + dbKey + ' 以外への書き込みを拒否）');
    return pg;
  }

  /* タスクを1件読む。DB_TASK のページだけ */
  async function readTask_(id) {
    const r = await request_('https://api.notion.com/v1/pages/' + id, 'get', null, '2022-06-28');
    if (!r.ok || !r.json) throw new Error('タスクを読めませんでした (' + r.code + ')');
    const N = function (x) { return String(x || '').replace(/-/g, '').toLowerCase(); };
    if (N((r.json.parent || {}).database_id) !== N(NOTION_DS.task.db) || r.json.archived || r.json.in_trash) throw new Error('タスクではないページです');
    return mapTask_(r.json);
  }
  /* AIのタスクの空いている時刻の欄だけを埋める。返すのは欄ごとの結果 written / filled / not-ai / not-task / bad / error */
  async function stampTimes_(row) {
    const task = String((row && row.task) || ''), out = { task: task };
    const want = ['start', 'end'].filter(function (f) { return row && row[f] !== undefined; });
    const all = function (v) { want.forEach(function (f) { out[f] = v; }); return out; };
    if (!/^[0-9a-f]{32}$/i.test(task)) return all('bad');
    try {
      const r = await request_('https://api.notion.com/v1/pages/' + task, 'get', null, '2022-06-28');
      if (r.code === 404 || r.code === 400) return all('not-task');
      if (!r.ok || !r.json) return all('error');
      const N = function (x) { return String(x || '').replace(/-/g, '').toLowerCase(); };
      if (N((r.json.parent || {}).database_id) !== N(NOTION_DS.task.db) || r.json.archived || r.json.in_trash) return all('not-task');
      const p = r.json.properties || {};
      if (propSelect_(p['担当']) !== 'AI') return all('not-ai');
      const had = { start: propDateRaw_(p['開始日時']), end: propDateRaw_(p['終了日時']) };
      const props = {}, now = Date.now();
      let begin = had.start ? Date.parse(had.start) : NaN;
      want.forEach(function (f) {
        const ms = row[f];
        /* 古い時刻は受け付けない（さかのぼって書かない） */
        if (typeof ms !== 'number' || !(ms > now - 7 * 86400000 && ms < now + 300000)) { out[f] = 'bad'; return; }
        /* 終わりが先に入っているタスクに、後から開始は足さない */
        if (had[f] || (f === 'start' && had.end)) { out[f] = 'filled'; return; }
        if (f === 'end' && ms < begin) { out[f] = 'bad'; return; }
        if (f === 'start') begin = ms;
        const j = new Date(ms + 9 * 3600000).toISOString();
        props[f === 'start' ? '開始日時' : '終了日時'] = { date: { start: j.slice(0, 16) + ':00+09:00' } };
        out[f] = 'written';
      });
      if (Object.keys(props).length) await patchPage_(task, { properties: props }, '時刻の記録に失敗しました');
      return out;
    } catch (e) {
      console.error('[stampTimes] ' + String((e && e.message) || e));
      return all('error');
    }
  }
  /* guard.since（ミリ秒）より後の分に、ページが変わっていたら true。Notion の更新時刻は分の単位 */
  async function changedSince_(guard) {
    const since = Math.floor(Number(guard && guard.since) / 60000) * 60000;
    if (!(since > 0)) return false;
    let pages = [];
    if (guard.date) pages = await queryAll_('journal', { filter: dateRange_('日付', String(guard.date), String(guard.date)) });
    else if (guard.id) {
      const r = await request_('https://api.notion.com/v1/pages/' + assertId_(guard.id), 'get', null, '2022-06-28');
      if (!r.ok || !r.json) throw new Error('今の内容を読めませんでした (' + r.code + ')');
      pages = [r.json];
    }
    return pages.some(function (pg) { return Date.parse(pg.last_edited_time) > since; });
  }
  /* 同じ中身（名前・日付と時刻・時限・担当・プロジェクト）のものが、最初に送ったころより後にできていれば、それを返す。
     dedupe.not は、この送り直しでもう数えたもの（同じ中身を2つ足したときに、2つ目を消さない） */
  async function findCreated_(fn, data, dedupe) {
    const name = String((data && data.name) || '').trim().slice(0, 2000);
    const since = Number(dedupe && dedupe.since);
    if (!name || !(since > 0)) return null;
    const task = fn === 'createTask';
    const skip = ((dedupe && dedupe.not) || []).map(String);
    const rows = await queryAll_(task ? 'task' : 'nagi', { filter: { and: [
      { property: task ? '名前' : 'Name', title: { equals: name } },
      { timestamp: 'created_time', created_time: { on_or_after: new Date(Math.floor(since / 60000) * 60000).toISOString() } }
    ] } }, 20);
    const list = function (x) { return (x || []).map(String).sort().join(); };
    const bare = function (x) { return String(x).replace(/-/g, ''); };
    const hit = rows.find(function (pg) {
      if (skip.indexOf(pg.id) >= 0) return false;
      const p = pg.properties || {};
      if (task) {
        return String(propDateRaw_(p['実施予定日']) || '').slice(0, 16) === String(data.date || '').slice(0, 16) &&
          (propSelect_(p['担当']) === 'AI') === (data.assignee === 'AI') &&
          list(propRelation_(p['PROJECT']).map(bare)) === list((data.projectIds || []).map(bare));
      }
      return String(propDateRaw_(p['日付']) || '').slice(0, 10) === String(data.date || '').slice(0, 10) &&
        list(propMulti_(p['時限'])) === list(data.periods);
    });
    if (!hit) return null;
    return task ? mapTask_(hit) : { ok: true, id: hit.id };
  }
  async function patchPage_(id, body, failLabel) {
    const r = await request_('https://api.notion.com/v1/pages/' + id, 'patch', body, '2022-06-28');
    if (!r.ok) throw new Error(failLabel + ' (' + r.code + '): ' + String(r.text).slice(0, 300));
    return r;
  }

  async function quickLinks_() {
    try {
      const rows = await queryAll_('links', {
        filter: { property: '非表示', checkbox: { equals: false } },
        sorts: [{ property: '並び順', direction: 'ascending' }]
      });
      const items = rows.map(pg => {
        const p = pg.properties || {};
        const url = p['URL'] && p['URL'].url ? String(p['URL'].url) : '';
        return {
          id: pg.id,
          name: propTitle_(p['名前']).slice(0, 100),
          url: /^(https?:|mailto:)/i.test(url) ? url : null,
          kind: propSelect_(p['区分']),
          memo: propText_(p['メモ']).slice(0, 200),
          order: propNumber_(p['並び順'])
        };
      }).filter(l => l.url);
      return { items };
    } catch (e) {
      return { items: [], error: String((e && e.message) || e).slice(0, 200) };
    }
  }

  async function projectNames_() {
    const hit = cacheGet('projectNames');
    if (hit) return hit;
    const map = {};
    (await queryAll_('project', {})).forEach(pg => { map[pg.id] = propTitle_((pg.properties || {})['名前']); });
    cachePut('projectNames', map, 600);
    return map;
  }

  /* リレーション先のページ名と URL を {id: {title, url}} で返す。10分キャッシュ・実引きは30件まで */
  async function relationTitles_(ids) {
    const map = {}, miss = [];
    ids.forEach(id => {
      if (map[id]) return;
      const hit = cacheGet('reltitle_' + id);
      if (hit) { map[id] = hit; return; }
      if (miss.indexOf(id) < 0) miss.push(id);
    });
    await Promise.all(miss.slice(0, 30).map(async id => {
      let r;
      try { r = await request_('https://api.notion.com/v1/pages/' + id, 'get', null, '2022-06-28'); }
      catch (e) { return; }
      if (!r.ok || !r.json) return;
      const props = r.json.properties || {};
      let title = '';
      Object.keys(props).some(k => {
        if (props[k] && props[k].type === 'title') { title = propTitle_(props[k]); return true; }
        return false;
      });
      const v = { title: title || '無題', url: r.json.url || null };
      map[id] = v;
      cachePut('reltitle_' + id, v, 600);
    }));
    return map;
  }

  async function listChildren_(blockId) {
    let results = [];
    let cursor = null;
    do {
      const url = 'https://api.notion.com/v1/blocks/' + blockId + '/children?page_size=100' +
                  (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : '');
      const r = await request_(url, 'get', null, '2022-06-28');
      if (!r.ok) throw new Error('本文の取得に失敗しました (' + r.code + ')');
      results = results.concat(r.json.results || []);
      cursor = r.json.has_more ? r.json.next_cursor : null;
    } while (cursor);
    return results;
  }

  async function renderBlocks_(id, depth) {
    if (depth > 3 || bodyBudget <= 0) return '';
    let html = '';
    let listBuf = '';
    let listType = null;
    const flush = () => {
      if (listBuf) html += '<' + listType + '>' + listBuf + '</' + listType + '>';
      listBuf = ''; listType = null;
    };
    const blocks = await listChildren_(id);
    for (const b of blocks) {
      if (bodyBudget-- <= 0) break;
      const t = b.type;
      if (t === 'bulleted_list_item' || t === 'numbered_list_item') {
        const lt = t === 'bulleted_list_item' ? 'ul' : 'ol';
        if (listType !== lt) flush();
        listType = lt;
        listBuf += '<li>' + rt2html_(b[t].rich_text) +
                   (b.has_children ? await renderBlocks_(b.id, depth + 1) : '') + '</li>';
      } else {
        flush();
        html += await renderBlock_(b, depth);
      }
    }
    flush();
    return html;
  }

  async function renderBlock_(b, depth) {
    const t = b.type;
    const d = b[t] || {};
    const kids = async () => (b.has_children ? renderBlocks_(b.id, depth + 1) : '');
    switch (t) {
      case 'paragraph':  return '<p>' + rt2html_(d.rich_text) + '</p>' + await kids();
      case 'heading_1':  return '<h4>' + rt2html_(d.rich_text) + '</h4>' + await kids();
      case 'heading_2':  return '<h5>' + rt2html_(d.rich_text) + '</h5>' + await kids();
      case 'heading_3':  return '<h6>' + rt2html_(d.rich_text) + '</h6>' + await kids();
      case 'to_do':      return '<div class="todo">' + (d.checked ? '☑' : '☐') + ' ' +
                                (d.checked ? '<s>' + rt2html_(d.rich_text) + '</s>' : rt2html_(d.rich_text)) +
                                '</div>' + await kids();
      case 'toggle':     return '<details><summary>' + rt2html_(d.rich_text) + '</summary>' + await kids() + '</details>';
      case 'callout':    return '<div class="co">' + (d.icon && d.icon.emoji ? esc_(d.icon.emoji) + ' ' : '') +
                                rt2html_(d.rich_text) + await kids() + '</div>';
      case 'quote':      return '<blockquote>' + rt2html_(d.rich_text) + await kids() + '</blockquote>';
      case 'divider':    return '<hr>';
      case 'code':       return '<pre>' + rt2html_(d.rich_text) + '</pre>';
      case 'table': {
        const rows = await listChildren_(b.id);
        bodyBudget -= rows.length;
        return '<table>' + rows.map(r => {
          const cells = (r.table_row && r.table_row.cells) || [];
          return '<tr>' + cells.map(c => '<td>' + rt2html_(c) + '</td>').join('') + '</tr>';
        }).join('') + '</table>';
      }
      case 'child_page': {
        const pid = String(b.id).replace(/-/g, '');
        return '<p><a href="https://www.notion.so/' + pid + '" target="_blank" rel="noopener">📄 ' +
               esc_(d.title || '無題') + '</a></p>';
      }
      case 'child_database': return '<p class="ph">（データベース: ' + esc_(d.title || '') + '）</p>';
      case 'image':          return '<p class="ph">（画像）</p>';
      case 'file':           return '<p class="ph">（ファイル）</p>';
      case 'pdf':            return '<p class="ph">（PDF）</p>';
      case 'bookmark':       return d.url && safeHref_(d.url) ? '<p><a href="' + esc_(d.url) + '" target="_blank" rel="noopener">🔗 ' + esc_(d.url) + '</a></p>' : '';
      case 'embed':          return '<p class="ph">（埋め込み）</p>';
      default:               return await kids();   /* column_list / column / synced_block / 未知 */
    }
  }

  async function journalPageId_(date) {
    let found = null;
    (await queryAll_('journal', { filter: dateRange_('日付', addDays_(date, -1), addDays_(date, 1)) })).forEach(pg => {
      const d = toJst_(propDateRaw_((pg.properties || {})['日付']));
      if (d && d.date === date) found = pg.id;
    });
    return found;
  }

  /* 新エンドポイント判定を先に1回済ませる（並列クエリが全部フォールバックを踏まないように） */
  async function warmApiMode_() {
    if (apiMode) return;
    await queryAll_('links', { filter: { property: '非表示', checkbox: { equals: true } } }, 1).catch(() => {});
  }

  /* ------------------------------------------------------------------------
     公開関数
     ------------------------------------------------------------------------ */
  const api = {
    async getWeek(weekStart) {
      assertYmd_(weekStart, 'weekStart');
      const days = [];
      for (let i = 0; i < 5; i++) days.push(addDays_(weekStart, i));
      const weekend     = [addDays_(weekStart, 5), addDays_(weekStart, 6)];
      const prevWeekend = [addDays_(weekStart, -2), addDays_(weekStart, -1)];
      const shown = prevWeekend.concat(days, weekend);
      const lo = addDays_(weekStart, -3);
      const hi = addDays_(weekStart, 7);

      await warmApiMode_();
      const [schedRows, taskRows, journalRows, projectNames, links] = await Promise.all([
        queryAll_('nagi', { filter: dateRange_('日付', lo, hi), sorts: [{ property: '日付', direction: 'ascending' }] }),
        queryAll_('task', { filter: { or: [
          { property: 'status', status: { does_not_equal: 'Done' } },
          dateRange_('実施予定日', lo, hi),
          dateRange_('完了日', lo, hi)   /* 今週終えたもの（予定日が古くても出す） */
        ] } }),
        queryAll_('journal', { filter: dateRange_('日付', lo, hi) }),
        projectNames_(),
        quickLinks_()
      ]);

      const schedule = schedRows.map(mapLesson_).filter(r => r && shown.indexOf(r.date) >= 0);
      const allTasks = taskRows.map(mapTask_);
      const journal = {};
      journalRows.forEach(pg => {
        const d = toJst_(propDateRaw_((pg.properties || {})['日付']));
        if (!d || shown.indexOf(d.date) < 0) return;
        journal[d.date] = mapJournal_(pg);
      });
      const weekTasks = allTasks
        .filter(t => t.date && days.indexOf(t.date) >= 0 && (t.period || t.time))
        .map(t => ({ id: t.id, name: t.name, date: t.date, period: t.period, time: t.time, status: t.status }));

      return {
        weekStart, days, schedule,
        tasks: weekTasks,
        journal,
        kokoroe: env.KOKOROE || '',
        allTasks,
        projectNames,
        relationTitles: await relationTitles_(collectRelIds_(schedule)),
        weekend, prevWeekend,
        links
      };
    },

    async getDay(date) {
      assertYmd_(date, 'date');
      const lo = addDays_(date, -1), hi = addDays_(date, 1);
      await warmApiMode_();
      const [schedRows, journalRows, taskRows] = await Promise.all([
        queryAll_('nagi', { filter: dateRange_('日付', lo, hi), sorts: [{ property: '日付', direction: 'ascending' }] }),
        queryAll_('journal', { filter: dateRange_('日付', lo, hi) }),
        queryAll_('task', { filter: dateRange_('実施予定日', lo, hi) })   /* 過去の日の完了済みタスク（一覧の実績用） */
      ]);
      const schedule = schedRows.map(mapLesson_).filter(r => r && r.date === date);
      let journal = null;
      journalRows.forEach(pg => {
        const d = toJst_(propDateRaw_((pg.properties || {})['日付']));
        if (d && d.date === date) journal = mapJournal_(pg);
      });
      const tasks = taskRows.map(mapTask_).filter(t => t.date === date);
      return { date, schedule, journal, tasks, relationTitles: await relationTitles_(collectRelIds_(schedule)) };
    },

    async getMonth(ym) {
      if (!/^\d{4}-\d{2}$/.test(String(ym))) throw new Error('ym が不正です: ' + ym);
      /* 前の月に始まって続いている予定も出すので、2か月前から読む（2026-12-24） */
      const lo = addDays_(ym + '-01', -62);
      const hi = addMonths_(ym, 1) + '-01';
      const events = (await queryAll_('nagi', { filter: dateRange_('日付', lo, hi), sorts: [{ property: '日付', direction: 'ascending' }] }))
        .map(mapLesson_).filter(r => r && (r.date.slice(0, 7) === ym || (r.date < ym + '-01' && r.endDate >= ym + '-01')));
      return { ym, events };
    },

    async getSchoolWideTimetable(weekStart) {
      assertYmd_(weekStart, 'weekStart');
      const items = (await queryAll_('schoolwide', {
        filter: dateRange_('日付', weekStart, addDays_(weekStart, 4)),
        sorts: [{ property: '日付', direction: 'ascending' }]
      })).map(mapSchoolLesson_).filter(r => r && r.date);
      return { weekStart, items, relationTitles: await relationTitles_(collectRelIds_(items)) };
    },

    /* 理科タブ（閲覧のみ）。単元計画DBの全行＋ナギレンダーの紐づき（実施日）＋「次の理科授業」 */
    async getScienceUnits() {
      await warmApiMode_();
      const today = todayJst_();
      const fyStart = (+today.slice(5, 7) >= 4 ? today.slice(0, 4) : String(+today.slice(0, 4) - 1)) + '-04-01';
      const [unitRows, lessonRows, nextRows] = await Promise.all([
        queryAll_('sciunit', {}),
        /* 単元計画DBは年度をまたいで使われ、過去年度のコマも紐づいている（2026-10-02 実データで確認）。今年度（4/1〜）に限る */
        queryAll_('nagi', { filter: { and: [
          { property: '理科単元計画', relation: { is_not_empty: true } },
          { property: '日付', date: { on_or_after: fyStart } }
        ] } }),
        queryAll_('nagi', { filter: { and: [
          { property: '種別', select: { equals: '理科' } },
          { property: '日付', date: { on_or_after: today } }
        ] }, sorts: [{ property: '日付', direction: 'ascending' }] }, 1).catch(() => [])
      ]);

      const lessonsByUnit = {};
      const linked = [];
      lessonRows.map(mapLesson_).filter(Boolean).forEach(l => {
        l.relations.filter(r => r.kind === '単元計画').forEach(r => {
          const k = r.id.replace(/-/g, '');
          (lessonsByUnit[k] = lessonsByUnit[k] || []).push({ id: l.id, date: l.date, time: l.time, periodLabels: l.periodLabels });
          linked.push({ date: l.date, unitId: r.id });
        });
      });

      const units = unitRows.map(pg => {
        const p = pg.properties || {};
        const lessons = (lessonsByUnit[pg.id.replace(/-/g, '')] || []).sort((a, b) => a.date < b.date ? -1 : 1);
        return {
          id: pg.id,
          url: pg.url || null,
          name: propTitle_(p['授業名']),
          grade: normGrade_(propSelect_(p['学年'])),
          unitNo: propSelect_(p['単元No']),
          unitName: propSelect_(p['単元名']) || '(単元名なし)',
          hour: propNumber_(p['時数']),
          area: propSelect_(p['領域']),
          view: propSelect_(p['見方']),
          goal: noContent_(propText_(p['目標'])),
          flow: noContent_(propText_(p['流れ'])),
          tools: noContent_(propText_(p['道具'])),
          forms: propMulti_(p['授業形態']),
          status: propStatus_(p['status']) || 'not',
          feedback: propText_(p['フィードバック']),
          driveUrl: p[' Google Drive'] && safeHref_(p[' Google Drive'].url) ? p[' Google Drive'].url : null,
          counts: {
            kahoot: propRelation_(p['kahoot']).length,
            recipe: propRelation_(p['実験レシピ']).length,
            artifact: propRelation_(p['理科アーティファクト']).length,
            worksheet: propFiles_(p['ワークシート']).length
          },
          lessons
        };
      });

      linked.sort((a, b) => a.date < b.date ? -1 : 1);
      const nextLinked = linked.find(x => x.date >= today) || null;
      const nextLesson = nextRows.length ? mapLesson_(nextRows[0]) : null;
      return {
        units, today,
        next: {
          date: nextLinked ? nextLinked.date : (nextLesson ? nextLesson.date : null),
          unitId: nextLinked ? nextLinked.unitId : null,
          grade: normGrade_(nextLesson ? nextLesson.grade : null)
        }
      };
    },

    /* 理科タブ左ペイン: 今年度（4/1〜）の理科の授業（ナギレンダー）。「関係なし」は除く。授業数は保存値をそのまま返す（通し番号は画面で数える） */
    async getScienceLessons() {
      await warmApiMode_();
      const today = todayJst_();
      const fyStart = (+today.slice(5, 7) >= 4 ? today.slice(0, 4) : String(+today.slice(0, 4) - 1)) + '-04-01';
      const rows = await queryAll_('nagi', {
        /* 種別＝理科 が正。種別が未設定のコマ（新規作成など）も「理科」で始まる名前なら拾う。「理」を含むだけでは 伝承料理・管理職 まで混ざるので使わない */
        filter: { and: [
          { or: [
            { property: '種別', select: { equals: '理科' } },
            { property: 'Name', title: { starts_with: '理科' } }
          ] },
          { property: '日付', date: { on_or_after: fyStart } }
        ] },
        sorts: [{ property: '日付', direction: 'ascending' }]
      });
      const lessons = [];
      rows.forEach(pg => {
        const l = mapLesson_(pg);
        if (!l || l.excluded) return;
        const unit = l.relations.filter(r => r.kind === '単元計画')[0];
        lessons.push({
          id: l.id, name: l.name, date: l.date, time: l.time, periodLabels: l.periodLabels,
          grade: normGrade_(l.grade), cls: propSelect_((pg.properties || {})['クラス']), summary: l.summary, memo: l.memo, feedback: l.feedback,
          seq: propNumber_((pg.properties || {})['授業数']),
          unitId: unit ? unit.id : null
        });
      });
      return { lessons, today };
    },

    /* 本時を展開したときだけ呼ぶ。関連ページ名と Notion リンク、ワークシートのファイル名（URL は短命なので返さない） */
    async getScienceUnitDetail(pageId) {
      const pg = await fetchPageOf_(pageId, 'sciunit', '理科単元計画のページ');
      const p = pg.properties || {};
      const groups = { kahoot: 'kahoot', recipes: '実験レシピ', artifacts: '理科アーティファクト' };
      const idsOf = {};
      let all = [];
      Object.keys(groups).forEach(k => { idsOf[k] = propRelation_(p[groups[k]]); all = all.concat(idsOf[k]); });
      const titles = await relationTitles_(all);
      const out = { url: pg.url || null, worksheets: propFiles_(p['ワークシート']) };
      Object.keys(groups).forEach(k => {
        out[k] = idsOf[k].map(id => titles[id] ? { title: titles[id].title, url: titles[id].url } : { title: '(取得できません。DBへの接続を確認)', url: null });
      });
      return out;
    },

    /* 理科単元計画の書き込み。書いてよいのは status（not / Done）と フィードバック だけ（ホワイトリスト）。
       単元計画DBのページでなければ拒否する */
    async updateUnitPlan(pageId, patch) {
      assertId_(pageId);
      patch = patch || {};
      const props = {};
      if ('status' in patch) {
        if (patch.status !== 'not' && patch.status !== 'Done') throw new Error('status は not / Done のどちらかです');
        props['status'] = { status: { name: patch.status } };
      }
      if ('feedback' in patch) {
        const t = String(patch.feedback == null ? '' : patch.feedback).slice(0, 2000);
        props['フィードバック'] = { rich_text: t ? [{ type: 'text', text: { content: t } }] : [] };
      }
      if (!Object.keys(props).length) return { ok: true };
      await fetchPageOf_(pageId, 'sciunit', '理科単元計画のページ');
      await patchPage_(pageId, { properties: props }, '単元計画の保存に失敗しました');
      return { ok: true };
    },

    async getProjects() {
      const projects = (await queryAll_('project', { sorts: [{ property: '期間', direction: 'descending' }] })).map(pg => {
        const p = pg.properties || {};
        const period = p['期間'] && p['期間'].date ? p['期間'].date : null;
        return {
          id: pg.id,
          url: pg.url || null,
          name: propTitle_(p['名前']),
          icon: (pg.icon && pg.icon.emoji) || '',
          kind: propSelect_(p['種類']),
          parentIds: propRelation_(p['親プロジェクト']),
          form: propSelect_(p['形']),
          created: pg.created_time ? String(pg.created_time).slice(0, 10) : null,
          status: propStatus_(p['ステータス']) || 'Not Started',
          importance: propSelect_(p['Importance']) || '',
          periodStart: period && period.start ? String(period.start).slice(0, 10) : null,
          periodEnd: period && period.end ? String(period.end).slice(0, 10) : null,
          goal: propText_(p['GOAL']),
          plan: propText_(p['Action Plan']),
          naiyo: propText_(p['内容'])
        };
      });
      /* 進捗: つながっているタスク（完了も含む）から数える（2026-11-17） */
      const linked = await queryAll_('task', { filter: { property: 'PROJECT', relation: { is_not_empty: true } } });
      const stat = {};
      linked.map(mapTask_).forEach(t => (t.projectIds || []).forEach(pid => {
        const s = stat[pid] || (stat[pid] = { total: 0, done: 0, next: null });
        s.total++;
        if (t.status === 'Done') { s.done++; if (t.doneDate && t.doneDate > (s.lastDone || '')) s.lastDone = t.doneDate; return; }
        /* 次にやること: 実施予定日がいちばん近い未完了（日付なしは最後） */
        const key = t.date || '9999-99-99';
        if (!s.next || key < (s.next.date || '9999-99-99')) s.next = { id: t.id, name: t.name, date: t.date };
      }));
      return projects.map(pj => Object.assign(pj, { progress: stat[pj.id] || { total: 0, done: 0, next: null } }));
    },

    /* 詳しい画面用: つながっているタスク（完了も）・書類・予定（2026-11-17） */
    /* プロジェクトの完了（ステータスだけ。2026-11-17） */
    async updateProject(pageId, patch) {
      await fetchPageOf_(pageId, 'project', 'DB_PROJECT のページ');
      patch = patch || {};
      const props = {};
      if ('status' in patch) {
        if (['Not Started', 'In Progress', 'Done'].indexOf(patch.status) < 0) throw new Error('ステータスが不正です');
        props['ステータス'] = { status: { name: patch.status } };
      }
      if (!Object.keys(props).length) return { ok: true };
      await patchPage_(pageId, { properties: props }, 'プロジェクトの保存に失敗しました');
      return { ok: true };
    },

    async getProjectDetail(pageId) {
      assertId_(pageId);
      /* リレーションはページ側だと25件で切れるので、相手の DB から逆に引く */
      const [taskRows, docRows, schRows] = await Promise.all([
        queryAll_('task', { filter: { property: 'PROJECT', relation: { contains: pageId } } }, 200),
        queryAll_('docs', { filter: { property: 'DB_PROJECT', relation: { contains: pageId } } }, 100),
        queryAll_('nagi', { filter: { property: 'PROJECT', relation: { contains: pageId } } }, 100)
      ]);
      return {
        tasks: taskRows.map(mapTask_),
        docs: docRows.map(mapDoc_),
        schedule: schRows.map(mapLesson_).filter(Boolean)
          .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
      };
    },

    async getProjectBody(pageId) {
      if (!/^[0-9a-f-]{32,36}$/i.test(String(pageId))) throw new Error('pageId が不正です');
      bodyBudget = BODY_MAX_BLOCKS;
      let html = await renderBlocks_(pageId, 0);
      if (bodyBudget <= 0) html += '<p class="trunc">…長いので途中まで。続きは「Notion で開く」から。</p>';
      return { html };
    },

    async updateLesson(lessonId, data) {
      const pg = await fetchPageOf_(lessonId, 'nagi', 'ナギレンダーのコマ');
      const existing = (pg.properties && pg.properties['日付'] && pg.properties['日付'].date) || null;
      const existingPeriods = propMulti_(pg.properties && pg.properties['時限']);
      data = data || {};
      const props = lessonProps_(data, existing, existingPeriods);
      /* 理科タブ用（2026-10-02）: 授業数（学年ごとの通し番号）と、理科単元計画への紐づけ（1コマ1本時。null で解除） */
      if ('seq' in data) props['授業数'] = { number: data.seq == null ? null : Number(data.seq) };
      if ('unitId' in data) {
        if (data.unitId) {
          await fetchPageOf_(data.unitId, 'sciunit', '理科単元計画のページ');
          props['理科単元計画'] = { relation: [{ id: data.unitId }] };
        } else {
          props['理科単元計画'] = { relation: [] };
        }
      }
      await patchPage_(lessonId, { properties: props }, 'コマの保存に失敗しました');
      return { ok: true };
    },

    /* 授業数の反映。items: [{id, seq}]。ナギレンダーのコマ以外は拒否。順番に書く（Notion のレート制限対策）。
       1コマ＝取得＋更新の2リクエストで、Worker は1回の呼び出しで50リクエストまでなので、1回20コマまで（画面側で20件ずつに分けて呼ぶ） */
    async setLessonSeqs(items) {
      items = (items || []).slice(0, 20);
      let n = 0;
      for (const it of items) {
        await fetchPageOf_(it.id, 'nagi', 'ナギレンダーのコマ');
        await patchPage_(it.id, { properties: { '授業数': { number: it.seq == null ? null : Number(it.seq) } } }, '授業数の保存に失敗しました');
        n++;
      }
      return { ok: true, count: n };
    },

    async createLesson(data) {
      data = data || {};
      const props = lessonProps_(data);
      if (data.date) {
        const y = +data.date.slice(0, 4);
        const fy = (+data.date.slice(5, 7)) >= 4 ? y : y - 1;
        props['年度'] = { select: { name: 'R' + (fy - 2018) } };
      }
      const r = await request_('https://api.notion.com/v1/pages', 'post',
                               { parent: { database_id: NOTION_DS.nagi.db }, properties: props }, '2022-06-28');
      if (!r.ok) throw new Error('コマの作成に失敗しました (' + r.code + '): ' + String(r.text).slice(0, 300));
      return { ok: true, id: r.json && r.json.id };
    },

    async deleteLesson(lessonId) {
      await fetchPageOf_(lessonId, 'nagi', 'ナギレンダーのコマ');
      await patchPage_(lessonId, { archived: true }, 'コマの削除に失敗しました');
      return { ok: true };
    },

    async getDocs() {
      return (await queryAll_('docs', { filter: { property: '頻出', checkbox: { equals: true } } })).map(mapDoc_);
    },

    async searchDocs(q) {
      q = String(q || '').trim();
      if (!q) return [];
      /* 名前とメモの両方から探す（2026-11-17） */
      return (await queryAll_('docs', { filter: { or: [
        { property: '名前', title: { contains: q } },
        { property: 'メモ', rich_text: { contains: q } }
      ] }, sorts: [{ timestamp: 'created_time', direction: 'descending' }] }, 40)).map(mapDoc_);
    },

    /* Journal タブ: その月の Daily Journaling all の「Journaling」（2026-11-20） */
    async getJournalMonth(ym) {
      if (!/^\d{4}-\d{2}$/.test(String(ym))) throw new Error('ym が不正です: ' + ym);
      const lo = ym + '-01';
      const hi = addDays_(addMonths_(ym, 1) + '-01', -1);
      const rows = await queryAll_('journal', { filter: dateRange_('日付', lo, hi), sorts: [{ property: '日付', direction: 'ascending' }] });
      return rows.map(pg => {
        const p = pg.properties || {};
        const d = toJst_(propDateRaw_(p['日付']));
        /* setupDone / closeDone / shukkin は Today タブの「一覧」用（2026-12-02） */
        return d ? { date: d.date, url: pg.url || null, text: noContent_(propText_(p['Journaling'])),
                     setupDone: propCheckbox_(p['セットアップ済']), closeDone: propCheckbox_(p['クローズ済']),
                     shukkin: propMulti_(propAny_(p, JOURNAL_ALIASES.shukkin)) } : null;
      }).filter(Boolean);
    },

    /* Docs タブの最初の画面: 〆切が近い（今日〜14日後）・最近届いた（7日）・頻出（2026-11-17） */
    async getDocsHome() {
      const today = todayJst_();
      const [due, recent, often] = await Promise.all([
        queryAll_('docs', { filter: { and: [dateRange_('〆切', today, addDays_(today, 14)), { property: '処理', checkbox: { equals: false } }] }, sorts: [{ property: '〆切', direction: 'ascending' }] }, 50),
        queryAll_('docs', { filter: { and: [{ timestamp: 'created_time', created_time: { on_or_after: addDays_(today, -7) } }, { property: '処理', checkbox: { equals: false } }] },
                            sorts: [{ timestamp: 'created_time', direction: 'descending' }] }, 40),
        queryAll_('docs', { filter: { property: '頻出', checkbox: { equals: true } } })
      ]);
      return { today, due: due.map(mapDoc_), recent: recent.map(mapDoc_), often: often.map(mapDoc_) };
    },

    /* 種類ごとの一覧（開いたときだけ取る）。新しい順に60件まで */
    async getDocsByKind(kind) {
      kind = String(kind || '').slice(0, 40);
      if (!kind) return [];
      return (await queryAll_('docs', { filter: { property: '種類', multi_select: { contains: kind } },
        sorts: [{ timestamp: 'created_time', direction: 'descending' }] }, 60)).map(mapDoc_);
    },

    /* 書類を開いたとき: 本文（HTML）と添付の URL（Notion の URL は1時間で切れるので毎回取り直す） */
    async getDocBody(docId) {
      const pg = await fetchPageOf_(docId, 'docs', '書類DBのページ');
      const files = (((pg.properties || {})['添付'] || {}).files || []).map(f => ({
        name: f.name || 'ファイル',
        url: (f.file && f.file.url) || (f.external && f.external.url) || null
      })).filter(f => f.url && safeHref_(f.url));
      bodyBudget = BODY_MAX_BLOCKS;
      let html = await renderBlocks_(docId, 0);
      if (bodyBudget <= 0) html += '<p class="trunc">…長いので途中まで。続きは「Notion で開く」から。</p>';
      return { html, files };
    },

    async updateDoc(docId, patch) {
      assertId_(docId);
      patch = patch || {};
      const props = {};
      if ('hinshutsu' in patch) props['頻出'] = { checkbox: !!patch.hinshutsu };
      if ('shori' in patch)     props['処理'] = { checkbox: !!patch.shori };   /* 書類の「完了」（2026-11-17） */
      if (!Object.keys(props).length) return { ok: true };
      await patchPage_(docId, { properties: props }, 'Notion への保存に失敗しました');
      return { ok: true };
    },

    /* 書いてよいのは 名前 / status / 実施予定日 / タスク種別 / PROJECT / 担当 / 累積実績(分) / セッション開始 / 並び順 だけ */
    async updateTask(taskId, patch) {
      assertId_(taskId);
      patch = patch || {};
      const props = {};
      /* 書く前に、今の値を確かめる（2026-12-25 選ぶ一覧の「今日に入れる」「元に戻す」）。
         patch.expect にある項目（種別・予定日・終了日・時刻・状態）が1つでも違えば、何も書かずに今の値を返す。
         ほかの端末や Notion で変わったタスクを上書きしないため */
      let pre = null;
      if (patch.expect && typeof patch.expect === 'object') {
        pre = await fetchPageOf_(taskId, 'task', 'DB_TASK のページ');
        const now = mapTask_(pre), ex = patch.expect;
        const same = ['kind', 'date', 'dateEnd', 'time', 'status'].every(function (k) { return !(k in ex) || (now[k] == null ? null : String(now[k])) === (ex[k] == null ? null : String(ex[k])); });
        if (!same) return { ok: false, changed: true, checked: true, task: now };
      }
      /* 書く前の 実施予定日（Notion の値そのまま）。「元に戻す」で、時刻や終わりの時刻まで同じ値に戻すために返す */
      const beforeDate = pre ? (((pre.properties || {})['実施予定日'] || {}).date || null) : null;
      const before = pre ? { dateRaw: beforeDate ? { start: beforeDate.start, end: beforeDate.end || null } : null } : undefined;
      if ('name' in patch) {   /* タスクの編集画面（2026-12-08）。空の名前は書かない */
        const name = String(patch.name || '').trim();
        if (!name) throw new Error('タスク名が空です');
        props['名前'] = { title: [{ text: { content: name.slice(0, 2000) } }] };
      }
      if ('status' in patch) {
        props['status'] = { status: patch.status ? { name: patch.status } : null };
        /* 完了にした日を残す。完了を取り消したら消す（GTDタブの DONE 列用。2026-12-18） */
        props['完了日'] = patch.status === 'Done' ? { date: { start: todayJst_() } } : { date: null };
      }
      let dated = null;   /* 日付を変えるときだけ、今の値（終了日）を1件読む */
      if ('dateRaw' in patch) {   /* 「元に戻す」だけが使う。今の値を確かめた（expect）ときに限り、前の値をそのまま書く */
        if (!pre) throw new Error('dateRaw は expect と一緒に使います');
        const d = patch.dateRaw, iso = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;
        if (d == null) props['実施予定日'] = { date: null };
        else {
          if (!iso.test(String(d.start || '')) || (d.end != null && !iso.test(String(d.end)))) throw new Error('日付の形が違います');
          props['実施予定日'] = { date: { start: String(d.start), end: d.end ? String(d.end) : null } };
        }
      } else if ('date' in patch) {
        if (!patch.date) props['実施予定日'] = { date: null };
        else {
          dated = pre || await fetchPageOf_(taskId, 'task', 'DB_TASK のページ');
          const cur = ((dated.properties || {})['実施予定日'] || {}).date;
          let w;
          if (patch.edit) {   /* 編集画面: 予定日と時刻を書いてから、終了日を画面のとおりにする */
            const a = taskDate_(cur, patch.date, false), mid = a ? a.date : cur;
            w = taskRange_(mid, toJst_(mid.start).date, patch.dateEnd) || a;
          } else w = patch.resize ? taskRange_(cur, patch.date, patch.dateEnd) : taskDate_(cur, patch.date, patch.keepTime, patch.dateEnd);
          if (w) props['実施予定日'] = w;
        }
      }
      if ('deadline' in patch) props['期限']         = patch.deadline ? { date: { start: checkYmd_(patch.deadline) } } : { date: null };
      if ('kind' in patch)     props['タスク種別']   = patch.kind ? { select: { name: patch.kind } } : { select: null };
      if ('assignee' in patch) props['担当']         = { select: { name: patch.assignee === 'AI' ? 'AI' : '自分' } };
      if ('naiyo' in patch) props['タスク内容'] = { rich_text: patch.naiyo ? [{ text: { content: String(patch.naiyo).slice(0, 2000) } }] : [] };   /* やること（2026-12-18） */
      if ('ai' in patch) {   /* どのAIに任せたか。決まった名前だけ書く（選択肢を勝手に増やさない） */
        const ai = String(patch.ai || '');
        if (ai && AI_NAMES.indexOf(ai) < 0) throw new Error('担当AIの名前が不正です');
        props['担当AI'] = ai ? { select: { name: ai } } : { select: null };
      }
      if ('spentMin' in patch) props['累積実績(分)'] = { number: patch.spentMin == null ? null : Number(patch.spentMin) };
      /* 計測の分を今の値に足す（2026-12-24）。from はその計測を始めた時刻。
         もう別の端末で締めていたら（開始の欄が違う）、足さないし、開始の欄にも触らない */
      let skipSession = false;
      if (patch.spent) {
        const cur = (await fetchPageOf_(taskId, 'task', 'DB_TASK のページ')).properties || {};
        /* 開始の欄は、状態が何であっても読む */
        const now = { startedAt: Date.parse(propDateRaw_(cur['セッション開始']) || '') || null, spentMin: propNumber_(cur['累積実績(分)']) || 0 };
        const min = function (ms) { return ms ? Math.floor(Number(ms) / 60000) : null; };
        const add = Math.round(Number(patch.spent.add) || 0);
        if (min(now.startedAt) === min(patch.spent.from)) {
          if (add) props['累積実績(分)'] = { number: Math.max(0, (now.spentMin || 0) + Math.max(-1440, Math.min(1440, add))) };
        } else skipSession = true;
      }
      if ('sessionStart' in patch && !skipSession) {
        props['セッション開始'] = patch.sessionStart ? { date: { start: String(patch.sessionStart) } } : { date: null };
      }
      if ('order' in patch)    props['並び順']       = { number: patch.order == null ? null : Number(patch.order) };
      if ('projectIds' in patch) {   /* プロジェクトの付け替え（2026-11-17）。存在する DB_PROJECT の id だけ */
        const ids = (patch.projectIds || []).map(String).filter(x => /^[0-9a-f-]{32,36}$/i.test(x)).slice(0, 5);
        props['PROJECT'] = { relation: ids.map(id => ({ id })) };
      }
      if (!Object.keys(props).length) return dated || pre ? { ok: true, checked: !!pre, before: before, task: mapTask_(dated || pre) } : { ok: true };
      const r = await patchPage_(taskId, { properties: props }, 'Notion への保存に失敗しました');
      /* 保存後の実際の値を返す（画面が書いた内容と照合して、食い違いを見つけるため。2026-11-05） */
      return { ok: true, checked: !!pre, before: before, task: r && r.json ? mapTask_(r.json) : null };
    },

    async updateOrders(pairs) {
      for (const pr of pairs || []) await api.updateTask(pr.id, { order: pr.order });
      return { ok: true };
    },

    async updateTasks(items) {
      for (const it of items || []) await api.updateTask(it.id, it.patch || {});
      return { ok: true };
    },

    async createTask(data) {
      data = data || {};
      const name = String(data.name || '').trim();
      if (!name) throw new Error('タスク名が空です');
      const props = {
        '名前':   { title: [{ text: { content: name.slice(0, 2000) } }] },
        'status': { status: { name: 'Not Started' } }
      };
      if (data.date) props['実施予定日'] = { date: { start: String(data.date) } };
      if (data.kind) props['タスク種別'] = { select: { name: String(data.kind) } };
      if (data.assignee === 'AI') props['担当'] = { select: { name: 'AI' } };
      const pids = (data.projectIds || []).map(String).filter(x => /^[0-9a-f-]{32,36}$/i.test(x)).slice(0, 5);
      if (pids.length) props['PROJECT'] = { relation: pids.map(id => ({ id })) };
      const r = await request_('https://api.notion.com/v1/pages', 'post',
                               { parent: { database_id: NOTION_DS.task.db }, properties: props }, '2022-06-28');
      if (!r.ok) throw new Error('タスクの作成に失敗しました (' + r.code + '): ' + String(r.text).slice(0, 300));
      return mapTask_(r.json || {});
    },

    /* ======================================================================
       Check タブ（AIからの確認。2026-11-11）
       書くのは: AI追加（チェック外し）／ページのゴミ箱／補足の行の削除／
                 呼び名確認DBの 正しい表記・処理済み／提案DBの 承認・却下・内容への追記 だけ
       ====================================================================== */
    /* AIの今（最新の1回分）。まだ届いていなければ null */
    async getAiNow() {
      if (!env.AINOW) return null;
      const v = await env.AINOW.get('latest');
      if (!v) return null;
      try {
        const o = JSON.parse(v); o.now = Date.now();
        const q = await loadAns_(env);
        o.pend = q.filter(function (a) { return !a.task; }).map(function (a) { return { rk: a.rk, qi: a.qi, oi: a.oi }; });   /* 送っている途中の返事 */
        o.reqs = q.filter(function (a) { return a.task; }).map(function (a) { return { id: a.id, task: a.task }; });   /* 送っている途中の「おねがい」 */
        o.reqDone = (await loadReqResults_(env)).map(function (a) { return { id: a.id, task: a.task, ok: a.ok }; });
        return o;
      } catch (e) { return null; }
    },

    /* コックピットの選択肢を押した返事を受け付ける（2026-12-18）。
       受けるのは 合い札・質問の番号・選択肢の番号 だけ。文字は受け取らない。今出ている質問と合わなければ断る。
       Mac が取りに来て、Mac が持っている選択肢の文を Orca に届ける */
    async answerAi(rk, qi, oi) {
      if (!env.AINOW) return { ok: false, msg: 'まだ準備ができていません' };
      rk = String(rk || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 32);
      let o = null;
      try { o = JSON.parse(await env.AINOW.get('latest')); } catch (e) {}
      if (!o || Date.now() - o.at >= 600000) return { ok: false, msg: 'Macからの知らせが止まっているので、今は返事を送れません。Orcaで返事してください' };
      const it = rk ? (o.items || []).find(function (x) { return x.rk === rk && x.state === 'ask'; }) : null;
      const q = it && Number.isInteger(qi) ? it.qs[qi] : null;
      if (!q || !Number.isInteger(oi) || oi < 0 || oi >= q.opts.length) return { ok: false, msg: 'この質問はもう閉じています' };
      if (q.fail) return { ok: false, msg: 'この質問は Orca で返事してください' };
      if (typeof q.sent === 'number') return { ok: true, dup: true };
      const list = await loadAns_(env);
      if (list.some(function (a) { return a.rk === rk && a.qi === qi; })) return { ok: true, dup: true };
      list.push({ id: crypto.randomUUID(), rk: rk, qi: qi, oi: oi, at: Date.now() });
      await env.AINOW.put('answers', JSON.stringify(list.slice(-20)));
      return { ok: true };
    },

    /* 「おねがい」（2026-12-18）。FOCUS のタスクを、うでまるに頼む。受けるのはタスクのページIDだけ。
       名前は Notion から読む。Notion を書き換えるのは、Mac が Orca に届けたあと（takeRequest_） */
    async requestAi(taskId) {
      if (!env.AINOW) return { ok: false, msg: 'まだ準備ができていません' };
      const task = String(assertId_(taskId)).replace(/-/g, '').toLowerCase();
      let o = null;
      try { o = JSON.parse(await env.AINOW.get('latest')); } catch (e) {}
      if (!o || Date.now() - o.at >= 600000) return { ok: false, msg: 'Macからの知らせが止まっているので、今はお願いを送れません' };
      const t = await readTask_(task);
      if (t.status === 'Done') return { ok: false, msg: 'このタスクはもう完了しています' };
      if (t.assignee === 'AI') return { ok: false, msg: 'このタスクはもうAIに任せています' };
      const list = await loadAns_(env);
      const old = list.find(function (a) { return a.task === task; });
      if (old) return { ok: true, dup: true, id: old.id };
      const id = crypto.randomUUID();
      list.push({ id: id, task: task, title: String(t.name || '').replace(/\s+/g, ' ').trim().slice(0, 80), at: Date.now() });
      await env.AINOW.put('answers', JSON.stringify(list.slice(-20)));
      return { ok: true, id: id };
    },

    /* Mac が届け終えた「おねがい」を Notion に写す。画面からは呼べない（PUBLIC_FNS に入れない） */
    stampTimes_,
    changedSince_,
    findCreated_,
    async takeRequest_(task) {
      const t = await readTask_(task);
      if (t.assignee === 'AI' || t.status === 'Done') return;   /* もう写した・うでまるが担当へ渡したあとは触らない */
      const patch = { status: 'In Progress', assignee: 'AI', ai: 'うでまる', sessionStart: null }, td = todayJst_();
      if (t.date !== td) { patch.date = td; patch.keepTime = true; }
      if (t.startedAt) patch.spentMin = (t.spentMin || 0) + Math.max(0, Math.round((Date.now() - t.startedAt) / 60000));   /* 自分で計っていた時間は残す */
      await api.updateTask(task, patch);
    },

    async checkAccess() {
      const out = {};
      for (const k of Object.keys(NOTION_DS)) {
        try { await queryOnce_(k, { page_size: 1 }); out[k] = 'ok'; }
        catch (e) { out[k] = String(e.message || e).slice(0, 160); }
      }
      return out;
    },

    async getChecks() {
      const aiFilter = { property: 'AI追加', checkbox: { equals: true } };
      const sortNew = [{ timestamp: 'created_time', direction: 'descending' }];
      const [tasks, events, yob, tei] = await Promise.all([
        queryAll_('task', { filter: aiFilter, sorts: sortNew }, 100),
        queryAll_('nagi', { filter: aiFilter, sorts: sortNew }, 100),
        queryAll_('yobina', { filter: { property: '処理済み', checkbox: { equals: false } }, sorts: sortNew }, 100),
        queryAll_('teian',  { filter: { property: '処理済み', checkbox: { equals: false } }, sorts: sortNew }, 100)
      ]);

      /* 本文から「出典」「録音より」の行を拾う（並列。1ページ100ブロックまで） */
      async function bodyOf(pg) {
        let blocks = [];
        try { blocks = await listChildren_(pg.id); } catch (e) { return { lines: [], pairs: [], hintId: null }; }
        const hintId = hintIdOf_(blocks);
        const items = blocks.map(b => ({ id: b.id, created: b.created_time, text: textNoHint_(b).trim() })).filter(x => x.text);
        const lines = [];
        const pairs = [];
        let src = -1;
        items.forEach((x, i) => {
          if (/^出典[:：]/.test(x.text)) { src = i; lines.push(x.text); return; }
          if (/^（録音より/.test(x.text)) {
            const prev = items[i - 1];
            const ids = [x.id];
            let srcText = null;
            if (prev && /^出典[:：]/.test(prev.text)) { ids.unshift(prev.id); srcText = prev.text; }
            pairs.push({ ids, created: x.created, source: srcText, text: x.text });
            lines.push(x.text);
            return;
          }
          if (src >= 0 && lines.length < 12) lines.push(x.text);
        });
        return { lines: lines.slice(0, 12), pairs, hintId };
      }
      function kubunOf(pg) {
        const v = propSelect_((pg.properties || {})['AI区分']);
        if (v === '新規' || v === '補足') return { kubun: v, guessed: false };
        /* AI区分が無い古いページ: 作成から2時間以内に最終更新があれば新規とみなす（推測） */
        const c = Date.parse(pg.created_time), e = Date.parse(pg.last_edited_time);
        return { kubun: (e - c) < 2 * 3600000 ? '新規' : '補足', guessed: true };
      }
      const aiPages = tasks.map(p => ['task', p]).concat(events.map(p => ['nagi', p]));
      const bodies = await Promise.all(aiPages.map(([, p]) => bodyOf(p)));

      const ai = aiPages.map(([k, pg], i) => {
        const p = pg.properties || {};
        const kb = kubunOf(pg);
        const base = { id: pg.id, db: k, url: pg.url, created: pg.created_time, edited: pg.last_edited_time,
                       kubun: kb.kubun, guessed: kb.guessed, lines: bodies[i].lines, pairs: bodies[i].pairs };
        if (k === 'task') {
          const d = toJst_(propDateRaw_(p['実施予定日'])), dl = toJst_(propDateRaw_(p['期限']));
          return Object.assign(base, { name: propTitle_(p['名前']), status: propStatus_(p['status']),
            date: d ? d.date : null, deadline: dl ? dl.date : null, projectIds: propRelation_(p['PROJECT']),
            content: propText_(p['タスク内容']) });
        }
        const d = toJst_(propDateRaw_(p['日付']));
        return Object.assign(base, { name: propTitle_(p['Name']), date: d ? d.date : null, time: d ? d.time : null,
          shubetsu: propSelect_(p['種別']), periods: propMulti_(p['時限']), summary: propText_(p['概要']) });
      });

      const yobina = yob.map(pg => {
        const p = pg.properties || {};
        return { id: pg.id, url: pg.url, word: propTitle_(p['聞こえた語']), context: propText_(p['文脈']),
                 candidates: propText_(p['候補']), answer: propText_(p['正しい表記']),
                 sources: propRelation_(p['出典']), date: (propDateRaw_(p['提案日']) || '').slice(0, 10) };
      });
      const teian = tei.map(pg => {
        const p = pg.properties || {};
        return { id: pg.id, url: pg.url, title: propTitle_(p['提案']), kind: propSelect_(p['種別']),
                 body: propText_(p['内容']), sources: propRelation_(p['出典']),
                 date: (propDateRaw_(p['提案日']) || '').slice(0, 10),
                 approved: propCheckbox_(p['承認']), rejected: propCheckbox_(p['却下']) };
      });
      /* 「まとめ先候補: <URL>」の行があれば、その先を読んで渡す（まとめ先にできないものは渡さない） */
      await Promise.all(ai.map(async (a, i) => {
        const hid = bodies[i].hintId;
        if (!hid || a.kubun !== '新規') return;
        try {
          const pg = await fetchPageOf_(hid, a.db, 'まとめ先');
          if (mergeBlocker_(a.db, a.id, pg)) return;
          a.hint = briefOf_(a.db, pg);
        } catch (e) { /* 読めなければ名前の近さで探す */ }
      }));
      /* 予定の「似たもの」は、前後1日の予定から画面が探す */
      let nearby = [];
      const evDates = ai.filter(a => a.db === 'nagi' && a.date).map(a => a.date).sort();
      if (evDates.length) {
        try {
          nearby = (await queryAll_('nagi', { filter: dateRange_('日付', addDays_(evDates[0], -1), addDays_(evDates[evDates.length - 1], 2)) }, 200))
            .map(pg => briefOf_('nagi', pg));
        } catch (e) { /* 出せなければ「似たもの」を出さないだけ */ }
      }
      return { ai, yobina, teian, events: nearby, at: Date.now() };
    },

    /* OK: AI追加 のチェックを外す。items = [{db:'task'|'nagi', id, projectId?, date?, deadline?}]
       date / deadline は画面で選び直したときだけ入る（同じ書き込みで保存する） */
    async checkAck(items) {
      items = (items || []).slice(0, 100);
      for (const it of items) {
        if (it.db !== 'task' && it.db !== 'nagi') throw new Error('対象外のDBです: ' + it.db);
        const pg = await fetchPageOf_(it.id, it.db, it.db === 'task' ? 'DB_TASK のページ' : 'ナギレンダーのページ');
        const props = { 'AI追加': { checkbox: false } };
        if (it.db === 'task' && it.projectId && !propRelation_((pg.properties || {})['PROJECT']).length) {
          await fetchPageOf_(it.projectId, 'project', 'DB_PROJECT のページ');
          props['PROJECT'] = { relation: [{ id: it.projectId }] };
        }
        const day = (key, prop) => {
          if (!Object.prototype.hasOwnProperty.call(it, key)) return;
          const v = dateChange_(it.db, prop, ((pg.properties || {})[prop] || {}).date, checkYmd_(it[key]));
          if (v) props[prop] = v;
        };
        if (it.db === 'task') { day('date', '実施予定日'); day('deadline', '期限'); }
        else day('date', '日付');
        await patchPage_(it.id, { properties: props }, 'OK の保存に失敗しました');
      }
      return { ok: true, n: items.length };
    },

    /* 1つにまとめる（2026-12-22）。新しい方（AI追加）の中身を前からある方の本文の末尾に足し、
       空いている日付・期限・プロジェクトだけを埋め、最後に新しい方をゴミ箱へ。
       順番: ①両方を読んで断る条件を確かめる ②本文に足す ③足せたか読み直す ④空欄を埋める ⑤ゴミ箱へ。
       途中で失敗したら何も消さない。やり直しても、同じ中身は2回足さない。
       opts = { date: 'old'|'new', deadline: 'old'|'new', setDate?, setDeadline?, projectId }
       … 'new' を選んだ項目と、画面で選び直した日付（setDate / setDeadline）は書き換える */
    async checkMerge(db, newId, targetId, opts) {
      if (db !== 'task' && db !== 'nagi') throw new Error('対象外のDBです: ' + db);
      opts = opts || {};
      const label = db === 'task' ? 'DB_TASK のページ' : 'ナギレンダーのページ';
      const src = await fetchPageOf_(newId, db, label);
      const dst = await fetchPageOf_(targetId, db, label);
      const sp = src.properties || {}, dp = dst.properties || {};
      if (src.archived || src.in_trash) throw new Error('新しい方は、もうありません');
      if (!propCheckbox_(sp['AI追加'])) throw new Error('確認済みのものは、まとめて消せません');
      const why = mergeBlocker_(db, newId, dst);
      if (why) throw new Error(why);
      /* 選び直した日付は、何か書く前に確かめる */
      const has_ = k => Object.prototype.hasOwnProperty.call(opts, k);
      const setDate = has_('setDate') ? checkYmd_(opts.setDate) : null;
      const setDeadline = has_('setDeadline') && db === 'task' ? checkYmd_(opts.setDeadline) : null;
      if (db === 'nagi' && setDate === '') throw new Error('予定の日付は空にできません');

      const blocks = await listChildren_(newId);
      const texts = [];
      for (const b of blocks) {
        if (b.has_children || !MERGE_BLOCKS_.has(b.type)) throw new Error('中身に移せないもの（画像や表など）があるので、まとめませんでした');
        const t = textNoHint_(b);
        if (t.trim()) texts.push(t);
      }
      const mark = '番号 ' + String(newId).replace(/-/g, '').slice(-12);
      const extra = db === 'task'
        ? [propText_(sp['タスク内容']), sp['URL'] && sp['URL'].url]
        : [propText_(sp['概要']), propText_(sp['詳細メモ'])];
      const name = propTitle_(sp[db === 'task' ? '名前' : 'Name']);
      const jst = new Date(Date.now() + 9 * 3600000);
      const lines = ['まとめた内容（' + (jst.getUTCMonth() + 1) + '/' + jst.getUTCDate() + '・元の名前：' + name + '・' + mark + '）']
        .concat(extra.filter(Boolean), texts);
      if (lines.length > 100) throw new Error('本文が長いので、まとめませんでした');

      const has = async () => (await listChildren_(targetId)).map(b => plain_((b[b.type] || {}).rich_text || []));
      let now = await has();
      if (!now.some(t => t.indexOf(mark) >= 0)) {
        const children = lines.map(t => {
          const parts = [];
          for (let i = 0; i < t.length; i += 1900) parts.push({ type: 'text', text: { content: t.slice(i, i + 1900) } });
          return { object: 'block', type: 'paragraph', paragraph: { rich_text: parts } };
        });
        const r = await request_('https://api.notion.com/v1/blocks/' + targetId + '/children', 'patch', { children }, '2022-06-28');
        if (!r.ok) throw new Error('前の方への書き足しに失敗しました (' + r.code + ')。何も消していません');
        now = await has();
      }
      const at = now.findIndex(t => t.indexOf(mark) >= 0);
      if (at < 0 || !lines.slice(1).every(l => now.slice(at + 1).indexOf(l) >= 0)) {
        throw new Error('書き足せたことを確かめられないので、新しい方は残しました');
      }

      const props = {};
      const move = (prop, choice) => {
        const from = sp[prop] && sp[prop].date, to = dp[prop] && dp[prop].date;
        if (from && (!to || choice === 'new')) props[prop] = { date: from };
      };
      if (db === 'task') {
        move('実施予定日', opts.date);
        move('期限', opts.deadline);
        if (!propText_(dp['タスク内容']) && propText_(sp['タスク内容'])) props['タスク内容'] = { rich_text: sp['タスク内容'].rich_text.map(x => ({ type: 'text', text: { content: x.plain_text } })) };
        if (!propRelation_(dp['PROJECT']).length) {
          let ids = propRelation_(sp['PROJECT']);
          if (opts.projectId) { await fetchPageOf_(opts.projectId, 'project', 'DB_PROJECT のページ'); ids = [opts.projectId]; }
          if (ids.length) props['PROJECT'] = { relation: ids.map(id => ({ id })) };
        }
      } else {
        move('日付', opts.date);
        const periods = propMulti_(sp['時限']);
        if (periods.length && (opts.date === 'new' || !propMulti_(dp['時限']).length)) props['時限'] = { multi_select: periods.map(n => ({ name: n })) };
        if (!propText_(dp['概要']) && propText_(sp['概要'])) props['概要'] = { rich_text: [{ type: 'text', text: { content: propText_(sp['概要']).slice(0, 2000) } }] };
      }
      /* 画面で選び直した日付は、上の選び方より優先する。予定は時刻と長さを残して日だけ動かす */
      const pickDay = (prop, ymd) => {
        if (ymd === null) return;
        const old = dp[prop] && dp[prop].date;
        const base = props[prop] ? props[prop].date : old;
        delete props[prop];
        if (!ymd) { if (old) props[prop] = { date: null }; return; }
        const v = dateChange_(db, prop, base, ymd);
        const next = v ? v.date : base;
        if (JSON.stringify(next) !== JSON.stringify(old)) props[prop] = { date: next };
      };
      pickDay(db === 'task' ? '実施予定日' : '日付', setDate);
      pickDay('期限', setDeadline);
      if (Object.keys(props).length) await patchPage_(targetId, { properties: props }, '前の方の日付などを保存できませんでした。新しい方は残しています');
      await patchPage_(newId, { archived: true }, '中身は移せましたが、新しい方を消せませんでした');
      return { ok: true };
    },

    /* 削除: ページをゴミ箱へ（Notion で30日間は戻せる） */
    async checkTrash(db, id) {
      if (db !== 'task' && db !== 'nagi') throw new Error('対象外のDBです: ' + db);
      await fetchPageOf_(id, db, db === 'task' ? 'DB_TASK のページ' : 'ナギレンダーのページ');
      await patchPage_(id, { archived: true }, '削除に失敗しました');
      return { ok: true };
    },

    /* 補足を取り消す: 指定の「出典＋録音より」ブロックを消して、AI追加を外す。
       消すのは本文が「出典:」「（録音より」で始まるブロックだけ（ほかの行は渡されても消さない） */
    async checkUndoSupplement(db, id, blockIds) {
      if (db !== 'task' && db !== 'nagi') throw new Error('対象外のDBです: ' + db);
      await fetchPageOf_(id, db, db === 'task' ? 'DB_TASK のページ' : 'ナギレンダーのページ');
      const blocks = await listChildren_(id);
      const want = new Set((blockIds || []).map(String));
      let n = 0;
      for (const b of blocks) {
        if (!want.has(b.id)) continue;
        const t = plain_((b[b.type] || {}).rich_text || []).trim();
        if (!/^出典[:：]/.test(t) && !/^（録音より/.test(t)) continue;
        const r = await request_('https://api.notion.com/v1/blocks/' + b.id, 'delete', null, '2022-06-28');
        if (!r.ok) throw new Error('補足の行の削除に失敗しました (' + r.code + ')');
        n++;
      }
      await patchPage_(id, { properties: { 'AI追加': { checkbox: false } } }, 'チェックを外せませんでした');
      return { ok: true, removed: n };
    },

    /* 呼び名: answer を 正しい表記 へ。skip=true なら空のまま 処理済み */
    async checkAnswerYobina(id, answer, skip) {
      await fetchPageOf_(id, 'yobina', '呼び名確認DBのページ');
      const props = skip
        ? { '正しい表記': { rich_text: [] }, '処理済み': { checkbox: true } }
        : { '正しい表記': { rich_text: [{ text: { content: String(answer || '').slice(0, 200) } }] } };
      await patchPage_(id, { properties: props }, '呼び名の保存に失敗しました');
      return { ok: true };
    },

    /* 提案: action = 'approve' | 'reject' | 'answer' | 'clear'。answer は「内容」の末尾に追記して承認 */
    async checkAnswerTeian(id, action, answer) {
      const pg = await fetchPageOf_(id, 'teian', '提案DBのページ');
      const props = {};
      if (action === 'approve') { props['承認'] = { checkbox: true };  props['却下'] = { checkbox: false }; }
      else if (action === 'reject') { props['承認'] = { checkbox: false }; props['却下'] = { checkbox: true }; }
      else if (action === 'clear') { props['承認'] = { checkbox: false }; props['却下'] = { checkbox: false }; }
      else if (action === 'answer') {
        const a = String(answer || '').trim();
        if (!a) throw new Error('回答が空です');
        const cur = plain_((pg.properties['内容'] && pg.properties['内容'].rich_text) || []);
        const jst = new Date(Date.now() + 9 * 3600000);
        const add = (cur ? '\n' : '') + '【柳楽の回答 ' + (jst.getUTCMonth() + 1) + '/' + jst.getUTCDate() + '】' + a;
        const full = (cur + add);
        const chunks = [];
        for (let i = 0; i < full.length && chunks.length < 50; i += 1900) chunks.push({ type: 'text', text: { content: full.slice(i, i + 1900) } });
        props['内容'] = { rich_text: chunks };
        props['承認'] = { checkbox: true }; props['却下'] = { checkbox: false };
      } else throw new Error('不明な操作です: ' + action);
      await patchPage_(id, { properties: props }, '提案の保存に失敗しました');
      return { ok: true };
    },

    async deleteTask(taskId) {
      await fetchPageOf_(taskId, 'task', 'DB_TASK のタスク');
      await patchPage_(taskId, { archived: true }, 'タスクの削除に失敗しました');
      return { ok: true };
    },

    /* 書いてよいキー: setupDone / closeDone / club / clubStart / clubEnd / shukkin。ページが無い日は作らない */
    async updateJournalDay(date, patch) {
      assertYmd_(date, 'date');
      patch = patch || {};
      const pageId = await journalPageId_(date);
      if (!pageId) throw new Error(date + ' の Daily Journaling ページがまだありません（セットアップちゃんの実行前です）');
      const pg = await fetchPageOf_(pageId, 'journal', 'Daily Journaling all のページ');

      const props = {};
      if ('setupDone' in patch) props['セットアップ済'] = { checkbox: !!patch.setupDone };
      if ('closeDone' in patch) props['クローズ済']     = { checkbox: !!patch.closeDone };
      if ('club' in patch)      props['部活従事']       = patch.club ? { select: { name: String(patch.club) } } : { select: null };
      if ('shukkin' in patch) {
        const key = propNameAny_(pg.properties || {}, JOURNAL_ALIASES.shukkin);
        props[key] = { multi_select: (patch.shukkin || []).map(n => ({ name: String(n) })) };
      }
      if ('clubStart' in patch || 'clubEnd' in patch) {
        if (!patch.clubStart) {
          props['部活時間'] = { date: null };
        } else {
          const v = { start: jstIso_(date, patch.clubStart) };
          if (patch.clubEnd) v.end = jstIso_(date, patch.clubEnd);
          props['部活時間'] = { date: v };
        }
      }
      if (!Object.keys(props).length) return { ok: true };
      await patchPage_(pageId, { properties: props }, 'Notion への保存に失敗しました');
      return { ok: true };
    }
  };
  return api;
}
