/* ==========================================================================
   Science タブ（2026-10-02。設計メモ｜理科タブ.md）。Phase 1 は閲覧のみ
   ========================================================================== */
var SCI_GRADES = ['1年', '2年', '3年'];

function sciGroupKey(u) { return u.grade + '|' + u.unitName; }

/* 学年内の単元グループ（単元No順）。各グループの本時は 時数 順 */
function sciGroups(grade) {
  var map = {}, order = [];
  state.science.units.forEach(function (u) {
    if (u.grade !== grade) return;
    var k = sciGroupKey(u);
    if (!map[k]) { map[k] = { key: k, name: u.unitName, no: u.unitNo ? +u.unitNo : 99, area: u.area, lessons: [] }; order.push(map[k]); }
    map[k].lessons.push(u);
  });
  order.forEach(function (g) {
    g.lessons.sort(function (a, b) {
      var ah = a.hour == null ? 999 : a.hour, bh = b.hour == null ? 999 : b.hour;
      return ah !== bh ? ah - bh : (a.name < b.name ? -1 : 1);
    });
    g.done = g.lessons.filter(function (l) { return l.status === 'Done'; }).length;
  });
  order.sort(function (a, b) { return a.no !== b.no ? a.no - b.no : (a.name < b.name ? -1 : 1); });
  return order;
}

/* 学年を切り替えたとき・初期表示で開く単元: 最初の status=not の単元（全部 Done なら先頭） */
function sciFirstOpenGroup(grade) {
  var gs = sciGroups(grade);
  for (var i = 0; i < gs.length; i++) if (gs[i].done < gs[i].lessons.length) return gs[i].key;
  return gs.length ? gs[0].key : null;
}

/* 初期表示: 今日以降で最初の理科授業の学年・紐づく単元 → 前回の学年 → 1年 */
function sciInitSelection() {
  var sc = state.science, grade = null, group = null, open = null;
  function byId(id) { id = String(id).replace(/-/g, ''); return sc.units.filter(function (u) { return u.id.replace(/-/g, '') === id; })[0] || null; }
  var focus = state.sciFocus; state.sciFocus = null;   /* 理科授業カードからの遷移は「次の授業」より優先 */
  if (focus) state.sciNowKey = 'focus';                /* そのときは、今か次の授業へは飛ばさない */
  var nu = (focus && byId(focus)) || (sc.next && sc.next.unitId ? byId(sc.next.unitId) : null);
  if (nu) {
    grade = nu.grade; group = sciGroupKey(nu); open = nu.id;
  } else {
    if (sc.next && sc.next.grade) grade = sc.next.grade;
    if (!grade) { try { grade = localStorage.getItem('dc.sciGrade'); } catch (e) {} }
    if (SCI_GRADES.indexOf(grade) < 0) grade = '1年';
    group = sciFirstOpenGroup(grade);
  }
  state.sciGrade = grade; state.sciGroup = group; state.sciOpenId = open;
}

function sciLoadDetail(id) {
  if (state.sciDetail[id] !== undefined) return;
  state.sciDetail[id] = null;
  Store.getScienceUnitDetail(id, function (d) {
    state.sciDetail[id] = d || 'error';
    if (state.mode === 'science') renderScienceTab();
  }, function () {
    state.sciDetail[id] = 'error';
    if (state.mode === 'science') renderScienceTab();
  });
}

/* 一覧に出す実施日バッジ: 今日以降で最初の日、無ければ直近の過去日 */
function sciDateBadge(u) {
  var today = state.science.today, ds = u.lessons.map(function (l) { return l.date; });
  if (!ds.length) return el('span', 'sci-badge undated', '日程未定');
  var next = ds.filter(function (d) { return d >= today; })[0];
  var d = next || ds[ds.length - 1];
  var b = el('span', 'sci-badge date', mdw(d) + (ds.length > 1 ? ' +' + (ds.length - 1) : ''));
  return b;
}

function sciLessonItem(u) {
  var today = state.science.today;
  var isDone = u.status === 'Done';
  var item = el('div', 'doc-item sci-lesson' + (isDone ? ' done' : ''));
  var head = el('button', 'doc-head');
  head.appendChild(el('span', 'hr', u.hour == null ? '' : String(u.hour)));
  head.appendChild(el('span', 'tn', u.name || '(無題)'));
  var badges = el('span', 'sci-badges');
  if (isDone) badges.appendChild(el('span', 'sci-badge ok', '✓'));
  else if (u.lessons.length && u.lessons[u.lessons.length - 1].date < today) badges.appendChild(el('span', 'sci-badge warn', '要確認'));
  badges.appendChild(sciDateBadge(u));
  [['kahoot', u.counts.kahoot], ['実験', u.counts.recipe], ['AF', u.counts.artifact], ['WS', u.counts.worksheet]].forEach(function (c) {
    if (c[1]) badges.appendChild(el('span', 'sci-badge', c[0] + ' ' + c[1]));
  });
  head.appendChild(badges);
  head.addEventListener('click', function () {
    state.sciOpenId = state.sciOpenId === u.id ? null : u.id;
    renderScienceTab();
  });
  var selL = state.sciSel && state.sciLessons ? state.sciLessons.filter(function (x) { return x.id === state.sciSel; })[0] : null;
  if (selL) {                                         /* 左で授業を選んでいる間は、各本時に「← 紐づけ」を出す */
    var row0 = el('div', 'sci-row');
    row0.appendChild(head);
    var sgU = selL.unitId ? null : sciSuggest(selL);
    var isCur = selL.unitId && sciNorm(selL.unitId) === sciNorm(u.id);
    if (!isCur) {
      var pk = el('button', 'sci-pick' + (sgU && sgU.id === u.id ? ' sug' : ''), '← 紐づけ');
      pk.type = 'button';
      pk.addEventListener('click', function () { sciLink(selL, u.id); });
      row0.appendChild(pk);
    }
    item.appendChild(row0);
  } else {
    item.appendChild(head);
  }

  if (state.sciOpenId === u.id) {
    var dt = el('div', 'doc-detail');
    function row(label, node) {
      var r = el('div', 'row');
      r.appendChild(el('b', null, label));
      if (typeof node === 'string') r.appendChild(el('span', null, node)); else r.appendChild(node);
      dt.appendChild(r);
    }
    if (u.goal) row('目標', u.goal);
    if (u.flow) row('流れ', u.flow);
    if (u.tools) row('道具', u.tools);
    if (u.forms.length) row('授業形態', u.forms.join('・'));
    if (u.view) row('見方', u.view);
    if (u.lessons.length) row('実施日', u.lessons.map(function (l) {
      return mdw(l.date) + (l.periodLabels.length ? ' ' + l.periodLabels.join('・') : '');
    }).join('\n'));
    /* フィードバックは常にテキスト欄（Phase 3）。フォーカスが外れたとき、変わっていれば保存 */
    var fb = document.createElement('textarea');
    fb.rows = 2;
    fb.value = u.feedback || '';
    fb.placeholder = '授業後の振り返り';
    fb.style.cssText = 'flex:1;min-width:0;font:inherit;font-size:var(--fs-sm);border:1px solid var(--line);border-radius:6px;padding:4px 6px;background:var(--paper);color:var(--ink);';
    fb.addEventListener('blur', function () {
      if (fb.value === (u.feedback || '')) return;
      u.feedback = fb.value;
      Store.updateUnitPlan(u.id, { feedback: fb.value });
      showToast('フィードバックを保存しました');
    });
    row('フィードバック', fb);

    /* 関連ページ名は展開したときだけ取る（件数ゼロなら取りに行かない） */
    var anyRel = u.counts.kahoot || u.counts.recipe || u.counts.artifact || u.counts.worksheet;
    if (anyRel) {
      sciLoadDetail(u.id);
      var d = state.sciDetail[u.id];
      if (d === null || d === undefined) row('関連', el('span', 'doc-empty', '読み込み中…'));
      else if (d === 'error') row('関連', el('span', 'doc-empty', '取得できませんでした'));
      else {
        [['kahoot', d.kahoot], ['実験レシピ', d.recipes], ['アーティファクト', d.artifacts]].forEach(function (g) {
          if (!g[1] || !g[1].length) return;
          var box = el('span', 'sci-rel');
          g[1].forEach(function (it) {
            if (it.url) { var a = el('a', null, it.title); a.href = it.url; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); }
            else box.appendChild(el('span', 'na', it.title));
          });
          row(g[0], box);
        });
        if (d.worksheets && d.worksheets.length) row('ワークシート', d.worksheets.join('\n') + '\n（開くには Notion へ）');
      }
    }

    var acts = el('div', 'acts');
    if (u.url) {
      var a = el('a', 'act open', 'Notion で開く ↗');
      a.href = u.url; a.target = '_blank'; a.rel = 'noopener';
      acts.appendChild(a);
    }
    var st = el('button', 'act pin', isDone ? '↩ 未実施に戻す' : '✓ Done にする');
    st.type = 'button';
    st.addEventListener('click', function () {
      var prev = u.status, next = isDone ? 'not' : 'Done';
      u.status = next;
      Store.updateUnitPlan(u.id, { status: next });
      renderScienceTab();
      showToast('「' + (u.name || '本時') + '」を ' + (next === 'Done' ? 'Done' : '未実施') + ' にしました', function () {
        u.status = prev;
        Store.updateUnitPlan(u.id, { status: prev });
        renderScienceTab();
      });
    });
    acts.appendChild(st);
    if (u.driveUrl) {
      var g = el('a', 'act open', 'Google Drive ↗');
      g.href = u.driveUrl; g.target = '_blank'; g.rel = 'noopener';
      acts.appendChild(g);
    }
    dt.appendChild(acts);
    item.appendChild(dt);
  }
  return item;
}

/* ---- 左ペイン（ナギレンダーの理科の授業）。2026-10-02 ---- */
function sciNorm(id) { return String(id || '').replace(/-/g, ''); }
function sciUnitById(id) {
  var n = sciNorm(id);
  return state.science.units.filter(function (u) { return sciNorm(u.id) === n; })[0] || null;
}
function sciLessonSort(a, b) {
  var ak = a.date + ' ' + (a.time || ''), bk = b.date + ' ' + (b.time || '');
  if (ak !== bk) return ak < bk ? -1 : 1;
  var ap = (a.periodLabels[0] || ''), bp = (b.periodLabels[0] || '');
  return ap < bp ? -1 : (ap > bp ? 1 : 0);
}
/* 授業数 = 学年ごとの通し番号（日付順で今年度の何コマ目か）。手で振らず、数えて出す */
function sciComputeSeq() {
  var by = {};
  state.sciLessons.forEach(function (l) { var k = l.grade + '|' + (l.cls || ''); (by[k] = by[k] || []).push(l); });   /* 通し番号は 学年×クラス ごと */
  Object.keys(by).forEach(function (g) {
    by[g].sort(sciLessonSort).forEach(function (l, i) { l.cseq = i + 1; });
  });
}
/* 単元計画側の「実施日」は左の授業から組み直す（紐づけを変えたとき画面だけ先に更新するため） */
function sciRebuildUnitLessons() {
  if (!state.science || !state.sciLessons) return;
  state.science.units.forEach(function (u) { u.lessons = []; });
  state.sciLessons.slice().sort(sciLessonSort).forEach(function (l) {
    var u = l.unitId ? sciUnitById(l.unitId) : null;
    if (u) u.lessons.push({ id: l.id, date: l.date, time: l.time, periodLabels: l.periodLabels });
  });
  sciComputeSeq();
}
function sciPlanOrder(grade) {
  var out = [];
  sciGroups(grade).forEach(function (g) { g.lessons.forEach(function (u) { out.push(u); }); });
  return out;
}
/* 次に紐づける本時の提案: 直前の授業が紐づく本時の「次」の、まだどの授業にも紐づいていない本時 */
function sciSuggest(lesson) {
  var P = sciPlanOrder(lesson.grade);
  if (!P.length) return null;
  var linked = {};
  state.sciLessons.forEach(function (l) { if (l.unitId && l.id !== lesson.id) linked[sciNorm(l.unitId)] = true; });
  var prev = null;
  state.sciLessons.filter(function (l) { return l.grade === lesson.grade && l.unitId && sciLessonSort(l, lesson) < 0; })
    .sort(sciLessonSort).forEach(function (l) { prev = l; });
  var start = 0;
  if (prev) {
    var pu = sciUnitById(prev.unitId);
    var pi = pu ? P.indexOf(pu) : -1;
    start = pi >= 0 ? pi + 1 : 0;
  }
  for (var i = start; i < P.length; i++) {
    if (linked[sciNorm(P[i].id)]) continue;
    /* 直前の紐づけが無いとき、実施済み(Done)の本時は飛ばす。ただし授業が過去日なら、実施済みの本時こそ紐づけ先なので飛ばさない（2026-11-05） */
    if (!prev && P[i].status === 'Done' && !(lesson.date && lesson.date < state.science.today)) continue;
    return P[i];
  }
  return null;
}
/* ---- 今か次の理科の授業（2026-12-24 直し3回目）----
   Science を開いたら、その授業の学年と授業を最初に開く。授業が終わって「次」が変わったら、開き直したときにまた合わせる。
   同じ授業が「次」のあいだは、自分で選んだ学年や授業をそのままにする */
function sciLessonStart(l) {
  if (l.time) return hmToMin(l.time);
  var m = /(\d)校時/.exec((l.periodLabels || [])[0] || '');
  return m && PERIOD_MIN[+m[1] - 1] != null ? PERIOD_MIN[+m[1] - 1] : null;
}
function sciNowLesson() {
  if (!state.sciLessons) return null;
  var td = realToday(), d = new Date(), nm = d.getHours() * 60 + d.getMinutes();
  /* 時刻は「9:35」「10:35」のように桁がそろわないので、文字ではなく分で比べる。時刻の分からない授業は、その日の終わりまで候補に残す */
  var c = state.sciLessons.filter(function (l) { var s = sciLessonStart(l); return l.date > td || (l.date === td && (s == null || s + 50 >= nm)); })
    .sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? -1 : 1; var x = sciLessonStart(a), y = sciLessonStart(b); return (x == null ? 1440 : x) - (y == null ? 1440 : y); })[0];
  if (!c) return null;
  var st = sciLessonStart(c);
  return { l: c, now: c.date === td && st != null && st <= nm, today: c.date === td };
}
function sciPickNow() {
  var n = sciNowLesson();
  var key = n ? n.l.id : 'none';
  if (state.sciNowKey === 'focus') { state.sciNowKey = key; return; }
  if (state.sciNowKey === key) return;
  /* 開いている間に授業の時間が過ぎても、選んでいる所は動かさない。次に Science を開いたときに切り替える */
  if (state.sciNowKey !== undefined && !state.sciEnter) return;
  state.sciEnter = false;
  state.sciNowKey = key;
  if (!n) return;
  var l = n.l;
  state.sciGrade = l.grade;
  state.sciClass = null;
  state.sciSel = l.id;
  var u = l.unitId ? sciUnitById(l.unitId) : sciSuggest(l);
  if (u) { state.sciGroup = sciGroupKey(u); state.sciOpenId = l.unitId ? u.id : state.sciOpenId; }
  else state.sciGroup = sciFirstOpenGroup(l.grade);
  state.sciScrollNow = true;
}
function sciSelectLesson(id) {
  state.sciSel = state.sciSel === id ? null : id;
  var l = state.sciSel ? state.sciLessons.filter(function (x) { return x.id === id; })[0] : null;
  if (l) {
    var u = l.unitId ? sciUnitById(l.unitId) : sciSuggest(l);
    if (u) { state.sciGroup = sciGroupKey(u); if (l.unitId) state.sciOpenId = u.id; }
  }
  renderScienceTab();
}
function sciLink(lesson, unitId) {
  var prev = lesson.unitId;
  function apply(uid) {
    lesson.unitId = uid;
    sciRebuildUnitLessons();
    Store.updateLesson(lesson.id, { unitId: uid || null });
  }
  apply(unitId);
  var u = sciUnitById(unitId);
  showToast((u ? '「' + (u.name || '本時') + '」に紐づけました' : '紐づけを外しました'), function () { apply(prev || null); renderScienceTab(); });
  if (unitId) {                                    /* 続けて次の未紐づけの授業へ（順に振っていく流れ） */
    var next = state.sciLessons.filter(function (x) { return x.grade === lesson.grade && !x.unitId && sciLessonSort(x, lesson) > 0; }).sort(sciLessonSort)[0];
    if (next) { state.sciSel = null; sciSelectLesson(next.id); return; }
  }
  renderScienceTab();
}
function sciLessonRow(l) {
  var today = state.science.today;
  var sel = state.sciSel === l.id;
  var row = el('div', 'sci-lrow' + (sel ? ' sel' : '') + (l.date < today ? ' past' : ''));
  var nw = sciLessonRow.now;
  if (nw && nw.l.id === l.id) { row.classList.add('is-now'); row.dataset.now = nw.now ? '今の授業' : (nw.today ? '今日の次の授業' : '次の授業'); }
  var head = el('button', 'sci-lhead');
  head.type = 'button';
  var diff = l.seq !== l.cseq;
  var sq = el('span', 'sq' + (diff ? ' diff' : ''), String(l.cseq));
  if (diff) sq.title = 'Notion の授業数: ' + (l.seq == null ? '未入力' : l.seq);
  head.appendChild(sq);
  if (row.dataset.now) head.appendChild(el('span', 'nowtag', row.dataset.now));
  head.appendChild(el('span', 'dt', mdw(l.date) + (l.periodLabels.length ? ' ' + l.periodLabels[0].replace('校時', '限') : '')));
  head.appendChild(el('span', 'tn', l.name || '(無題)'));
  var u = l.unitId ? sciUnitById(l.unitId) : null;
  head.appendChild(el('span', 'un' + (u ? '' : ' none'), u ? ((u.hour != null ? u.hour + '. ' : '') + (u.name || '本時')) : '未紐づけ'));
  if (!sel && l.summary) head.appendChild(el('span', 'sm', l.summary));       /* 一覧にも概要を出す（選択中は下の編集欄に出る） */
  if (!sel && l.feedback) head.appendChild(el('span', 'sm fb', 'FB: ' + l.feedback));   /* フィードバックも同じ形で（空なら出さない。2026-11-26） */
  head.addEventListener('click', function () { sciSelectLesson(l.id); });
  row.appendChild(head);

  if (sel) {
    var ed = el('div', 'sci-ledit');
    function field(label, key, rows) {
      ed.appendChild(el('label', null, label));
      var ta = document.createElement('textarea');
      ta.rows = rows; ta.value = l[key] || '';
      ta.addEventListener('blur', function () {
        if (ta.value === (l[key] || '')) return;
        l[key] = ta.value;
        var d = {}; d[key] = ta.value;
        Store.updateLesson(l.id, d);
        showToast(label + 'を保存しました');
      });
      ed.appendChild(ta);
    }
    field('概要', 'summary', 2);
    field('詳細メモ', 'memo', 3);
    if (l.feedback) field('フィードバック', 'feedback', 3);   /* 空のコマは項目ごと出さない（入力は「コマを編集」から） */
    var acts = el('div', 'acts');
    var sg = l.unitId ? null : sciSuggest(l);
    if (sg) {
      var go = el('button', 'go', '次の本時に紐づけ ▶ ' + (sg.hour != null ? sg.hour + '. ' : '') + (sg.name || ''));
      go.type = 'button';
      go.addEventListener('click', function () { sciLink(l, sg.id); });
      acts.appendChild(go);
    }
    if (l.unitId) {
      var un = el('button', null, '紐づけを外す');
      un.type = 'button';
      un.addEventListener('click', function () { sciLink(l, null); });
      acts.appendChild(un);
    }
    if (acts.children.length) ed.appendChild(acts);
    row.appendChild(ed);
  }
  return row;
}
function sciLeftPane() {
  var pane = el('div', 'sci-left');
  if (state.sciLessonsError) { pane.appendChild(el('div', 'stateband', '授業の取得に失敗しました。（' + state.sciLessonsError + '）')); return pane; }
  if (!state.sciLessons) { pane.appendChild(el('div', 'stateband', '授業を読み込み中…')); return pane; }
  var today = state.science.today, cut = addDays(today, -7);
  var inGrade = state.sciLessons.filter(function (l) { return l.grade === state.sciGrade; });
  var classes = [];
  inGrade.forEach(function (l) { if (l.cls && classes.indexOf(l.cls) < 0) classes.push(l.cls); });
  classes.sort();
  if (state.sciClass && classes.indexOf(state.sciClass) < 0) state.sciClass = null;
  var all = inGrade.filter(function (l) { return !state.sciClass || l.cls === state.sciClass; }).sort(sciLessonSort);
  var list = state.sciPast ? all : all.filter(function (l) { return l.date >= cut; });
  if (state.sciDesc) list = list.slice().reverse();

  var lh = el('div', 'sci-lh');
  lh.appendChild(el('span', null, state.sciGrade + ' の理科 ' + list.length + (state.sciPast ? '' : '/' + all.length) + 'コマ'));
  if (classes.length) {
    ['', ...classes].forEach(function (c) {
      var cb = el('button', null, c || '全クラス');
      cb.type = 'button';
      cb.setAttribute('aria-pressed', String((state.sciClass || '') === c));
      cb.addEventListener('click', function () { state.sciClass = c || null; renderScienceTab(); });
      lh.appendChild(cb);
    });
  }
  var tg = el('button', null, '過去も見る');
  tg.type = 'button';
  tg.setAttribute('aria-pressed', String(!!state.sciPast));
  tg.addEventListener('click', function () { state.sciPast = !state.sciPast; state.sciScrollToday = state.sciPast; renderScienceTab(); });
  lh.appendChild(tg);
  var so = el('button', null, state.sciDesc ? '日付 ↓ 新しい順' : '日付 ↑ 古い順');
  so.type = 'button';
  so.addEventListener('click', function () {
    state.sciDesc = !state.sciDesc;
    try { localStorage.setItem('dc.sciDesc', state.sciDesc ? '1' : '0'); } catch (e) {}
    state.sciScrollToday = state.sciPast;
    renderScienceTab();
  });
  lh.appendChild(so);
  var diffs = all.filter(function (l) { return l.seq !== l.cseq; });
  if (diffs.length) {
    var sy = el('button', 'do', '授業数を Notion に反映（' + diffs.length + '件）');
    sy.type = 'button';
    sy.addEventListener('click', function () {
      sy.disabled = true; sy.textContent = '反映中…';
      var items = diffs.map(function (l) { return { id: l.id, seq: l.cseq }; });
      Store.setLessonSeqs(items, function () {
        diffs.forEach(function (l) { l.seq = l.cseq; });
        showToast('授業数を ' + items.length + '件 反映しました');
        if (state.mode === 'science') renderScienceTab();
      });
    });
    lh.appendChild(sy);
  }
  pane.appendChild(lh);
  if (!list.length) pane.appendChild(el('div', 'doc-empty', '表示する授業がありません'));
  var todayRow = null, todayDate = null;
  list.forEach(function (l) {
    var r = sciLessonRow(l);
    if (l.date >= today && (todayDate === null || l.date < todayDate)) { todayRow = r; todayDate = l.date; }   /* 今日に一番近い今日以降の授業（新しい順でも同じ） */
    pane.appendChild(r);
  });
  /* 過去も見るとき・並びを変えたときは、今日の授業が見える位置までスクロールする */
  if (state.sciScrollNow) {
    state.sciScrollNow = false;
    setTimeout(function () { var nr = pane.querySelector('.sci-lrow.is-now'); if (nr && nr.scrollIntoView) nr.scrollIntoView({ block: 'nearest' }); }, 0);
  }
  if (state.sciScrollToday && todayRow) {
    state.sciScrollToday = false;
    setTimeout(function () {
      var box = pane;
      if (box.scrollHeight > box.clientHeight + 2) box.scrollTop = todayRow.offsetTop - box.offsetTop - 40;
      else { var y = todayRow.getBoundingClientRect().top + window.scrollY - 80; window.scrollTo(0, y); }
    }, 0);
  }
  return pane;
}

function renderScienceTab() {
  var root = $('#science-root');
  root.textContent = '';

  if (!state.science) {
    if (state.sciError) {
      var sb = el('div', 'stateband', '取得に失敗しました。（' + state.sciError + '）');
      var rb = el('button', null, '再読み込み');
      rb.addEventListener('click', function () { state.sciError = ''; renderScienceTab(); });
      sb.appendChild(rb);
      root.appendChild(sb);
      return;
    }
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    if (renderScienceTab._loading) return;
    renderScienceTab._loading = true;
    Store.getScienceUnits(function (res) {
      renderScienceTab._loading = false;
      state.science = res || { units: [], today: realToday(), next: {} };
      sciInitSelection();
      if (state.mode === 'science') withTransition(renderScienceTab);
    }, function (e) {
      renderScienceTab._loading = false;
      state.sciError = (e && e.message) ? String(e.message).slice(0, 160) : '通信エラー';
      if (state.mode === 'science') renderScienceTab();
    });
    return;
  }

  /* 今年度の授業（左ペイン）は単元計画とは別に取る（失敗しても右は使える） */
  if (!state.sciLessons && !state.sciLessonsError && !renderScienceTab._lloading) {
    renderScienceTab._lloading = true;
    Store.getScienceLessons(function (res) {
      renderScienceTab._lloading = false;
      state.sciLessons = (res && res.lessons) || [];
      sciRebuildUnitLessons();
      if (state.mode === 'science') renderScienceTab();
    }, function (e) {
      renderScienceTab._lloading = false;
      state.sciLessonsError = (e && e.message) ? String(e.message).slice(0, 120) : '通信エラー';
      if (state.mode === 'science') renderScienceTab();
    });
  }

  if (state.sciLessons && state.science) sciPickNow();
  sciLessonRow.now = sciNowLesson();     /* 行ごとに数え直さない */

  /* 学年切替（＋狭い画面では 授業／単元 の切替） */
  var head = el('div', 'task-head');
  var seg = el('div', 'seg');
  seg.setAttribute('role', 'tablist');
  SCI_GRADES.forEach(function (g) {
    var b = el('button', null, g);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(g === state.sciGrade));
    b.addEventListener('click', function () {
      if (g === state.sciGrade) return;
      state.sciGrade = g;
      state.sciGroup = sciFirstOpenGroup(g);
      state.sciOpenId = null;
      state.sciSel = null; state.sciClass = null;
      try { localStorage.setItem('dc.sciGrade', g); } catch (e) {}
      withTransition(renderScienceTab);
    });
    seg.appendChild(b);
  });
  head.appendChild(seg);
  var pt = el('div', 'seg sci-panetoggle');
  [['lessons', '授業'], ['units', '単元']].forEach(function (pr) {
    var b = el('button', null, pr[1]);
    b.setAttribute('aria-selected', String(state.sciPane === pr[0]));
    b.addEventListener('click', function () { state.sciPane = pr[0]; renderScienceTab(); });
    pt.appendChild(b);
  });
  head.appendChild(pt);
  root.appendChild(head);

  var cols = el('div', 'sci-cols');
  cols.dataset.pane = state.sciPane;
  cols.appendChild(sciLeftPane());
  var right = el('div', 'sci-right');
  cols.appendChild(right);
  root.appendChild(cols);

  var groups = sciGroups(state.sciGrade);
  if (!groups.length) { right.appendChild(el('div', 'doc-empty', 'この学年の単元計画はまだありません')); return; }

  groups.forEach(function (g) {
    var open = state.sciGroup === g.key;
    var gh = el('button', 'sci-ghead');
    gh.appendChild(el('span', 'no', g.no === 99 ? '' : String(g.no)));
    gh.appendChild(el('span', 'tn', g.name));
    if (g.area) gh.appendChild(el('span', 'area', g.area));
    var bar = el('span', 'sci-bar');
    var fill = document.createElement('i');
    fill.style.width = Math.round(100 * g.done / g.lessons.length) + '%';
    bar.appendChild(fill);
    gh.appendChild(bar);
    gh.appendChild(el('span', 'prog', g.done + '/' + g.lessons.length));
    gh.appendChild(el('span', 'caret', open ? '▼' : '▶'));
    gh.addEventListener('click', function () {
      state.sciGroup = open ? null : g.key;
      if (open) state.sciOpenId = null;
      renderScienceTab();
    });
    right.appendChild(gh);
    if (open) {
      var body = el('div', 'sci-body');
      g.lessons.forEach(function (u) { body.appendChild(sciLessonItem(u)); });
      right.appendChild(body);
    }
  });
}


/* Science のタブを押して入ったときだけ、今か次の授業へ合わせ直す */
document.addEventListener('click', function (e) {
  if (e.target.closest && e.target.closest('#tabs [data-mode="science"]') && state.mode !== 'science') state.sciEnter = true;
}, true);
