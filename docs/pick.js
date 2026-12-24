/* 今日に入れるタスクを選ぶ一覧（2026-12-24 見本）。Main のボード・GTD のページ・Setup から開く。
   積み残し・INBOX・明日以降・連絡待ち・いつかやる を1件1行で見て、まとめて今日に入れる。
   入れる前に、件数と「何が変わるか」（予定日・種別）を見せる。入れた後は「元に戻す」（お知らせと、この一覧の上の両方）。期限は変えない */
(function () {
  var K_NEXT = '▶次に取るべき行動リスト', K_WAIT = '☎連絡待ち', K_SOME = '💡いつかやる・たぶんやる', K_TRASH = '🗑ゴミ箱', K_DOC = '📃資料';
  var GROUPS = [['OVER', '積み残し', '入れると、予定日が今日になります'], ['INBOX', 'INBOX', '入れると、予定日が「なし → 今日」になります'], ['LATER', '明日以降', '入れると、予定日が今日に変わります'],
    ['WAIT', '連絡待ち', '入れると、種別が「連絡待ち → 次の行動」、予定日が今日になります'], ['SOME', 'いつかやる', '入れると、種別が「いつかやる → 次の行動」、予定日が今日になります']];
  var st = null, last = null;   /* last = さっき入れた分（元に戻せる間だけ持つ） */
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
    if (!t.date) return 'INBOX';
    if (t.date > td) return 'LATER';
    if (t.date < td && (!t.dateEnd || t.dateEnd < td)) return 'OVER';
    return null;                       /* もう今日にある */
  }
  /* 入れると何が変わるか（言葉） */
  function change(t, g, td) {
    var out = [];
    if (g === 'WAIT') out.push(['kd', '種別', '連絡待ち → 次の行動']);
    if (g === 'SOME') out.push(['kd', '種別', 'いつかやる → 次の行動']);
    if (!t.date) out.push(['', '予定日', 'なし → 今日']);
    else if (t.date !== td && !(t.date < td && t.dateEnd && t.dateEnd >= td)) out.push(['', '予定日', md(t.date) + ' → 今日' + (t.time || t.period ? '（時刻は外れます）' : '')]);
    return out;
  }
  function shut() { if (st && st.veil.parentNode) st.veil.parentNode.removeChild(st.veil); document.removeEventListener('keydown', onKey, true); if (st && st.back && st.back.focus) { try { st.back.focus(); } catch (e) {} } st = null; }
  /* 選んだものがあるときは、聞いてから閉じる */
  function close() { if (!st) return; if (Object.keys(st.sel).length && !st.ask) { st.ask = true; draw(); return; } shut(); }
  function onKey(e) {
    if (!st) return;
    if (e.key === 'Escape') { e.stopPropagation(); if (st.ask) { st.ask = false; draw(); } else close(); return; }
    if (e.key === 'Tab') {             /* 一覧の中だけを回る */
      var f = [].filter.call(st.box.querySelectorAll('button, input'), function (x) { return !x.disabled && x.offsetParent; });
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  }
  function undoLast() {
    if (!last) return;
    var l = last; last = null;
    if (typeof hideToast === 'function') hideToast();
    l.snaps.forEach(function (x) { restoreTask(x.t, x.snap); });
    rerenderTasks();
    showToast(l.snaps.length + '件を元に戻しました');
    if (st) draw();
  }

  function draw() {
    var td = realToday(), by = {}, q = st.q.trim().toLowerCase();
    GROUPS.forEach(function (g) { by[g[0]] = []; });
    tasks().forEach(function (t) { var g = groupOf(t, td); if (g) by[g].push(t); });
    function ord(a, b) { return ((a.order == null ? 1e9 : a.order) - (b.order == null ? 1e9 : b.order)) || String(a.name).localeCompare(String(b.name), 'ja'); }
    by.INBOX.sort(ord); by.SOME.sort(ord);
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
    if (last) {
      var lb = h('div', 'tp-last'); lb.appendChild(h('span', null, 'さっき ' + last.snaps.length + '件を今日に入れました。'));
      lb.appendChild(btn(null, '元に戻す', undoLast)); l.appendChild(lb);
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
      rows.forEach(function (t) {
        var r = h('label', 'tp-r' + (st.sel[t.id] ? ' on' : ''));
        var cb = h('input'); cb.type = 'checkbox'; cb.checked = !!st.sel[t.id];
        cb.addEventListener('change', function () { if (cb.checked) st.sel[t.id] = 1; else delete st.sel[t.id]; st.keep = t.id; draw(); });
        cb.dataset.id = t.id;
        r.appendChild(cb);
        r.appendChild(h('span', 'n', t.name)); r.title = t.name;
        if (t.assignee === 'AI') r.appendChild(h('span', 'ai', 'AI'));
        if (g[0] === 'WAIT' && age(t, td) != null) r.appendChild(h('span', 'c dl ag' + (age(t, td) >= 10 ? ' old' : ''), '登録から' + age(t, td) + '日'));
        if (t.deadline) r.appendChild(h('span', 'c dl', '期限 ' + md(String(t.deadline).slice(0, 10))));
        /* 行には、その行だけの違いを出す（今の予定日、外れる時刻）。組で同じ変化は見出しに書いてある */
        if (t.date && t.date !== td && !(t.date < td && t.dateEnd && t.dateEnd >= td)) { var cs = h('span', 'c', '予定日 '); cs.appendChild(h('b', null, md(t.date) + ' → 今日')); r.appendChild(cs); }
        if (t.time || t.period) r.appendChild(h('span', 'c tm', '時刻は外れます'));
        l.appendChild(r);
      });
    });
    if (!shown) l.appendChild(h('p', 'tp-none', q ? '「' + st.q + '」に合うタスクはありません' : '今日に入れられるタスクはありません'));
    l.scrollTop = top;
    if (st.keep) { var kc = l.querySelector('input[data-id="' + st.keep + '"]'); if (kc) kc.focus(); st.keep = null; }
    if (st.keepG) { var kg = l.querySelector('button[data-g="' + st.keepG + '"]'); if (kg) kg.focus(); st.keepG = null; }

    var nd = 0, nk = 0;
    ids.forEach(function (id) { var t = find(id), g = groupOf(t, td); change(t, g, td).forEach(function (c) { if (c[0] === 'kd') nk++; else nd++; }); });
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
    var go = btn('go', ids.length ? ids.length + '件を今日に入れる' : '今日に入れる', apply);
    go.disabled = !ids.length;
    bar.appendChild(go);
  }

  function apply() {
    var td = realToday(), ids = Object.keys(st.sel), snaps = [], items = [];
    ids.forEach(function (id) {
      var t = find(id), g = groupOf(t, td);
      if (!t || !t.name || !g) return;
      var patch = {};
      snaps.push({ t: t, snap: taskSnap(t) });
      if (g === 'WAIT' || g === 'SOME') { t.kind = K_NEXT; patch.kind = K_NEXT; }
      if (t.date !== td && !(t.date && t.date < td && t.dateEnd && t.dateEnd >= td)) {
        if (t.dateEnd && t.date) shiftTaskDay(t, td); else { t.date = td; }
        t.period = null; t.time = null; patch.date = td; patch.dateEnd = t.dateEnd || null;
      }
      syncWeekTask(t);
      items.push({ id: t.id, patch: patch });
    });
    shut();
    if (!items.length) return;
    Store.updateTasks(items);
    last = { snaps: snaps };
    rerenderTasks();
    showToast(items.length + '件を今日に入れました', undoLast);
    /* まとめて入れた後は、戻すボタンを長めに出す（ふつうは7秒）。消えた後も、この一覧を開けば戻せる */
    try { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 30000); } catch (e) {}
  }

  window.openTodayPicker = function (group) {
    if (st) shut();
    var back = document.activeElement;
    var veil = h('div', 'tp-veil'), box = h('div', 'tp');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'tp-title');
    var head = h('div', 'tp-h'), ttl = h('h3', null, '今日に入れるタスクを選ぶ'); ttl.id = 'tp-title'; head.appendChild(ttl);
    var x = btn('x', 'とじる', close); head.appendChild(x);
    var fbox = h('div', 'tp-f'), search = h('input'); search.type = 'search'; search.placeholder = '名前でしぼる'; search.setAttribute('aria-label', '名前でしぼる');
    var list = h('div', 'tp-l'), bar = h('div', 'tp-b');
    box.appendChild(head); box.appendChild(fbox); box.appendChild(list); box.appendChild(bar); veil.appendChild(box);
    /* 外側を押して閉じるのは、何も選んでいないときだけ */
    veil.addEventListener('mousedown', function (e) { if (e.target === veil && !Object.keys(st.sel).length) shut(); });
    st = { veil: veil, box: box, fbox: fbox, list: list, bar: bar, search: search, sel: {}, g: group || null, q: '', back: back, onlySel: false, ask: false, keep: null };
    search.addEventListener('input', function () { st.q = search.value; var pos = search.selectionStart; draw(); search.focus(); try { search.setSelectionRange(pos, pos); } catch (e) {} });
    document.body.appendChild(veil);
    document.addEventListener('keydown', onKey, true);
    draw();
    x.focus();
  };
  window.todayPickerGroupOf = groupOf;
})();
