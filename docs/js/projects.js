/* ==== プロジェクトタブ（Phase 3。読み取り＋配下タスクの操作のみ） ====
   一覧 → 選ぶと GOAL / Action Plan / 内容 と配下タスク。
   プロジェクト自体のプロパティは表示のみ（README §3）。
   配下タスクは DUMMY_TASKS（= getWeek の allTasks）の projectIds から引く */
function projStatusChip(status) {
  var chip = el('span', 'kchip', status);
  var k = { 'In Progress': 'next', 'Done': 'someday' }[status];
  if (k) chip.dataset.kind = k;
  return chip;
}
function projTasksOf(pjId) {
  return DUMMY_TASKS.filter(function (t) { return (t.projectIds || []).indexOf(pjId) >= 0; });
}

/* ---- 通年の箱と、終わる仕事（2026-12-23）。「形」の欄が正。仕事の親（親プロジェクト）が箱 ---- */
function pjById(id) { return (state.projects || []).filter(function (p) { return p.id === id; })[0] || null; }
function pjIsBox(p) { return !!p && p.form === '通年の箱'; }
function pjBoxId(id) {
  var p = pjById(id);
  if (!p) return '';
  if (pjIsBox(p)) return p.id;
  return (p.parentIds || []).filter(function (x) { return pjIsBox(pjById(x)); })[0] || '';
}
function pjProgressOf(p) {
  if (!pjIsBox(p)) return p.progress;
  return [p].concat(pjWorksOf(p.id)).reduce(function (a, w) {
    var r = w.progress || {};
    a.total += r.total || 0; a.done += r.done || 0;
    if (r.next && (!a.next || (r.next.date || '9999') < (a.next.date || '9999'))) a.next = r.next;
    return a;
  }, { total: 0, done: 0, next: null });
}
function pjWorksOf(boxId) { return (state.projects || []).filter(function (p) { return !pjIsBox(p) && pjBoxId(p.id) === boxId; }); }

/* ---- 進捗（つながっているタスクから自動。2026-11-17） ---- */
function pjDaysLeft(end) {
  if (!end) return null;
  return Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(todayStr() + 'T00:00:00Z')) / 86400000);
}
function pjProgressBar(pr) {
  var w = el('span', 'pj-prog');
  var bar = el('span', 'bar');
  var fill = el('i');
  fill.style.width = (pr && pr.total ? Math.round(pr.done / pr.total * 100) : 0) + '%';
  bar.appendChild(fill);
  w.appendChild(bar);
  w.appendChild(el('span', 'num', pr && pr.total ? '完了 ' + pr.done + '/' + pr.total : 'タスクなし'));
  return w;
}
/* 詳しい画面のデータ（タスク・書類・予定）。開くたびに取り直す */
function pjDetailOf(pj) {
  var d = state.projectDetail[pj.id];
  if (d !== undefined) return d;
  state.projectDetail[pj.id] = null;
  Store.getProjectDetail(pj.id, function (res) {
    state.projectDetail[pj.id] = res || { tasks: [], docs: [], schedule: [] };
    if (state.mode === 'project' && state.projectId === pj.id) renderProjectTab();
  }, function () {
    state.projectDetail[pj.id] = { error: true, tasks: [], docs: [], schedule: [] };
    if (state.mode === 'project' && state.projectId === pj.id) renderProjectTab();
  });
  return null;
}
/* タスクのプロジェクトを付け替える（PJ チップと「未割り当てから追加」で共用） */
function setTaskProject(task, pjId) {
  var before = (task.projectIds || []).slice();
  task.projectIds = pjId ? [pjId] : [];
  DUMMY_TASKS.forEach(function (t) { if (t !== task && t.id === task.id) t.projectIds = task.projectIds.slice(); });  /* Check のカードから変えたときも週のタスクに合わせる */
  Store.updateTask(task.id, { projectIds: task.projectIds });
  state.projects && state.projects.forEach(function (p) { if (p.id === pjId || before.indexOf(p.id) >= 0) delete state.projectDetail[p.id]; });
  var nm = pjId && state.projectNames ? state.projectNames[pjId] : null;
  rerenderTasks();
  if (state.mode === 'project') renderProjectTab();
  showToast('「' + task.name + '」を' + (nm ? '「' + nm + '」に付けました' : 'プロジェクトから外しました'), function () {
    task.projectIds = before;
    Store.updateTask(task.id, { projectIds: before });
    state.projectDetail = {};
    rerenderTasks();
    if (state.mode === 'project') renderProjectTab();
  });
}
/* 選べるプロジェクト: 終わっていないもの（一覧を読んでいなければ名前の表から全部） */
function pjChoices() {
  if (state.projects) return state.projects.filter(function (p) { return p.status !== 'Done'; })
    .map(function (p) { return { id: p.id, name: p.name }; });
  var m = state.projectNames || {};
  return Object.keys(m).map(function (id) { return { id: id, name: m[id] }; });
}
function pjPicker(task) {
  var sel = document.createElement('select');
  sel.className = 'ksel pjsel' + ((task.projectIds || []).length ? ' on' : '');
  sel.title = 'プロジェクトを付ける';
  var cur = (task.projectIds || [])[0] || '';
  var op0 = document.createElement('option');
  op0.value = ''; op0.textContent = cur ? '（外す）' : '＋PJ';
  sel.appendChild(op0);
  var list = pjChoices();
  if (cur && !list.some(function (p) { return p.id === cur; })) list.unshift({ id: cur, name: (state.projectNames || {})[cur] || '（終了したPJ）' });
  list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ja'); }).forEach(function (p) {
    var op = document.createElement('option');
    op.value = p.id; op.textContent = p.name;
    sel.appendChild(op);
  });
  sel.value = cur;
  sel.addEventListener('click', function (e) { e.stopPropagation(); });
  sel.addEventListener('change', function () { setTaskProject(task, sel.value || null); });
  return sel;
}

function renderProjectTab() {
  var root = $('#project-root');
  root.textContent = '';

  if (!state.projects) {                      /* 未取得 → 取得して再描画 */
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    if (renderProjectTab._loading) return;
    renderProjectTab._loading = true;
    Store.getProjects(function (list) {
      renderProjectTab._loading = false;
      state.projects = list || [];
      if (state.mode === 'project') withTransition(renderProjectTab);
    }, function () {
      renderProjectTab._loading = false;
      if (state.mode !== 'project') return;
      root.textContent = '';
      var sb = el('div', 'stateband', 'プロジェクトの取得に失敗しました。');
      var b = el('button', null, '再読み込み');
      b.addEventListener('click', function () { renderProjectTab(); });
      sb.appendChild(b);
      root.appendChild(sb);
    });
    return;
  }

  var pj = state.projectId && state.projects.find(function (x) { return x.id === state.projectId; });
  if (pj) renderProjectDetail(root, pj);
  else renderProjectHome(root);
}

/* 一覧の見せ方: タイムライン（js/gantt.js）か、今までのカード。選んだ方を端末に覚える（切り替えは上の #gtd-sub） */
function renderProjectHome(root) {
  var view = window.Gantt ? lsGetSafe('dc.pjView', 'time') : 'card';
  if (view === 'time') {
    var box = el('div');
    root.appendChild(box);
    Gantt.render(box);
  } else renderProjectList(root);
}

function projSort(a, b) {
  var so = { 'In Progress': 0, 'Not Started': 1, 'Done': 2 };
  if (so[a.status] !== so[b.status]) return so[a.status] - so[b.status];
  return (b.importance || '').length - (a.importance || '').length;
}

/* ---- 一覧（カード。並べ替え・種類・親子・完了。2026-11-17） ---- */
var PJ_SORTS = [['period', '期間の近い順'], ['new', '新しい順'], ['imp', '重要度順'], ['prog', '進捗の低い順']];
function lsGetSafe(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
function lsSetSafe(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function pjSortFn(key) {
  var stOrder = { 'In Progress': 0, 'Not Started': 1, 'Done': 2 };
  return function (a, b) {
    if (stOrder[a.status] !== stOrder[b.status]) return stOrder[a.status] - stOrder[b.status];
    if (key === 'new') return (b.created || '').localeCompare(a.created || '');
    if (key === 'imp') return (b.importance || '').length - (a.importance || '').length;
    if (key === 'prog') {
      var ra = a.progress && a.progress.total ? a.progress.done / a.progress.total : 2;
      var rb = b.progress && b.progress.total ? b.progress.done / b.progress.total : 2;
      return ra - rb;
    }
    return (a.periodEnd || '9999-99-99').localeCompare(b.periodEnd || '9999-99-99');
  };
}
function toggleProjectDone(p) {   /* 完了は1回押しただけでは変えない（2026-12-24） */
  if (p.status !== 'Done') {
    var pg = p.progress, left = pg && pg.total ? pg.total - pg.done : 0;
    if (!confirm('プロジェクト「' + p.name + '」を完了にしますか？' + (left > 0 ? '\n終わっていないタスクが ' + left + ' 件あります。' : ''))) return;
  }
  setProjectStatus(p, p.status === 'Done' ? 'In Progress' : 'Done');
}
function setProjectStatus(p, status) {
  var before = p.status;
  p.status = status;
  Store.updateProject(p.id, { status: status });
  withTransition(renderProjectTab);
  showToast('「' + p.name + '」を' + (status === 'Done' ? '完了にしました' : '再開しました'), function () {
    p.status = before;
    Store.updateProject(p.id, { status: before });
    renderProjectTab();
  });
}
function pjCard(p, children) {
  var c = el('div', 'pj-card' + (p.status === 'Done' ? ' done' : ''));
  var open = el('button', 'pj-cmain');
  var top = el('div', 'pj-ctop');
  top.appendChild(el('span', 'tn', p.name));
  if (p.importance) top.appendChild(el('span', 'imp', p.importance));
  open.appendChild(top);
  var meta = el('div', 'pj-cmeta');
  meta.appendChild(projStatusChip(p.status));
  var left = pjDaysLeft(p.periodEnd);
  if (p.periodEnd) meta.appendChild(el('span', 'meta', '〜' + md(p.periodEnd) + (left != null && left >= 0 && left <= 60 ? '（あと' + left + '日）' : '')));
  open.appendChild(meta);
  var pr = pjProgressOf(p);
  open.appendChild(pjProgressBar(pr));
  if (pr && pr.next) open.appendChild(el('div', 'pj-next', '次: ' + pr.next.name + (pr.next.date ? '（' + md(pr.next.date) + '）' : '')));
  open.addEventListener('click', function () { state.projectId = p.id; withTransition(renderProjectTab); });
  c.appendChild(open);
  if (children && children.length) {
    var sub = el('div', 'pj-subs');
    (function addRows(list, depth) {           /* 孫・ひ孫も字下げして出す（何段でも） */
      list.forEach(function (ch) {
        var r = el('button', 'pj-sub' + (ch.status === 'Done' ? ' done' : ''));
        r.style.paddingLeft = (depth * 14) + 'px';
        r.appendChild(el('span', 'tn', '└ ' + ch.name));
        if (ch.progress && ch.progress.total) r.appendChild(el('span', 'meta', ch.progress.done + '/' + ch.progress.total));
        r.addEventListener('click', function () { state.projectId = ch.id; withTransition(renderProjectTab); });
        sub.appendChild(r);
        if (ch._kids && ch._kids.length && depth < 5) addRows(ch._kids, depth + 1);   /* 親子が輪になっていても止まるように */
      });
    })(children, 0);
    c.appendChild(sub);
  }
  var acts = el('div', 'pj-cacts');
  var done = el('button', 'act', p.status === 'Done' ? '↺ 再開' : '✓ 完了');
  done.addEventListener('click', function (e) { e.stopPropagation(); toggleProjectDone(p); });
  acts.appendChild(done);
  c.appendChild(acts);
  return c;
}
function renderProjectList(root) {
  var sortKey = lsGetSafe('dc.pjSort', 'period');
  var kindF = lsGetSafe('dc.pjKind', 'all');
  var showDone = state.pjShowDone;

  var bar = el('div', 'pj-bar');
  var kseg = el('div', 'seg'); kseg.setAttribute('role', 'group');
  bar.appendChild(kseg);
  [['all', 'すべて'], ['仕事', '仕事'], ['プライベート', 'プライベート']].forEach(function (k) {
    var b = el('button', null, k[1]);
    b.type = 'button'; b.setAttribute('aria-pressed', String(kindF === k[0]));
    b.addEventListener('click', function () { lsSetSafe('dc.pjKind', k[0]); renderProjectTab(); });
    kseg.appendChild(b);
  });
  var sel = document.createElement('select');
  sel.className = 'ksel pj-sort';
  PJ_SORTS.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
  sel.value = sortKey;
  sel.addEventListener('change', function () { lsSetSafe('dc.pjSort', sel.value); renderProjectTab(); });
  bar.appendChild(sel);
  var dl = el('label', 'pj-showdone');
  var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!showDone;
  cb.addEventListener('change', function () { state.pjShowDone = cb.checked; renderProjectTab(); });
  dl.appendChild(cb); dl.appendChild(document.createTextNode(' 完了も表示'));
  bar.appendChild(dl);
  root.appendChild(bar);

  var list = state.projects.filter(function (p) {
    return (showDone || p.status !== 'Done') && (kindF === 'all' || (p.kind || '仕事') === kindF);
  });
  var ids = {};
  list.forEach(function (p) { ids[p.id] = true; });
  /* 親が一覧にいる子は、親のカードの中に出す */
  var childrenOf = {};
  var tops = [];
  list.forEach(function (p) {
    var par = (p.parentIds || []).filter(function (x) { return ids[x]; })[0];
    if (par) (childrenOf[par] = childrenOf[par] || []).push(p);
    else tops.push(p);
  });
  var fn = pjSortFn(sortKey);
  tops.sort(fn);
  list.forEach(function (p) { p._kids = (childrenOf[p.id] || []).sort(fn); });
  /* 「すべて」のときは、種類（仕事／プライベート）ごとに見出しをつけて分ける（2026-12-18） */
  var groups = kindF === 'all' ? ['仕事', 'プライベート'].map(function (k) { return [k, tops.filter(function (p) { return (p.kind || '仕事') === k; })]; }) : [['', tops]];
  groups.forEach(function (g) {
    if (!g[1].length) return;
    if (g[0]) { var h = el('h3', 'pj-group', g[0]); h.appendChild(el('span', 'n', String(g[1].length))); root.appendChild(h); }
    var grid = el('div', 'pj-grid');
    g[1].forEach(function (p) { grid.appendChild(pjCard(p, (childrenOf[p.id] || []).sort(fn))); });
    root.appendChild(grid);
  });
  if (!tops.length) root.appendChild(el('div', 'stateband', 'プロジェクトがありません'));
}

function renderProjectDetail(root, pj) {
  var back = el('button', 'pj-back', '‹ プロジェクト一覧');
  back.addEventListener('click', function () {
    state.projectId = null;
    withTransition(renderProjectTab);
  });
  root.appendChild(back);

  var head = el('div', 'pj-head');
  head.appendChild(el('h2', null, pj.name));
  if (pj.importance) head.appendChild(el('span', 'imp', pj.importance));
  head.appendChild(projStatusChip(pj.status));
  var pjDone = el('button', 'act', pj.status === 'Done' ? '↺ 再開' : '✓ 完了');
  pjDone.addEventListener('click', function () { toggleProjectDone(pj); });
  head.appendChild(pjDone);
  if (pj.periodStart || pj.periodEnd) {
    var left = pjDaysLeft(pj.periodEnd);
    head.appendChild(el('span', 'meta', (pj.periodStart ? md(pj.periodStart) : '') + '〜' + (pj.periodEnd ? md(pj.periodEnd) : '') +
      (left != null && left >= 0 ? '（あと' + left + '日）' : '')));
  }
  if (pj.url) {
    var a = document.createElement('a');
    a.className = 'pj-open'; a.href = pj.url; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = 'Notion で開く ↗';
    head.appendChild(a);
  }
  root.appendChild(head);
  root.appendChild(pjProgressBar(pjProgressOf(pj)));

  var cards = el('div', 'pj-cards');
  [['GOAL', pj.goal], ['Action Plan', pj.plan], ['内容', pj.naiyo]].forEach(function (pair) {
    if (!pair[1]) return;
    var c = el('div', 'card');
    c.appendChild(el('h3', null, pair[0]));
    c.appendChild(el('p', null, pair[1]));
    cards.appendChild(c);
  });
  if (cards.children.length) root.appendChild(cards);

  var det = pjDetailOf(pj);

  /* ---- 未完了タスク（週 payload の allTasks を正にする。完了・今日へなどがそのまま効く） ---- */
  var open = projTasksOf(pj.id).filter(isOpen);
  if (det && det.tasks) {     /* allTasks に無い未完了（古いもの）も拾う */
    det.tasks.forEach(function (t) {
      if (isOpen(t) && !open.some(function (x) { return x.id === t.id; })) open.push(t);
    });
  }
  open.sort(bySort);
  var works = pjIsBox(pj) ? pjWorksOf(pj.id).filter(function (w) { return w.status !== 'Done'; }) : [];
  root.appendChild(taskGroup(works.length ? '箱に直接' : 'タスク', open, null, { showDate: true, periodSel: true, adjust: true },
                             works.length ? '箱に直接付いた未完了タスクはありません' : 'このプロジェクトの未完了タスクはありません'));
  works.forEach(function (w) {
    var wt = projTasksOf(w.id).filter(isOpen).sort(bySort);
    var g = taskGroup(w.name, wt, null, { showDate: true, periodSel: true, adjust: true }, '未完了タスクはありません');
    g.classList.add('pj-work');
    root.appendChild(g);
  });

  /* 未割り当てのタスクから追加 */
  var addWrap = el('div', 'pj-add');
  var addBtn = el('button', 'pj-addbtn', state.pjAddOpen ? '▾ 未割り当てのタスクから追加' : '＋ 未割り当てのタスクから追加');
  addBtn.addEventListener('click', function () { state.pjAddOpen = !state.pjAddOpen; renderProjectTab(); });
  addWrap.appendChild(addBtn);
  if (state.pjAddOpen) {
    var free = DUMMY_TASKS.filter(function (t) { return isOpen(t) && !(t.projectIds || []).length; });
    free.sort(bySort);
    if (!free.length) addWrap.appendChild(el('div', 'pj-none', '未割り当ての未完了タスクはありません'));
    free.forEach(function (t) {
      var r = el('button', 'pj-free');
      r.appendChild(el('span', 'tn', t.name));
      if (t.date) r.appendChild(el('span', 'meta', md(t.date)));
      r.appendChild(el('span', 'plus', '＋ 追加'));
      r.addEventListener('click', function () { setTaskProject(t, pj.id); });
      addWrap.appendChild(r);
    });
  }
  root.appendChild(addWrap);

  if (!det) { root.appendChild(el('div', 'stateband', '書類・予定を読み込み中…')); return; }
  if (det.error) root.appendChild(el('div', 'stateband', '書類・予定の取得に失敗しました。'));

  /* ---- 書類 ---- */
  var docs = (det.docs || []).slice().sort(function (a, b) {
    return (b.deadline || b.jisshi || '').localeCompare(a.deadline || a.jisshi || '');
  });
  var ds = el('div', 'tgroup pj-docs');
  var dh = el('h2', 'sec-h');
  dh.appendChild(iconSpan('often'));
  dh.appendChild(document.createTextNode('書類 '));
  dh.appendChild(el('span', 'cnt', String(docs.length)));
  ds.appendChild(dh);
  if (!docs.length) ds.appendChild(el('div', 'pj-none', 'つながっている書類はありません'));
  var showAllDocs = state.pjDocsAll === pj.id;
  docs.slice(0, showAllDocs ? docs.length : 8).forEach(function (d) {
    var r = document.createElement('a');
    r.className = 'pj-doc'; r.target = '_blank'; r.rel = 'noopener';
    if (d.url) r.href = d.url;
    r.appendChild(el('span', 'tn', d.name));
    (d.kinds || []).slice(0, 2).forEach(function (k) { r.appendChild(el('span', 'doc-kind', k)); });
    if (d.deadline) r.appendChild(el('span', 'meta due', '〆' + md(d.deadline)));
    else if (d.jisshi) r.appendChild(el('span', 'meta', md(d.jisshi)));
    ds.appendChild(r);
  });
  if (docs.length > 8) {
    var more = el('button', 'pj-addbtn', showAllDocs ? '少なく表示' : 'ほか ' + (docs.length - 8) + '件を表示');
    more.addEventListener('click', function () { state.pjDocsAll = showAllDocs ? null : pj.id; renderProjectTab(); });
    ds.appendChild(more);
  }
  root.appendChild(ds);

  /* ---- 関連する予定（これからのもの。過去はたたむ） ---- */
  var today = todayStr();
  var sch = det.schedule || [];
  var up = sch.filter(function (s) { return (s.endDate || s.date) >= today; });
  var past = sch.filter(function (s) { return (s.endDate || s.date) < today; }).reverse();
  var ss = el('div', 'tgroup pj-sch');
  var sh = el('h2', 'sec-h');
  sh.appendChild(iconSpan('month'));
  sh.appendChild(document.createTextNode('予定 '));
  sh.appendChild(el('span', 'cnt', String(up.length)));
  ss.appendChild(sh);
  function schRow(s) {
    var r = el('div', 'pj-schrow');
    r.appendChild(el('span', 'd', mdw(s.date) + (s.time ? ' ' + s.time : '')));
    r.appendChild(el('span', 'tn', s.name));
    return r;
  }
  if (!up.length) ss.appendChild(el('div', 'pj-none', 'これからの予定はありません'));
  up.forEach(function (s) { ss.appendChild(schRow(s)); });
  if (past.length) {
    var pd = document.createElement('details');
    pd.appendChild(el('summary', null, '終わった予定 ' + past.length + '件'));
    past.forEach(function (s) { pd.appendChild(schRow(s)); });
    ss.appendChild(pd);
  }
  root.appendChild(ss);

  /* ---- 完了したタスク（たたむ） ---- */
  var done = (det.tasks || []).filter(function (t) { return t.status === 'Done'; })
    .sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
  if (done.length) {
    var dd = document.createElement('details');
    dd.className = 'pj-fold';
    dd.appendChild(el('summary', null, '完了したタスク ' + done.length + '件'));
    done.forEach(function (t) {
      var r = el('div', 'pj-schrow done');
      r.appendChild(el('span', 'd', t.date ? md(t.date) : '—'));
      r.appendChild(el('span', 'tn', t.name));
      dd.appendChild(r);
    });
    root.appendChild(dd);
  }

  /* ---- Notion の本文（たたむ。開いたときに取得） ---- */
  var bdet = document.createElement('details');
  bdet.className = 'pj-fold';
  bdet.appendChild(el('summary', null, 'Notion の本文'));
  var bd = el('div', 'pj-body');
  bdet.appendChild(bd);
  function paint() {
    var c = state.projectBodies[pj.id];
    bd.innerHTML = c == null ? '<p class="none">読み込み中…</p>' : (c || '<p class="none">本文はありません</p>');
  }
  bdet.addEventListener('toggle', function () {
    if (!bdet.open) return;
    if (state.projectBodies[pj.id] === undefined) {
      state.projectBodies[pj.id] = null;
      Store.getProjectBody(pj.id, function (res) { state.projectBodies[pj.id] = (res && res.html) || ''; paint(); },
        function () { state.projectBodies[pj.id] = '<p class="none">本文の取得に失敗しました。「Notion で開く」から確認してください。</p>'; paint(); });
    }
    paint();
  });
  root.appendChild(bdet);
}

