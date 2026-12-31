/* ==== 時間割コマの編集（Phase 6） ====
   ・授業カードをクリック → 編集フォーム（名前・日付・時限・学年・場所・概要・詳細メモ・フィードバック・削除）
   ・空きコマのピッカー下部「＋ 授業・予定をつくる」→ 新規作成（日付・校時が入った状態）
   ・グリッド上の授業カードはドラッグで別のコマへ（複数校時はスパンごと移動）
   保存・削除後は週を取り直す（データの正は Notion） */
var PERIOD_ONLY = ['1校時', '2校時', '3校時', '4校時', '5校時', '6校時'];
var GRADE_OPTIONS = ['1年', '2年', '3年', '全校', 'その他', '部活', 'とびのこ', 'とび'];
var PLACE_OPTIONS = ['理科室', '教室', '吉賀中'];

/* 取り直し。週外の日のキャッシュも捨てて、表示日も一緒に新しくする（2026-09-18） */
/* コマの保存・削除のあと。月タブのキャッシュも捨てて、月タブに居れば描き直す（2026-10-23） */
function afterLessonSave() {
  state.months = {};
  if (state.mode === 'month') renderMonthTab();
  reloadWeek();
}
function reloadWeek() { state.days = {}; loadWeek(state.weekStart); }

/* 週の外の日を見ているときもコマを編集できるよう、週外キャッシュも一緒に探す（2026-09-18） */
function findLesson(id) {
  var hit = null;
  allSchedules().some(function (arr) {
    var r = arr.find(function (x) { return x.id === id; });
    if (r) { hit = r; return true; }
    return false;
  });
  return hit;
}

function openLessonEditor(opts, x, y) {
  closeTaskPicker();
  var rec = opts.rec || null;
  /* 1〜6校時以外のラベル（行事・部活など）は編集対象外としてそのまま保持する */
  var keepLabels = rec ? (rec.periodLabels || []).filter(function (l) { return PERIOD_ONLY.indexOf(l) < 0; }) : [];

  var pop = el('div', 'taskpicker lesson-editor card');
  pop.appendChild(el('h3', null, rec ? 'コマを編集' : '授業・予定をつくる'));

  function frow(label, node) {
    var r = el('div', 'fr');
    r.appendChild(el('b', null, label));
    r.appendChild(node);
    return r;
  }
  var nameIn = document.createElement('input');
  nameIn.type = 'text';
  nameIn.placeholder = '例: 理科【２年】⑧';
  nameIn.value = rec ? rec.name : '';
  pop.appendChild(frow('名前', nameIn));

  var dateIn = DP.field({ value: rec ? rec.date : (opts.date || todayStr()), label: '日付', clear: false, ctx: function () { return { title: '日付', name: nameIn.value.trim() }; } });   /* 共通の部品（月曜始まり。2026-12-31） */
  pop.appendChild(frow('日付', dateIn));

  var pWrap = el('span', 'plabels');
  var pChecks = PERIOD_ONLY.map(function (l, i) {
    var lab = document.createElement('label');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = rec ? (rec.periodLabels || []).indexOf(l) >= 0 : (opts.period === i + 1);
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(String(i + 1)));
    pWrap.appendChild(lab);
    return cb;
  });
  pop.appendChild(frow('校時', pWrap));
  if (keepLabels.length) {
    pop.appendChild(frow('', el('span', 'note', 'このコマには「' + keepLabels.join('・') + '」ラベルも付いています（保持されます）')));
  }

  var gSel = document.createElement('select');
  var op0 = document.createElement('option');
  op0.value = ''; op0.textContent = '学年なし';
  gSel.appendChild(op0);
  /* 既存の値が選択肢に無くても落とさない（レビュー指摘: 保存で学年が消える） */
  var gradeOpts = GRADE_OPTIONS.slice();
  if (rec && rec.grade && gradeOpts.indexOf(rec.grade) < 0) gradeOpts.push(rec.grade);
  gradeOpts.forEach(function (g) {
    var op = document.createElement('option');
    op.value = g; op.textContent = g;
    gSel.appendChild(op);
  });
  gSel.value = rec && rec.grade ? rec.grade : '';
  pop.appendChild(frow('学年', gSel));

  /* 関係なし（2026-09-09 新設）: 柳楽さんが担当・参加しない授業。ON にすると週グリッドに出さない */
  var exWrap = el('span', 'plabels');
  var exLab = document.createElement('label');
  var exCb = document.createElement('input');
  exCb.type = 'checkbox';
  exCb.checked = rec ? !!rec.excluded : false;
  exLab.appendChild(exCb);
  exLab.appendChild(document.createTextNode('週グリッドに出さない'));
  exWrap.appendChild(exLab);
  pop.appendChild(frow('関係なし', exWrap));

  var plWrap = el('span', 'plabels');
  /* 既存の場所（体育館・グラウンド等、固定3択以外）も選択肢に合流させて保持する */
  var placeOpts = PLACE_OPTIONS.slice();
  (rec ? rec.place || [] : []).forEach(function (p) { if (placeOpts.indexOf(p) < 0) placeOpts.push(p); });
  var plChecks = placeOpts.map(function (p) {
    var lab = document.createElement('label');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = rec ? (rec.place || []).indexOf(p) >= 0 : false;
    lab.appendChild(cb);
    lab.appendChild(document.createTextNode(p));
    plWrap.appendChild(lab);
    return cb;
  });
  pop.appendChild(frow('場所', plWrap));

  /* メモ欄は 2026-09-04 に 概要／詳細メモ／フィードバック の3つに分かれた */
  var summaryIn = document.createElement('input');
  summaryIn.type = 'text';
  summaryIn.placeholder = 'その時間の内容を一言で';
  summaryIn.value = rec ? (rec.summary || '') : '';
  pop.appendChild(frow('概要', summaryIn));

  var memoIn = document.createElement('input');
  memoIn.type = 'text';
  memoIn.placeholder = '準備物・段取り・持ち物など';
  memoIn.value = rec ? (rec.memo || '') : '';
  pop.appendChild(frow('詳細メモ', memoIn));

  var feedbackIn = document.createElement('textarea');   /* 長文になるので全文が見える欄に。中身に合わせて高さが伸びる（2026-11-26） */
  feedbackIn.rows = 1;
  feedbackIn.className = 'autogrow';
  feedbackIn.addEventListener('input', function () { feedbackIn.style.height = 'auto'; feedbackIn.style.height = feedbackIn.scrollHeight + 'px'; });
  feedbackIn.placeholder = '実施後の振り返り（やる前は空でよい）';
  feedbackIn.value = rec ? (rec.feedback || '') : '';
  pop.appendChild(frow('フィードバック', feedbackIn));

  /* リレーション（2026-09-09 新設）: 書類DB・PROJECT・TASK・理科単元計画・道徳 へ Notion で飛ぶ。
     アプリ側からの付け外しはしない（Notion でやる）ので、ここは開くだけのリンク */
  if (rec && (rec.relations || []).length) {
    var relWrap = el('span', 'rellinks');
    rec.relations.forEach(function (r) {
      var meta = (state.relationTitles && state.relationTitles[r.id]) || null;   /* 週＋週外の分をまとめて持つ（2026-09-18） */
      var a = document.createElement('a');
      a.className = 'rellink';
      a.href = (meta && meta.url) || ('https://www.notion.so/' + String(r.id).replace(/-/g, ''));
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(el('span', 'rk', r.kind));
      /* ページ名が取れなかった分（キャッシュ切れ＋件数打ち切り）は種別だけで開けるようにする */
      a.appendChild(document.createTextNode(meta ? meta.title : 'Notion で開く'));
      relWrap.appendChild(a);
    });
    pop.appendChild(frow('関連', relWrap));
  }

  var btns = el('div', 'ebtns');
  var save = el('button', 'save', '保存');
  save.addEventListener('click', function () {
    if (save.disabled) return;
    var name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return; }
    if (!dateIn.value) { dateIn.focus(); return; }
    var periods = [];
    pChecks.forEach(function (cb, i) { if (cb.checked) periods.push(PERIOD_ONLY[i]); });
    var data = {
      name: name,
      date: dateIn.value,
      periods: periods.concat(keepLabels),
      grade: gSel.value || null,
      excluded: exCb.checked,
      place: placeOpts.filter(function (p, i) { return plChecks[i].checked; }),
      summary: summaryIn.value.trim(),
      memo: memoIn.value.trim(),
      feedback: feedbackIn.value.trim()
    };
    save.disabled = true;
    closeTaskPicker();
    if (rec) Store.updateLesson(rec.id, data, afterLessonSave);
    else Store.createLesson(data, afterLessonSave);
  });
  var cancel = el('button', null, 'キャンセル');
  cancel.addEventListener('click', closeTaskPicker);
  btns.appendChild(save);
  btns.appendChild(cancel);
  if (rec) {
    var del = el('button', 'del', '削除');
    del.addEventListener('click', function () {
      if (!confirm('「' + rec.name + '」を削除しますか？（Notion 側もアーカイブされます）')) return;
      closeTaskPicker();
      Store.deleteLesson(rec.id, afterLessonSave);
    });
    btns.appendChild(del);
  }
  pop.appendChild(btns);

  document.body.appendChild(pop);
  feedbackIn.style.height = feedbackIn.scrollHeight + 'px';
  /* 今見ている画面の中央に出す（2026-11-26。クリック位置基準だと下の方で開いたとき見切れていた） */
  var W = pop.offsetWidth, H = pop.offsetHeight;
  pop.style.left = Math.max(8, (window.innerWidth - W) / 2) + 'px';
  pop.style.top = Math.max(8, (window.innerHeight - H) / 2) + 'px';
  pickerEl = pop;   /* 外側クリックで閉じる仕組みはピッカーと共用 */
  setTimeout(function () { document.addEventListener('pointerdown', pickerOutside, true); }, 0);
  nameIn.focus({ preventScroll: true });   /* フォーカスでページが飛ばないように */
}

/* 授業カードのクリック → 編集（週グリッド・SP 日送りリスト共通。document 委任） */
var suppressLessonClick = false;
document.addEventListener('click', function (e) {
  var sl = e.target.closest('.sci-link');            /* 「単元計画 ↗」はカード編集を開かず Science タブへ */
  if (sl && sl.dataset.unit) { openScienceUnit(sl.dataset.unit); return; }
  if (e.target.closest('.rel-link')) return;         /* 関連リンクはブラウザの既定動作（新しいタブで Notion）に任せる */
  if (suppressLessonClick) return;
  var card = e.target.closest('.lesson');
  if (!card || !card.dataset.lid) return;
  var rec = findLesson(card.dataset.lid);
  if (!rec) return;
  openLessonEditor({ rec: rec }, e.clientX, e.clientY);
});

/* ==== タスクの編集画面（2026-12-08。2026-12-31 に見た目を作り直した）。
   直せるのは 名前・やること・実施予定（日付と時刻）・終了日・期限・プロジェクト・種別。
   日付と時刻は、共通の部品（datepick.js の DP）で選ぶ。pickerEl に入れて、Esc・描き直しの見送りはピッカーと共用する。
   外側は幕（.te-wrap）で受ける。pointerdown で閉じると、その下のボタンまで押されてしまうため */
var TASK_KINDS = ['▶次に取るべき行動リスト', '💡いつかやる・たぶんやる', '☎連絡待ち', '📃資料', '🗑ゴミ箱'];
var TASK_KIND_SHORT = { '▶次に取るべき行動リスト': ['▶', '次にやる'], '💡いつかやる・たぶんやる': ['💡', 'いつかやる'], '☎連絡待ち': ['☎', '連絡待ち'], '📃資料': ['📃', '資料'], '🗑ゴミ箱': ['🗑', 'ゴミ箱'] };
var TASK_STATUS_LABEL = { 'Not Started': '未着手', 'In Progress': '進行中', 'Done': '完了' };
function openTaskEditor(id) {
  var t = DUMMY_TASKS.find(function (x) { return x.id === id; });
  if (!t) return;
  closeTaskPicker();
  hideToast();
  DP.close();
  var init = {
    name: t.name || '',
    date: t.date || '',
    time: isPlaced(t) ? hhmm2(minToHm(taskMin(t))) : '',
    pj: (t.projectIds || [])[0] || '',
    kind: t.kind || '',
    naiyo: t.naiyo || '',
    end: t.dateEnd || '',
    deadline: t.deadline || ''
  };
  var pjSel = init.pj, kindVal = init.kind, td = todayStr(), done = t.status === 'Done';

  var wrap = el('div', 'te-wrap');
  var pop = el('div', 'taskpicker task-editor te2 card');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', 'タスクを編集');

  /* 上の帯：何の画面か・今の状態・Notion・閉じる */
  var head = el('div', 'te2-head');
  head.appendChild(el('h3', 'te2-kicker', 'タスクを編集'));
  var st = el('span', 'te2-st', TASK_STATUS_LABEL[t.status] || t.status || '未着手');
  st.dataset.st = t.status || 'Not Started';
  head.appendChild(st);
  if (t.assignee === 'AI') head.appendChild(el('span', 'te2-st ai', t.ai ? t.ai + 'が担当' : 'AIが担当'));
  var link = el('a', 'te-notion');
  link.appendChild(el('span', 'l', 'Notionで開く')); link.appendChild(el('span', 's', 'Notion')); link.appendChild(document.createTextNode(' ↗'));
  link.setAttribute('aria-label', 'Notionで開く');
  link.href = 'https://www.notion.so/' + String(id).replace(/-/g, '');
  link.target = '_blank';
  link.rel = 'noopener';
  head.appendChild(link);
  var shut = el('button', 'te2-shut');
  shut.type = 'button'; shut.innerHTML = DP.icon.x; shut.title = 'やめる（Esc）'; shut.setAttribute('aria-label', 'やめる');
  shut.addEventListener('click', function () { if (!guard()) closeTaskPicker(); });
  head.appendChild(shut);
  pop.appendChild(head);

  var body = el('div', 'te2-body');
  var main = el('div', 'te2-main'), side = el('div', 'te2-side');
  body.appendChild(main); body.appendChild(side);
  pop.appendChild(body);

  function grow(node, max) { node.style.height = 'auto'; node.style.height = Math.min(node.scrollHeight + 2, max) + 'px'; }
  function sec(parent, label, cls) {
    var s = el('div', 'te2-sec' + (cls ? ' ' + cls : ''));
    if (label) s.appendChild(el('div', 'te2-lab', label));
    parent.appendChild(s);
    return s;
  }
  function row(parent, label, node) {
    var r = el('div', 'te2-row');
    r.appendChild(el('b', null, label));
    r.appendChild(node);
    parent.appendChild(r);
    return r;
  }

  /* 名前：大きく、長い名前は折り返して全部見せる（改行は入れない） */
  var nameIn = document.createElement('textarea');
  nameIn.className = 'te2-name'; nameIn.rows = 1; nameIn.value = init.name;
  nameIn.setAttribute('aria-label', '名前'); nameIn.placeholder = 'タスクの名前';
  nameIn.addEventListener('input', function () {
    if (/[\r\n]/.test(nameIn.value)) nameIn.value = nameIn.value.replace(/[\r\n]+/g, ' ');
    grow(nameIn, 160); sync();
  });
  main.appendChild(nameIn);

  /* やること（Notion の「タスク内容」。何をするか・どうなれば終わりか・現状。2026-12-18） */
  var naiyoSec = sec(main, 'やること');
  var naiyoIn = document.createElement('textarea');
  naiyoIn.className = 'te-naiyo'; naiyoIn.rows = 4; naiyoIn.value = init.naiyo;
  naiyoIn.setAttribute('aria-label', 'やること');
  naiyoIn.placeholder = '何をするか・どうなれば終わりか・現状';
  /* 書いてある分だけ欄を広げて全部見せる。長いものは 340px まで広げ、あとは欄の中で送る（2026-12-30） */
  function growNaiyo() { grow(naiyoIn, 340); }
  naiyoIn.addEventListener('input', function () { growNaiyo(); sync(); });
  naiyoSec.appendChild(naiyoIn);

  /* Notion のページの本文（読むだけ）。あるときだけ出す */
  var pageRow = sec(main, null, 'te-pagerow');
  pageRow.hidden = true;
  var pageHead = el('div', 'te2-lab');
  pageHead.appendChild(document.createTextNode('ページの本文'));
  pageHead.appendChild(el('small', null, 'Notion に書いてある内容（読むだけ）'));
  pageRow.appendChild(pageHead);
  pageRow.appendChild(el('div', 'te-page pj-body'));
  if (Store.getProjectBody && !/^(new-|tmp)/.test(String(id))) {
    try { Store.getProjectBody(id, function (res) {
      if (pickerEl !== wrap || !res || !res.html) return;
      pageRow.querySelector('.te-page').innerHTML = res.html; pageRow.hidden = false;
    }, function () {}); } catch (e) {}
  }

  /* いつ：実施予定（日付と時刻）・終了日・期限。カレンダーには、ほかの2つの日も印で出す */
  var whenSec = sec(side, 'いつ');
  function calCtx(extra) {
    return function () {
      var marks = {}, o = { name: nameIn.value.trim() };
      if (dueIn.value) marks[dueIn.value] = 'due';
      if (dateIn.value && !marks[dateIn.value]) marks[dateIn.value] = 'do';
      o.marks = marks;
      if (dateIn.value && endIn.value && endIn.value > dateIn.value) o.range = [dateIn.value, endIn.value];
      var x = extra ? extra() : {};
      Object.keys(x).forEach(function (k) { o[k] = x[k]; });
      return o;
    };
  }
  var dateIn = DP.field({ value: init.date, label: '実施予定の日付', placeholder: '日付なし（INBOX）', clearLabel: '日付なし', ctx: calCtx(function () { return { title: '実施予定', self: 'do' }; }) });
  var timeIn = DP.timeField({ value: init.time, label: '実施予定の時刻', placeholder: '時刻なし',
    ctx: function () { return { title: '時刻', note: '時刻なしにすると日付だけの予定になり、時間割には出ません。' }; } });
  row(whenSec, '実施予定', dateIn);
  row(whenSec, '時刻', timeIn);
  /* 終了日と期限（2026-12-23）。予定日を動かすと、終了日も期間の長さを保って付いてくる */
  var endIn = DP.field({ value: init.end, label: '終了日', placeholder: '何日かにわたるときだけ', icon: 'end', rel: false, clearLabel: '終了日なし',
    ctx: calCtx(function () { return { title: '終了日', min: dateIn.value || undefined, base: dateIn.value || undefined, quick: false, note: '実施予定の日から、この日までの期間になります。' }; }) });
  row(whenSec, '終了日', endIn);
  var dueIn = DP.field({ value: init.deadline, label: '期限', placeholder: '期限なし', icon: 'flag', clearLabel: '期限なし',
    relText: function (v) { var n = DP.diff(td, v); return n < 0 ? -n + '日過ぎ' : n === 0 ? '今日まで' : n === 1 ? '明日まで' : 'あと' + n + '日'; },
    state: function (v) { if (!v || done) return ''; var n = DP.diff(td, v); return n < 0 ? 'late' : n <= 3 ? 'soon' : ''; },
    ctx: calCtx(function () { return { title: '期限', self: 'due' }; }) });
  row(whenSec, '期限', dueIn);
  var msg = el('div', 'te2-msg'); msg.setAttribute('aria-live', 'polite'); msg.hidden = true;
  whenSec.appendChild(msg);
  var lastDate = init.date;
  function followEnd() {
    if (endIn.value && lastDate && dateIn.value)
      endIn.value = addDays(endIn.value, Math.round((Date.parse(dateIn.value) - Date.parse(lastDate)) / 86400000));
    if (dateIn.value) lastDate = dateIn.value;
  }
  dateIn.addEventListener('change', function () {
    if (!dateIn.value) { timeIn.value = ''; endIn.value = ''; lastDate = ''; }   /* 日付なし（INBOX）にしたら、時刻と終了日も外す */
    followEnd(); sync();
  });
  endIn.addEventListener('change', function () { if (dateIn.value) lastDate = dateIn.value; sync(); });
  dueIn.addEventListener('change', sync);
  timeIn.addEventListener('change', function () { if (timeIn.value && !dateIn.value) { dateIn.value = td; lastDate = td; } sync(); });   /* 日付なしで時刻を選んだら、今日を入れる */

  /* プロジェクト: 終わっていないものから1つ。ふだんは今の1件だけ見せ、押すと絞り込みの欄と一覧が開く。
     今ついているものが終了済みなら、それも出しておく */
  var pjSec = sec(side, 'プロジェクト');
  var pjBox = el('div', 'te-pj');
  var pjBtn = el('button', 'te2-pjbtn');
  pjBtn.type = 'button'; pjBtn.setAttribute('aria-haspopup', 'listbox'); pjBtn.setAttribute('aria-expanded', 'false');
  var pjPanel = el('div', 'te2-pjpanel'); pjPanel.hidden = true;
  var pjQ = document.createElement('input');
  pjQ.type = 'text'; pjQ.setAttribute('aria-label', 'プロジェクトを絞り込む'); pjQ.placeholder = '文字を入れて絞り込む';
  var pjList = el('div', 'te-pjlist');
  var pjTop = el('div', 'te2-pjtop');
  var pjNone = el('button', 'te2-pjnone', '外す');
  pjNone.type = 'button'; pjNone.setAttribute('aria-label', 'プロジェクトを外す（なしにする）'); pjNone.title = 'プロジェクトなしにする';
  pjNone.addEventListener('click', function () { pjSel = ''; renderPj(); openPj(false); pjBtn.focus(); sync(); });
  pjTop.appendChild(pjQ); pjTop.appendChild(pjNone);
  pjPanel.appendChild(pjTop); pjPanel.appendChild(pjList);
  pjBox.appendChild(pjBtn); pjBox.appendChild(pjPanel);
  pjSec.appendChild(pjBox);
  var pjLoading = !state.projects, pjFailed = false;
  function pjName(pid) {
    if (!pid) return '';
    var p = (state.projects || []).find(function (x) { return x.id === pid; });
    return (p && p.name) || (state.projectNames || {})[pid] || (pjLoading ? '読み込み中…' : '（名前のないPJ）');
  }
  function openPj(on) {
    pjPanel.hidden = !on; pjBtn.setAttribute('aria-expanded', String(on)); pjBox.classList.toggle('open', on);
    if (on) {
      pjQ.value = ''; renderPj();
      var cur = pjList.querySelector('.on');
      pjList.scrollTop = 0;
      if (cur && cur.offsetTop + cur.offsetHeight > pjList.clientHeight) pjList.scrollTop = cur.offsetTop + cur.offsetHeight - pjList.clientHeight;   /* 今の1件が見えないときだけ、見える所まで送る */
      var firstRow = Array.prototype.filter.call(pjList.querySelectorAll('button'), function (b) { return b.offsetTop >= pjList.scrollTop; })[0];
      if (firstRow && pjList.scrollTop) pjList.scrollTop = firstRow.offsetTop;   /* 行の途中で切らない */
      if (window.matchMedia('(hover: hover)').matches) pjQ.focus({ preventScroll: true });
      if (pjPanel.scrollIntoView) pjPanel.scrollIntoView({ block: 'nearest' });
    }
  }
  pjBtn.addEventListener('click', function () { openPj(pjPanel.hidden); });
  function renderPj() {
    pjBtn.textContent = '';
    pjBtn.appendChild(el('span', 'nm' + (pjSel ? '' : ' none'), pjSel ? pjName(pjSel) : 'なし'));
    pjBtn.appendChild(el('i', 'cv'));
    pjBtn.setAttribute('aria-label', 'プロジェクト ' + (pjSel ? pjName(pjSel) : 'なし') + '（押すと選べます）');
    var keep = pjList.scrollTop;
    pjList.textContent = '';
    var q = pjQ.value.trim().toLowerCase();
    function item(pid, label) {
      var b = el('button', (pid === pjSel ? 'on' : '') + (pid ? '' : ' none'), label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(pid === pjSel));
      b.addEventListener('click', function () { pjSel = pid; pjQ.value = ''; renderPj(); openPj(false); pjBtn.focus(); sync(); });
      pjList.appendChild(b);
    }
    pjNone.hidden = !pjSel;
    var list = pjLoading || pjFailed ? [] : pjChoices();
    var names = state.projectNames || {};
    [init.pj, pjSel].forEach(function (pid) {
      if (pid && !list.some(function (p) { return p.id === pid; }))
        list.push({ id: pid, name: names[pid] || '（名前のないPJ）', ended: !pjLoading && !pjFailed });
    });
    var shown = 0;
    list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ja'); }).forEach(function (p) {
      if (q && p.id !== pjSel && p.name.toLowerCase().indexOf(q) < 0) return;
      shown++;
      item(p.id, p.name + (p.ended ? '（終了）' : ''));
    });
    if (pjLoading) pjList.appendChild(el('div', 'te-pjmsg', '読み込み中…'));
    if (pjFailed) pjList.appendChild(el('div', 'te-pjmsg', 'プロジェクトの一覧を読めませんでした'));
    if (!q && !shown && !pjLoading && !pjFailed) pjList.appendChild(el('div', 'te-pjmsg', '選べるプロジェクトがありません'));
    if (q && !shown && !pjLoading && !pjFailed) pjList.appendChild(el('div', 'te-pjmsg', '「' + pjQ.value.trim() + '」に合うプロジェクトはありません'));
    pjList.scrollTop = keep;
  }
  pjQ.addEventListener('input', renderPj);
  /* ↑↓ で一覧を行き来する */
  pjPanel.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || e.isComposing) return;
    var bs = Array.prototype.slice.call(pjList.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
    if (!bs.length) return;
    e.preventDefault();
    if (e.key === 'ArrowDown') bs[Math.min(bs.length - 1, i + 1)].focus();
    else if (i <= 0) pjQ.focus(); else bs[i - 1].focus();
  });
  if ((t.projectIds || []).length > 1) {
    pjSec.appendChild(el('div', 'te-hint', 'このタスクには' + t.projectIds.length + '件ついています。選び直すと1件になります。'));
  }

  /* 種別：1つだけ選ぶ札。もう一度押すと未分類にもどる */
  var kSec = sec(side, '種別');
  var kBox = el('div', 'te2-kinds');
  kBox.setAttribute('role', 'radiogroup'); kBox.setAttribute('aria-label', '種別');
  var kinds = TASK_KINDS.slice();
  if (init.kind && kinds.indexOf(init.kind) < 0) kinds.push(init.kind);
  function renderKinds() {
    kBox.textContent = '';
    kinds.forEach(function (k) {
      var s = TASK_KIND_SHORT[k] || ['', k];
      var b = el('button', 'te2-kind' + (k === kindVal ? ' on' : ''));
      b.type = 'button'; b.title = k; b.dataset.kind = k;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(k === kindVal)); b.setAttribute('aria-label', s[1]);
      b.appendChild(el('span', null, s[1]));
      b.addEventListener('click', function () { kindVal = k === kindVal ? '' : k; renderKinds(); var f = kBox.querySelector('[data-kind="' + k.replace(/"/g, '\\"') + '"]'); if (f) f.focus(); sync(); });
      kBox.appendChild(b);
    });
    if (!kindVal) kBox.appendChild(el('span', 'te2-nokind', '未分類'));
  }
  kSec.appendChild(kBox);

  /* 今の入力から、変えた所と、直してほしい所を出す */
  function changes() {
    var ch = {}, end = endIn.value === dateIn.value ? '' : endIn.value, name = nameIn.value.trim();
    if (name !== init.name.trim()) ch.name = name;
    if (dateIn.value !== init.date || timeIn.value !== init.time || end !== init.end)
      ch.when = { date: dateIn.value || null, time: timeIn.value || null, end: end || null, edit: !!(end || init.end) };
    if (dueIn.value !== init.deadline) ch.deadline = dueIn.value || null;
    if (pjSel !== init.pj) ch.projectIds = pjSel ? [pjSel] : [];
    if (kindVal !== init.kind) ch.kind = kindVal || null;
    if (naiyoIn.value.trim() !== init.naiyo.trim()) ch.naiyo = naiyoIn.value.trim();
    return ch;
  }
  function problem() {
    if (!nameIn.value.trim()) return { node: nameIn, text: '名前を入れてください。' };
    if (timeIn.value && !dateIn.value) return { node: dateIn, text: '時刻を入れるときは、日付も入れてください。' };
    if (endIn.value && !dateIn.value) return { node: dateIn, text: '終了日を入れるときは、実施予定の日付も入れてください。' };
    if (endIn.value && endIn.value < dateIn.value) return { node: endIn, text: '終了日は、実施予定と同じか後の日にしてください。' };
    return null;
  }
  var CH_LABEL = { name: '名前', when: '実施予定', deadline: '期限', projectIds: 'プロジェクト', kind: '種別', naiyo: 'やること' };
  function sync() {
    var p = problem(), lines = [];
    if (p && p.node !== nameIn) lines.push(['bad', p.text]);
    var last = endIn.value && endIn.value > dateIn.value ? endIn.value : dateIn.value;
    if (!p && dueIn.value && last && last > dueIn.value)
      lines.push(['warn', (endIn.value && endIn.value > dateIn.value ? '終了日' : '実施予定') + 'が、期限より ' + DP.diff(dueIn.value, last) + '日あとです。']);
    msg.textContent = ''; msg.hidden = !lines.length;
    lines.forEach(function (l) { msg.appendChild(el('p', l[0], l[1])); });
    dueIn.refresh();
    var keys = Object.keys(changes());
    note.textContent = keys.length ? '変えた所：' + keys.map(function (k) { return CH_LABEL[k]; }).join('・') : '';
    note.classList.remove('shake');
    pop.classList.toggle('dirty', keys.length > 0);
    warned = false;
  }

  /* Esc・×・外を押したとき：開いている一覧があれば先にそれを閉じる。変えた所があれば1回止めて知らせ、もう一度で閉じる。
     true を返したら、まだ閉じない */
  var warned = false;
  function guard() {
    if (!pjPanel.hidden) { openPj(false); pjBtn.focus(); return true; }
    if (!Object.keys(changes()).length || warned) return false;
    warned = true;
    note.textContent = '保存していない変更があります。もう一度押すと、保存せずに閉じます。';
    note.classList.remove('shake'); void note.offsetWidth; note.classList.add('shake');
    return true;
  }
  wrap.teGuard = guard;
  function submit() {
    followEnd();                                       /* change が来ないまま保存しても付いてくる */
    var p = problem();
    if (p) { sync(); p.node.focus(); if (p.node === nameIn) { note.textContent = p.text; note.classList.add('shake'); } return; }
    var ch = changes();                                /* 変えた項目だけ */
    closeTaskPicker();
    if (Object.keys(ch).length) saveTaskEdit(id, ch);
  }
  nameIn.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;   /* 変換の確定では動かさない */
    e.preventDefault(); submit();
  });
  pjQ.addEventListener('keydown', function (e) {       /* 絞り込んで1件なら、Enter でそれを選ぶ */
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    var q = pjQ.value.trim().toLowerCase();
    var hit = q && !pjLoading ? pjChoices().filter(function (p) { return p.name.toLowerCase().indexOf(q) >= 0; }) : [];
    if (hit.length === 1) { pjSel = hit[0].id; pjQ.value = ''; renderPj(); openPj(false); pjBtn.focus(); sync(); }
  });
  pop.addEventListener('keydown', function (e) {       /* ⌘+Enter（Ctrl+Enter）は、どこにいても保存 */
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); submit(); }
  });

  var btns = el('div', 'ebtns te2-foot');
  var save = el('button', 'save', '保存');
  save.type = 'button';
  save.title = '保存（⌘+Enter）';
  save.addEventListener('click', submit);
  var cancel = el('button', null, 'やめる');
  cancel.type = 'button';
  cancel.addEventListener('click', closeTaskPicker);
  var note = el('span', 'te2-note'); note.setAttribute('aria-live', 'polite');
  btns.appendChild(save); btns.appendChild(cancel); btns.appendChild(note);
  /* 完了にして閉じる（2026-12-31）。変えた所があれば一緒に保存してから、完了にする。完了は下の知らせから元に戻せる */
  if (liveTask({ id: id }).status !== 'Done') {
    var fin = el('button', 'te2-done');
    fin.type = 'button';
    fin.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.2 8.4 3 3 6.4-6.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>完了にして閉じる</span>';
    fin.title = '変えた所があれば保存して、このタスクを完了にします';
    fin.addEventListener('click', function () {
      followEnd();
      var p = problem();
      if (p) { sync(); p.node.focus(); if (p.node === nameIn) { note.textContent = p.text; note.classList.add('shake'); } return; }
      var ch = changes();
      closeTaskPicker();
      if (Object.keys(ch).length) saveTaskEdit(id, ch);
      finishTask(liveTask({ id: id }));
    });
    btns.appendChild(fin);
  }
  pop.appendChild(btns);

  wrap.appendChild(pop);
  /* 外を押したら閉じる。変えた所があるときは閉じず、下の帯で知らせる（書いた物を、うっかり消さないため） */
  var downOnScrim = false;
  wrap.addEventListener('pointerdown', function (e) { downOnScrim = e.target === wrap; });
  wrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (e.target !== wrap || !downOnScrim) return;
    if (guard()) return;
    closeTaskPicker();
  });
  document.body.appendChild(wrap);
  pickerEl = wrap;
  grow(nameIn, 160);
  growNaiyo();
  renderPj();
  renderKinds();
  sync();
  if (window.matchMedia('(hover: hover)').matches) nameIn.focus({ preventScroll: true });   /* スマホは開いた瞬間にキーボードを出さない */

  if (pjLoading) {
    Store.getProjects(function (list) {
      state.projects = list || [];
      state.projectNames = state.projectNames || {};
      state.projects.forEach(function (p) { state.projectNames[p.id] = p.name; });
      pjLoading = false;
      if (pickerEl === wrap) renderPj();
    }, function () {
      pjLoading = false; pjFailed = true;
      if (pickerEl === wrap) renderPj();
    });
  }
}

/* 楽観更新 → 書き込みキュー。失敗したら、変えた項目だけ元に戻して知らせる */
function saveTaskEdit(id, ch) {
  var t = liveTask({ id: id });
  var patch = {}, prev = {}, next = {};
  function set(k, v) { prev[k] = t[k]; next[k] = v; t[k] = v; }
  if ('name' in ch) { patch.name = ch.name; set('name', ch.name); }
  if ('kind' in ch) { patch.kind = ch.kind; set('kind', ch.kind); }
  if ('naiyo' in ch) { patch.naiyo = ch.naiyo; set('naiyo', ch.naiyo); }
  if ('deadline' in ch) { patch.deadline = ch.deadline; set('deadline', ch.deadline); }
  if ('projectIds' in ch) { patch.projectIds = ch.projectIds; set('projectIds', ch.projectIds); }
  if (ch.when) {
    var min = ch.when.time ? hmToMin(ch.when.time) : null;
    if (ch.when.edit) set('dateEnd', ch.when.end);     /* 終了日は画面のとおりに */
    set('date', ch.when.date);
    set('time', min != null ? minToHm(min) : null);
    set('period', min != null ? periodAtMin(min) : null);
    patch.date = taskDateValue(t);                     /* 時刻ありは +09:00、空なら日付だけ */
    if (ch.when.edit) { patch.edit = true; patch.dateEnd = t.dateEnd; }
  }
  function redraw() {
    syncWeekTask(liveTask(t));
    state.projectDetail = {};
    rerenderTasks();
    if (state.mode === 'project') renderProjectTab();
  }
  /* keys の項目を元に戻す。保存を待つ間に別の操作で変わった項目は触らない */
  function revert(keys) {
    var cur = liveTask(t);
    keys.forEach(function (k) {
      if (k in next && JSON.stringify(cur[k]) === JSON.stringify(next[k])) cur[k] = prev[k];
    });
    t = cur;
    lastLoadAt = 0;                                    /* 次の読み直しで Notion の実際の値に合わせる */
    redraw();
  }
  var check = ch.when ? verifyPlacement(t, { date: t.date, time: t.time }) : null;
  Store.updateTask(id, patch, function (res) {
    /* Worker が古いと名前は黙って捨てられる。返ってきた実際の値で確かめる */
    if (IS_GAS && 'name' in patch && !(res && res.task && res.task.name === patch.name)) {
      revert(['name']);
      showToast('名前は保存できませんでした（Worker の更新が必要です）');
      if (!(res && res.task)) return;
    }
    if (check) check(res);
  }, function (err) {
    if (window.console) console.warn('タスクの保存に失敗: ' + (err && err.message ? err.message : err));
    revert(Object.keys(next));
    showToast('保存できませんでした。元に戻しました');
  });
  redraw();
  showToast('保存しました');
}

/* タスクカードのクリック → 編集（時間割の Day/Week・SP 日送りリスト共通。document 委任） */
document.addEventListener('click', function (e) {
  var card = e.target.closest('.taskcard');
  if (!card || !card.dataset.tid || e.target.closest('.ck, .unplace, .go')) return;
  if (suppressLessonClick) return;                   /* ドラッグ直後の click は無視（授業カードと共通） */
  openTaskEditor(card.dataset.tid);
});

