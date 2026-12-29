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

  var dateIn = document.createElement('input');
  dateIn.type = 'date';
  dateIn.value = rec ? rec.date : (opts.date || todayStr());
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

/* ==== タスクの編集画面（2026-12-08）。直せるのは 名前・実施予定日（時刻つき）・プロジェクト・タスク種別 の4つ。
   見た目は授業の編集フォームと同じ部品。pickerEl に入れて、Esc・描き直しの見送りはピッカーと共用する。
   外側は幕（.te-wrap）で受ける。pointerdown で閉じると、その下のボタンまで押されてしまうため */
var TASK_KINDS = ['▶次に取るべき行動リスト', '💡いつかやる・たぶんやる', '☎連絡待ち', '📃資料', '🗑ゴミ箱'];
function openTaskEditor(id) {
  var t = DUMMY_TASKS.find(function (x) { return x.id === id; });
  if (!t) return;
  closeTaskPicker();
  hideToast();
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
  var pjSel = init.pj;

  var wrap = el('div', 'te-wrap');
  var pop = el('div', 'taskpicker lesson-editor task-editor card');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', 'タスクを編集');
  pop.appendChild(el('h3', null, 'タスクを編集'));

  function frow(label, node) {
    var r = el('div', 'fr');
    r.appendChild(el('b', null, label));
    r.appendChild(node);
    return r;
  }
  function input(type, value, label) {
    var i = document.createElement('input');
    i.type = type;
    i.value = value;
    i.setAttribute('aria-label', label);
    return i;
  }
  var nameIn = input('text', init.name, '名前');
  pop.appendChild(frow('名前', nameIn));
  /* やること（Notion の「タスク内容」。何をするか・どうなれば終わりか・現状。2026-12-18） */
  var naiyoIn = document.createElement('textarea');
  naiyoIn.className = 'te-naiyo'; naiyoIn.rows = 4; naiyoIn.value = init.naiyo;
  naiyoIn.setAttribute('aria-label', 'やること');
  naiyoIn.placeholder = '何をするか・どうなれば終わりか・現状';
  pop.appendChild(frow('やること', naiyoIn));
  /* やることは、書いてある分だけ欄を広げて全部見せる（前は4行で切れていた）。長いものは 16 行ぶんまで広げ、あとは欄の中で送る（2026-12-30） */
  function growNaiyo() { naiyoIn.style.height = 'auto'; naiyoIn.style.height = Math.min(naiyoIn.scrollHeight + 2, 340) + 'px'; }
  naiyoIn.addEventListener('input', growNaiyo);
  /* Notion のページの本文（読むだけ）。あるときだけ出す */
  var pageRow = frow('本文', el('div', 'te-page pj-body'));
  pageRow.classList.add('te-pagerow'); pageRow.hidden = true;
  pop.appendChild(pageRow);
  if (Store.getProjectBody && !/^(new-|tmp)/.test(String(id))) {
    try { Store.getProjectBody(id, function (res) {
      if (pickerEl !== wrap || !res || !res.html) return;
      pageRow.querySelector('.te-page').innerHTML = res.html; pageRow.hidden = false;
    }, function () {}); } catch (e) {}
  }

  var dt = el('span', 'te-dt');
  var dateIn = input('date', init.date, '実施予定の日付');
  var timeIn = input('time', init.time, '実施予定の時刻');
  var noTime = el('button', 'te-notime', '✕');       /* iPhone は時刻欄を空に戻せないことがあるので、消すボタンを置く */
  noTime.type = 'button';
  noTime.title = '時刻を消す';
  noTime.setAttribute('aria-label', '時刻を消す');
  function syncNoTime() { noTime.style.visibility = timeIn.value ? '' : 'hidden'; }
  noTime.addEventListener('click', function () { timeIn.value = ''; syncNoTime(); });
  timeIn.addEventListener('input', syncNoTime);
  timeIn.addEventListener('change', syncNoTime);
  syncNoTime();
  dt.appendChild(dateIn); dt.appendChild(timeIn); dt.appendChild(noTime);
  pop.appendChild(frow('実施予定', dt));
  pop.appendChild(el('div', 'te-hint', '時刻を空にすると日付だけの予定になり、時間割には出ません。'));
  /* 終了日と期限（2026-12-23）。予定日を動かすと、終了日も期間の長さを保って付いてくる */
  var endIn = input('date', init.end, '終了日');
  var dueIn = input('date', init.deadline, '期限');
  function clearable(node, label) {
    var box = el('span', 'te-dt');
    var x = el('button', 'te-notime', '✕');
    x.type = 'button'; x.title = label + 'を消す'; x.setAttribute('aria-label', label + 'を消す');
    x.addEventListener('click', function () { node.value = ''; });
    box.appendChild(node); box.appendChild(x);
    return box;
  }
  pop.appendChild(frow('終了日', clearable(endIn, '終了日')));
  var endHint = el('div', 'te-hint', '何日かにわたるタスクだけ入れます。');
  pop.appendChild(endHint);
  pop.appendChild(frow('期限', clearable(dueIn, '期限')));
  var lastDate = init.date;
  function followEnd() {
    if (endIn.value && lastDate && dateIn.value)
      endIn.value = addDays(endIn.value, Math.round((Date.parse(dateIn.value) - Date.parse(lastDate)) / 86400000));
    if (dateIn.value) lastDate = dateIn.value;
  }
  dateIn.addEventListener('change', followEnd);
  endIn.addEventListener('change', function () { if (dateIn.value) lastDate = dateIn.value; });

  /* プロジェクト: 終わっていないものから1つ（文字で絞り込み）。今ついているものが終了済みなら、それも出しておく */
  var pjBox = el('span', 'te-pj');
  var pjQ = input('text', '', 'プロジェクトを絞り込む');
  pjQ.placeholder = '文字を入れて絞り込む';
  var pjList = el('div', 'te-pjlist');
  pjBox.appendChild(pjQ); pjBox.appendChild(pjList);
  var pjLoading = !state.projects, pjFailed = false;
  function renderPj() {
    var keep = pjList.scrollTop;
    pjList.textContent = '';
    var q = pjQ.value.trim().toLowerCase();
    function item(pid, label) {
      var b = el('button', (pid === pjSel ? 'on' : '') + (pid ? '' : ' none'), label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(pid === pjSel));
      b.addEventListener('click', function () { pjSel = pid; pjQ.value = ''; renderPj(); });
      pjList.appendChild(b);
    }
    item('', 'なし');
    var list = pjLoading || pjFailed ? [] : pjChoices();
    var names = state.projectNames || {};
    [init.pj, pjSel].forEach(function (pid) {
      if (pid && !list.some(function (p) { return p.id === pid; }))
        list.push({ id: pid, name: names[pid] || '（名前のないPJ）', ended: !pjLoading && !pjFailed });
    });
    list.sort(function (a, b) { return a.name.localeCompare(b.name, 'ja'); }).forEach(function (p) {
      if (q && p.id !== pjSel && p.name.toLowerCase().indexOf(q) < 0) return;
      item(p.id, p.name + (p.ended ? '（終了）' : ''));
    });
    if (pjLoading) pjList.appendChild(el('div', 'te-pjmsg', '読み込み中…'));
    if (pjFailed) pjList.appendChild(el('div', 'te-pjmsg', 'プロジェクトの一覧を読めませんでした'));
    pjList.scrollTop = keep;
  }
  pjQ.addEventListener('input', renderPj);
  pop.appendChild(frow('プロジェクト', pjBox));
  if ((t.projectIds || []).length > 1) {
    pop.appendChild(el('div', 'te-hint', 'このタスクには' + t.projectIds.length + '件ついています。選び直すと1件になります。'));
  }

  var kSel = document.createElement('select');
  kSel.setAttribute('aria-label', '種別');
  var kinds = [''].concat(TASK_KINDS);
  if (init.kind && kinds.indexOf(init.kind) < 0) kinds.push(init.kind);
  kinds.forEach(function (k) {
    var op = document.createElement('option');
    op.value = k; op.textContent = k || '未分類';
    kSel.appendChild(op);
  });
  kSel.value = init.kind;
  pop.appendChild(frow('種別', kSel));

  function submit() {
    var name = nameIn.value.trim();
    if (!name) { nameIn.focus(); return; }
    if (timeIn.value && !dateIn.value) { dateIn.focus(); return; }
    var ch = {};                                       /* 変えた項目だけ */
    if (name !== init.name.trim()) ch.name = name;
    followEnd();                                       /* change が来ないまま保存しても付いてくる */
    var end = endIn.value;
    if (end && (!dateIn.value || end < dateIn.value)) {
      endHint.textContent = dateIn.value ? '終了日は、予定日と同じか後の日にしてください。' : '終了日を入れるときは、予定日も入れてください。';
      endHint.classList.add('te-bad');
      endIn.focus();
      return;
    }
    if (end === dateIn.value) end = '';
    if (dateIn.value !== init.date || timeIn.value !== init.time || end !== init.end)
      ch.when = { date: dateIn.value || null, time: timeIn.value || null, end: end || null, edit: !!(end || init.end) };
    if (dueIn.value !== init.deadline) ch.deadline = dueIn.value || null;
    if (pjSel !== init.pj) ch.projectIds = pjSel ? [pjSel] : [];
    if (kSel.value !== init.kind) ch.kind = kSel.value || null;
    if (naiyoIn.value.trim() !== init.naiyo.trim()) ch.naiyo = naiyoIn.value.trim();
    closeTaskPicker();
    if (Object.keys(ch).length) saveTaskEdit(id, ch);
  }
  function onEnter(node, fn) {
    node.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;   /* 変換の確定では動かさない */
      e.preventDefault(); fn();
    });
  }
  onEnter(nameIn, submit);
  onEnter(pjQ, function () {                           /* 絞り込んで1件なら、Enter でそれを選ぶ */
    var q = pjQ.value.trim().toLowerCase();
    var hit = q && !pjLoading ? pjChoices().filter(function (p) { return p.name.toLowerCase().indexOf(q) >= 0; }) : [];
    if (hit.length === 1) { pjSel = hit[0].id; pjQ.value = ''; renderPj(); }
  });

  var btns = el('div', 'ebtns');
  var save = el('button', 'save', '保存');
  save.type = 'button';
  save.addEventListener('click', submit);
  var cancel = el('button', null, 'やめる');
  cancel.type = 'button';
  cancel.addEventListener('click', closeTaskPicker);
  var link = el('a', 'te-notion', 'Notionで開く ↗');
  link.href = 'https://www.notion.so/' + String(id).replace(/-/g, '');
  link.target = '_blank';
  link.rel = 'noopener';
  btns.appendChild(save); btns.appendChild(cancel); btns.appendChild(link);
  pop.appendChild(btns);

  wrap.appendChild(pop);
  var downOnScrim = false;
  wrap.addEventListener('pointerdown', function (e) { downOnScrim = e.target === wrap; });
  wrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (e.target === wrap && downOnScrim) closeTaskPicker();
  });
  document.body.appendChild(wrap);
  pickerEl = wrap;
  growNaiyo();
  renderPj();
  var on = pjList.querySelector('.on');
  if (on) pjList.scrollTop = on.offsetTop - pjList.clientHeight / 2;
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

