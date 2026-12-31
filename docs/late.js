/* 期限切れ・今日まで・積み残しを数える所は、ここ1つ（2026-12-31。カレンダーの作り直し2段目）。
   どの画面も LATE.get() の同じ数を出す。
     期限切れ = 期限 が今日より前（期限が今日のものは「今日まで」に分ける）
     積み残し = 実施予定日（期間のあるものは最後の日）が今日より前
   どちらも Done と ゴミ箱 は数えない。両方に当たるタスクは「期限切れ」だけに入れる（二重に数えない）。
   件数を押すと、その場で名前の一覧が開く（せまい画面は下から出る板）。
   「今日やる」「明日」「日付を選ぶ」は実施予定日だけを変える。期限は「期限を変える」でだけ変わる。 */
(function () {
  var K_SOME = '💡いつかやる・たぶんやる', K_TRASH = '🗑ゴミ箱', K_NEXT = '▶次に取るべき行動リスト';
  var TABS = [['over', '期限切れ', '期限を過ぎて、まだ終わっていないタスク'],
              ['due', '今日まで', '期限が今日のタスク'],
              ['carry', '積み残し', 'やる日を過ぎて、まだ終わっていないタスク（期限切れは左に入れています）']];
  var ICON = {
    flag: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14.5v-12M3.5 3h8l-2 3 2 3h-8" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    today: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.8V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    carry: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h8.2a3 3 0 0 1 0 6H6.5M5 3 2.5 5.5 5 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.2 8.4 3 3 6.4-6.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cal: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.3" y="3.3" width="11.4" height="10.2" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2.5 6.6h11M5.3 1.9v2.6M10.7 1.9v2.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
  };
  var CHIP_ICON = { over: ICON.flag, due: ICON.today, carry: ICON.carry };
  function today() { return typeof realToday === 'function' ? realToday() : new Date().toISOString().slice(0, 10); }
  function d10(v) { return v ? String(v).slice(0, 10) : null; }
  function lastDay(t) { return t.dateEnd && t.dateEnd > t.date ? d10(t.dateEnd) : d10(t.date); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

  /* ---- 数える（ここだけ） ---- */
  /* 1件がどちらに入るか。GTD のカードの印・今日に入れるタスクを選ぶ・タイムラインの持ち越しも、これで決める */
  function kindOf(t, td) {
    td = td || today();
    if (!t || t.status === 'Done' || t.kind === K_TRASH) return '';
    var dl = d10(t.deadline);
    if (dl && dl < td) return 'over';
    return t.date && lastDay(t) < td ? 'carry' : '';
  }
  function get() {
    var td = today(), out = { today: td, over: [], due: [], carry: [] };
    (typeof DUMMY_TASKS === 'undefined' ? [] : DUMMY_TASKS || []).forEach(function (t) {
      var k = kindOf(t, td);
      if (k) out[k].push(t);
      if (k !== 'over' && t && t.status !== 'Done' && t.kind !== K_TRASH && d10(t.deadline) === td) out.due.push(t);
    });
    out.over.sort(function (a, b) { return d10(a.deadline) < d10(b.deadline) ? -1 : d10(a.deadline) > d10(b.deadline) ? 1 : 0; });
    out.carry.sort(function (a, b) { return lastDay(a) < lastDay(b) ? -1 : lastDay(a) > lastDay(b) ? 1 : 0; });
    return out;
  }
  /* 期限切れ・今日まで のタスクが「手当て済み」か。やる日がこれから（今日を含む）に入っていれば済み */
  function handled(t, td) {
    if (t.kind === K_SOME) return { ok: true, text: 'いつかへ送った' };
    if (!t.date) return { ok: false, text: 'やる日が決まっていない' };
    var ld = lastDay(t);
    if (ld < td) return { ok: false, text: 'やる日（' + md(ld) + '）も過ぎた' };
    var d = d10(t.date) < td ? td : d10(t.date);
    return { ok: true, text: d === td ? '今日やる' : md(d) + ' にやる' };
  }

  /* ---- 件数の札（どの画面も同じ物） ---- */
  function fillChips(box) {
    var g = get(), any = false;
    box.textContent = '';
    TABS.forEach(function (tb) {
      var n = g[tb[0]].length;
      if (!n) return;
      any = true;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'late-chip k-' + tb[0]; b.dataset.late = tb[0];   /* k- を付けるのは、GTD の前からある .carry の決まりとぶつけないため */
      b.innerHTML = CHIP_ICON[tb[0]] + '<span>' + tb[1] + '</span><b>' + n + '</b>';
      b.setAttribute('aria-label', tb[1] + ' ' + n + '件。押すと一覧が開きます');
      b.setAttribute('aria-haspopup', 'dialog');
      b.title = tb[2] + '（押すと一覧）';
      box.appendChild(b);
    });
    box.hidden = !any && box.dataset.keep !== '1';
    if (!any && box.dataset.keep === '1') { var s = document.createElement('span'); s.className = 'late-none'; s.textContent = '期限切れ・積み残しはありません'; box.appendChild(s); }
    box.classList.toggle('empty', !any);
  }
  function chips(opts) {
    var box = document.createElement('span');
    box.className = 'late-chips' + (opts && opts.cls ? ' ' + opts.cls : '');
    if (opts && opts.keep) box.dataset.keep = '1';
    fillChips(box);
    return box;
  }
  function fill(root) { [].forEach.call((root || document).querySelectorAll('.late-chips'), fillChips); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.late-chip');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    open(b, b.dataset.late);
  }, true);

  /* ---- 一覧（その場で開く） ---- */
  var P = null;   /* { pop, veil, tab, sel:{id:1}, openRow } */
  function isSheet() { return window.matchMedia('(max-width: 700px)').matches; }
  function close() {
    if (!P) return;
    var from = P.from;
    P.pop.remove(); P.veil.remove();
    document.removeEventListener('keydown', onKey, true);
    P = null;
    if (from && from.dataset) { var back = [].filter.call(document.querySelectorAll('.late-chip.k-' + from.dataset.late), function (b) { return b.getClientRects().length; })[0]; if (back) { try { back.focus({ preventScroll: true }); } catch (e) {} } }
  }
  function onKey(e) {
    if (e.key !== 'Escape' || !P) return;
    if (window.DP && DP.isOpen()) return;
    if (document.querySelector('.task-editor')) return;
    e.stopPropagation(); close();
  }
  function open(anchor, tab) {
    close();
    var veil = document.createElement('div'); veil.className = 'late-veil';
    var pop = document.createElement('div'); pop.className = 'late-pop';
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', '期限切れと積み残しの一覧');
    veil.addEventListener('click', close);
    document.body.appendChild(veil); document.body.appendChild(pop);
    P = { pop: pop, veil: veil, tab: tab || 'over', sel: {}, openRow: null, from: anchor };
    if (isSheet()) pop.classList.add('sheet');
    else {
      var r = anchor ? anchor.getBoundingClientRect() : { width: 0 }, W = Math.min(600, window.innerWidth - 24);
      if (!r.width) r = { left: (window.innerWidth - W) / 2, bottom: 72 };   /* 見えていない札から開かれたときは、上の中央に */
      var left = Math.max(12, Math.min(r.left, window.innerWidth - W - 12));
      var top = r.bottom + 8, room = window.innerHeight - top - 12;
      pop.style.width = W + 'px'; pop.style.left = left + 'px';
      if (room < 320) { top = Math.max(12, window.innerHeight - 12 - Math.min(560, window.innerHeight - 24)); }
      pop.style.top = top + 'px';
      pop.style.maxHeight = (window.innerHeight - top - 12) + 'px';
    }
    document.addEventListener('keydown', onKey, true);
    draw();
    var f = pop.querySelector('.late-tab[aria-selected="true"]'); if (f) f.focus();
  }
  function btn(cls, html, label, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.innerHTML = html;
    if (label) { b.setAttribute('aria-label', label); b.title = label; }
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(b, e); });
    return b;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function acts(list, one) {
    /* list = 動かすタスク。one = 1件の行のボタンか（まとめてのときは false） */
    var td = today(), box = document.createElement('div');
    box.className = 'late-acts';
    var names = one ? '「' + list[0].name + '」を' : list.length + '件を';
    box.appendChild(btn('la done', ICON.check + '<span>完了</span>', names + '完了にする', function () { act('done', list); }));
    box.appendChild(btn('la', '<span>今日やる</span>', names + '今日やる（やる日だけ変える）', function () { act('date', list, td); }));
    box.appendChild(btn('la', '<span>明日</span>', names + '明日にする（やる日だけ変える）', function () { act('date', list, addDays(td, 1)); }));
    box.appendChild(btn('la', ICON.cal + '<span>日付を選ぶ</span>', names + 'やる日を選ぶ', function (b) {
      DP.open({ anchor: b, value: one ? d10(list[0].date) : null, title: 'やる日', name: one ? list[0].name : list.length + '件まとめて',
        note: 'やる日だけを変えます。期限は変わりません。', min: td, onPick: function (d) { if (d) act('date', list, d); } });
    }));
    box.appendChild(btn('la', '<span>いつかへ</span>', names + '「いつかやる」へ送る（やる日を外す）', function () { act('some', list); }));
    if (P.tab !== 'carry') box.appendChild(btn('la dl', ICON.flag + '<span>期限を変える</span>', names + '期限を変える', function (b) {
      DP.open({ anchor: b, value: one ? d10(list[0].deadline) : null, title: '期限', name: one ? list[0].name : list.length + '件まとめて',
        note: '期限を変えます。やる日は変わりません。', clear: true, clearLabel: '期限なし',
        onPick: function (d) { act('deadline', list, d || null); } });
    }));
    return box;
  }
  function draw() {
    if (!P) return;
    var g = get(), td = g.today, pop = P.pop, keepTop = (pop.querySelector('.late-list') || {}).scrollTop || 0;
    var fa = document.activeElement, fkey = null;
    if (fa && pop.contains(fa)) { var fr = fa.closest('.late-row'), fz = fa.closest('.late-row, .late-bar, .late-head') || pop; fkey = { id: fr ? fr.dataset.id : null, zone: fz.className.split(' ')[0], i: [].indexOf.call(fz.querySelectorAll('button, input'), fa) }; }
    if (!g[P.tab].length) { var alt = TABS.filter(function (x) { return g[x[0]].length; })[0]; if (alt) P.tab = alt[0]; }
    var list = g[P.tab];
    Object.keys(P.sel).forEach(function (id) { if (!list.some(function (t) { return t.id === id; })) delete P.sel[id]; });
    pop.textContent = '';
    var head = document.createElement('div'); head.className = 'late-head';
    var tabs = document.createElement('div'); tabs.className = 'late-tabs'; tabs.setAttribute('role', 'tablist');
    TABS.forEach(function (tb) {
      var b = btn('late-tab ' + tb[0], CHIP_ICON[tb[0]] + '<span>' + tb[1] + '</span><b>' + g[tb[0]].length + '</b>', null, function () { P.tab = tb[0]; P.sel = {}; P.openRow = null; draw(); });
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(P.tab === tb[0]));
      tabs.appendChild(b);
    });
    head.appendChild(tabs);
    head.appendChild(btn('late-x', ICON.x, '閉じる', close));
    pop.appendChild(head);
    var tb = TABS.filter(function (x) { return x[0] === P.tab; })[0];
    var hint = document.createElement('p'); hint.className = 'late-hint'; hint.textContent = tb[2];
    pop.appendChild(hint);
    if (!list.length) {
      var none = document.createElement('p'); none.className = 'late-empty'; none.textContent = tb[1] + 'のタスクはありません';
      pop.appendChild(none);
      return;
    }
    /* まとめて */
    var selIds = Object.keys(P.sel), bar = document.createElement('div');
    bar.className = 'late-bar' + (selIds.length ? ' on' : '');
    var all = document.createElement('label'); all.className = 'late-all';
    var cb = document.createElement('input'); cb.type = 'checkbox';
    cb.checked = selIds.length === list.length; cb.indeterminate = selIds.length > 0 && selIds.length < list.length;
    cb.addEventListener('change', function () { P.sel = {}; if (cb.checked) list.forEach(function (t) { P.sel[t.id] = 1; }); draw(); });
    all.appendChild(cb);
    all.appendChild(document.createTextNode(selIds.length ? selIds.length + '件を選択中' : '全部選ぶ（' + list.length + '件）'));
    bar.appendChild(all);
    if (selIds.length) bar.appendChild(acts(list.filter(function (t) { return P.sel[t.id]; }), false));
    pop.appendChild(bar);
    /* 1件ずつ */
    var ul = document.createElement('div'); ul.className = 'late-list';
    list.forEach(function (t) {
      var row = document.createElement('div'); row.className = 'late-row' + (P.sel[t.id] ? ' sel' : '') + (P.openRow === t.id ? ' open' : '');
      row.dataset.id = t.id;
      var c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!P.sel[t.id];
      c.setAttribute('aria-label', '「' + t.name + '」を選ぶ');
      c.addEventListener('change', function () { if (c.checked) P.sel[t.id] = 1; else delete P.sel[t.id]; draw(); });
      row.appendChild(c);
      var main = document.createElement('div'); main.className = 'late-main';
      var nm = btn('late-name', esc(t.name), '「' + t.name + '」を開く', function () { if (typeof openTaskEditor === 'function') openTaskEditor(t.id); });
      main.appendChild(nm);
      var meta = document.createElement('div'); meta.className = 'late-meta';
      var dl = d10(t.deadline);
      if (dl) {
        var n = daysBetween(dl, td);
        meta.innerHTML += '<span class="lm dl' + (n > 0 ? ' over' : '') + '">' + ICON.flag + '期限 ' + mdw(dl) + (n > 0 ? '・' + n + '日過ぎ' : n === 0 ? '・今日' : '') + '</span>';
      }
      if (t.date) {
        var ld = lastDay(t), m = daysBetween(ld, td);
        meta.innerHTML += '<span class="lm' + (m > 0 ? ' old' : '') + '">やる日 ' + mdw(d10(t.date)) + (t.dateEnd && t.dateEnd > t.date ? '〜' + md(ld) : '') + (m > 0 ? '・' + m + '日前' : '') + '</span>';
      }
      if (P.tab !== 'carry') {
        var h = handled(t, td);
        meta.innerHTML += '<span class="lh ' + (h.ok ? 'ok' : 'no') + '">' + (h.ok ? ICON.check : '') + esc(h.ok ? '手当て済み：' + h.text : 'まだ：' + h.text) + '</span>';
      }
      if (t.assignee === 'AI') meta.innerHTML += '<span class="lm ai">AI</span>';
      main.appendChild(meta);
      main.appendChild(acts([t], true));
      row.appendChild(main);
      row.appendChild(btn('late-more', '<span>動かす</span>', '「' + t.name + '」を動かすボタンを出す', function () { P.openRow = P.openRow === t.id ? null : t.id; draw(); }));
      ul.appendChild(row);
    });
    pop.appendChild(ul);
    var foot = document.createElement('p'); foot.className = 'late-foot';
    foot.textContent = '「今日やる」「明日」「日付を選ぶ」は、やる日だけを変えます。期限は「期限を変える」でだけ変わります。';
    pop.appendChild(foot);
    ul.scrollTop = keepTop;
    if (fkey) {
      var z = fkey.id ? pop.querySelector('.late-row[data-id="' + fkey.id + '"]') : pop.querySelector('.' + fkey.zone);
      var n = z && z.querySelectorAll('button, input')[fkey.i];
      try { (n || pop.querySelector('.late-tab[aria-selected="true"]')).focus({ preventScroll: true }); } catch (e) {}
    }
  }

  /* ---- 動かす（1件でも、まとめてでも同じ道）。すぐ元に戻せる ---- */
  function act(kind, list, arg) {
    list = list.map(function (t) { return liveTask(t); });
    if (!list.length) return;
    var snaps = list.map(function (t) { return { t: t, s: taskSnap(t), deadline: t.deadline || null }; });
    var patches = [], moved = 0, skipped = 0;
    list.forEach(function (t) {
      var p = null;
      if (kind === 'done') {
        p = Object.assign({ status: 'Done' }, typeof settleSession === 'function' ? settleSession(t) : {});
        t.status = 'Done'; t.doneDate = today();
        if (typeof awardExp === 'function') awardExp(t);
        if (typeof trackClear === 'function') trackClear(t.date);
      } else if (kind === 'date') {
        if (d10(t.date) === arg && !t.dateEnd && t.kind !== K_SOME) return;
        /* 期間のあるタスク：まとめては動かさない（1件ずつ決める。2026-12-23 のしんすけさんの返事）。その日が期間の途中なら、そのまま */
        if (t.dateEnd && t.dateEnd > t.date) {
          if (list.length > 1) { skipped++; return; }
          if (d10(t.date) <= arg && arg <= lastDay(t)) return;
        }
        shiftTaskDay(t, arg);                       /* 期間のあるものは、長さを保って一緒に動く */
        p = { date: arg, keepTime: true };
        if (t.kind === K_SOME) { t.kind = K_NEXT; p.kind = K_NEXT; }   /* 「いつか」に日を入れたら「次の行動」に戻す（選ぶ一覧と同じ） */
      } else if (kind === 'some') {
        t.kind = K_SOME; t.date = null; t.dateEnd = null; t.time = null; t.period = null;
        p = { kind: K_SOME, date: null };
      } else if (kind === 'deadline') {
        if ((t.deadline || null) === arg) return;
        t.deadline = arg;
        p = { deadline: arg };
      }
      if (!p) return;
      moved++;
      syncWeekTask(t);
      patches.push({ id: t.id, patch: p });
    });
    var skipNote = skipped ? '（期間のある' + skipped + '件は、まとめては動かしません。1件ずつ決めてください）' : '';
    if (!moved) { showToast(skipped ? '期間のあるタスクは、まとめては動かしません。1件ずつ決めてください' : '変わる所がありませんでした'); return; }
    if (patches.length === 1) Store.updateTask(patches[0].id, patches[0].patch, null, function (err) {
      /* 保存できなかった：画面は保存の仕組みが前の値に戻す。知らせを消し、描き直して、読み直す（setTaskDate と同じ） */
      hideToast(); after();
      if (typeof onSaveFail === 'function') onSaveFail(err);
      if (typeof loadWeek === 'function') loadWeek(state.weekStart, { quiet: true });
    });
    else Store.updateTasks(patches);
    var what = moved === 1 ? '「' + liveTask({ id: patches[0].id }).name + '」を' : moved + '件を';
    var msg = kind === 'done' ? what + '完了にしました'
      : kind === 'date' ? what + mdw(arg) + ' にやることにしました（期限はそのまま）'
      : kind === 'some' ? what + '「いつかやる」へ送りました'
      : what + (arg ? '期限 ' + mdw(arg) + ' にしました' : '期限なしにしました');
    msg += skipNote;
    var ids = {}; patches.forEach(function (x) { ids[x.id] = 1; });
    function undo() {
      var back = [];
      snaps.forEach(function (x) {
        if (!ids[x.t.id]) return;                    /* 動かさなかったものは触らない */
        if (kind === 'done') { restoreTask(x.t, x.s); return; }   /* 完了の取り消しは Board と同じ道（時間の記録も戻す） */
        var t = liveTask(x.t), s = x.s;
        t.date = s.date; t.dateEnd = s.dateEnd; t.period = s.period; t.time = s.time || null; t.kind = s.kind; t.deadline = x.deadline;
        syncWeekTask(t);
        back.push({ id: t.id, patch: kind === 'deadline' ? { deadline: x.deadline } : { date: taskDateValue(t), dateEnd: t.dateEnd || null, kind: t.kind } });
      });
      if (back.length === 1) Store.updateTask(back[0].id, back[0].patch); else if (back.length) Store.updateTasks(back);
      after();
      showToast('元に戻しました');
    }
    if (P) P.sel = {};                    /* 動かしたら、選んだ印は外す */
    after();
    showToast(msg, undo);
  }
  function after() {
    if (typeof rerenderTasks === 'function') rerenderTasks();
    refresh();
  }
  function refresh() { fill(document); draw(); }

  window.LATE = { kindOf: kindOf, get: get, handled: handled, chips: chips, fill: fill, open: open, close: close, refresh: refresh, redraw: draw, isOpen: function () { return !!P; }, act: act };
  window.addEventListener('resize', function () { if (P && isSheet() !== P.pop.classList.contains('sheet')) close(); });
})();
/* タスクを描き直すたびに、札と開いている一覧も同じ数に合わせる */
window.addEventListener('load', function () {
  var orig = window.rerenderTasks;
  if (typeof orig !== 'function' || orig.lateWrapped) return;
  window.rerenderTasks = function () { var r = orig.apply(this, arguments); try { LATE.fill(document); if (LATE.isOpen()) LATE.redraw(); } catch (e) {} return r; };
  window.rerenderTasks.lateWrapped = true;
});
