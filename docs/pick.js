/* 今日に入れるタスクを選ぶ一覧（2026-12-25）。Main のボード・GTD のページ・Setup から開く。
   期限切れ・積み残し・INBOX・明日以降・連絡待ち・いつかやる を1件1枚のカードで見て、まとめて今日に入れる（カードにしたのは 2026-12-30）。
   入れる前に、件数と「何が変わるか」（予定日・種別）を見せる。期限は変えない。
   書き込みは1件ずつ。Worker が「今の値が、この画面の値と同じか」を確かめてから書く（Store.updateTaskChecked）。
   一部だけ失敗したら、どれが入ってどれが入らなかったかを出し、入らなかった分だけやり直せる。
   「元に戻す」は、種別・予定日・時刻を元の値に戻す。入れた後にほかの端末や Notion で変わったタスクは、上書きしない */
(function () {
  var K_NEXT = '▶次に取るべき行動リスト', K_WAIT = '☎連絡待ち', K_SOME = '💡いつかやる・たぶんやる', K_TRASH = '🗑ゴミ箱', K_DOC = '📃資料';
  var GROUPS = [['DUEOVER', '期限切れ', '入れると、予定日が今日になります（期限は変わりません）'], ['OVER', '積み残し', '入れると、予定日が今日になります'], ['INBOX', 'INBOX', '入れると、予定日が「なし → 今日」になります'], ['LATER', '明日以降', '入れると、予定日が今日に変わります'],
    ['WAIT', '連絡待ち', '入れると、種別が「連絡待ち → 次の行動」、予定日が今日になります'], ['SOME', 'いつかやる', '入れると、種別が「いつかやる → 次の行動」、予定日が今日になります']];
  var st = null;
  var last = null;     /* さっき入れた分 [{ id, name, snap, after, beforeRaw }]。元に戻せる間だけ持つ（開き直すと消える） */
  var running = false; /* 書き込みの途中（二重に押せないようにする） */
  var startNew = false; /* 新しく入れ始めた。入った1件目で「さっきの分」を入れ替える（全部失敗→やり直し、のときも前の分と混ぜない） */
  function down(err) { return typeof networkDown === 'function' ? networkDown(err) : /Failed to fetch|NetworkError|Load failed/.test(String((err && err.message) || err)); }
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = h('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function tasks() { return (typeof DUMMY_TASKS !== 'undefined' && DUMMY_TASKS) ? DUMMY_TASKS : []; }
  function find(id) { var l = tasks(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function age(t, td) { var c = t.created ? String(t.created).slice(0, 10) : ''; return c ? Math.max(0, Math.round((Date.parse(td) - Date.parse(c)) / 86400000)) : null; }
  function groupOf(t, td) {
    if (!t || t.status === 'Done' || t.status === '確認待ち' || t.kind === K_TRASH || t.kind === K_DOC) return null;
    if (t.kind === K_WAIT) return 'WAIT';
    if (t.kind === K_SOME) return t.status === 'Not Started' ? 'SOME' : null;
    if (t.status === 'In Progress') return null;
    if (LATE.kindOf(t, td) === 'over' && moves(t, td)) return 'DUEOVER';   /* 期限切れに入る物は、積み残しなどに入れない（late.js と同じ数え方。2026-12-31） */
    if (!t.date) return 'INBOX';
    if (t.date > td) return 'LATER';
    if (t.date < td && (!t.dateEnd || t.dateEnd < td)) return 'OVER';
    return null;                       /* もう今日にある */
  }
  function moves(t, td) { return t.date !== td && !(t.date && t.date < td && t.dateEnd && t.dateEnd >= td); }   /* 予定日が変わるか */
  function change(t, g, td) {          /* 入れると何が変わるか（下の件数の文に使う） */
    var out = [];
    if (g === 'WAIT' || g === 'SOME') out.push('kd');
    if (moves(t, td)) out.push('date');
    return out;
  }
  /* Worker と比べる項目。画面が持っている値の形にそろえる */
  function shape(t) { return { kind: t.kind || null, date: t.date || null, dateEnd: t.dateEnd || null, time: t.time || null, status: t.status || 'Not Started' }; }
  function overlay(t, s) {             /* Worker が返した今の値を、画面のタスクに写す */
    if (!s) return;
    ['kind', 'date', 'dateEnd', 'time', 'period', 'status', 'deadline', 'name'].forEach(function (k) { if (k in s) t[k] = s[k]; });
    syncWeekTask(t);
  }

  function shut() { if (st && st.veil.parentNode) st.veil.parentNode.removeChild(st.veil); document.removeEventListener('keydown', onKey, true); if (st && st.back && st.back.focus && document.contains(st.back)) { try { st.back.focus(); } catch (e) {} } st = null; }
  /* 選んだものがあるときは、聞いてから閉じる。書いている途中は閉じない */
  function close() { if (!st || running) return; if (st.mode === 'pick' && Object.keys(st.sel).length && !st.ask) { st.ask = true; draw(); return; } shut(); }
  function onKey(e) {
    if (!st) return;
    if (e.key === 'Escape') { if (e.isComposing) return;   /* 変換の取り消しでは閉じない */
      e.stopPropagation(); if (st.ask) { st.ask = false; draw(); } else close(); return; }
    if (e.key === 'Tab') {             /* 一覧の中だけを回る */
      var f = [].filter.call(st.box.querySelectorAll('button, input'), function (x) { return !x.disabled && x.offsetParent; });
      if (!f.length) { e.preventDefault(); return; }
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      else if (!st.box.contains(document.activeElement)) { e.preventDefault(); f[0].focus(); }
    }
  }

  /* ---------------------------------------------------------------- 書き込み（1件ずつ） */
  /* ops = [{ id, name, patch, onOk(res), onChanged(res) }]。終わったら done({ ok:[], changed:[], failed:[] })（中身は op） */
  function runOps(ops, label, done) {
    running = true;
    var out = { ok: [], changed: [], failed: [] }, i = 0, run = 0;   /* run = 続けて失敗した数 */
    function tick() { if (st && st.mode === 'busy') { st.busy = label + '… ' + Math.min(i + 1, ops.length) + ' / ' + ops.length + ' 件'; draw(); } }
    function next() {
      if (i >= ops.length) { running = false; try { rerenderTasks(); } catch (e) {} done(out); return; }
      var op = ops[i];
      /* 通信の失敗が2件続いたら、通信が切れていると見て、残りは試さずに「保存できなかった」に入れる（1件ずつ時間切れを待たせない）。
         そのタスクだけの失敗（Notion で消されていた等）は数えない */
      if (run >= 2) { op.why = '通信が切れているようなので、試していません'; op.untried = true; out.failed.push(op); i++; next(); return; }
      tick();
      Store.updateTaskChecked(op.id, op.patch, function (err, res) {
        /* 画面の写しで何か起きても、書き込みの途中のまま止まらないようにする */
        try {
          op.untried = false;
          if (err) { op.why = String((err && err.message) || err); out.failed.push(op); if (down(err)) run++; else run = 0; }
          else if (res && res.changed) { run = 0; if (op.already && op.already(res)) { op.onOk(res, true); out.ok.push(op); } else { op.onChanged(res); out.changed.push(op); } }
          else if (res && res.ok === false) { op.why = '保存できませんでした'; out.failed.push(op); run = 0; }
          else { op.onOk(res || {}); out.ok.push(op); run = 0; }
        } catch (e) {
          if (out.ok.indexOf(op) < 0 && out.changed.indexOf(op) < 0 && out.failed.indexOf(op) < 0) { op.why = '画面に写すところで失敗しました。読み直すと今の内容が出ます'; out.failed.push(op); }
        }
        i++; next();
      });
    }
    next();
  }

  /* 今日に入れる */
  function insertOps(ids) {
    var td = realToday(), ops = [];
    ids.forEach(function (id) {
      var t = find(id), g = groupOf(t, td);
      if (!t || !t.name || !g) return;
      var snap = { kind: t.kind || null, date: t.date || null, dateEnd: t.dateEnd || null, time: t.time || null, period: t.period || null };
      var patch = { expect: shape(t) };
      if (g === 'WAIT' || g === 'SOME') patch.kind = K_NEXT;
      if (moves(t, td)) patch.date = td;
      var op = { id: t.id, name: t.name, patch: patch,
        /* 返事が届かずに「失敗」と出たが、実は書けていたとき：やり直すと Worker は「変わっている」と答える。今の値が、入れようとした形そのままなら「入った」に数える */
        already: function (res) { var n = res.task; return !!n && (!patch.kind || n.kind === K_NEXT) && (!patch.date || n.date === td) && n.status === (t.status || 'Not Started'); },
        onOk: function (res, was) {
          t = find(id) || t;           /* 途中で読み直しが入っても、今のタスクに写す */
          if (patch.kind) t.kind = K_NEXT;
          if (patch.date) { if (t.dateEnd && t.date && !was) shiftTaskDay(t, td); else t.date = td; t.period = null; t.time = null; }
          syncWeekTask(t);
          overlay(t, res.task);
          /* Worker が「確かめてから書いた」と答えたときだけ、元に戻せる分に入れる。古い Worker（確かめずに書く）のときは、戻すと ほかの変更を上書きしかねないので入れない */
          if (!was && res.checked !== true) { op.unchecked = true; return; }
          if (startNew) { last = null; startNew = false; }
          var item = { id: t.id, name: t.name, snap: snap, after: shape(t), beforeRaw: res.before ? res.before.dateRaw : undefined, moved: !!patch.date };
          last = (last || []).filter(function (x) { return x.id !== t.id; }).concat([item]);
        },
        onChanged: function (res) { overlay(find(id) || t, res.task); } };
      ops.push(op);
    });
    return ops;
  }
  function apply(ids) {                /* ids を渡すのは、結果の画面からのやり直し */
    if (running || !st) return;
    if (!ids) startNew = true;
    var ops = insertOps(ids || Object.keys(st.sel));
    if (!ops.length) {
      /* やり直そうとしたら、もう入れる物が無い（読み直しで、今日に入っていると分かった等）。結果の画面に残さず、一覧に戻す */
      if (ids) { st.mode = 'pick'; st.res = null; draw(); showToast('やり直す分は、もう残っていません。今の内容を一覧に出しました'); }
      return;
    }
    st.mode = 'busy'; st.ask = false; draw();
    runOps(ops, '今日に入れています', function (r) {
      var mine = !startNew && last ? last.length : 0;                       /* この回（やり直しを含む）で、元に戻せる分 */
      var loose = r.ok.filter(function (op) { return op.unchecked; }).length;   /* 入ったが、元に戻せない分（古い Worker） */
      if (!r.changed.length && !r.failed.length) {
        shut();
        if (loose) showToast(r.ok.length + '件を今日に入れました（「元に戻す」は、裏側が新しくなるまで使えません）');
        else toastUndo((ids && mine ? '合わせて ' + mine : r.ok.length) + '件を今日に入れました');
        return;
      }
      if (!st) open0();
      st.sel = {};
      st.mode = 'result';
      /* やり直しのときは、まだ試していない物を先に（同じ2件の失敗で、後ろがずっと試されないのを防ぐ） */
      r.failed.sort(function (a, b) { return (a.untried ? 0 : 1) - (b.untried ? 0 : 1); });
      st.res = { kind: 'in', ok: r.ok, changed: r.changed, failed: r.failed, canUndo: mine > 0 };
      draw();
    });
  }

  /* 元に戻す：種別・予定日・時刻を、入れる前の値に。入れた後に変わっていたタスクは、Worker が書かずに返す */
  function undoOps(items) {
    return items.map(function (x) {
      var t = find(x.id) || { id: x.id, name: x.name };
      var patch = { expect: x.after };
      if (x.after.kind !== x.snap.kind) patch.kind = x.snap.kind;
      if (x.moved === false) { /* 予定日は動かしていない（種別だけ変えた）。日付は書かない */ }
      else if (x.beforeRaw !== undefined) patch.dateRaw = x.beforeRaw;                  /* Notion にあった値そのまま（終わりの時刻も戻る） */
      else if (x.after.date !== x.snap.date || x.after.time !== x.snap.time) patch.date = taskDateValue({ date: x.snap.date, time: x.snap.time, period: x.snap.period });
      return { id: x.id, name: x.name, patch: patch, item: x,
        onOk: function (res) {
          t = find(x.id) || t;
          t.kind = x.snap.kind; t.date = x.snap.date; t.dateEnd = x.snap.dateEnd; t.time = x.snap.time; t.period = x.snap.period;
          if (find(x.id)) { syncWeekTask(t); overlay(t, res.task); }
        },
        onChanged: function (res) { var c = find(x.id); if (c) overlay(c, res.task); } };
    });
  }
  function undoLast(only) {
    if (running || !last || !last.length) return;
    var items = only || last;
    if (typeof hideToast === 'function') hideToast();
    var wasOpen = !!st;
    if (st) { st.mode = 'busy'; st.ask = false; draw(); }
    runOps(undoOps(items), '元に戻しています', function (r) {
      /* 戻せたものと、もう変わっていたものは「さっきの分」から外す。保存できなかった分だけ、もう一度戻せる */
      var keep = {}; r.failed.forEach(function (op) { keep[op.id] = 1; });
      var doneIds = {}; r.ok.concat(r.changed).forEach(function (op) { doneIds[op.id] = 1; });
      last = last.filter(function (x) { return !doneIds[x.id] || keep[x.id]; });
      if (!last.length) last = null;
      if (!r.changed.length && !r.failed.length) {
        if (st && !wasOpen) shut();
        if (st) { st.mode = 'pick'; draw(); }
        showToast(r.ok.length + '件を元に戻しました');
        return;
      }
      if (!st) open0();
      st.mode = 'result';
      r.failed.sort(function (a, b) { return (a.untried ? 0 : 1) - (b.untried ? 0 : 1); });
      st.res = { kind: 'undo', ok: r.ok, changed: r.changed, failed: r.failed };
      draw();
    });
  }
  function toastUndo(msg) {
    showToast(msg, function () { undoLast(); });
    /* まとめて入れた後は、戻すボタンを長めに出す（ふつうは7秒）。消えた後も、この一覧を開けば戻せる */
    try { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 30000); } catch (e) {}
  }

  /* ---------------------------------------------------------------- 画面 */
  function drawBusy() {
    st.fbox.style.display = 'none';
    var l = st.list; l.textContent = '';
    var p = h('p', 'tp-busy', st.busy || '書き込んでいます…'); p.setAttribute('role', 'status');
    l.appendChild(p);
    l.appendChild(h('p', 'tp-busy2', '終わるまで、このままお待ちください。1件ずつ、今の内容を確かめてから書いています。'));
    st.bar.textContent = ''; st.bar.classList.remove('ask');
    st.x.disabled = true;
  }
  function drawResult() {
    st.fbox.style.display = 'none';
    st.x.disabled = false;
    var r = st.res, l = st.list, isIn = r.kind === 'in'; l.textContent = '';
    var head = h('div', 'tp-res'); head.setAttribute('role', 'status');
    var word = isIn ? '今日に入れました' : '元に戻しました';
    head.appendChild(h('b', null, r.ok.length ? r.ok.length + '件を' + word + '。' : (isIn ? '今日に入れられたものはありません。' : '元に戻せたものはありません。')));
    var bad = r.changed.length + r.failed.length;
    head.appendChild(document.createTextNode(' ' + bad + '件は、' + (isIn ? '入っていません。' : '戻していません。')));
    l.appendChild(head);
    function sec(cls, title, note, ops, why) {
      if (!ops.length) return;
      var s = h('div', 'tp-sec ' + cls); s.appendChild(h('h4', null, title + ' ' + ops.length + '件'));
      if (note) s.appendChild(h('p', null, note));
      var ul = h('ul'); ops.forEach(function (op) { var li = h('li', null, op.name); if (why && op.why) li.appendChild(h('span', null, op.why)); ul.appendChild(li); });
      s.appendChild(ul); l.appendChild(s);
    }
    sec('ng', isIn ? '保存できなかった（入っていない）' : '保存できなかった（戻っていない）', '通信か Notion の都合で書けませんでした。下のボタンで、この分だけやり直せます。', r.failed, true);
    sec('ch', 'ほかで変わっていた', isIn ? 'この画面を開いた後に、ほかの画面・端末や Notion で変わっていました。上書きしないように、何も書いていません。今の内容は、一覧に戻ると見られます。'
                                        : '今日に入れた後に、始めた・完了にした・日付を動かしたなど、ほかの画面・端末や Notion で変わっていました。上書きしないように、戻していません。', r.changed, false);
    sec('ok', isIn ? '今日に入った' : '元に戻した', '', r.ok, false);
    var bar = st.bar; bar.textContent = ''; bar.classList.remove('ask');
    var sum = h('div', 'sum'); bar.appendChild(sum);
    if (isIn && r.canUndo) sum.textContent = '入った分は、一覧に戻ると「元に戻す」で戻せます。';
    else if (isIn && r.ok.length) sum.textContent = '入った分の「元に戻す」は、裏側が新しくなるまで使えません。';
    if (r.failed.length) {
      var again = btn('go', isIn ? '保存できなかった ' + r.failed.length + '件をもう一度入れる' : '保存できなかった ' + r.failed.length + '件をもう一度戻す', function () {
        if (isIn) apply(r.failed.map(function (op) { return op.id; }));
        else undoLast(r.failed.map(function (op) { return op.item; }));
      });
      bar.appendChild(again);
    }
    bar.appendChild(btn('no', '一覧に戻る', function () { st.mode = 'pick'; st.res = null; draw(); }));
    bar.appendChild(btn('no shut', 'とじる', shut));
    var first = bar.querySelector('button'); if (first) first.focus();
  }

  function draw() {
    if (st.mode === 'busy') return drawBusy();
    if (st.mode === 'result') return drawResult();
    st.fbox.style.display = '';
    st.x.disabled = false;
    var td = realToday(), by = {}, q = st.q.trim().toLowerCase();
    GROUPS.forEach(function (g) { by[g[0]] = []; });
    tasks().forEach(function (t) { var g = groupOf(t, td); if (g) by[g].push(t); });
    function ord(a, b) { return ((a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order)) || String(a.name).localeCompare(String(b.name), 'ja'); }
    by.INBOX.sort(ord); by.SOME.sort(ord);
    by.DUEOVER.sort(function (a, b) { return String(a.deadline).localeCompare(String(b.deadline)) || ord(a, b); });
    by.OVER.sort(function (a, b) { return a.date.localeCompare(b.date) || ord(a, b); });
    by.LATER.sort(function (a, b) { return a.date.localeCompare(b.date) || ord(a, b); });
    by.WAIT.sort(function (a, b) { return String(a.created || '9').localeCompare(String(b.created || '9')); });
    Object.keys(st.sel).forEach(function (id) { var t = find(id); if (!t || !groupOf(t, td)) delete st.sel[id]; });
    var ids = Object.keys(st.sel);
    if (!ids.length) { st.onlySel = false; st.ask = false; }

    var f = st.fbox; f.textContent = '';
    function chip(label, n, on, fn) { var b = btn(null, label, fn); if (n != null) b.appendChild(h('b', null, String(n))); b.setAttribute('aria-pressed', String(on)); f.appendChild(b); return b; }
    chip('すべて', null, !st.g && !st.onlySel, function () { st.g = null; st.onlySel = false; draw(); });
    GROUPS.forEach(function (g) { chip(g[1], by[g[0]].length, st.g === g[0] && !st.onlySel, function () { st.g = st.g === g[0] && !st.onlySel ? null : g[0]; st.onlySel = false; draw(); }); });
    if (ids.length) chip('選んだもの', ids.length, st.onlySel, function () { st.onlySel = !st.onlySel; draw(); }).className = 'sel';
    f.appendChild(st.search);

    var l = st.list, top = l.scrollTop; l.textContent = '';
    if (last && last.length) {
      var lb = h('div', 'tp-last'); lb.appendChild(h('span', null, 'さっき ' + last.length + '件を今日に入れました。'));
      lb.appendChild(btn(null, '元に戻す', function () { undoLast(); })); l.appendChild(lb);
    }
    var shown = 0;
    GROUPS.forEach(function (g) {
      if (!st.onlySel && st.g && st.g !== g[0]) return;
      var rows = by[g[0]].filter(function (t) { return (!q || String(t.name).toLowerCase().indexOf(q) >= 0) && (!st.onlySel || st.sel[t.id]); });
      if (!rows.length) return;
      shown += rows.length;
      var gh = h('div', 'tp-g', g[1] + ' ' + rows.length + '件'); gh.appendChild(h('span', null, g[2]));
      var every = rows.every(function (t) { return st.sel[t.id]; });
      var gb = btn(null, every ? 'この組の選びを外す' : 'この組を全部選ぶ', function () { rows.forEach(function (t) { if (every) delete st.sel[t.id]; else st.sel[t.id] = 1; }); st.keepG = g[0]; draw(); });
      gb.setAttribute('aria-label', g[1] + (every ? 'の選びを外す' : 'を全部選ぶ')); gb.dataset.g = g[0];
      gh.appendChild(gb);
      l.appendChild(gh);
      /* 1件1枚のカード（2026-12-30）。カードのどこを押しても選べる。名前は切らずに全部、やることは出だしの2行、下に期限などの札 */
      var grid = h('div', 'tp-grid g-' + g[0].toLowerCase());
      rows.forEach(function (t) {
        var r = h('label', 'tp-r tp-c' + (st.sel[t.id] ? ' on' : ''));
        var cb = h('input'); cb.type = 'checkbox'; cb.checked = !!st.sel[t.id];
        cb.addEventListener('change', function () { if (cb.checked) st.sel[t.id] = 1; else delete st.sel[t.id]; st.keep = t.id; draw(); });
        cb.dataset.id = t.id;
        r.appendChild(cb);
        r.appendChild(h('span', 'n', t.name));
        var memo = String(t.naiyo || '').replace(/\s*\n\s*/g, '　').trim();
        if (memo) r.appendChild(h('span', 'memo', memo));
        var f = h('span', 'f');
        var G = window.GTD, pj = G && G.pid ? G.pid(t) : null, pn = pj && G.pname ? G.pname(pj) : '';
        if (pn) f.appendChild(h('span', 'pj', pn));
        if (t.assignee === 'AI') f.appendChild(h('span', 'ai', 'AI'));
        if (g[0] === 'WAIT' && age(t, td) != null) f.appendChild(h('span', 'c dl ag' + (age(t, td) >= 10 ? ' old' : ''), '登録から' + age(t, td) + '日'));
        if (t.deadline) f.appendChild(h('span', 'c dl', '期限 ' + md(String(t.deadline).slice(0, 10))));
        /* カードには、そのタスクだけの違いを出す（今の予定日、外れる時刻）。組で同じ変化は見出しに書いてある */
        if (t.date && moves(t, td)) { var cs = h('span', 'c', '予定日 '); cs.appendChild(h('b', null, md(t.date) + ' → 今日')); f.appendChild(cs); }
        if ((t.time || t.period) && moves(t, td)) f.appendChild(h('span', 'c tm', '時刻は外れます'));
        if (f.firstChild) r.appendChild(f);
        grid.appendChild(r);
      });
      l.appendChild(grid);
    });
    if (!shown) l.appendChild(h('p', 'tp-none', q ? '「' + st.q + '」に合うタスクはありません' : '今日に入れられるタスクはありません'));
    l.scrollTop = top;
    if (st.keep) { var kc = l.querySelector('input[data-id="' + st.keep + '"]'); if (kc) kc.focus(); st.keep = null; }
    if (st.keepG) { var kg = l.querySelector('button[data-g="' + st.keepG + '"]'); if (kg) kg.focus(); st.keepG = null; }

    var nd = 0, nk = 0;
    ids.forEach(function (id) { var t = find(id), g = groupOf(t, td); change(t, g, td).forEach(function (c) { if (c === 'kd') nk++; else nd++; }); });
    var bar = st.bar; bar.textContent = '';
    var sum = h('div', 'sum'); sum.setAttribute('aria-live', 'polite'); bar.appendChild(sum);
    if (st.ask) {
      bar.classList.add('ask');
      sum.appendChild(h('b', null, '選んだ ' + ids.length + '件は、今日に入れずに閉じますか？'));
      bar.appendChild(btn('no', '選びに戻る', function () { st.ask = false; draw(); }));
      bar.appendChild(btn('no shut', '入れずに閉じる', shut));
      return;
    }
    bar.classList.remove('ask');
    if (!ids.length) sum.textContent = '入れたいタスクにチェックを付けてください。付けただけでは何も変わりません。';
    else {
      sum.appendChild(h('b', null, ids.length + '件を選んでいます。'));
      sum.appendChild(document.createTextNode(' 予定日が今日に変わる ' + nd + '件' + (nk ? '、種別が「次の行動」に変わる ' + nk + '件' : '') + '。期限は変えません。'));
    }
    var go = btn('go', ids.length ? ids.length + '件を今日に入れる' : '今日に入れる', function () { apply(); });
    go.disabled = !ids.length;
    bar.appendChild(go);
  }

  function open0(group) {
    var back = document.activeElement;
    var veil = h('div', 'tp-veil'), box = h('div', 'tp');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'tp-title');
    var head = h('div', 'tp-h'), ttl = h('h3', null, '今日に入れるタスクを選ぶ'); ttl.id = 'tp-title'; head.appendChild(ttl);
    var x = btn('x', 'とじる', close); head.appendChild(x);
    var fbox = h('div', 'tp-f'), search = h('input'); search.type = 'search'; search.placeholder = '名前でしぼる'; search.setAttribute('aria-label', '名前でしぼる');
    var list = h('div', 'tp-l'), bar = h('div', 'tp-b');
    box.appendChild(head); box.appendChild(fbox); box.appendChild(list); box.appendChild(bar); veil.appendChild(box);
    /* 外側を押して閉じるのは、一覧で何も選んでいないときだけ */
    veil.addEventListener('mousedown', function (e) { if (e.target === veil && st && st.mode === 'pick' && !Object.keys(st.sel).length) shut(); });
    st = { veil: veil, box: box, fbox: fbox, list: list, bar: bar, search: search, x: x, sel: {}, g: group || null, q: '', back: back, onlySel: false, ask: false, keep: null, mode: 'pick', res: null, busy: '' };
    search.addEventListener('input', function () { st.q = search.value; var pos = search.selectionStart; draw(); search.focus(); try { search.setSelectionRange(pos, pos); } catch (e) {} });
    document.body.appendChild(veil);
    document.addEventListener('keydown', onKey, true);
  }
  window.openTodayPicker = function (group) {
    if (running) return;               /* 書いている途中は、開き直さない */
    if (st) shut();
    open0(group);
    draw();
    st.x.focus();
  };
  window.todayPickerGroupOf = groupOf;
})();
