/* ==========================================================================
   保存できていない書き込み（2026-12-24）
   失敗した保存はここに残し、下の帯から送り直す。送り直すときは、
   ・その後に別の所で変わったページには書かない（Worker の guard）
   ・タスクや予定の追加は、もう作られていないかを先に確かめる（Worker の dedupe）
   ・この画面であとから保存できた項目は、古い内容を送らない
   ========================================================================== */
var UNSAVED_KEY = 'dc.unsaved';
var PATCH_FLAGS = { keepTime: 1, edit: 1, resize: 1 };   /* 単独では意味の無い、書き方の指定 */
var FN_LABEL = {
  updateTask: 'タスクの変更', deleteTask: 'タスクの削除', createTask: 'タスクの追加', updateOrders: '並び順',
  updateJournalDay: '日誌の記録', updateLesson: '予定の変更', createLesson: '予定の追加', deleteLesson: '予定の削除',
  updateProject: 'プロジェクトの変更', updateDoc: '書類の変更', updateUnitPlan: '単元計画の変更', setLessonSeqs: '授業の順番'
};
var unsaved = (function () {
  var list = [];
  try { list = JSON.parse(localStorage.getItem(UNSAVED_KEY) || '[]'); } catch (e) {}
  if (!Array.isArray(list)) list = [];
  return list.filter(function (e) { return e && e.fn; });   /* 時間がたっても黙って消さない。送るか「やめる」まで残す */
})();
var unsavedSending = false;
var serverTasks = {};   /* 最後に Notion から受け取ったタスクの写し（保存に失敗したら、画面をこれに戻す） */

function noteServerTasks(tasks) {
  (tasks || []).forEach(function (t) { if (t && t.id) serverTasks[t.id] = JSON.stringify(t); });
}
function keepUnsaved() {
  try { unsaved.length ? localStorage.setItem(UNSAVED_KEY, JSON.stringify(unsaved)) : localStorage.removeItem(UNSAVED_KEY); } catch (e) {}
  drawUnsaved();
}
function taskNameOf(id) {
  var hit = (typeof DUMMY_TASKS !== 'undefined' ? DUMMY_TASKS : []).filter(function (t) { return t.id === id; })[0];
  return hit ? hit.name : '';
}
function unsavedTarget(fn, args) {   /* あとから変わっていないかを確かめる相手 */
  if (fn === 'updateTask' || fn === 'updateLesson' || fn === 'updateProject' || fn === 'updateDoc' || fn === 'updateUnitPlan') return { id: args[0] };
  if (fn === 'updateJournalDay') return { date: args[0] };
  return null;
}
function addUnsaved(fn, args, err) {
  if (fn === 'updateTasks') {   /* まとめての保存は、1件ずつに分けて残す */
    (args[0] || []).forEach(function (it) { addUnsaved('updateTask', [it.id, it.patch || {}], err); });
    return;
  }
  /* 並び順と授業の順番は、1件ずつに分けて残す（1件ごとに、後から変わっていないかを確かめられる） */
  if (fn === 'updateOrders') { (args[0] || []).forEach(function (x) { addUnsaved('updateTask', [x.id, { order: x.order }], err); }); return; }
  if (fn === 'setLessonSeqs' && (args[0] || []).length > 1) { args[0].forEach(function (x) { addUnsaved('setLessonSeqs', [[x]], err); }); return; }
  var copy = JSON.parse(JSON.stringify(args));
  var name = fn === 'createTask' || fn === 'createLesson' ? (copy[0] || {}).name : taskNameOf(copy[0]);
  unsaved.push({ k: Date.now() + '-' + Math.random().toString(36).slice(2, 7), fn: fn, args: copy, at: Date.now(), name: name || '' });
  keepUnsaved();
  if (fn === 'updateTask') revertTask(copy[0], copy[1]);
  if (fn === 'updateProject') { state.projects = null; if (state.mode === 'project') renderProjectTab(); }   /* 「完了」のままにしない */
}
/* 画面を、保存できている内容に戻す（通信が切れていて読み直せないときも、「完了」のままにしない） */
function revertTask(id, patch) {
  var old = serverTasks[id];
  if (!old || typeof DUMMY_TASKS === 'undefined') return;
  old = JSON.parse(old);
  var cur = DUMMY_TASKS.filter(function (t) { return t.id === id; })[0];
  if (!cur) { DUMMY_TASKS.push(old); cur = old; }
  var map = { status: ['status', 'doneDate'], date: ['date', 'dateEnd', 'time', 'period'], assignee: ['assignee'], ai: ['ai'], kind: ['kind'],
              name: ['name'], deadline: ['deadline'], order: ['order'], projectIds: ['projectIds'], naiyo: ['naiyo'],
              spent: ['spentMin', 'startedAt'], spentMin: ['spentMin'], sessionStart: ['startedAt'] };
  Object.keys(patch).forEach(function (k) { (map[k] || []).forEach(function (f) { cur[f] = old[f]; }); });
  syncWeekTask(cur);
  rerenderTasks();
}
/* この画面であとから保存できたら、残してある古い内容のうち、同じ項目は送らない。
   残った分の「変わっていないか」の基準は、失敗した時刻のまま動かさない（別の端末の変更を見逃さないため） */
function savedLater(fn, args) {
  var items = fn === 'updateTasks' ? (args[0] || []).map(function (it) { return ['updateTask', [it.id, it.patch || {}]]; })
    : fn === 'updateOrders' ? (args[0] || []).map(function (x) { return ['updateTask', [x.id, { order: x.order }]]; })
    : fn === 'setLessonSeqs' ? (args[0] || []).map(function (x) { return ['setLessonSeqs', [[x]]]; })
    : [[fn, args]];
  var changed = false;
  items.forEach(function (x) {
    var f = x[0], a = x[1];
    if (['updateTask', 'deleteTask', 'updateLesson', 'deleteLesson', 'updateProject', 'updateDoc', 'updateUnitPlan', 'updateJournalDay', 'setLessonSeqs'].indexOf(f) < 0) return;
    var same = f === 'deleteTask' ? ['updateTask', 'deleteTask'] : f === 'deleteLesson' ? ['updateLesson', 'deleteLesson'] : [f];
    var idOf = function (args) { return f === 'setLessonSeqs' ? args[0][0].id : args[0]; };
    unsaved = unsaved.filter(function (e) {
      if (same.indexOf(e.fn) < 0 || idOf(e.args) !== idOf(a)) return true;
      changed = true;
      if (f === 'deleteTask' || f === 'deleteLesson' || f === 'setLessonSeqs') return false;
      var patch = e.args[1] || {}, now = a[1] || {};
      Object.keys(now).forEach(function (k) { delete patch[k]; });
      /* 状態や計測をあとから変えたら、古い計測の分は送らない（取り消した時間が足されないように） */
      if ('status' in now || 'spent' in now || 'sessionStart' in now) { delete patch.spent; delete patch.sessionStart; delete patch.spentMin; }
      return Object.keys(patch).some(function (k) { return !PATCH_FLAGS[k]; });
    });
  });
  if (changed) keepUnsaved();
}
function networkDown(err) { return /返事がありません|Failed to fetch|NetworkError|Load failed/.test(String((err && err.message) || err)); }
function resendUnsaved() {
  if (unsavedSending || !unsaved.length) return;
  unsavedSending = true; drawUnsaved();
  var queue = unsaved.slice(), sentIds = {}, failedIds = {}, created = [], conflicts = 0, failed = 0;
  var drop = function (e) { unsaved = unsaved.filter(function (x) { return x !== e; }); keepUnsaved(); };
  var idOf = function (e) { return e.fn === 'setLessonSeqs' ? String(e.args[0][0].id) : String(e.args[0]); };
  var step = function () {
    var e = queue.shift();
    if (!e) return finish();
    if (unsaved.indexOf(e) < 0) return step();
    var id = idOf(e), meta = {};
    if (failedIds[id]) return step();   /* 同じものの前の分が送れていないときは、順番を守る */
    var target = e.fn === 'setLessonSeqs' ? { id: id } : unsavedTarget(e.fn, e.args);
    if (target && !sentIds[id]) meta.guard = { id: target.id, date: target.date, since: e.at };
    var creating = e.fn === 'createTask' || e.fn === 'createLesson';
    if (creating) meta.dedupe = { since: e.at - 90000, not: created.slice() };
    writeEpoch++;
    writeQueue = writeQueue.then(function () { return gasRun(e.fn, e.args, meta); }).then(function (res) {
      if (creating && res && res.id) created.push(res.id);
      if (res && res.conflict) {
        conflicts++;
        var p = e.args[1];
        /* 計測の分だけは、足しても二重にならないので、捨てずに送る */
        if (e.fn === 'updateTask' && p && p.spent) {
          var only = { spent: p.spent };
          if ('sessionStart' in p) only.sessionStart = p.sessionStart;
          return gasRun(e.fn, [e.args[0], only], {}).then(function () { drop(e); step(); });
        }
      } else sentIds[id] = true;
      drop(e);
      step();
    }).catch(function (err) {
      if (networkDown(err)) return finish(err);
      failed++; failedIds[id] = true;   /* これだけが送れないときは、ほかは先に送る */
      step();
    });
  };
  var finish = function (err) {
    unsavedSending = false;
    drawUnsaved();
    if (conflicts) showToast('別の所で変わっていた ' + conflicts + ' 件は、上書きしないように送りませんでした。今の内容を確かめてください');
    else if (err) showToast('まだ保存できません。電波を確かめて、もう一度送り直してください');
    else if (failed) showToast(failed + ' 件は、まだ送れません');
    else showToast('送り直しました');
    state.days = {};
    state.projectDetail = {};
    loadWeek(state.weekStart, { quiet: true });
    try { if (window.DayBrief && DayBrief.resent) DayBrief.resent(); } catch (e) {}   /* 勤務を直す小窓と、その日の1ページの写しも読み直す */
  };
  step();
}
function drawUnsaved() {
  var bar = document.getElementById('unsaved-bar');
  if (!unsaved.length) { if (bar) bar.remove(); return; }
  if (!document.body) return;
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'unsaved-bar';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = '<div class="us-text"><b></b><span></span></div><button type="button" class="us-send"></button><button type="button" class="us-drop">やめる</button>';
    bar.querySelector('.us-send').addEventListener('click', resendUnsaved);
    bar.querySelector('.us-drop').addEventListener('click', function () {
      if (!confirm('保存できていない ' + unsaved.length + ' 件を捨てます。よいですか？')) return;
      unsaved = []; keepUnsaved();
      loadWeek(state.weekStart, { quiet: true });
    });
    document.body.appendChild(bar);
  }
  bar.querySelector('b').textContent = '保存できていない ' + unsaved.length + '件';
  bar.querySelector('span').textContent = unsaved.slice(0, 3).map(function (e) {
    return (e.name ? '「' + e.name + '」の' : '') + (FN_LABEL[e.fn] || '変更').replace(/^タスクの/, e.name ? '' : 'タスクの');
  }).join('、') + (unsaved.length > 3 ? ' ほか' : '');
  var send = bar.querySelector('.us-send');
  send.textContent = unsavedSending ? '送っています…' : '送り直す';
  send.disabled = unsavedSending;
}
document.addEventListener('DOMContentLoaded', drawUnsaved);
if (document.readyState !== 'loading') setTimeout(drawUnsaved, 0);
