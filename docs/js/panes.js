/* --- 今日の情報カード。pane スコープ --- */
function renderInfo(pane, date) {
  var wrap = $('.js-info', pane);
  wrap.textContent = '';
  var dd = dayData(date);
  var j = dd.journal;

  var CARD_ICON = { '通院予定': 'stetho', '今日はどんな日': 'book', 'Cheer Up!': 'mega' };
  function smallCard(label, val, noneText) {
    var c = el('div', 'card');
    var h = el('h3');
    if (CARD_ICON[label]) h.appendChild(iconSpan(CARD_ICON[label]));
    h.appendChild(document.createTextNode(label));
    c.appendChild(h);
    var p = el('p', val ? null : 'none', val || noneText);
    c.appendChild(p);
    return c;
  }
  if (!j) {
    var c = el('div', 'card wide');
    c.appendChild(el('h3', null, mdw(date) + ' の情報'));
    c.appendChild(el('p', 'none', dd.error ? ('この日を読めません: ' + dd.error)
      : (dd.loading ? '読み込み中…' : 'まだ生成されていません（セットアップちゃんの実行前です）')));
    wrap.appendChild(c);
  } else {
    /* 日直・連絡・給食はグリッド上の daystrip に移動済み。ここは残り4種 */
    wrap.appendChild(tsuinCard(j.tsuin));                              /* 空を「なし」と断言しない */
    var d1 = smallCard('今日はどんな日', j.donnahi, '—'); d1.classList.add('wide'); wrap.appendChild(d1);
    var d2 = smallCard('Cheer Up!', j.cheerup, '—'); d2.classList.add('wide'); wrap.appendChild(d2);
  }
  /* 2026年の心得はバナーの筆文字に移した（renderInfo からは出さない）。
     旧標準テーマではバナーが無いのでカードで出す */
  var kokoroe = state.week && state.week.kokoroe;   /* 心得は週に紐づかない定数なので週 payload から（2026-09-18） */
  if (kokoroe && document.documentElement.dataset.theme) {
    var k = el('div', 'card wide');
    k.appendChild(el('h3', null, '2026年の心得'));
    k.appendChild(el('p', null, kokoroe));
    wrap.appendChild(k);
  }
}

/* 通院予定: 「09/28 (月) 17:00 歯医者 次回検診（…）」のような行が何件も入ってくる。
   行ごとに 日付 / 時刻 / 内容 に割って並べる。読めない行は原文のまま1行で出し、
   1件も日付として読めなければ元のテキストをそのまま出す（勝手に壊さない）。2026-09-11 */
var TSUIN_RE = /^[\s・\-–—]*(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?\s*(?:[（(]\s*([^）)]*?)\s*[）)])?\s*(\d{1,2}\s*[:：]\s*\d{2})?\s*(.*)$/;
function tsuinCard(text) {
  var c = el('div', 'card wide');
  var h = el('h3');
  h.appendChild(iconSpan('stetho'));
  h.appendChild(document.createTextNode('通院予定'));
  c.appendChild(h);

  var lines = String(text || '').split(/\r?\n/).map(function (t) { return t.trim(); }).filter(Boolean);
  var rows = lines.map(function (line) {
    var m = TSUIN_RE.exec(line);
    if (!m) return null;
    return {
      date: (+m[1]) + '/' + (+m[2]) + (m[3] ? '(' + m[3] + ')' : ''),
      time: m[4] ? m[4].replace(/\s/g, '').replace('：', ':') : '',
      body: m[5] || ''
    };
  });
  if (!rows.some(Boolean)) {                       /* 日付形式が1件も無い＝ただの自由記述 */
    c.appendChild(el('p', text ? null : 'none', text || (state.loading ? '読み込み中…' : '—（未入力）')));
    return c;
  }
  var ul = el('ul', 'tsuin');
  rows.forEach(function (r, i) {
    var li = el('li');
    if (!r) {
      li.classList.add('plain');
      li.appendChild(el('span', 'n', lines[i]));
    } else {
      li.appendChild(el('span', 'd', r.date));
      li.appendChild(el('span', r.time ? 't' : 't non', r.time || '—'));
      li.appendChild(el('span', 'n', r.body));
    }
    ul.appendChild(li);
  });
  c.appendChild(ul);
  return c;
}

/* --- SP 日送りペイン --- */
function renderDayPane() {
  var date = state.selectedDate;
  var dd = dayData(date);                /* 週の中なら週 payload、外なら単日キャッシュ（2026-09-18） */
  var today = resolveToday();
  var np = nowPeriodInfo();
  var isToday = (date === today.date);   /* ★週グリッドがどの週を出していても、今日は今日（2026-09-18） */

  /* ヘッダーの日送り（2026-09-09 にヘッダーへ移動）。帯・日直等・その日のタスク・その日の情報を
     日送りする。★週グリッドとは完全に独立＝日送りで週は動かない（2026-09-18） */
  var pcHead = $('#pc-head');
  /* 「今日」バッジは付けない — 隣の「今日」ボタンが今日のとき disabled になるので二重になる */
  if (pcHead) pcHead.textContent = mdw(date);
  var pcDate = $('#pc-date');
  if (pcDate) pcDate.value = date || '';
  var pcToday = $('#pc-today');
  if (pcToday) pcToday.disabled = isToday;

  var head = $('#sp-head');
  head.innerHTML = '';
  head.appendChild(document.createTextNode(mdw(date)));
  head.appendChild(el('small', null, isToday ? '今日' : 'タップで今日へ'));

  /* 週をまたいで送れるようになったので矢印は常に生かす（2026-09-18） */
  $('#sp-prev').disabled = false;
  $('#sp-next').disabled = false;

  /* ドットは「その日が属する週の中での位置」（月〜金）。表示中の週とは無関係 */
  var di = dayIndexOf(date);
  var dots = $('#sp-dots');
  dots.textContent = '';
  for (var i = 0; i < 5; i++) {
    var d = el('i');
    if (i === di) d.classList.add('on');
    dots.appendChild(d);
  }

  /* 縦リスト: 全6行出す。空き行は低く薄く圧縮（位置情報は残す） */
  var list = $('#sp-list');
  list.textContent = '';
  var perCell = {};     /* period → [nodes] */
  visibleSchedule(dd.schedule).forEach(function (rec) {
    if (rec.excluded) return;   /* 関係なし＝週グリッド（SP 日送りリストも含む）には出さない（2026-09-09） */
    var c = classify(rec);
    if (c.hidden) return;
    c.runs.forEach(function (run) {
      (perCell[run.from] = perCell[run.from] || []).push(lessonCard(rec, run));
    });
  });
  /* タスクは週に依存しないので、週 payload の写しではなく全件（DUMMY_TASKS）から引く（2026-09-18）。
     これで表示週の外の日でも、その日に割り当てたタスクが校時行に出る */
  /* 校時の開始と違う時刻（編集画面やドラッグで置いた 10:00 など）は、いちばん近い校時の行に時刻つきで出す（2026-12-08） */
  DUMMY_TASKS.filter(function (task) { return task.date === date && isPlaced(task); })
    .sort(function (a, b) { return taskMin(a) - taskMin(b); })
    .forEach(function (task) {
      if (task.status === 'Done') return;   /* 完了したら時間割からは消す（2026-09-15） */
      var p = task.period || nearestPeriod(taskMin(task));
      var card = taskCard(task);
      if (!task.period) card.querySelector('.bd').insertBefore(el('div', 'st', minToHm(taskMin(task))), card.querySelector('.nm'));
      (perCell[p] = perCell[p] || []).push(card);
    });
  for (var p = 1; p <= 6; p++) {
    var row = el('div', 'day-row');
    var items = perCell[p];
    if (!items) {
      row.classList.add('empty');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', p + '校時 空き');
    }
    /* 校時行のタップでタスク割り当て（中身があっても、カード以外の場所なら追加できる） */
    (function (pp) {
      row.addEventListener('click', function (e) {
        if (e.target.closest('.lesson, .taskcard')) return;
        openTaskPicker(date, pp, e.clientX, e.clientY);
      });
    })(p);
    if (np && np.now === p && isToday) row.classList.add('is-now');
    var pn = el('div', 'pn');
    pn.appendChild(el('span', null, String(p)));
    pn.appendChild(el('small', null, PERIOD_START[p - 1]));
    row.appendChild(pn);
    var pc = el('div', 'pc');
    if (items) items.forEach(function (n) { pc.appendChild(n); });
    row.appendChild(pc);
    list.appendChild(row);
  }

  renderBands($('#pane-sp'), date);
  renderDayStrip($('#pane-sp'), date);
  renderDayTasks($('#pane-sp'), date);
  renderInfo($('#pane-sp'), date);

  /* PC ペインも同じ選択日で描く（2026-09-09。自分の週グリッドは対象外＝renderGrid は別途 refresh() が呼ぶ） */
  renderBands($('#pane-pc'), date);
  renderDayStrip($('#pane-pc'), date);
  renderDayTasks($('#pane-pc'), date);
  renderInfo($('#pane-pc'), date);
  renderGauge();

  /* 学校全体は「その日」の表なので日送りに追従させる（2026-09-09 本人要望で週表 → 日表に変更）。
     日が別の週に移ったら取り直しも要る（2026-09-18） */
  if (state.gridMode === 'school') ensureSchoolWide();
}

/* ==== 学校全体（校内コマDB）表示（2026-09-09 新設） ====
   グリッドエリアの「自分／学校全体」トグルで切替（PC #grid ⇄ #grid-school / SP #sp-list ⇄ #sp-list-school）。
   学校全体表示に切り替えたタイミングで取得しキャッシュする（頻繁に呼ぶものではないため）。
   学年・クラスの見出しは固定4種と決め打ちせず、取得データに実際にある値だけを動的にセクション化する。
   校内コマDBの実データ投入は別ワークフロー進行中のため 0件でも正しく案内を出す。 */
function ensureSchoolWide(force) {
  if (state.mode !== 'week' || state.gridMode !== 'school') return;
  /* ★学校全体は「その日」の表なので、取りに行く週は【表示日の週】（2026-09-18。
     週と日付が独立したので、表示週で引くと日送りした先が空表になる） */
  var ws = mondayOf(state.selectedDate || resolveToday().date);
  if (!force && state.schoolWide && state.schoolWide.weekStart === ws) {
    renderSchoolWideBoth();
    return;
  }
  state.schoolWideLoading = true;
  state.schoolWideError = '';
  renderSchoolWideBoth();
  Store.getSchoolWide(ws, function (payload) {
    if (ws !== mondayOf(state.selectedDate)) return;   /* 日送りで古い応答が来たら捨てる（loadWeek と同じ流儀） */
    state.schoolWide = payload;
    state.schoolWideLoading = false;
    renderSchoolWideBoth();
  }, function (err) {
    if (ws !== mondayOf(state.selectedDate)) return;
    state.schoolWideLoading = false;
    state.schoolWideError = (err && err.message) ? String(err.message) : '';
    renderSchoolWideBoth();
  });
}

function renderSchoolWideBoth() {
  renderSchoolWideTable($('#grid-school'));
  renderSchoolWideTable($('#sp-list-school'));
}

function renderSchoolWideTable(container) {
  if (!container) return;
  container.textContent = '';
  if (state.schoolWideLoading) { container.appendChild(el('div', 'empty', '読み込み中…')); return; }
  if (state.schoolWideError) {
    container.appendChild(el('div', 'empty', '校内コマDBを読めません（Notion 側でインテグレーションの接続を確認）: ' + state.schoolWideError));
    return;
  }
  var all = (state.schoolWide && state.schoolWide.items) || [];
  if (!all.length) {
    container.appendChild(el('div', 'empty', '校内コマDBにまだ登録がありません（学校全体の時間割は別ワークフローで投入中です）'));
    return;
  }
  /* 「その日」の表にする（2026-09-09 本人要望。週全体だと見たい日が埋もれる）。
     日は上の日送りで変える＝自分の時間割と同じ選択日に追従する */
  var date = state.selectedDate;
  var items = all.filter(function (it) { return it.date === date; });
  container.appendChild(el('h3', 'schoolwide-h', mdw(date) + ' の学校全体'));
  if (!items.length) {
    container.appendChild(el('div', 'empty', mdw(date) + ' は校内コマDBに登録がありません'));
    return;
  }
  /* 学年・クラスは固定4種と決め打ちせず、その日の実データにある値だけを列にする */
  var grades = [];
  items.forEach(function (it) { if (it.grade && grades.indexOf(it.grade) < 0) grades.push(it.grade); });
  grades.sort(function (a, b) { return a.localeCompare(b, 'ja', { numeric: true }); });

  var today = resolveToday();
  var np = nowPeriodInfo();
  var isToday = (date === today.date);   /* 学校全体も「その日」の表なので週とは無関係（2026-09-18） */

  var scroller = el('div', 'schoolwide-scroll');
  var g = el('div', 'grid school-grid');
  g.style.setProperty('--cols', String(grades.length));

  /* 1層目: ヘッダ（左上の空セル＋学年・クラス） */
  g.appendChild(el('div', 'ph'));
  grades.forEach(function (grade, i) {
    var h = el('div', 'gh');
    h.style.gridColumn = String(i + 2);
    h.style.gridRow = '1';
    h.appendChild(el('span', null, grade));
    g.appendChild(h);
  });

  /* 校時ヘッダ（左列）。「自分」と同じく番号＋開始時刻、今の校時に印 */
  for (var p = 1; p <= 6; p++) {
    var ph = el('div', 'ph');
    ph.style.gridColumn = '1';
    ph.style.gridRow = String(p + 1);
    ph.appendChild(el('span', null, String(p)));
    ph.appendChild(Object.assign(el('small'), { textContent: PERIOD_START[p - 1] }));
    if (isToday && np && np.now === p) ph.classList.add('is-now');
    g.appendChild(ph);
  }

  /* 中身。1コマに複数行あっても縦に積む（「自分」の cellbox と同じ流儀） */
  grades.forEach(function (grade, gi) {
    for (var p2 = 1; p2 <= 6; p2++) {
      var box = el('div', 'cellbox ro');
      box.style.gridColumn = String(gi + 2);
      box.style.gridRow = String(p2 + 1);
      items.filter(function (it) {
        return it.grade === grade && it.period === PERIOD_LABELS[p2 - 1] && it.subject;
      }).forEach(function (it) {
        var card = el('div', 'lesson ro');
        card.dataset.grade = normalizeGrade(grade);   /* 学年色を「自分」と揃える */
        card.appendChild(el('div', 'nm', it.subject));
        schoolWideNames(it).forEach(function (nm) {   /* そのコマで実際にやること（ナギレンダー由来） */
          card.appendChild(el('div', 'swnote', nm));
        });
        appendSchoolRelLinks(card, it);               /* 行事のときの書類・PJ・自分のコマへの導線 */
        box.appendChild(card);
      });
      g.appendChild(box);
    }
  });

  scroller.appendChild(g);
  container.appendChild(scroller);
}

/* そのコマで実際にやることを、ナギレンダー（＝正）から引いて返す（2026-09-10 新設）。
   校内コマDBに書き戻さず、表示のたびに突き合わせる方式にした（本人判断）。理由は
   ナギレンダーを後から直しても即座に反映されること、二重管理を作らないこと。
   突き合わせは 日付＋学年＋校時。学年は normalizeGrade で寄せ、`全校` は全学年に効く。
   **校時が入っているコマ（['3校時'] や ['5校時','6校時']）だけを出す。**
   校時指定のない終日の `行事`（例: ３年生職場体験）は上の行事帯に出ているので、
   グリッドには出さない（全コマが同じ文字で埋まるだけなので。2026-09-10 本人判断）。
   出張・部活・放課後・進路・private はどの校時にも一致しないので自然に落ちる。
   `関係なし` は「柳楽さんが出ない」という意味で学校の予定としては生きているため、
   学校全体の表では除外しない（自分の週グリッドとはここが違う）。 */
function schoolWideNames(it) {
  var sched = (state.week && state.week.schedule) || [], out = [];
  var g = normalizeGrade(it.grade);
  sched.forEach(function (r) {
    if (!r || r.date !== it.date || !r.name) return;
    if (r.grade !== '全校' && normalizeGrade(r.grade || '') !== g) return;
    if ((r.periodLabels || []).indexOf(it.period) < 0) return;
    if (out.indexOf(r.name) < 0) out.push(r.name);
  });
  return out;
}

/* 学校全体のコマにリレーションのリンクを出す（2026-09-10 新設）。
   ページ名と URL は getSchoolWideTimetable が relationTitles で返す。取れなかった分
   （キャッシュ切れ＋実引き打ち切り）は「Notion で開く」にして、開けなくならないようにする。
   カードのクリックで編集は開かない（学校全体は読み取り専用）が、将来増えても困らないよう
   リンクのクリックはここで止めておく。 */
function appendSchoolRelLinks(card, it) {
  var rels = (it && it.relations) || [];
  if (!rels.length) return;
  var titles = (state.schoolWide && state.schoolWide.relationTitles) || {};
  rels.forEach(function (r) {
    var meta = titles[r.id] || null;
    var name = meta ? meta.title : 'Notion で開く';
    var a = document.createElement('a');
    a.className = 'swrel';
    a.href = (meta && meta.url) || ('https://www.notion.so/' + String(r.id).replace(/-/g, ''));
    a.target = '_blank';
    a.rel = 'noopener';
    a.title = r.kind + '｜' + name;
    a.appendChild(el('span', 'swk', r.kind));
    a.appendChild(document.createTextNode(name));
    a.addEventListener('click', function (ev) { ev.stopPropagation(); });
    card.appendChild(a);
  });
}

/* 校内コマDBの「学年・クラス」は週によって表記が揺れる（とびのこ1／とびのこ１ 等）。
   カードの学年色（[data-cardstyle="grade"] .lesson[data-grade=...]）に合う値へ寄せる */
function normalizeGrade(g) {
  var s = String(g || '');
  if (s.indexOf('とび') === 0) return 'とびのこ';
  var m = s.match(/^([1-3])年/);
  if (m) return m[1] + '年';
  var z = s.match(/^([１-３])年/);            /* 全角の週もある */
  if (z) return '123'.charAt('１２３'.indexOf(z[1])) + '年';
  return s;
}

