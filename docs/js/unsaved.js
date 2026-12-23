/* ==========================================================================
   保存できていない書き込み（2026-12-24）
   失敗した保存はここに残し、下の帯から送り直す。送り直すときは、
   ・その後に別の所で変わったページには書かない（Worker の guard）
   ・タスクや予定の追加は、もう作られていないかを先に確かめる（Worker の dedupe）
   ・この画面であとから保存できた項目は、古い内容を送らない
   ========================================================================== */
var UNSAVED_KEY = 'dc.unsaved';
var UNSAVED_MAX_AGE = 86400000;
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
  return list.filter(function (e) { return e && e.fn && Date.now() - e.at < UNSAVED_MAX_AGE; });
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
/* この画面であとから保存できたら、残してある古い内容のうち、同じ項目は送らない */
function savedLater(fn, args) {
  var items = fn === 'updateTasks' ? (args[0] || []).map(function (it) { return ['updateTask', [it.id, it.patch || {}]]; }) : [[fn, args]];
  var changed = false;
  items.forEach(function (x) {
    var f = x[0], a = x[1];
    if (['updateTask', 'deleteTask', 'updateLesson', 'deleteLesson', 'updateProject', 'updateDoc', 'updateUnitPlan', 'updateJournalDay'].indexOf(f) < 0) return;
    var same = f === 'deleteTask' ? ['updateTask', 'deleteTask'] : f === 'deleteLesson' ? ['updateLesson', 'deleteLesson'] : [f];
    unsaved = unsaved.filter(function (e) {
      if (same.indexOf(e.fn) < 0 || e.args[0] !== a[0]) return true;
      changed = true;
      if (f === 'deleteTask' || f === 'deleteLesson') return false;
      var patch = e.args[1] || {};
      Object.keys(a[1] || {}).forEach(function (k) { if (k !== 'spent') delete patch[k]; });   /* 計測の分は、足し忘れないよう残す */
      e.at = Date.now();
      return Object.keys(patch).some(function (k) { return !PATCH_FLAGS[k]; });
    });
  });
  if (changed) keepUnsaved();
}
function resendUnsaved() {
  if (unsavedSending || !unsaved.length) return;
  unsavedSending = true; drawUnsaved();
  var queue = unsaved.slice(), sentIds = {}, conflicts = 0;
  var step = function () {
    var e = queue.shift();
    if (!e) return finish();
    if (unsaved.indexOf(e) < 0) return step();
    var id = e.args[0], meta = {};
    var target = unsavedTarget(e.fn, e.args);
    if (target && !sentIds[String(id)]) meta.guard = { id: target.id, date: target.date, since: e.at };
    if (e.fn === 'createTask' || e.fn === 'createLesson') meta.dedupe = { since: e.at - 90000 };
    writeEpoch++;
    writeQueue = writeQueue.then(function () { return gasRun(e.fn, e.args, meta); }).then(function (res) {
      if (res && res.conflict) conflicts++; else sentIds[String(id)] = true;
      unsaved = unsaved.filter(function (x) { return x !== e; });
      keepUnsaved();
      step();
    }, function (err) {
      finish(err);
    });
  };
  var finish = function (err) {
    unsavedSending = false;
    drawUnsaved();
    if (conflicts) showToast('別の所で変わっていた ' + conflicts + ' 件は、上書きしないように送りませんでした。今の内容を確かめてください');
    else if (err) showToast('まだ保存できません。電波を確かめて、もう一度送り直してください');
    else showToast('送り直しました');
    state.days = {};
    state.projectDetail = {};
    loadWeek(state.weekStart, { quiet: true });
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
