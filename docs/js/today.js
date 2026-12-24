/* --- タスクタブ --- */
/* ==========================================================================
   Today タブ（Setup / Close）— 2026-09-18 新設
   設計: daily-cockpit/設計メモ｜朝夜クローズ.md

   ねらいは「1日を開いて閉じる」を1か所に寄せること。
     Setup（朝）… 出勤区分（違っていればその場で直せる）・予定・タスクを確認する。最後に完了を押す
     Close（夜）… 実績を見ながら出勤区分を確定し、休日に部活へ出た日はここで記録する

   ★このタブが書くのは Daily Journaling all の
     セットアップ済 / クローズ済 / 出勤 / 部活従事 / 部活時間 の5つだけ。
     Journaling・行事・休暇・GTDフィードバックには触らない（持ち主が別）。
   ========================================================================== */
var SHUKKIN_OPTS = ['出勤', '出張', '年休', '特別休暇', '職免', '夏休', '弔休', '休み'];
var CLUB_OPTS = ['通常練習', '練習試合', '大会'];

/* input[type=time] の value は時も2桁の HH:MM でないと黙って空になる（起案書アプリで踏んだ罠）。
   サーバーは 'H:mm' で返してくるのでここで詰める */
function hhmm2(t) {
  if (!t) return '';
  var a = String(t).split(':');
  return ('0' + a[0]).slice(-2) + ':' + ('0' + a[1]).slice(-2);
}

function renderTodayTab() {
  var root = $('#today-root');
  if (!root) return;
  root.textContent = '';
  var date = state.selectedDate || realToday();
  ensureDay(date);
  $all('#today-seg button').forEach(function (b) {
    b.setAttribute('aria-selected', String(b.dataset.tview === state.todayView));
  });
  $('#journal-root').hidden = state.todayView !== 'journal';
  if (state.todayView === 'journal') { renderJournalTab(); return; }
  if (state.todayView === 'list') { renderTodayList(root); return; }
  root.appendChild(todayHead(date));

  var dd = dayData(date);
  var j = dd.journal;
  if (!j) {
    var c = el('div', 'card wide');
    c.appendChild(el('h3', null, mdw(date)));
    c.appendChild(el('p', 'none', dd.error ? ('この日を読めません: ' + dd.error)
      : (dd.loading ? '読み込み中…'
      : 'この日の Daily Journaling ページがまだありません（セットアップちゃんは毎朝5:00に走ります）')));
    root.appendChild(c);
    if (state.todayView !== 'close' && !dd.loading) root.appendChild(setupJournalCard(date));   /* ページが無くても前日の日記は読める */
    return;
  }
  if (state.todayView === 'close') renderTodayClose(root, date, j, dd);
  else renderTodaySetup(root, date, j, dd);
}

/* 日付と日送り。昨日の閉じ忘れをその場で片付けられるように前後に動かせる */
function todayHead(date) {
  var head = el('div', 'today-head');
  var nav = el('div', 'dnav');
  [['-1', '‹'], ['1', '›'], ['today', '今日']].forEach(function (pair) {
    var b = el('button', null, pair[1]);
    b.dataset.d = pair[0];
    if (pair[0] !== 'today') b.setAttribute('aria-label', pair[0] === '1' ? '次の日' : '前の日');
    if (pair[0] === 'today') b.disabled = (date === realToday());
    nav.appendChild(b);
  });
  nav.insertBefore(el('span', 'today-date', mdw(date)), nav.children[1]);
  nav.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-d]');
    if (!b || b.disabled) return;
    state.selectedDate = (b.dataset.d === 'today') ? realToday() : addDays(date, +b.dataset.d);
    ensureDay(state.selectedDate);
    withTransition(renderTodayTab);
  });
  head.appendChild(nav);
  return head;
}

function tdySec(title, icon) {
  var sec = el('section', 'tdy-sec');
  var h = el('h2', 'sec-h');
  if (icon) h.appendChild(iconSpan(icon));
  h.appendChild(document.createTextNode(title));
  sec.appendChild(h);
  return sec;
}
function tdyCard(label, text, noneText) {
  var c = el('div', 'card');
  c.appendChild(el('h3', null, label));
  c.appendChild(el('p', text ? null : 'none', text || (noneText || '—')));
  return c;
}

/* 出勤区分。editable=true で押して切り替えられる（Setup・Close の両方で使う） */
function shukkinChips(j, date, editable) {
  var wrap = el('div', 'tdy-chips');
  var cur = (j.shukkin || []).slice();
  SHUKKIN_OPTS.forEach(function (name) {
    var on = cur.indexOf(name) >= 0;
    if (!editable && !on) return;                 /* 確認モードでは入っているものだけ出す */
    var b = el('button', 'tdy-chip', name);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    if (!editable) { b.disabled = true; }
    else b.addEventListener('click', function () {
      var next = (j.shukkin || []).slice();
      var i = next.indexOf(name);
      if (i >= 0) next.splice(i, 1); else next.push(name);
      saveJournal(date, { shukkin: next });
    });
    wrap.appendChild(b);
  });
  if (!wrap.children.length) wrap.appendChild(el('span', 'none', '—（未設定）'));
  return wrap;
}

/* 楽観更新 → Notion。失敗したら enqueueWrite が知らせて週を取り直す */
function saveJournal(date, patch) {
  var j = dayData(date).journal;
  if (j) Object.keys(patch).forEach(function (k) { j[k] = patch[k]; });
  Store.updateJournalDay(date, patch);
  /* 一覧のキャッシュにも反映（戻ったときに古い表示にならないように） */
  var rec = ((state.jrMonths || {})[date.slice(0, 7)] || []).filter(function (r) { return r.date === date; })[0];
  if (rec) Object.keys(patch).forEach(function (k) { rec[k] = patch[k]; });
  withTransition(renderTodayTab);
}

function tasksOf(date) {
  var all = (state.week && state.week.allTasks) || [];
  var out = all.filter(function (t) { return onTodayList(t, date); });
  /* 週の外の完了済みは allTasks に無いので getDay の分を足す（同じ id は allTasks を優先） */
  ((state.days[date] || {}).tasks || []).forEach(function (t) {
    if (!all.some(function (x) { return x.id === t.id; })) out.push(t);
  });
  return out;
}

function doneButton(label, sub, pressed, onClick) {
  var b = el('button', 'tdy-done');
  b.type = 'button';
  b.setAttribute('aria-pressed', String(!!pressed));
  b.appendChild(document.createTextNode(pressed ? ('✓ ' + label) : label));
  if (sub) b.appendChild(el('span', 'sub', sub));
  b.addEventListener('click', onClick);
  return b;
}

/* --------------------------------------------------------------- Setup（朝） */
function setupJournalCard(date) {
  var sec = tdySec('前の日の日記', 'book');
  sec.classList.add('tdy-journal');
  var lo = addDays(date, -7), hi = addDays(date, -1);
  var months = [hi.slice(0, 7)];
  if (lo.slice(0, 7) !== months[0]) months.push(lo.slice(0, 7));
  var waiting = months.filter(function (m) { return state.jrMonths[m] === undefined || state.jrMonths[m] === null; });
  if (waiting.length) {
    sec.appendChild(el('div', 'none', '読み込み中…'));
    waiting.forEach(function (m) {
      jrEnsureMonth(m, function () { if (state.mode === 'today') renderTodayTab(); });
    });
    return sec;
  }
  var rec = null;
  months.forEach(function (m) {
    (state.jrMonths[m] || []).forEach(function (r) {
      if (r.date >= lo && r.date <= hi && (r.text || '').trim() && (!rec || r.date > rec.date)) rec = r;
    });
  });
  if (!rec) { sec.appendChild(el('div', 'none', 'この1週間の日記はまだありません')); return sec; }
  if (rec.date !== hi) sec.appendChild(el('div', 'st', '前日の日記はまだないので、' + mdw(rec.date) + ' の日記を出しています'));
  sec.appendChild(jrEntry(rec));
  return sec;
}
/* compact=一覧の中。前日の日記・今日基準のタスク欄・リンク類と、Close と重なる出勤区分を省く */
function renderTodaySetup(root, date, j, dd, compact) {
  /* セットアップちゃんが「今日はどんな日」の提案に置いた ⚠️ 行だけを拾って先頭に出す。
     休暇管理簿との食い違いはここに来る（専用プロパティを増やさない判断。設計メモ 3-3） */
  var warns = String(j.donnahi || '').split(/\r?\n/).filter(function (l) { return /^[\s・\-]*⚠/.test(l); });
  if (warns.length) {
    var w = el('div', 'tdy-warn');
    warns.forEach(function (l) { w.appendChild(el('p', null, l.trim())); });
    root.appendChild(w);
  }

  /* 授業と今日のタスクは、いちばん上に置く（2026-12-24 直し3回目）。下で作ってから、この印の後ろへ動かす */
  var topMark = root.lastChild;

  /* 0. 前の日の日記（2026-11-20 本人要望）。前日が空なら、7日以内でいちばん近い日記を出す */
  if (!compact) root.appendChild(setupJournalCard(date));

  /* 1. 勤務。2026-09-29: カードの幅がまちまちで読みにくかったので、見出し列をそろえた1本の表にした。
     空の項目も「—」で出して、日によって並びが変わらないようにする */
  var s1 = tdySec('勤務', 'flag');
  var t1 = el('table', 'tdy-tbl tdy-kv');
  var tb1 = el('tbody');
  function kvRow(label, content) {
    var tr = el('tr');
    tr.appendChild(el('th', null, label));
    var td = el('td');
    if (typeof content === 'string' || content == null) {
      td.appendChild(el('div', content ? 'kv-text' : 'none', content || '—'));
    } else td.appendChild(content);
    tr.appendChild(td);
    tb1.appendChild(tr);
  }
  /* 2026-10-01: セットアップちゃんの判定が違う日があるので、朝のうちに直せるようにした（Close と同じチップ） */
  var sk = el('div');
  sk.appendChild(shukkinChips(j, date, true));
  if (j.kyukaKanri) sk.appendChild(el('div', 'st', j.kyukaKanri));
  sk.appendChild(el('div', 'st', '全日の休暇は「出勤」を外す。半日・時間休は「出勤」と両方入れる。'));
  if (!compact) kvRow('出勤区分', sk);
  kvRow('出張', j.shucchou);
  kvRow('行事', j.gyouji);
  kvRow('日直', j.nichoku);
  kvRow('連絡', j.renraku);
  t1.appendChild(tb1);
  s1.appendChild(t1);
  root.appendChild(s1);

  /* 2. 今日の授業。概要が空のコマは目立たせる（朝に入れるのが本人の運用） */
  /* ★コマ位置の正は periodLabels。classify() に通す（時刻は見ない。README §6） */
  var lessons = [];
  (dd.schedule || []).forEach(function (r) {
    if (r.excluded) return;                      /* 「関係なし」にした授業は出さない */
    var c = classify(r);
    if (c.hidden || !c.runs.length) return;
    lessons.push({
      rec: r,
      from: c.runs[0].from,
      label: c.runs.map(function (x) { return x.from === x.to ? (x.from + '限') : (x.from + '〜' + x.to + '限'); }).join(' ')
    });
  });
  lessons.sort(function (a, b) { return a.from - b.from; });
  var s2 = tdySec('授業', 'book');
  if (!lessons.length) {
    s2.appendChild(el('p', 'none', 'コマの登録はありません'));
  } else {
    var t2 = el('table', 'tdy-tbl');
    var tb2 = el('tbody');
    lessons.forEach(function (L) {
      var tr = el('tr');
      tr.appendChild(el('td', 'n', L.label));
      var td = el('td');
      td.appendChild(el('div', null, L.rec.name || '—'));
      td.appendChild(el('div', 'st', L.rec.summary || '概要が未入力'));
      var slb = sciLinkBtn(L.rec);
      if (slb) td.appendChild(slb);
      tr.appendChild(td);
      tb2.appendChild(tr);
    });
    t2.appendChild(tb2);
    s2.appendChild(t2);
  }
  root.appendChild(s2);

  if (!compact) {
  /* 2.5 タスクに取りかかる前の確認先（2026-10-01）。Gmail の前日分処理 → コドモン（保育園日記）の確認 → kintone の受領文書の処理 */
  var sm = tdySec('メール・コドモン・受領文書', 'letter');
  var mw = el('div', 'tdy-chips');
  [['Gmail を開く', 'https://mail.google.com/'],
   ['コドモン（保育園日記）を開く', 'https://app.notion.com/p/05267eaa071e42daa262b440c626d7ef'],
   ['受領文書（kintone）を開く', 'https://town-yoshika.cybozu.com/k/380/?view=5520215']].forEach(function (pair) {
    var a = el('a', 'tdy-chip', pair[0]);
    a.href = pair[1]; a.target = '_blank'; a.rel = 'noopener';
    mw.appendChild(a);
  });
  sm.appendChild(mw);
  root.appendChild(sm);

  /* 3. タスク（2026-09-29: Tasks タブの TODAY／タスク管理／すべて をここでも使えるようにした。
     朝のセットアップでそのまま調整まで済ませるため。Tasks タブは当面そのまま残す） */
  var s3 = tdySec('タスク', 'planner');
  var seg = el('div', 'seg tdy-taskseg');
  seg.setAttribute('role', 'tablist');
  [['today', 'TODAY'], ['adjust', 'タスク管理'], ['all', 'すべて']].forEach(function (pair) {
    var b = el('button', null, pair[1]);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(state.setupTaskView === pair[0]));
    b.addEventListener('click', function () {
      if (state.setupTaskView === pair[0]) return;
      state.setupTaskView = pair[0];
      withTransition(renderTodayTab);
    });
    seg.appendChild(b);
  });
  s3.appendChild(seg);
  if (date !== todayStr()) s3.appendChild(el('p', 'st', '※ タスク欄は常に「今日」（' + mdw(todayStr()) + '）基準です'));
  if (typeof openTodayPicker === 'function') {
    var pk = el('button', 'sw-pick', '＋ 今日に入れるタスクを選ぶ');
    pk.type = 'button';
    pk.addEventListener('click', function () { openTodayPicker(); });
    s3.appendChild(pk);
  }
  /* 連絡待ちは、朝に全部を1行ずつ見る（登録から長いものが上。たためる。2026-12-24 3列の見本） */
  var waits = DUMMY_TASKS.filter(function (t) { return t.kind === '☎連絡待ち' && t.status !== 'Done'; });
  if (waits.length) {
    var age = function (t) { var c = t.created ? String(t.created).slice(0, 10) : ''; return c ? Math.max(0, Math.round((Date.parse(todayStr()) - Date.parse(c)) / 86400000)) : null; };
    waits.sort(function (a, b) { return String(a.created || '9').localeCompare(String(b.created || '9')); });
    var wd = el('details', 'sw'), ws = el('summary', 'sw-h');
    wd.open = dcLs('dc.setupWait') !== '0';
    wd.addEventListener('toggle', function () { dcLsSet('dc.setupWait', wd.open ? null : '0'); });
    ws.appendChild(el('b', null, '☎ 連絡待ち ' + waits.length + '件'));
    ws.appendChild(el('span', 'note', '登録から長い順。返事が来ていたら、押して進めてください'));
    wd.appendChild(ws);
    var ul = el('ul', 'sw-list');
    waits.forEach(function (t) {
      var li = el('li'), nb = el('button', 'n', t.name), d = age(t);
      nb.type = 'button'; nb.title = t.name;
      nb.addEventListener('click', function () { openTaskEditor(t.id); });
      li.appendChild(nb);
      if (d != null) li.appendChild(el('span', 'age' + (d >= 10 ? ' old' : ''), '登録から' + d + '日'));
      li.appendChild(el('span', 'go', '›'));
      ul.appendChild(li);
    });
    wd.appendChild(ul);
    s3.appendChild(wd);
  }
  var tg = el('div', 'tdy-tasks');
  buildTaskView(tg, state.setupTaskView);
  s3.appendChild(tg);
  root.appendChild(s3);

  /* 4. リンク（Gmail・kintone 等はここから飛ぶ。登録は Notion のクイックリンク DB） */
  var links = (state.week && state.week.links && state.week.links.items) || [];
  if (links.length) {
    var s4 = tdySec('リンク', 'letter');
    var lw = el('div', 'tdy-chips');
    links.forEach(function (it) {
      if (!it || !it.url) return;                /* サーバーが http(s)/mailto 以外を null にして返す */
      var a = el('a', 'tdy-chip', it.name);
      a.href = it.url; a.target = '_blank'; a.rel = 'noopener';
      lw.appendChild(a);
    });
    if (lw.children.length) { s4.appendChild(lw); root.appendChild(s4); }
  }

  }

  /* 授業 → タスク → 勤務 → 前の日の日記 → メール → リンク の順に並べ直す */
  var after = topMark ? topMark.nextSibling : root.firstChild;
  root.insertBefore(s2, after);
  if (s3) root.insertBefore(s3, after);

  /* 5. セットアップ済 */
  root.appendChild(doneButton(
    j.setupDone ? '今朝のセットアップ済み' : '今朝のセットアップを完了にする',
    j.setupDone ? 'もう一度押すと取り消します' : '確認し終わったら押す',
    j.setupDone,
    function () { saveJournal(date, { setupDone: !j.setupDone }); }
  ));
}

/* --------------------------------------------------------------- Close（夜） */
/* ---- Close：残ったタスクを次の日へ送る（2026-12-24 直し3回目）----
   動かすのは実施予定日だけ。AI が担当のタスク、完了、期間のあるタスクは「全部」では動かさない */
function dayOffInfo(d) {
  var o = window.DC_OFF || { holidays: {}, breaks: [], closed: [] };
  var w = new Date(d + 'T00:00:00Z').getUTCDay();
  var inR = function (list) { return (list || []).some(function (r) { return d >= r[0] && d <= r[1]; }); };
  return { weekend: w === 0 || w === 6, holiday: !!o.holidays[d], closed: inR(o.closed), brk: inR(o.breaks) };
}
/* 送り先の候補。work=次の出勤日（土日・祝日・閉庁日を飛ばす）、next=明日そのまま、term=休み明け（休みに入るときだけ） */
function carryDests(from) {
  var next = addDays(from, 1), work = next, n = 0;
  var off = function (d) { var i = dayOffInfo(d); return i.weekend || i.holiday || i.closed; };
  while (off(work) && n++ < 30) work = addDays(work, 1);
  var term = null, k = work, m = 0;
  if (dayOffInfo(work).brk) {
    while ((dayOffInfo(k).brk || off(k)) && m++ < 60) k = addDays(k, 1);
    term = k;
  }
  var why = '';
  if (work !== next) { var i = dayOffInfo(next); why = i.closed ? '閉庁日' : i.holiday ? '祝日' : '土日'; }
  return { next: next, work: work, term: term, why: why };
}
/* 「全部送る」を元に戻す。送った後に自分で別の日へ動かしたタスクは、そのままにする */
function closeUndoRun() {
  var u = state.closeUndo; if (!u) return;
  state.closeUndo = null;
  var back = [];
  u.snaps.forEach(function (x) {
    var t = liveTask(x.t), sn = x.snap;
    if (!t || t.date !== u.dest || t.status === 'Done') return;
    t.date = sn.date; t.dateEnd = sn.dateEnd; t.period = sn.period; t.time = sn.time || null; syncWeekTask(t);
    back.push(t);
  });
  if (back.length) Store.updateTasks(back.map(function (t) { return { id: t.id, patch: { date: taskDateValue(t) } }; }));
  rerenderTasks();
  showToast(back.length ? back.length + '件を元の日に戻しました' : '戻すタスクはありませんでした');
}
function closeUndoBar(date) {
  var u = state.closeUndo; if (!u || u.date !== date) return null;
  var n = u.snaps.filter(function (x) { var t = liveTask(x.t); return t && t.date === u.dest && t.status !== 'Done'; }).length;
  if (!n) { state.closeUndo = null; return null; }
  var bar = el('div', 'cl-undo');
  bar.setAttribute('role', 'status');
  bar.appendChild(el('span', null, 'さっき ' + n + '件を ' + mdw(u.dest) + ' へ送りました'));
  var b = el('button', 'cl-b', '元に戻す'); b.type = 'button';
  b.addEventListener('click', closeUndoRun);
  bar.appendChild(b);
  return bar;
}
/* 送り先 d が期限より後になるか。なるときは、印に出す言葉を返す（ならなければ ''） */
function carryLate(t, d) {
  var dl = t && t.deadline ? String(t.deadline).slice(0, 10) : '';
  if (!dl || !d || d <= dl) return '';
  return '期限 ' + md(dl) + (dl < todayStr() ? ' を過ぎています' : ' を過ぎます');
}
/* 1件ずつ送ったとき：期限を過ぎる日なら、出ているお知らせに書き足す */
function carryLateToast(t, d) {
  var w = carryLate(t, d), sp = document.querySelector('.toast span');
  if (w && sp) { var b = el('b', 'late', '　' + w); b.style.color = '#ffb3bf'; sp.appendChild(b); }
}
function carryMovable(t) { return !!t && t.status !== 'Done' && t.assignee !== 'AI' && !!t.date && t.kind !== '🗑ゴミ箱'; }
function closeCarry(date, ts) {
  /* 前の日の Close を見ているときは、今日を先頭の候補にする（今日が休みなら次の出勤日） */
  var from = date < todayStr() ? addDays(todayStr(), -1) : date;
  var D = carryDests(from);
  var nextWord = D.next === todayStr() ? '今日' : (D.next === addDays(todayStr(), 1) ? '明日' : '次の日');
  /* 画面の行が古い写しのこともあるので、今の本物のタスクで判断する。もうこの日に無いものは数えない */
  var known = function (t) { return DUMMY_TASKS.some(function (x) { return x.id === t.id; }); };
  var rest = ts.filter(known).map(liveTask).filter(function (t) { return t.status !== 'Done' && t.kind !== '🗑ゴミ箱' && onTodayList(t, date); });
  var mine = rest.filter(carryMovable);
  var canBulk = function (t) { return carryMovable(t) && !t.dateEnd && t.date === date; };
  var bulk = mine.filter(canBulk);
  var ai = rest.filter(function (t) { return t.assignee === 'AI'; }).length;
  var span = mine.filter(function (t) { return !!t.dateEnd; }).length;
  /* 休みに入る日（次の出勤日が冬休みの中）は、送り先を自動で決めない。確かめる所で、その場で選ぶ（2026-12-24 しんすけさんの決定） */
  var mustPick = !!D.term;
  var ask = state.closeAsk && state.closeAsk.date === date && ((mustPick && !state.closeAsk.dest) || (state.closeAsk.dest > date && state.closeAsk.dest >= todayStr())) ? state.closeAsk : null;
  if (!ask) state.closeAsk = null;
  var dest = ask ? ask.dest : (mustPick ? null : D.work);
  function label(d) { return d === addDays(todayStr(), 1) ? '明日 ' + mdw(d) : (d === todayStr() ? '今日 ' + mdw(d) : mdw(d)); }
  function pickDate(btn, onPick) {
    var inp = el('input', 'cl-date'); inp.type = 'date'; inp.min = addDays(todayStr(), 0);
    inp.setAttribute('aria-label', '送り先の日');
    btn.parentNode.appendChild(inp);
    /* キーボードで年を打っている途中（0002年など）や、今日より前の日では動かさない */
    inp.addEventListener('change', function () {
      var v = inp.value;
      if (!v || v < todayStr() || v > addDays(todayStr(), 730)) return;
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      onPick(v);
    });
    inp.addEventListener('blur', function () { setTimeout(function () { if (inp.parentNode) inp.parentNode.removeChild(inp); }, 200); });
    try { if (inp.showPicker) inp.showPicker(); else inp.focus(); } catch (e) { inp.focus(); }
  }
  var out = { bar: null, row: function () { return null; } };
  if (!rest.length) return out;

  var bar = el('div', 'cl-carry');
  var top = el('div', 'cl-top');
  top.appendChild(el('b', 'cl-n', '残り ' + rest.length + '件'));
  var notes = [];
  if (ai) notes.push('AIが担当の' + ai + '件');
  if (span) notes.push('期間のある' + span + '件');
  if (bulk.length) {
    var all = el('button', 'cl-all', mustPick ? '全部送る…（送り先を選ぶ）' : '全部 ' + label(D.work) + ' へ送る…'); all.type = 'button';
    all.setAttribute('aria-expanded', String(!!ask));
    all.addEventListener('click', function () { state.closeAsk = ask ? null : { date: date, dest: mustPick ? null : D.work }; renderTodayTab(); });
    top.appendChild(all);
  }
  top.appendChild(el('span', 'cl-skip', (bulk.length ? '' : '自分で送れるタスクはありません。') + (notes.length ? notes.join('と、') + 'は「全部」では動かしません' : '完了したタスクは動かしません')));
  bar.appendChild(top);
  if (mustPick && bulk.length && !ask) bar.appendChild(el('p', 'cl-why', '休みに入るので、送り先は自動で決めません。押した後に選びます'));
  else if (D.why && bulk.length && !ask) bar.appendChild(el('p', 'cl-why', nextWord + '（' + mdw(D.next) + '）は' + D.why + 'なので、次の出勤日の ' + mdw(D.work) + ' をおすすめにしています'));

  if (ask && bulk.length) {            /* 押す前に、件数・名前・送り先を見せて確かめる */
    var box = el('div', 'cl-ask');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', '送る前の確認');
    box.appendChild(el('p', 'cl-q', dest ? bulk.length + '件の実施予定日を ' + mdw(dest) + ' に変えます。期限は変えません。'
      : bulk.length + '件を送る日を選んでください（休みに入るので、自動では決めません）。期限は変えません。'));
    var lateN = bulk.filter(function (t) { return carryLate(t, dest); }).length;
    if (lateN) box.appendChild(el('p', 'cl-late', 'うち ' + lateN + '件は、' + mdw(dest) + ' だと期限を過ぎます（下の赤い印）'));
    var seg = el('div', 'cl-dest');
    var opts = [[D.work, D.work === todayStr() ? '今日' : '次の出勤日', D.why ? nextWord + 'は' + D.why : (mustPick ? '' : 'おすすめ')]];
    if (D.next !== D.work) opts.push([D.next, nextWord + 'そのまま', D.why]);
    if (D.term && D.term !== D.work) opts.push([D.term, '冬休み明け', '授業が始まる日']);
    opts.forEach(function (o) {
      var b = el('button', 'cl-d'); b.type = 'button';
      b.setAttribute('aria-pressed', String(dest === o[0]));
      b.appendChild(el('b', null, o[1])); b.appendChild(el('span', null, mdw(o[0]))); if (o[2]) b.appendChild(el('i', null, o[2]));
      b.addEventListener('click', function () { state.closeAsk.dest = o[0]; renderTodayTab(); });
      seg.appendChild(b);
    });
    var other = el('button', 'cl-d pick'); other.type = 'button';
    var custom = !!dest && opts.every(function (o) { return o[0] !== dest; });
    other.setAttribute('aria-pressed', String(custom));
    other.appendChild(el('b', null, '日を選ぶ')); other.appendChild(el('span', null, custom ? mdw(dest) : 'カレンダーから'));
    other.addEventListener('click', function () { pickDate(other, function (v) { state.closeAsk.dest = v; renderTodayTab(); }); });
    seg.appendChild(other);
    box.appendChild(seg);
    var ul = el('ul', 'cl-list');
    bulk.forEach(function (t) {
      var li = el('li', null, t.name), lw = carryLate(t, dest);
      if (lw) { li.classList.add('is-late'); li.appendChild(el('span', 'late', lw)); }
      if (t.time || t.period) li.appendChild(el('span', 'st', '時刻はそのまま'));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var row = el('div', 'cl-go');
    var go = el('button', 'cl-send', dest ? bulk.length + '件を ' + mdw(dest) + ' へ送る' : '送り先を選ぶと送れます'); go.type = 'button';
    go.disabled = !dest;
    go.addEventListener('click', function () {
      if (!dest) return;
      var list = bulk.filter(known).map(liveTask).filter(function (t) { return canBulk(t) && t.date !== dest; });
      if (!list.length) { state.closeAsk = null; renderTodayTab(); return; }
      var snaps = list.map(function (t) { return { t: t, snap: taskSnap(t) }; });
      list.forEach(function (t) { shiftTaskDay(t, dest); syncWeekTask(t); });
      Store.updateTasks(list.map(function (t) { return { id: t.id, patch: { date: dest, keepTime: true } }; }));
      state.closeAsk = null;
      /* 元に戻すは、消えるお知らせだけでなく Close の中にも残す（開き直すまで） */
      state.closeUndo = { date: date, dest: dest, snaps: snaps };
      rerenderTasks();
      showToast(list.length + '件を ' + mdw(dest) + ' へ送りました', function () { closeUndoRun(); });
    });
    var no = el('button', 'cl-no', 'やめる'); no.type = 'button';
    no.addEventListener('click', function () { state.closeAsk = null; renderTodayTab(); });
    row.appendChild(go); row.appendChild(no);
    box.appendChild(row);
    bar.appendChild(box);
  }
  out.bar = bar;
  out.row = function (t) {             /* 1件ずつ：明日（次の出勤日）／日を選ぶ */
    if (t.status === 'Done') return null;
    var a = el('div', 'cl-acts');
    if (t.assignee === 'AI') { a.appendChild(el('span', 'cl-ai', 'AIが担当（動かしません）')); return a; }
    if (t.kind === '🗑ゴミ箱') return null;
    var b1 = el('button', 'cl-b', (D.work === addDays(todayStr(), 1) ? '明日へ' : (D.work === todayStr() ? '今日へ' : md(D.work) + ' へ'))); b1.type = 'button';
    b1.title = mdw(D.work) + ' に送る' + (D.why ? '（' + nextWord + 'は' + D.why + '）' : '');
    b1.addEventListener('click', function () { setTaskDate(t, D.work); carryLateToast(liveTask(t), D.work); });
    var b2 = el('button', 'cl-b pick', '日を選ぶ'); b2.type = 'button';
    b2.addEventListener('click', function () { pickDate(b2, function (v) { var cur = liveTask(t); if (cur && v !== cur.date) { setTaskDate(cur, v); carryLateToast(cur, v); } }); });
    a.appendChild(b1); a.appendChild(b2);
    return a;
  };
  return out;
}

function renderTodayClose(root, date, j, dd) {
  /* 1. GTDフィードバック（16:45 のスケジュールタスクが書く所見） */
  var s1 = tdySec('今日の所見', 'mega');
  var c1 = el('div', 'card wide');
  c1.appendChild(el('p', j.gtdfb ? null : 'none',
    j.gtdfb || 'まだ生成されていません（毎日16:45に走ります）'));
  s1.appendChild(c1);
  root.appendChild(s1);

  /* 2. 実績表。プロパティの文章ではなく DB_TASK から毎回組む＝開いた瞬間が最新 */
  var ts = tasksOf(date);
  var s2 = tdySec('タスクの実績', 'tick');
  var ub = closeUndoBar(date);
  if (ub) s2.appendChild(ub);
  if (!ts.length) {
    s2.appendChild(el('p', 'none', 'この日のタスクはありません'));
  } else {
    var carry = closeCarry(date, ts);
    if (carry.bar) s2.appendChild(carry.bar);
    var t2 = el('table', 'tdy-tbl cl-tbl');
    var th = el('thead'), htr = el('tr');
    ['タスク', '見込み', '実績'].forEach(function (x, i) {
      var c = el('th', i ? 'n' : null, x); htr.appendChild(c);
    });
    th.appendChild(htr); t2.appendChild(th);
    var tb = el('tbody');
    var sumM = 0, sumS = 0;
    ts.sort(function (a, b) { return (a.status === 'Done' ? 1 : 0) - (b.status === 'Done' ? 1 : 0); });
    ts.forEach(function (t) {
      var tr = el('tr');
      var td = el('td');
      td.appendChild(el('div', null, t.name));
      td.appendChild(el('div', 'st' + (t.status === 'Done' ? ' done' : ''),
        t.status === 'Done' ? '✓ 完了' : (t.status === 'In Progress' ? '進行中' : (t.status === '中断' ? '中断' : (t.status === '確認待ち' ? '確認待ち' : '未着手')))));
      var acts = carry.row(t);
      if (acts) td.appendChild(acts);
      tr.appendChild(td);
      var m = (typeof t.mikomi === 'number') ? t.mikomi : null;
      var sp = t.spentMin || 0;
      if (m) sumM += m;
      sumS += sp;
      tr.appendChild(el('td', 'n', m ? (m + '分') : '—'));
      tr.appendChild(el('td', 'n', sp ? (sp + '分') : '—'));
      tb.appendChild(tr);
    });
    var sr = el('tr', 'sum');
    sr.appendChild(el('td', null, '合計（' + ts.filter(function (t) { return t.status === 'Done'; }).length + '/' + ts.length + ' 完了）'));
    sr.appendChild(el('td', 'n', sumM ? (sumM + '分') : '—'));
    sr.appendChild(el('td', 'n', sumS ? (sumS + '分') : '—'));
    tb.appendChild(sr);
    t2.appendChild(tb);
    s2.appendChild(t2);
  }
  root.appendChild(s2);

  /* 3. 出勤区分の確定。ここが月末の出勤簿・休暇願簿の元データになる */
  var s3 = tdySec('出勤区分を確定する', 'flag');
  var c3 = el('div', 'card wide');
  c3.appendChild(shukkinChips(j, date, true));
  if (j.kyukaKanri) c3.appendChild(el('p', 'st', j.kyukaKanri));
  c3.appendChild(el('p', 'st', '全日の休暇は「出勤」を外す。半日・時間休は「出勤」と両方入れる。'));
  s3.appendChild(c3);
  root.appendChild(s3);

  /* 4. 部活動（特殊勤務簿の唯一の入力点）。勤務日以外に出た日だけ埋める */
  var s4 = tdySec('部活動（勤務日以外に出た日だけ）', 'volley');
  var c4 = el('div', 'card wide');
  var row = el('div', 'tdy-club');
  var sel = el('select');
  var o0 = el('option', null, '—'); o0.value = ''; sel.appendChild(o0);
  CLUB_OPTS.forEach(function (n) {
    var o = el('option', null, n); o.value = n;
    if (j.club === n) o.selected = true;
    sel.appendChild(o);
  });
  var i1 = el('input'); i1.type = 'time'; i1.value = hhmm2(j.clubStart);
  var i2 = el('input'); i2.type = 'time'; i2.value = hhmm2(j.clubEnd);
  function commitClub() {
    saveJournal(date, {
      club: sel.value || null,
      clubStart: i1.value || null,
      clubEnd: i2.value || null
    });
  }
  sel.addEventListener('change', commitClub);
  i1.addEventListener('change', commitClub);
  i2.addEventListener('change', commitClub);
  row.appendChild(sel);
  row.appendChild(i1);
  row.appendChild(el('span', 'st', '〜'));
  row.appendChild(i2);
  c4.appendChild(row);
  s4.appendChild(c4);
  root.appendChild(s4);

  /* 5. クローズ済 */
  root.appendChild(doneButton(
    j.closeDone ? 'この日は閉じてあります' : 'この日を閉じる',
    j.closeDone ? 'もう一度押すと取り消します' : '月末はここが付いていない日だけ見ればよくなる',
    j.closeDone,
    function () { saveJournal(date, { closeDone: !j.closeDone }); }
  ));
}

/* --------------------------------------------------------------- 一覧（2026-12-02）
   日ごとの セットアップ済／クローズ済 を月単位で並べ、押すとその場に1日の中身を開く。
   クローズし忘れた日をまとめて片付けるための入口。読むのは getJournalMonth（Journal タブと同じキャッシュ jrMonths）。
   中身を見ながらセットアップ・クローズの完了まで押せる（2026-12-03）。 */
function openTodayList() {
  state.todayView = 'list';
  state.tlOpen = null;
  Object.keys(state.jrMonths || {}).forEach(function (m) { delete state.jrMonths[m]; });   /* 開くたびに Notion から取り直す */
  withTransition(renderTodayTab);
}
/* 行を押すと、その下に1日の中身を開く／閉じる */
function toggleTodayRow(date) {
  var open = state.tlOpen !== date;
  state.tlOpen = open ? date : null;
  if (open && state.days[date] && state.days[date].error) delete state.days[date];   /* 失敗していたら読み直す */
  renderTodayTab();
  var row = open && $('.tl-item.open');
  if (row) row.scrollIntoView({ block: 'start' });
}
/* 開いた中身: その日の日記 → 授業・行事 → セットアップ完了 → 実績・出勤区分・部活 → クローズ */
function todayListPanel(r) {
  var box = el('div', 'tl-panel');
  ensureDay(r.date);
  var dd = dayData(r.date), j = dd.journal;
  if (!j) {
    box.appendChild(el('p', 'none', dd.error ? ('この日を読めません: ' + dd.error)
      : (dd.loading ? '読み込み中…' : 'この日の Daily Journaling ページが見つかりません')));
    return box;
  }
  var dj = tdySec('この日の日記', 'book');
  if ((r.text || '').trim()) dj.appendChild(jrEntry(r));
  else dj.appendChild(el('p', 'none', '日記はまだありません'));
  box.appendChild(dj);
  box.appendChild(el('h3', 'tl-part', '朝のセットアップ'));
  renderTodaySetup(box, r.date, j, dd, true);
  box.appendChild(el('h3', 'tl-part', '夜のクローズ'));
  renderTodayClose(box, r.date, j, dd);
  return box;
}
function renderTodayList(root) {
  var today = realToday();
  var ym = state.tlYm || today.slice(0, 7);
  var onlyOpen = lsGetSafe('dc.tlOnlyOpen', '1') === '1';

  var head = el('div', 'today-head');
  var nav = el('div', 'dnav');
  [['-1', '‹'], ['1', '›'], ['0', '今月']].forEach(function (pair) {
    var b = el('button', null, pair[1]);
    b.dataset.n = pair[0];
    if (pair[0] !== '0') b.setAttribute('aria-label', pair[0] === '1' ? '次の月' : '前の月');
    if (pair[0] === '0') b.disabled = (ym === today.slice(0, 7));
    if (pair[0] === '1') b.disabled = (ym >= today.slice(0, 7));   /* 未来の月は日記ページがない */
    nav.appendChild(b);
  });
  nav.insertBefore(el('span', 'today-date', ym.slice(0, 4) + '年' + (+ym.slice(5)) + '月'), nav.children[1]);
  nav.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-n]');
    if (!b || b.disabled) return;
    state.tlOpen = null;
    state.tlYm = b.dataset.n === '0' ? today.slice(0, 7) : addMonthsYm(ym, +b.dataset.n);
    withTransition(renderTodayTab);
  });
  head.appendChild(nav);
  var lab = el('label', 'tl-only');
  var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = onlyOpen;
  cb.addEventListener('change', function () { lsSetSafe('dc.tlOnlyOpen', cb.checked ? '1' : '0'); renderTodayTab(); });
  lab.appendChild(cb);
  lab.appendChild(document.createTextNode(' 未完了の日だけ'));
  head.appendChild(lab);
  root.appendChild(head);

  var recs = state.jrMonths[ym];
  if (recs === undefined || recs === null) {
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    if (recs === undefined) {
      state.jrMonths[ym] = null;
      Store.flush(function () {
        Store.getJournalMonth(ym, function (res) {
          state.jrMonths[ym] = res || [];
          if (state.mode === 'today' && state.todayView === 'list') renderTodayTab();
        }, function () {
          delete state.jrMonths[ym];
          if (state.mode !== 'today' || state.todayView !== 'list') return;
          root.textContent = '';
          root.appendChild(el('div', 'stateband', '取得に失敗しました。一覧をもう一度開いてください'));
        });
      });
    }
    return;
  }
  var days = recs.filter(function (r) { return r.date <= today; })
                 .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  if (days.length && days[0].setupDone === undefined) {
    root.appendChild(el('div', 'stateband', '一覧の表示には Worker の更新（npx wrangler deploy）が必要です'));
    return;
  }
  var needS = 0, needC = 0;
  days.forEach(function (r) {
    if (r.date >= today) return;                       /* 今日はまだ途中なので「し忘れ」に数えない */
    if (!r.setupDone) needS++;
    if (!r.closeDone) needC++;
  });
  var sum = el('p', 'tl-sum');
  sum.appendChild(document.createTextNode('今日より前の日: '));
  sum.appendChild(el('b', needC ? 'warn' : null, 'クローズ未 ' + needC + '日'));
  sum.appendChild(document.createTextNode(' ／ '));
  sum.appendChild(el('b', needS ? 'warn' : null, 'セットアップ未 ' + needS + '日'));
  root.appendChild(sum);

  var shown = onlyOpen ? days.filter(function (r) { return !r.setupDone || !r.closeDone || r.date === state.tlOpen; }) : days;
  if (!shown.length) {
    root.appendChild(el('div', 'stateband', onlyOpen ? 'この月は全部済んでいます ✓' : 'この月の日記ページはありません'));
    return;
  }
  var list = el('div', 'tl-list');
  shown.forEach(function (r) {
    var open = state.tlOpen === r.date;
    var item = el('div', 'tl-item' + (open ? ' open' : '') + (r.date === today ? ' today' : ''));
    var row = el('button', 'tl-row');
    row.type = 'button';
    row.setAttribute('aria-expanded', String(open));
    row.appendChild(el('span', 'tl-caret', open ? '▾' : '▸'));
    row.appendChild(el('span', 'tl-date', mdw(r.date)));
    row.appendChild(el('span', 'tl-shukkin', (r.shukkin || []).join('・') || '—'));
    [['セットアップ', r.setupDone], ['クローズ', r.closeDone]].forEach(function (x) {
      row.appendChild(el('span', 'tl-btn' + (x[1] ? ' done' : ''), (x[1] ? '✓ ' : '') + x[0]));
    });
    row.addEventListener('click', function () { toggleTodayRow(r.date); });
    item.appendChild(row);
    if (open) item.appendChild(todayListPanel(r));
    list.appendChild(item);
  });
  root.appendChild(list);
}

/* タスクの3ビュー（TODAY／タスク管理／すべて）を root に描く。Setup から使う（2026-09-29。Tasks タブは 2026-10-02 に廃止して Science に置き換えた） */
function buildTaskView(root, view) {
  var td = todayStr();
  if (state.loading) { root.appendChild(el('div', 'stateband', '読み込み中…')); return; }
  if (state.error) { root.appendChild(el('div', 'stateband', 'タスクを取得できませんでした。週タブの「再読み込み」を押してください')); return; }

  if (view === 'today') {
    var od = overdueTasks();
    if (od.length) {
      /* 終了日を過ぎた期間タスクは、まとめて動かさず1件ずつ決める（しんすけさんの返事。2026-12-23） */
      var movable = function () { return overdueTasks().filter(function (t) { return !t.dateEnd; }); };
      var bulk = movable().length ? el('button', 'bulk', 'すべて今日へ') : null;
      if (bulk)
      bulk.addEventListener('click', function () {
        if (bulk.disabled) return;
        od = movable();                               /* 描いたあとに週を読み直していても、今のタスクで数える（2026-12-08） */
        if (!od.length) { rerenderTasks(); return; }
        var kept = overdueTasks().length - od.length;
        if (!confirm('積み残し ' + od.length + ' 件の実施予定日を今日（' + mdw(td) + '）に移しますか？' +
                     (kept ? '\n期間のある ' + kept + ' 件は動かしません（1件ずつ決めてください）。' : ''))) return;
        bulk.disabled = true;
        var ids = od.map(function (t) { return t.id; });
        $all('.titem', bulk.closest('.tgroup') || root).forEach(function (r) { if (ids.indexOf(r.dataset.tid) >= 0) markRowPending(r, 'moved'); });
        var snaps = od.map(function (t) { return { t: t, snap: taskSnap(t) }; });
        od.forEach(function (t) { shiftTaskDay(t, td); syncWeekTask(t); });
        Store.updateTasks(od.map(function (t) { return { id: t.id, patch: { date: td, keepTime: true } }; }));   /* 1回の GAS 実行で */
        rerenderTasksSoon();
        showToast(od.length + '件を今日へ移しました', function () {
          snaps.forEach(function (x) { var t = x.t = liveTask(x.t), sn = x.snap; t.date = sn.date; t.dateEnd = sn.dateEnd; t.period = sn.period; t.time = sn.time || null; syncWeekTask(t); });
          Store.updateTasks(snaps.map(function (x) { return { id: x.t.id, patch: { date: taskDateValue(x.t) } }; }));
          rerenderTasks();
        });
      });
      root.appendChild(taskGroup('積み残し', od, 'overdue', { adjust: true, showDate: true }, null, bulk));
    }
    var open = DUMMY_TASKS.filter(function (t) { return isOpen(t) && onTodayList(t, td) && t.kind !== '☎連絡待ち' && t.kind !== '🗑ゴミ箱'; });
    open.sort(bySort);
    root.appendChild(taskGroup('今日やる', open, null, { sortable: true }, '今日のタスクはありません'));
    var waiting = DUMMY_TASKS.filter(function (t) { return isOpen(t) && onTodayList(t, td) && t.kind === '☎連絡待ち'; });
    if (waiting.length) root.appendChild(taskGroup('連絡待ち', waiting, null, {}));   /* 自分がやる物と混ぜない */
    var done = DUMMY_TASKS.filter(function (t) { return t.status === 'Done' && onTodayList(t, td); });
    if (done.length) root.appendChild(taskGroup('完了', done, null, {}));

  } else if (view === 'adjust') {
    /* タスク管理（Notion の調整タブ相当）: TODAY と INBOX を並べる。
       INBOX ＝ 実施予定日が空の未完了（🗑ゴミ箱は出さない） */
    /* TODAY・INBOX とも種別ごとに分類して並べる（本人要望 2026-09-04） */
    var cols = el('div', 'adjust-cols');
    var open2 = DUMMY_TASKS.filter(function (t) { return isOpen(t) && onTodayList(t, td); });
    cols.appendChild(kindColumn('TODAY', 'planner', open2, { sortable: true }, 'まだ何も入っていません'));   /* 種別グループ内で並び替え可（2026-10-01） */
    var inbox = DUMMY_TASKS.filter(function (t) { return isOpen(t) && !t.date && t.kind !== '🗑ゴミ箱'; });
    cols.appendChild(kindColumn('INBOX', 'inbox', inbox, { assign: true }, 'INBOX は空です'));
    root.appendChild(cols);

  } else {
    /* すべて: 未完了全部をタスク種別でグループ（yet ビュー）。並びは KIND_ORDER と揃える */
    KIND_ORDER.forEach(function (kind) {
      var items = DUMMY_TASKS.filter(function (t) { return isOpen(t) && (t.kind || null) === kind; });
      if (!items.length) return;
      var ki = KIND_LABEL[kind];
      root.appendChild(taskGroup(ki ? ki.label : '未分類', items, null, { showDate: true, kind: true }));
    });
  }
}

