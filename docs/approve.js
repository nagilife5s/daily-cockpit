/* ==========================================================================
   浮いて出る承認カード（2026-12-22）＝うでまるの吹き出し
   --------------------------------------------------------------------------
   AI が登録したタスク・予定を、ページを移らずに決める。1秒で押すボタンが決まるように、
   読むのは 種類・名前・日付 だけ。AI の案を1つ出して、よければ押すだけ（ボタンは3つまで）。
   似たものがあるときは「1つにまとめる」（書き込みの順番は worker の checkMerge）
   ・画面のうでまるがしゃべる形。広い画面はうでまるの今いる所から、狭い画面は左下に降りてきて出す
   ・ひとことと返事は決まった文から選ぶだけ。後ろの画面は暗くしない（そのまま触れる）
   ・授業のコマの時間は出さない。終わったら出る。今日の予定が読めないときも出さない
   ・「あとで」の分は、うでまるの所の「あとで」の数から、確認のページで見る（この端末に覚える。2026-12-24）
   ・通知・音・service worker は無い。コックピットを開いている間だけ
   メールや INBOX の結果を足すときは AP_SOURCES に1件足す（items と card を書く）
   index.html の後ろで読み込む（index.html の関数をそのまま使う）
   ========================================================================== */
(function () {
  var LATER_KEY = 'dc.apLater' + (IS_GAS ? '' : '.mock');
  var RELOAD_MS = 5 * 60000;
  var handled = {};      /* この画面で OK・削除したもの（書き込みが届く前に読み直しても、もう出さない） */
  var waiting = [];      /* 「元に戻す」を待っている書き込み */
  var open = null;       /* null | 'auto'（自分で出た）。「あとで」の分は、確認のページの「あとで」で見る（2026-12-24） */
  var expanded = {};
  var lastSig = '';
  var root = null;
  var reply = '', replyTimer = null;   /* うでまるの返事（少しのあいだだけ） */

  function say(text) {
    reply = text;
    clearTimeout(replyTimer);
    replyTimer = setTimeout(function () { reply = ''; renderPop(true); }, 2400);
  }
  /* 決まった文から選ぶ */
  function question(a) {
    var t = mergeTarget(a);
    if (t) return 'これ、前の「' + t.name + '」にまとめとくね？';
    return a.kubun === '補足' ? 'これ、付け足していい？' : 'これ、入れていい？';
  }

  /* ---- あとで ---- */
  function readLater() { try { return JSON.parse(localStorage.getItem(LATER_KEY) || '{}') || {}; } catch (e) { return {}; } }
  var later = readLater();
  function saveLater() { lsSetSafe(LATER_KEY, JSON.stringify(later)); }

  /* ---- 授業の時間 ---- */
  /* 今日のコマ。読めていなければ null */
  function todaySchedule() {
    var td = realToday();
    if (weekIsReal && state.week && state.weekStart === mondayOf(td) && state.week.weekStart === state.weekStart) {
      return state.week.schedule.filter(function (r) { return r.date === td; });
    }
    var d = state.days[td];
    if (d && !d.loading && !d.error) return d.schedule;
    if (weekIsReal && !d) ensureDay(td);       /* ほかの週を見ているとき */
    return null;
  }
  /* true=授業中 / false=授業中でない / null=分からない */
  function lessonNow() {
    var list = todaySchedule();
    if (!list) return null;
    var now = jstNowMinutes();
    return list.some(function (rec) {
      if (rec.excluded) return false;
      var c = classify(rec);
      if (c.hidden || !c.runs.length) return false;
      return lessonSpans(rec, c).some(function (s) { return now >= s.start && now < s.end; });
    });
  }

  /* ---- 似たタスク（名前の近さ） ---- */
  function norm(s) {
    return String(s || '').normalize('NFKC').replace(/^[^|]{1,6}\|/, '').toLowerCase()
      .replace(/(する|します|させる|してもらう)$/, '').replace(/[\s・、。「」()【】:]/g, '').replace(/[のをにはがでと]/g, '');
  }
  function grams(s) { var g = {}; for (var i = 0; i < s.length - 1; i++) g[s.slice(i, i + 2)] = 1; return g; }
  function nums(s) { return (String(s).normalize('NFKC').match(/\d+/g) || []).join(','); }
  function likeness(a, b) {
    var A = Object.keys(grams(norm(a))), B = grams(norm(b)), nb = Object.keys(B).length;
    if (!A.length || !nb) return 0;
    var na = nums(a), n2 = nums(b);
    if (na && n2 && na !== n2) return 0;       /* 「2月分」と「3月分」は別 */
    return 2 * A.filter(function (k) { return B[k]; }).length / (A.length + nb);
  }
  /* 「〇〇の…」の〇〇が違う（相手の学校や部屋が違う）ものは、名前が近くてもまとめる案を出さない */
  function otherTarget(a, b) {
    var head = function (s) { var m = String(s).normalize('NFKC').replace(/^[^|]{1,6}\|/, '').match(/^(.{1,8}?)の/); return m ? m[1] : ''; };
    var x = head(a), y = head(b);
    return !!(x && y && x.indexOf(y) < 0 && y.indexOf(x) < 0);
  }
  var NOTSAME_KEY = LATER_KEY + '.notSame';
  var notSame = (function () { try { return JSON.parse(localStorage.getItem(NOTSAME_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  var choice = {};       /* カードごとに選んだもの {date, deadline: 'old'|'new', setDate, setDeadline, projectId} */
  var picking = null;    /* 日付を選んでいるところ {id, key: 'date'|'deadline', ym: カレンダーを開いた月} */
  function pick(id) { return choice[id] || (choice[id] = {}); }
  function dayGap(x, y) { return Math.abs(Date.parse(x) - Date.parse(y)) / 86400000; }
  /* まとめる先の案を1つ。無ければ null */
  function mergeTarget(a) {
    if (a.kubun !== '新規' || notSame[a.id]) return null;
    if (a.hint && !handled[a.hint.id]) return a.hint;          /* 登録した側が書いた「まとめ先候補」が最優先 */
    /* 確認待ちの中で、あとから登録されたものは先にしない（お互いを指さない） */
    var newer = {};
    ((checks.data && checks.data.ai) || []).forEach(function (x) { if (x.created > a.created) newer[x.id] = 1; });
    var pool, min;
    if (a.db === 'task') {
      pool = DUMMY_TASKS.filter(function (t) { return t.status !== 'Done' && t.assignee !== 'AI'; });
      min = 0.5;
    } else {
      pool = ((checks.data && checks.data.events) || []).filter(function (e) { return a.date && e.date && dayGap(a.date, e.date) <= 1; });
      /* 毎日ある予定（同じ名前がいくつも並ぶ）は、まとめる案を出さない */
      var count = {};
      pool.forEach(function (e) { if (e.id !== a.id) count[e.name] = (count[e.name] || 0) + 1; });
      pool = pool.filter(function (e) { return count[e.name] < 2; });
      min = 0.6;
    }
    var best = pool.filter(function (t) { return t.id !== a.id && !handled[t.id] && !newer[t.id] && !otherTarget(a.name, t.name); })
      .map(function (t) { return { t: t, s: likeness(a.name, t.name) }; })
      .filter(function (x) { return x.s >= min; })
      .sort(function (x, y) { return y.s - x.s || (x.t.date === a.date ? -1 : y.t.date === a.date ? 1 : 0); })[0];
    return best ? best.t : null;
  }
  /* プロジェクトの候補: まとめ先や似たタスクの付け先 → 同じ頭（「引越｜」など）でいちばん多い付け先 */
  function suggestPj(a) {
    var choices = {};
    pjChoices().forEach(function (p) { choices[p.id] = 1; });
    var alike = DUMMY_TASKS.filter(function (t) { return t.id !== a.id && likeness(a.name, t.name) >= 0.5; });
    var hit = alike.map(function (t) { return (t.projectIds || [])[0]; }).filter(function (id) { return choices[id]; })[0];
    if (!hit) {
      var m = String(a.name || '').match(/^([^｜|]{1,6})[｜|]/), count = {};
      if (m) DUMMY_TASKS.forEach(function (t) {
        var id = (t.projectIds || [])[0];
        if (id && choices[id] && t.id !== a.id && String(t.name).indexOf(m[0]) === 0) count[id] = (count[id] || 0) + 1;
      });
      hit = Object.keys(count).sort(function (x, y) { return count[y] - count[x]; })[0];
    }
    return hit || '';
  }
  /* 押したときに付けるプロジェクト（選んでいなければ案のまま） */
  function pjValue(a) { var c = pick(a.id); return c.projectId !== undefined ? c.projectId : suggestPj(a); }
  function pjLine(a) {
    var sel = document.createElement('select');
    sel.className = 'ap-pj';
    sel.setAttribute('aria-label', 'プロジェクト');
    [{ id: '', name: 'プロジェクトなし' }].concat(pjChoices().sort(function (x, y) { return x.name.localeCompare(y.name, 'ja'); })
      .map(function (p) { return { id: p.id, name: p.name + 'に入れるね' }; })).forEach(function (p) {
      var o = document.createElement('option'); o.value = p.id; o.textContent = p.name; sel.appendChild(o);
    });
    sel.value = pjValue(a);
    sel.addEventListener('change', function () { pick(a.id).projectId = sel.value; sel.blur(); redraw(); });
    var wrap = el('label', 'ap-pjwrap');
    wrap.appendChild(sel); wrap.appendChild(icon('ap-caret', 'caret'));
    return wrap;
  }

  /* ---- 本文。出典と録音の行は見せない（Notion には残る） ---- */
  function shown(lines) {
    return (lines || []).join('\n').split('\n').filter(function (t) { return !/^\s*(出典|録音\s*[:：])/.test(t); })
      .map(function (t) { return String(t).replace(/^（録音より[^）]*）\s*/, ''); }).filter(Boolean);
  }
  function addedLines(a) {
    var p = a.kubun === '補足' ? ckUndoPairs(a) : [];
    return shown(p.length ? p.map(function (x) { return x.text; }) : a.lines);
  }
  /* はじめから見せる分（やること・終わり、または概要・足された行）と、「⋯」に回す分 */
  function bodyParts(a, target) {
    var first = [], rest = [];
    shown(String(a.content || '').split('\n')).forEach(function (line) {
      var m = line.match(/^\s*(やること|終わり)\s*[:：]\s*(.*)$/);
      if (m) first.push({ label: m[1], text: m[2] }); else rest.push(line);
    });
    if (!first.length && rest.length) first.push({ label: '', text: rest.shift() });
    if (a.summary) first.push({ label: '', text: a.summary });
    var add = addedLines(a);
    if (a.kubun === '補足' && add.length) first.push({ label: '＋', text: add[add.length - 1] });
    else if (!first.length && add.length) first.push({ label: '', text: add[0] });
    var used = first.map(function (x) { return x.text; });
    rest = rest.concat(add.filter(function (t) { return used.indexOf(t) < 0; }));
    if (target && first.length && first[0].label !== '＋') first.unshift({ label: '＋', text: '' });
    return { first: first, rest: rest };
  }

  /* ---- 日付を変える ---- */
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function setKey(key) { return key === 'date' ? 'setDate' : 'setDeadline'; }
  /* カードに出ている日付（選び直した値 → 新しい方 → まとめる先） */
  function effective(a, target, key) {
    var c = pick(a.id);
    if (has(c, setKey(key))) return c[setKey(key)];
    return a[key] || (target && target[key]) || '';
  }
  function timeOf(a, target) {
    if (a.db === 'task') return '';
    var base = target && (pick(a.id).date || 'old') === 'old' && target.date ? target : a;
    return base.time || '';
  }
  function dayText(d) { return (d === realToday() ? '今日 ' : '') + mdw(d); }
  function choose(a, key, value) {
    pick(a.id)[setKey(key)] = value;
    picking = null;
    redraw();
  }
  function togglePicker(a, key) {
    picking = picking && picking.id === a.id && picking.key === key ? null : { id: a.id, key: key, ym: '' };
    redraw();
  }
  function chip(a, target, key) {
    var v = effective(a, target, key);
    var label = key === 'date' ? '日付' : '締め切り';
    if (key === 'deadline' && !v) {
      var add = apBtn('＋締め切り', 'ap-adddl', function () { togglePicker(a, key); });
      add.setAttribute('aria-expanded', String(!!(picking && picking.id === a.id && picking.key === key)));
      return add;
    }
    var b = apBtn('', 'ap-chip ' + key, function () { togglePicker(a, key); });
    var text = v ? dayText(v) + (key === 'date' && timeOf(a, target) ? ' ' + timeOf(a, target) : '') : '日付なし';
    if (key === 'deadline') text += 'まで';
    b.appendChild(icon('ap-ci', key === 'date' ? 'nagi' : 'flag'));
    b.appendChild(el('span', null, text));
    b.appendChild(icon('ap-caret', 'caret'));
    b.setAttribute('aria-label', label + ' ' + text + '（押すと変えられます）');
    b.setAttribute('aria-expanded', String(!!(picking && picking.id === a.id && picking.key === key)));
    b.title = label + 'を変える';
    return b;
  }
  function picker(a, target) {
    var key = picking.key, today = realToday(), now = effective(a, target, key);
    var box = el('div', 'ap-picker');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', key === 'date' ? '日付を選ぶ' : '締め切りを選ぶ');
    box.appendChild(el('div', 'ap-small', key === 'date' ? '日付' : '締め切り'));
    var row = el('div', 'ap-quick');
    var quick = function (label, value) {
      var b = apBtn(label, value && value === now ? 'on' : '', function () { choose(a, key, value); });
      if (value) b.title = mdw(value);
      row.appendChild(b);
    };
    quick('今日', today);
    quick('明日', addDays(today, 1));
    /* カレンダーは、どの画面とも同じ部品（datepick.js。月曜始まり）で開く（2026-12-31） */
    var cal = apBtn('カレンダー', '', function () {
      ownCal = true;
      DP.open({ anchor: cal, onClose: function () { ownCal = false; }, value: now || null, title: key === 'date' ? '日付' : '締め切り', name: a.name || '',
        onPick: function (d) { if (d) choose(a, key, d); } });
    });
    cal.setAttribute('aria-haspopup', 'dialog');
    row.appendChild(cal);
    if (!(a.db !== 'task' && key === 'date')) quick('日付なし', '');   /* 予定は日付を消すと時刻も消えるので出さない */
    box.appendChild(row);
    return box;
  }
  function calendar(a, key, now) {
    var ym = picking.ym, today = realToday();
    var box = el('div', 'ap-cal');
    var nav = el('div', 'ap-calnav');
    var move = function (label, n, name) {
      var b = apBtn(label, '', function () { picking.ym = addMonthsYm(ym, n); redraw(); });
      b.setAttribute('aria-label', name);
      return b;
    };
    nav.appendChild(move('‹', -1, '前の月'));
    nav.appendChild(el('b', null, (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月'));
    nav.appendChild(move('›', 1, '次の月'));
    box.appendChild(nav);
    var grid = el('div', 'ap-grid');
    var weekend = function (i) { return i % 7 === 5 ? ' sat' : i % 7 === 6 ? ' sun' : ''; };
    ['月', '火', '水', '木', '金', '土', '日'].forEach(function (w, i) { grid.appendChild(el('span', 'ap-dow' + weekend(i), w)); });
    var d = mondayOfStrict(ym + '-01');
    for (var i = 0; i < 42; i++, d = addDays(d, 1)) {
      if (i % 7 === 0 && d.slice(0, 7) > ym) break;
      (function (dd) {
        var b = apBtn(String(+dd.slice(8, 10)), 'ap-day' + weekend(i) + (dd.slice(0, 7) !== ym ? ' out' : '') + (dd === today ? ' today' : '') + (dd === now ? ' on' : ''),
          function () { choose(a, key, dd); });
        b.setAttribute('aria-label', mdw(dd));
        grid.appendChild(b);
      })(d);
    }
    box.appendChild(grid);
    return box;
  }

  /* ---- 書き込み（5秒のあいだ「元に戻す」で取り消せる） ---- */
  function settle(job) {
    var i = waiting.indexOf(job);
    if (i < 0) return;
    waiting.splice(i, 1);
    clearTimeout(job.timer);
    var failed = false;
    var p = checkWrite(job.fn, job.args, function () { failed = true; delete handled[job.id]; checkUnhide(job.id); });
    if (job.then && p && p.then) p.then(function () { if (!failed) job.then(); });
  }
  function act(a, fn, args, msg, word, opts) {
    opts = opts || {};
    say(word);
    var job = { id: a.id, fn: fn, args: args, then: opts.then };
    handled[a.id] = true; checks.hidden[a.id] = true;
    delete later[a.id]; saveLater();
    job.timer = setTimeout(function () { settle(job); }, 5000);
    waiting.push(job);
    refreshChecksView();
    showToast(msg, function () {
      var i = waiting.indexOf(job);
      if (i < 0) return;
      waiting.splice(i, 1); clearTimeout(job.timer);
      delete handled[a.id]; delete checks.hidden[a.id];
      reply = '';
      if (opts.undo) opts.undo();
      refreshChecksView();
    });
  }
  function refreshChecksView() {
    syncCheckBadge();                            /* 中で tick も走る */
    if (state.mode === 'check') renderCheckTab();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') waiting.slice().forEach(settle);
  });
  window.addEventListener('pagehide', function () { waiting.slice().forEach(settle); });

  /* ---- カード（タスク・予定） ---- */
  /* 左の大きい印。形と文字で分かるようにする（色だけに頼らない） */
  var ICON = {
    task: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7.5 12.5l3.2 3.2 6-6.6"/></svg>',
    nagi: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 2.8v4M16 2.8v4"/><rect x="7" y="13" width="4" height="4" fill="currentColor"/></svg>',
    add: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z"/><path d="M14 6.500l3.500 3.500"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5L4 10l5 5M4 10h10a6 6 0 010 12h-2"/></svg>',
    differ: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h14M16 4L8 20"/></svg>',
    merge: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v3c0 4 7 4 7 8v5M19 4v3c0 4-7 4-7 8M8.5 16.5L12 20l3.5-3.5"/></svg>',
    flag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 5h12l-2.5 4L17 13H5"/></svg>',
    caret: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
  };
  function icon(cls, name, label) {
    var e = el('span', cls);
    e.innerHTML = ICON[name];
    if (label) { e.setAttribute('role', 'img'); e.setAttribute('aria-label', label); e.title = label; }
    return e;
  }
  /* 新しい方と前の方で食い違う日付。どちらも入っているときだけ */
  function conflicts(a, t) {
    var out = [];
    var f = function (x) { return x.date ? mdw(x.date) + (a.db !== 'task' && x.time ? ' ' + x.time : '') : ''; };
    if (a.date && t.date && f(a) !== f(t)) out.push({ key: 'date', label: '日付', old: f(t), neu: f(a) });
    if (a.db === 'task' && a.deadline && t.deadline && a.deadline !== t.deadline) out.push({ key: 'deadline', label: '締め切り', old: mdw(t.deadline), neu: mdw(a.deadline) });
    return out;
  }
  function chooser(a, c) {
    var custom = has(pick(a.id), setKey(c.key));
    var row = el('div', 'ap-choose');
    row.appendChild(el('span', 'ap-small', c.label));
    [['old', c.old, '前から'], ['new', c.neu, '新しい']].forEach(function (o) {
      var on = !custom && (pick(a.id)[c.key] || 'old') === o[0];
      var b = apBtn('', 'ap-seg' + (on ? ' on' : ''), function () { pick(a.id)[c.key] = o[0]; delete pick(a.id)[setKey(c.key)]; picking = null; redraw(); });
      b.appendChild(el('b', null, o[1])); b.appendChild(el('span', null, o[2]));
      b.setAttribute('aria-pressed', String(on));
      row.appendChild(b);
    });
    var v = pick(a.id)[setKey(c.key)];
    var other = apBtn('', 'ap-seg' + (custom ? ' on' : ''), function () { togglePicker(a, c.key); });
    other.appendChild(el('b', null, custom ? (v ? mdw(v) : 'なし') : '▾'));
    other.appendChild(el('span', null, 'ほかの日'));
    other.setAttribute('aria-pressed', String(custom));
    row.appendChild(other);
    return row;
  }
  function localTask(id) { return DUMMY_TASKS.filter(function (t) { return t.id === id; })[0]; }
  function ok(a) {
    var item = { db: a.db, id: a.id }, t = localTask(a.id), c = pick(a.id), opts = {};
    var before = t && { projectIds: t.projectIds, date: t.date, deadline: t.deadline };
    var pj = a.db === 'task' && !(a.projectIds || []).length ? pjValue(a) : '';
    if (pj) item.projectId = pj;
    if (has(c, 'setDate') && c.setDate !== (a.date || '')) item.date = c.setDate || null;
    if (a.db === 'task' && has(c, 'setDeadline') && c.setDeadline !== (a.deadline || '')) item.deadline = c.setDeadline || null;
    var dated = has(item, 'date') || has(item, 'deadline');
    if (t && (pj || dated)) {
      if (pj) t.projectIds = [pj];
      if (has(item, 'date')) { t.date = item.date; t.period = null; t.time = null; }
      if (has(item, 'deadline')) t.deadline = item.deadline;
      rerenderTasks();
      opts.undo = function () {
        t.projectIds = before.projectIds; t.date = before.date; t.deadline = before.deadline;
        rerenderTasks(); loadWeek(state.weekStart, { quiet: true });
      };
    }
    if (dated) opts.then = function () { loadWeek(state.weekStart, { quiet: true }); };
    var also = [dated ? '日付' : '', pj ? 'プロジェクト' : ''].filter(Boolean).join('と');
    act(a, 'checkAck', [[item]], also ? 'OK・' + also + 'も保存します' : 'OKにしました', '入れといたよ', opts);
  }
  function merge(a, target) {
    var c = pick(a.id);
    var o = { date: c.date || 'old', deadline: c.deadline || 'old' };
    if (has(c, 'setDate')) o.setDate = c.setDate;
    if (a.db === 'task' && has(c, 'setDeadline')) o.setDeadline = c.setDeadline;
    if (a.db === 'task' && !(target.projectIds || []).length && !(a.projectIds || []).length) {
      var pj = pjValue(a);
      if (pj) o.projectId = pj;
    }
    act(a, 'checkMerge', [a.db, a.id, target.id, o], '「' + target.name + '」にまとめました', 'まとめといたよ',
      { then: function () { loadChecks(true); loadWeek(state.weekStart, { quiet: true }); } });
  }
  function checkCard(a) {
    var target = mergeTarget(a);
    var open_ = !!expanded[a.id];
    var card = el('div', 'ap-card ' + (a.db === 'task' ? 'task' : 'event') + (open_ ? ' full' : ''));
    card.dataset.id = a.id;
    card.appendChild(icon('ap-kind', a.db === 'task' ? 'task' : 'nagi', a.db === 'task' ? 'タスク' : '予定'));
    var body = el('div', 'ap-body');
    var top = el('div', 'ap-top');
    top.appendChild(icon('ap-mark', a.kubun === '補足' ? 'pen' : 'add', a.kubun));
    top.appendChild(el('b', null, a.name || '（名前なし）'));
    var more = apBtn(open_ ? '▴' : '⋯', 'ap-more', function () { expanded[a.id] = !expanded[a.id]; redraw(); });
    more.setAttribute('aria-label', 'くわしく'); more.title = 'くわしく';
    more.setAttribute('aria-expanded', String(open_));
    top.appendChild(more);
    body.appendChild(top);

    /* 日付と締め切り。まとめる先と食い違うものは、下の選ぶ欄に出す */
    var clash = target ? conflicts(a, target) : [];
    var clashed = function (key) { return clash.some(function (c) { return c.key === key; }); };
    var dates = el('div', 'ap-dates');
    if (!clashed('date')) dates.appendChild(chip(a, target, 'date'));
    if (a.db === 'task' && !clashed('deadline')) dates.appendChild(chip(a, target, 'deadline'));
    clash.forEach(function (c) { body.appendChild(chooser(a, c)); });
    body.appendChild(dates);
    card.appendChild(body);
    if (picking && picking.id === a.id) card.appendChild(picker(a, target));

    var parts = bodyParts(a, target);
    var text = el('div', 'ap-text');
    var plus = false;
    parts.first.forEach(function (x) {
      if (x.label === '＋' && !x.text) { plus = true; return; }
      var line = el('div', 'ap-row');
      if (x.label) line.appendChild(el('span', 'ap-key', x.label));
      line.appendChild(el('span', 'ap-val', x.text));
      text.appendChild(line);
    });
    if (plus && text.firstChild) text.insertBefore(el('div', 'ap-small', '＋ 足される中身'), text.firstChild);
    if (text.firstChild) card.appendChild(text);

    if (a.db === 'task' && !(a.projectIds || []).length && !(target && (target.projectIds || []).length)) {
      var pjRow = el('div', 'ap-wide'); pjRow.appendChild(pjLine(a)); card.appendChild(pjRow);
    }

    if (open_) {
      var d = el('div', 'ap-detail');
      var more_ = parts.rest.slice();
      if (target) more_.push('まとめ先：' + target.name + (target.date ? '（' + mdw(target.date) + '）' : ''));
      d.textContent = more_.join('\n');
      if ((a.projectIds || []).length && a.db === 'task') { d.appendChild(document.createTextNode('\n')); d.appendChild(pjPicker(a)); }
      if (a.url) {
        var link = ckOpenLink(a.url); link.textContent = 'Notionで開く';
        d.appendChild(document.createTextNode('\n')); d.appendChild(link);
      }
      card.appendChild(d);
    }

    /* 消す方は左の端、OK は右の端（押し間違えないように離す） */
    var row = el('div', 'ap-acts');
    var add = function (b) { if (b) row.appendChild(b); };
    var put = function () {
      return !later[a.id] ? iconBtn('clock', 'あとで', 'later', function () { later[a.id] = 1; saveLater(); picking = null; say('あとでね'); redraw(); }, 'あとで') : null;
    };
    var okBtn = function () { return iconBtn('check', 'OK', 'pri main', function () { ok(a); }, 'OK'); };
    if (target) {
      add(iconBtn('differ', '別のもの（まとめない）', 'side', function () { notSame[a.id] = 1; lsSetSafe(NOTSAME_KEY, JSON.stringify(notSame)); say('わかった、別だね'); redraw(); }, '別のもの'));
      add(put());
      var m = iconBtn('merge', '1つにまとめる', 'pri main', function () { merge(a, target); });
      m.appendChild(el('span', null, 'まとめる'));
      add(m);
    } else if (a.kubun === '補足') {
      /* 補足は、ページを消すと元からあったタスクまで消える。足した行だけを取り消す */
      var pairs = ckUndoPairs(a);
      if (pairs.length) add(iconBtn('undo', '取り消す（足した行だけ）', 'side warn', function () {
        act(a, 'checkUndoSupplement', [a.db, a.id, [].concat.apply([], pairs.map(function (p) { return p.ids; }))], '補足を取り消しました', '元に戻しといたよ');
      }, '取り消す'));
      add(put());
      add(okBtn());
    } else {
      add(iconBtn('trash', '削除', 'side warn', function () { act(a, 'checkTrash', [a.db, a.id], '「' + a.name + '」を削除しました', '消しといたよ'); }, '削除'));
      add(put());
      add(okBtn());
    }
    card.appendChild(row);
    return card;
  }
  function apBtn(label, cls, fn) {
    var b = el('button', 'ap-btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  /* 絵と短い言葉のボタン（2026-12-24 言葉を添えた。絵だけだと指では意味が分からない） */
  function iconBtn(name, label, cls, fn, word) {
    var b = apBtn('', 'ap-ib ' + cls, fn);
    b.appendChild(icon('ap-bi', name));
    if (word) b.appendChild(el('span', 'ap-bw', word));
    b.setAttribute('aria-label', label); b.title = label;
    return b;
  }

  /* ---- 出すものの一覧 ---- */
  var AP_SOURCES = [
    { items: function () { return checks.data ? checks.data.ai : []; }, card: checkCard, line: question }
  ];
  function all() {
    var out = [];
    AP_SOURCES.forEach(function (src) {
      src.items().forEach(function (it) { if (!handled[it.id] && !checks.hidden[it.id]) out.push({ it: it, src: src }); });
    });
    return out;
  }

  /* ---- 画面 ---- */
  function otherDialog() {
    return $all('[role="dialog"]:not(.ap-pop), .te-wrap, .dc-settings-back, #gtd-root .dlg, .g-shade, #month-root .mc-detail')
      .some(function (e) {
        if (ownCal && e.classList.contains('dp-pop')) return false;                             /* このカードから開いたカレンダー */
        if (e.classList.contains('mc-detail') && getComputedStyle(e).position !== 'fixed') return false;   /* 横に並ぶ日の欄は重ならない */
        return e.getClientRects().length > 0;
      });
  }
  /* ほかの画面が開いたら、すぐに引っ込める。閉じたら、同じカードを同じ所にすぐ出す（2026-12-31。前は3秒ごとの見直しまで、一覧にかぶさっていた）。
     答えたことにはしない（open・later・handled は触らない） */
  var ownCal = false, coverT = 0;
  function cover() {
    coverT = 0;
    if (!open && !reply) return;
    var hide = otherDialog();
    if (hide === root.hidden) return;
    root.hidden = hide;
    if (!hide) renderPop();                      /* 隠れている間は場所を測れないので、置き直す */
  }
  function coverSoon() { if (!coverT) coverT = setTimeout(cover, 0); }
  function busy() {
    return document.visibilityState !== 'visible' || state.mode === 'check' || quietBusy() ||
      otherDialog();   /* ほかの画面が出ている間は重ねない */
  }
  /* 広い画面は浮いているうでまる本人から。それ以外は左下に立ち絵を出して、そこから */
  function place() {
    var box = root.querySelector('.ap-box');
    document.body.classList.remove('ap-stand');
    if (!box) return;
    var pop = box.querySelector('.ap-pop'), stand = box.querySelector('.ap-stand-img');
    var W = document.documentElement.clientWidth, H = window.innerHeight;
    var u = $('#ude'), r = u && u.classList.contains('float') ? u.getBoundingClientRect() : null;
    if (r && r.width) stand.hidden = true;
    else {
      stand.hidden = false;
      document.body.classList.add('ap-stand');       /* 上のうでまるは隠す（2人にしない） */
      var tabs = $('#tabs'), t = tabs ? tabs.getBoundingClientRect() : null;
      var foot = t && t.height && t.top > H / 2 ? H - t.top : 0;
      stand.style.left = '12px'; stand.style.bottom = (foot + 8) + 'px';
      r = stand.getBoundingClientRect();
    }
    var nb = $('#ude-n');
    if (stand.hidden && nb && !nb.hidden) r = { top: r.top - 48, bottom: r.bottom, left: r.left, width: r.width };   /* うでまるの上の3つの数は隠さない */
    var w = Math.min(420, W - 16);
    var left = Math.max(8, Math.min(W - w - 8, r.left - 8));
    var above = r.top - 22, below = H - r.bottom - 22;
    var up = above >= 360 || above >= below;
    pop.style.width = w + 'px'; pop.style.left = left + 'px';
    pop.style.maxHeight = Math.max(160, up ? above : below) + 'px';
    pop.style.top = up ? 'auto' : (r.bottom + 14) + 'px';
    pop.style.bottom = up ? (H - r.top + 14) + 'px' : 'auto';
    var tail = box.querySelector('.ap-tail');
    tail.style.left = Math.max(left + 14, Math.min(left + w - 28, r.left + r.width / 2 - 7)) + 'px';
    tail.style.top = (up ? r.top - 22 : r.bottom + 7) + 'px';
  }
  /* カードの中を押したとき。吹き出しと、確認のページ（同じカードを出している）の両方を描き直す */
  function redraw() {
    renderPop(true);
    checkNumbers();
    if (state.mode === 'check') renderCheckTab();
  }
  function renderPop(force) {
    var list = all();
    var fresh = list.filter(function (x) { return !later[x.it.id]; });
    var show = open === 'auto' ? fresh.slice(0, 1) : [];
    if (open && !show.length) { open = null; }

    var talking = !open && !!reply;   /* カードが無いときは、返事だけの吹き出し */
    var sig = open ? JSON.stringify([open, reply, fresh.length, show.map(function (x) {
      return [x.it, !!expanded[x.it.id], choice[x.it.id], !!notSame[x.it.id], picking];
    }), DUMMY_TASKS.length]) : reply;
    if (!force && sig === lastSig) { place(); return; }
    lastSig = sig;
    var keep = root.querySelector('.ap-pop'), top = keep ? keep.scrollTop : 0;
    var wasOpen = !!keep;
    root.textContent = '';
    document.body.classList.toggle('ap-open', !!open || talking);
    if (!open && !talking) { document.body.classList.remove('ap-stand'); return; }
    var box = el('div', 'ap-box');
    var pop = el('div', 'ap-pop' + (wasOpen ? '' : ' in'));
    var head = el('div', 'ap-head');
    if (talking) {
      pop.classList.add('talk');
      head.appendChild(el('span', 'ap-line', reply));
    } else {
      pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'うでまるからの確認');
      var words = el('div', 'ap-words');
      if (reply) words.appendChild(el('div', 'ap-reply', reply));
      words.appendChild(el('div', 'ap-line', show[0].src.line(show[0].it)));
      var n = fresh.length;
      head.appendChild(words);
      var side = el('div', 'ap-side');
      if (n > 1) side.appendChild(el('span', 'ap-count', 'あと' + n + '件'));
      side.appendChild(apBtn('全部あとで', 'ap-all', close));
      head.appendChild(side);
    }
    head.setAttribute('aria-live', 'polite');
    pop.appendChild(head);
    show.forEach(function (x) { pop.appendChild(x.src.card(x.it)); });
    var stand = el('img', 'ap-stand-img'); stand.src = 'chara/udemaru.jpg'; stand.alt = 'うでまる';
    box.appendChild(pop); box.appendChild(el('div', 'ap-tail')); box.appendChild(stand);
    root.appendChild(box);
    pop.scrollTop = top;
    place();
  }
  function close() {
    if (open === 'auto') { all().forEach(function (x) { later[x.it.id] = 1; }); saveLater(); say('あとでね'); }
    open = null; renderPop(); checkNumbers();
  }
  function tick() {
    if (!root) return;
    if (checks.data) {
      /* もう一覧にないものは「あとで」から外す */
      var ids = {};
      AP_SOURCES.forEach(function (s) { s.items().forEach(function (it) { ids[it.id] = 1; }); });
      Object.keys(later).forEach(function (id) { if (!ids[id]) { delete later[id]; saveLater(); } });
      /* 済ませた印も、一覧から消えたら外す。あとで AI が同じ物をもう一度出したら、また見えるように */
      Object.keys(handled).forEach(function (id) { if (!ids[id] && !waiting.some(function (j) { return j.id === id; })) delete handled[id]; });
    }
    var lesson = lessonNow();
    if (lesson !== false) reply = '';
    if (open === 'auto' && (lesson !== false || state.mode === 'check')) open = null;   /* 授業が始まったら引っ込める */
    root.hidden = otherDialog();                               /* 後から開いた画面の上には重ねない */
    if (!open && lesson === false && !busy() && all().some(function (x) { return !later[x.it.id]; })) open = 'auto';
    if (open && root.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    renderPop();
  }

  var css = document.createElement('style');
  css.textContent = [
    '.ap-pop{position:fixed;z-index:190;overflow:auto;overscroll-behavior:contain;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:16px;box-shadow:0 14px 44px rgba(20,26,32,.34);padding:12px 14px;box-sizing:border-box}',
    '.ap-pop.talk{width:max-content!important;max-width:calc(100vw - 16px)}',
    '.ap-pop.in{animation:ap-in .3s cubic-bezier(.2,1.5,.4,1)}',
    '@keyframes ap-in{from{transform:translateY(16px) scale(.94);opacity:0}}',
    '@media(prefers-reduced-motion:reduce){.ap-pop.in{animation:none}}',
    '.ap-tail{position:fixed;z-index:189;width:14px;height:14px;background:var(--card);border:1px solid var(--line);transform:rotate(45deg);box-shadow:0 6px 16px rgba(20,26,32,.2)}',
    '.ap-stand-img{position:fixed;z-index:190;width:56px;height:56px;border-radius:12px;object-fit:cover;box-shadow:0 8px 18px -8px rgba(34,51,72,.55)}',
    '.ap-stand-img[hidden]{display:none}',
    'body.ap-open #ude-say{visibility:hidden}',
    'body.ap-stand #ude{visibility:hidden}',
    '.ap-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
    '.ap-line{font-weight:700;font-size:14.5px;line-height:1.45;word-break:auto-phrase}',
    '.ap-reply,.ap-count{font-size:11px;color:var(--ink-3)}',
    '.ap-card{display:grid;grid-template-columns:40px minmax(0,1fr);column-gap:10px;margin-top:8px;text-align:left}',
    '.ap-card.task{--kc:var(--c-events)}',
    '.ap-card.event{--kc:var(--c-trip)}',
    '.ap-kind{display:flex;align-items:center;justify-content:center;border-left:5px solid var(--kc);border-radius:8px;background:color-mix(in oklch,var(--kc) 13%,var(--card));color:var(--kc);align-self:stretch;min-height:48px}',
    '.ap-kind svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.ap-body{min-width:0;padding:2px 0}',
    '.ap-top{display:flex;gap:6px;align-items:flex-start;overflow-wrap:anywhere}',
    '.ap-top b{flex:1;font-size:16px;line-height:1.4;word-break:auto-phrase}',
    '.ap-mark{flex:none;width:16px;height:16px;margin-top:3px;color:var(--ink-3)}',
    '.ap-mark svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}',
    '.ap-dates{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px}',
    '.ap-dates:empty{display:none}',
    '.ap-btn.ap-chip{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:9px;color:var(--ink)}',
    '.ap-card.event .ap-btn.ap-chip.date{font-size:16px;font-weight:800}',
    '.ap-btn.ap-chip.deadline{color:var(--c-leave)}',
    '.ap-btn.ap-adddl{border-style:dashed;color:var(--ink-3);font-size:11px;padding:4px 9px}',
    '.ap-ci,.ap-caret,.ap-bi{display:inline-flex;flex:none}',
    '.ap-ci svg,.ap-caret svg,.ap-bi svg{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}',
    '.ap-ci svg{width:14px;height:14px;stroke-width:2}',
    '.ap-caret svg{width:12px;height:12px;stroke-width:2.6;color:var(--ink-3)}',
    '.ap-picker,.ap-text,.ap-wide,.ap-detail{grid-column:1/-1;margin-top:8px}',
    '.ap-picker{border:1px solid var(--line);border-radius:12px;padding:7px 8px 8px}',
    '.ap-quick{display:flex;flex-wrap:wrap;gap:5px;margin-top:4px}',
    '.ap-quick .ap-btn{padding:7px 10px;font-size:12px}',
    '.ap-quick .ap-btn.on{border-color:var(--c-events);background:color-mix(in oklch,var(--c-events) 12%,var(--card));color:var(--ink)}',
    '.ap-cal{margin-top:7px}',
    '.ap-calnav{display:flex;align-items:center;justify-content:space-between;font-size:13px}',
    '.ap-calnav .ap-btn{padding:2px 14px;font-size:16px}',
    '.ap-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-top:5px;text-align:center}',
    '.ap-dow{font-size:10px;color:var(--ink-3)}',
    '.ap-btn.ap-day{border:0;border-radius:8px;padding:6px 0;color:var(--ink)}',
    '.ap-btn.ap-day.out{color:var(--ink-3);opacity:.55}',
    /* 土曜は青、日曜は赤。今日の枠は文字の色にして、土曜の青と紛れないようにする */
    '.ap-dow.sat,.ap-btn.ap-day.sat{color:#1f5fe0}',
    '.ap-dow.sun,.ap-btn.ap-day.sun{color:#d32f2f}',
    '[data-theme="dark"] .ap-dow.sat,[data-theme="dark"] .ap-btn.ap-day.sat{color:#82aaff}',
    '[data-theme="dark"] .ap-dow.sun,[data-theme="dark"] .ap-btn.ap-day.sun{color:#ff8a80}',
    '.ap-btn.ap-day.today{box-shadow:inset 0 0 0 1.5px var(--ink)}',
    '.ap-btn.ap-day.on{background:var(--c-events);opacity:1}',
    '.ap-btn.ap-day.on,[data-theme="dark"] .ap-btn.ap-day.on{color:#fff}',
    '.ap-text{font-size:12.5px;line-height:1.5;color:var(--ink-2)}',
    '.ap-row{display:flex;gap:7px;margin-top:2px}',
    '.ap-key{flex:none;min-width:3.6em;font-size:11px;color:var(--ink-3);line-height:1.7}',
    /* やること・終わりは最後まで出す（長いときはカードの中で送る。2026-12-23） */
    '.ap-val{min-width:0;overflow-wrap:anywhere;white-space:pre-wrap}',
    '.ap-small{font-size:11px;color:var(--ink-3)}',
    '.ap-choose{display:flex;align-items:center;gap:6px;margin-top:7px;flex-wrap:wrap}',
    '.ap-btn.ap-seg{display:flex;flex-direction:column;align-items:center;line-height:1.25;padding:4px 10px;border-radius:10px;border-width:2px}',
    '.ap-btn.ap-seg span{font-size:10px;font-weight:600;color:var(--ink-3)}',
    '.ap-btn.ap-seg.on{border-color:var(--c-events);background:color-mix(in oklch,var(--c-events) 12%,var(--card));color:var(--ink)}',
    '.ap-pjwrap{display:inline-flex;align-items:center;gap:4px;max-width:100%;cursor:pointer}',
    '.ap-pjwrap .ap-caret{pointer-events:none}',
    '.ap-pj{min-width:0;max-width:100%;border:0;background:transparent;color:var(--ink-3);font:12px var(--font);padding:4px 0;-webkit-appearance:none;appearance:none;field-sizing:content;cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px}',
    '.ap-btn{font:600 12.5px var(--font);border:1px solid var(--line);background:var(--card);color:var(--ink-2);border-radius:999px;padding:6px 13px;cursor:pointer}',
    '.ap-btn.pri{background:var(--c-events);border-color:var(--c-events);color:#fff}',
    '.ap-btn.warn{color:var(--c-leave)}',
    '.ap-btn.ap-more{flex:none;border:0;background:none;color:var(--ink-3);padding:0 2px;font-size:16px;line-height:1.2}',
    'body.touch .ap-btn.ap-more{min-width:40px;min-height:36px;margin:-6px -6px 0 0;font-size:20px}',
    /* ボタンの列は、中身が長くても下に残す */
    '.ap-acts{grid-column:1/-1;display:flex;align-items:center;gap:10px;margin-top:4px;padding:8px 0 10px;position:sticky;bottom:-12px;margin-bottom:-10px;background:var(--card);z-index:1}',
    '.ap-btn.ap-ib{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:46px;padding:0 12px;white-space:nowrap}',
    '.ap-bi svg{width:22px;height:22px;stroke-width:2}',
    '.ap-btn.side{flex:none;margin-right:auto}',
    '.ap-btn.later{flex:none;margin-left:auto}',
    '.ap-btn.main{flex:0 1 46%;font-size:14px;font-weight:800}',
    '.ap-btn.main .ap-bi svg{width:28px;height:28px;stroke-width:3}',
    '.ap-detail{border-top:1px dashed var(--line);padding-top:7px;font-size:12px;color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere}',
    '.ap-side{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:2px}',
    '.ap-btn.ap-all{border:0;background:none;color:var(--ink-3);font-size:11px;padding:0;text-decoration:underline}',
    'body.ap-stand #ude .ude-n{visibility:visible}',
    'body.ap-open .toast{z-index:195;bottom:auto;top:calc(10px + env(safe-area-inset-top,0px))}'
  ].join('\n');
  document.head.appendChild(css);

  root = el('div'); root.id = 'ap-root';
  /* 画面側のキー操作（矢印で日付移動など）に渡さない */
  root.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') close(); });
  document.body.appendChild(root);
  window.addEventListener('resize', place);
  new MutationObserver(coverSoon).observe(document.body, { childList: true });   /* 一覧や小窓は body のすぐ下に足される */
  document.addEventListener('click', coverSoon, true); document.addEventListener('keyup', coverSoon, true);   /* 画面の中に開く物（日の欄・タイムラインの板） */
  if ($('#ude')) new MutationObserver(place).observe($('#ude'), { attributes: true, attributeFilter: ['style', 'class'] });   /* つかんで動かしたら付いていく */
  window.AP = { card: checkCard, isLater: function (id) { return !!later[id]; }, isHandled: function (id) { return !!handled[id]; },
    hasMerge: function (a) { return !!mergeTarget(a); } };

  /* 件数が変わるたび（読み込み・OK など）に、出すかどうかを見直す */
  var origSync = syncCheckBadge;
  syncCheckBadge = function () { origSync(); tick(); };
  setInterval(tick, 3000);                       /* 授業の始まり・終わりを拾う */
  setInterval(function () {                      /* 開きっぱなしでも、新しい登録を拾う */
    if (document.visibilityState === 'visible' && !waiting.length && !open) loadChecks(true);
  }, RELOAD_MS);
  tick();
})();
