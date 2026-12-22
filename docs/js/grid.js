/* --- 校時マトリクス（PC）。3層明示配置。自動配置に任せない。
   2026-09-18 に Main は時間帯軸へ移行。MAIN_AXIS='period' のときだけ使う --- */
function renderPeriodGrid() {
  var g = $('#grid');
  g.textContent = '';
  g.className = 'grid';
  g.style.gridTemplateColumns = '';
  var wk = state.week;
  var today = resolveToday();
  var np = nowPeriodInfo();
  var schedule = wk ? visibleSchedule(wk.schedule) : [];   /* 区分フィルタ（2026-09-18） */

  /* 曜日ごとの帯ドット（行事藍・出張橙茶・休み臙脂・放課後紫） */
  var dayDots = [[], [], [], [], []];
  if (wk) schedule.forEach(function (rec) {
    var c = classify(rec);
    if (c.hidden) return;
    var di = wk.days.indexOf(rec.date);
    if (di < 0) return;
    colorKeysFor(rec, c).forEach(function (k) {
      if (dayDots[di].indexOf(k) < 0) dayDots[di].push(k);
    });
  });

  /* 1層目: ヘッダ */
  g.appendChild(el('div', 'ph'));  /* 左上空セル */
  for (var d = 0; d < 5; d++) {
    var h = el('div', 'gh');
    h.style.gridColumn = String(d + 2);
    h.style.gridRow = '1';
    var lab = el('span', null, DAY_LABELS[d]);
    var dd = el('span', 'd', wk ? md(wk.days[d]) : '');
    h.appendChild(lab); h.appendChild(dd);
    if (dayDots[d].length) {
      var dots = el('span', 'dots');
      dayDots[d].forEach(function (k) {
        var i = el('i'); i.dataset.color = k; dots.appendChild(i);
      });
      h.appendChild(dots);
    }
    if (wk && wk.days[d] === today.date && today.inWeek) h.classList.add('is-today');
    g.appendChild(h);
  }

  /* 校時ヘッダ（左列） */
  for (var p = 1; p <= 6; p++) {
    var ph = el('div', 'ph');
    ph.style.gridColumn = '1';
    ph.style.gridRow = String(p + 1);
    ph.appendChild(el('span', null, String(p)));
    ph.appendChild(Object.assign(el('small'), { textContent: PERIOD_START[p - 1] }));
    if (np && np.now === p && today.inWeek) ph.classList.add('is-now');   /* 今日がこの週にある時だけ */
    g.appendChild(ph);
  }

  /* 2層目: 空きスロット30個（無地・＋はホバー時のみ） */
  for (var d2 = 0; d2 < 5; d2++) {
    for (var p2 = 1; p2 <= 6; p2++) {
      var s = el('div', 'slot');
      s.style.gridColumn = String(d2 + 2);
      s.style.gridRow = String(p2 + 1);
      s.title = '空きコマ（クリックでタスクを割り当て）';
      s.tabIndex = 0;
      s.setAttribute('role', 'button');
      s.setAttribute('aria-label', DAY_LABELS[d2] + '曜 ' + p2 + '校時 空きコマ');
      s.dataset.di = d2;
      s.dataset.p = p2;
      if (wk && wk.days[d2] === today.date && today.inWeek) s.classList.add('is-today');
      g.appendChild(s);
    }
  }

  var splitDays = {};   /* di → true（2列にした日。列幅を広げるのに使う） */

  /* 3層目: 授業カード＋タスクカード。
     ★2026-09-18 に「その日の中で2列」へ作り替えた。
     それまでは 配置キー(col × from-to) ごとに cellbox を作って縦積みしていたので、
     職場体験のような 1〜6校時にまたがる行事と、3校時のタスクのように **範囲が違う重なり**
     が起きると、2つの cellbox が同じマスに重なって描かれて読めなくなっていた。
     いまは日（列）ごとに中身を集め、重なりがあればその日だけを左右2レーンに割る:
       ・レーン0（左）＝先に置けたもの。またぎ行事はここに通しで入る
       ・レーン1（右）＝レーン0と範囲が重なるもの。校時ごとの枠になる
       ・レーン1にも重なる3つ目以降は、レーン1の同じ枠に縦積み（従来の逃し方）
       ・重なりが1つも無い日は従来どおり全幅（見た目を変えない）
     さらに、左に またぎ行事 がある校時で右が空いているときは **空の受け皿** を置く。
     これが無いと、行事に覆われた校時の ＋ が押せず「職場体験の空き時間にタスクを置く」が
     できない（＝本人要望の入口）。 */
  if (wk) {
    var boxes = {};   /* key "col:lane:from:to" → cellbox */
    function boxFor(col, lane, from, to, isToday, open) {
      var key = col + ':' + lane + ':' + from + ':' + to;
      if (!boxes[key]) {
        var b = el('div', 'cellbox');
        b.style.gridColumn = String(col);
        b.style.gridRow = (from + 1) + ' / ' + (to + 2);
        b.dataset.di = col - 2;            /* ドロップ先の解決に使う */
        b.dataset.p = from;
        if (isToday) b.classList.add('is-today');
        if (lane >= 0) b.classList.add(lane === 0 ? 'lane-l' : 'lane-r');
        if (open) {
          b.classList.add('open');         /* 空の受け皿（またぎ行事の横） */
          b.tabIndex = 0;
          b.setAttribute('role', 'button');
          b.setAttribute('aria-label', DAY_LABELS[col - 2] + '曜 ' + from + '校時 タスクを割り当て');
          b.title = from + '校時にタスクを割り当て';
        }
        g.appendChild(b);
        boxes[key] = b;
      }
      return boxes[key];
    }

    /* 日ごとに「置きたいもの」を集める。lesson は run 単位、task は1校時 */
    var perDay = [[], [], [], [], []];
    schedule.forEach(function (rec) {
      if (rec.excluded) return;   /* 関係なし＝週グリッドには出さない（2026-09-09） */
      var c = classify(rec);
      if (c.hidden || !c.runs.length) return;
      var di = wk.days.indexOf(rec.date);
      if (di < 0) return;
      c.runs.forEach(function (run) {
        perDay[di].push({ kind: 'lesson', rec: rec, run: run, from: run.from, to: run.to });
      });
    });
    (wk.tasks || []).forEach(function (task) {
      var di = wk.days.indexOf(task.date);
      if (di < 0 || !task.period) return;
      if (task.status === 'Done') return;   /* 完了したら時間割からは消す（右の欄の「完了」に残る。2026-09-15） */
      perDay[di].push({ kind: 'task', task: task, from: task.period, to: task.period });
    });

    perDay.forEach(function (items, di) {
      if (!items.length) return;
      var isToday = wk.days[di] === today.date && today.inWeek;
      /* またぎ（範囲の広いもの）を先に左へ。同じ幅なら早い校時から */
      items.sort(function (a, b) { return (b.to - b.from) - (a.to - a.from) || (a.from - b.from); });
      var lanes = [[], []];
      function hits(list, it) {
        return list.some(function (x) { return it.from <= x.to && x.from <= it.to; });
      }
      items.forEach(function (it) {
        it.lane = hits(lanes[0], it) ? 1 : 0;
        lanes[it.lane].push(it);
      });
      var split = lanes[1].length > 0;          /* 重なりが無い日は全幅のまま */
      if (split) splitDays[di] = true;
      items.forEach(function (it) {
        var box = boxFor(di + 2, split ? it.lane : -1, it.from, it.to, isToday, false);
        box.appendChild(it.kind === 'lesson' ? lessonCard(it.rec, it.run) : taskCard(it.task));
      });
      if (!split) return;
      /* 左のまたぎ行事に覆われた校時で、右が空いているところに受け皿を作る */
      lanes[0].forEach(function (it) {
        if (it.to === it.from) return;          /* またいでいないコマは校時が1つ＝右も同じ枠でよい */
        for (var p3 = it.from; p3 <= it.to; p3++) {
          var covered = lanes[1].some(function (x) { return p3 >= x.from && p3 <= x.to; });
          if (!covered) boxFor(di + 2, 1, p3, p3, isToday, true);
        }
      });
    });
    /* 2列にした日だけ列を広げる（半分になっても字が読める幅を確保する）。
       全部の日が1fr のままだと半分＝約72px で日本語が1〜2文字ずつ折り返す */
    g.style.gridTemplateColumns = '52px ' + [0,1,2,3,4].map(function (i) {
      return (splitDays[i] ? SPLIT_COL_FR : 1) + 'fr';
    }).join(' ');
  }

  /* 現在地マーカー行 */
  var nl = $('#nowline');
  nl.textContent = '';
  if (np && wk && today.inWeek) {          /* 今日がこの週にある時だけ「今／次」を出す */
    var target = np.now || np.next;
    if (target) {
      var verb = np.now ? '今' : '次';
      var hit = null;
      schedule.some(function (rec) {
        if (rec.date !== today.date) return false;
        var c = classify(rec);
        return c.runs.some(function (r) {
          if (target >= r.from && target <= r.to) { hit = rec; return true; }
          return false;
        });
      });
      nl.innerHTML = '';
      nl.appendChild(el('span', null, verb + ': ' + target + '校時'));
      var b = el('b', null, hit ? ' ' + hit.name : ' 空きコマ');
      nl.appendChild(b);
      nl.appendChild(el('span', null, '（' + PERIOD_START[target - 1] + '〜 目安）'));
    }
  }

}

/* グリッド下の注記（校時マトリクス・時間帯軸で共通） */
function renderGridNotes(days) {
  /* 表示日と表示週の関係（2026-09-18。週と日付が独立したので、ずれることがある） */
  renderWeekNote();

  /* 「関係なし」で週グリッドから外した授業の再編集導線（2026-09-09）。
     非表示にしただけで戻せなくならないよう、ここから編集フォームを開き直せるようにする */
  var enWrap = $('#excludednote');
  if (enWrap) {
    enWrap.textContent = '';
    var seen = {}, excludedList = [];   /* 表に出している日（Day なら1日）の分だけ。週外キャッシュも見る */
    allSchedules().forEach(function (list) {
      list.forEach(function (rec) {
        if (rec.excluded && days.indexOf(rec.date) >= 0 && !seen[rec.id]) { seen[rec.id] = true; excludedList.push(rec); }
      });
    });
    if (excludedList.length) {
      enWrap.appendChild(document.createTextNode('関係なしにして表から外した授業: '));
      excludedList.forEach(function (rec, i) {
        if (i) enWrap.appendChild(document.createTextNode('、'));
        var b = el('button', 'excluded-link', rec.name + '（' + mdw(rec.date) + '）');
        b.type = 'button';
        b.addEventListener('click', function (e) { openLessonEditor({ rec: rec }, e.clientX, e.clientY); });
        enWrap.appendChild(b);
      });
    }
  }
}

/* 理科授業カード（理科単元計画 relation を持つコマ）から Science タブの該当本時へ（2026-10-02 Phase 2） */
function sciLinkBtn(rec) {
  var r = (rec.relations || []).filter(function (x) { return x.kind === '単元計画'; })[0];
  if (!r) return null;
  var b = el('button', 'sci-link', '単元計画 ↗');
  b.type = 'button';
  b.dataset.unit = r.id;
  b.title = 'Science タブでこの本時を開く';
  return b;
}
/* 単元計画以外の関連（書類・プロジェクト・道徳）を、カード上のリンクにして Notion へ直接飛べるようにする */
var CARD_REL_KINDS = { '書類': 1, 'プロジェクト': 1, '道徳': 1 };
function relLinkEls(rec) {
  var out = [];
  (rec.relations || []).forEach(function (r) {
    if (!CARD_REL_KINDS[r.kind]) return;
    var meta = (state.relationTitles && state.relationTitles[r.id]) || null;
    var a = document.createElement('a');
    a.className = 'rel-link';
    a.href = (meta && meta.url) || ('https://www.notion.so/' + String(r.id).replace(/-/g, ''));
    a.target = '_blank'; a.rel = 'noopener';
    a.textContent = r.kind + ' ↗';
    a.title = (meta && meta.title) ? (r.kind + ': ' + meta.title + '（Notion で開く）') : (r.kind + ' を Notion で開く');
    out.push(a);
  });
  return out;
}
function openScienceUnit(unitId) {
  state.mode = 'science';
  state.science = null; state.sciError = ''; state.sciDetail = {};
  state.sciLessons = null; state.sciLessonsError = ''; state.sciSel = null;
  state.sciFocus = unitId;
  window.scrollTo(0, 0);
  withTransition(refresh);
}
function lessonCard(rec, run) {
  var c = el('div', 'lesson');
  c.dataset.grade = rec.grade || '';
  c.dataset.lid = rec.id;                 /* クリック編集・ドラッグ移動で使う */
  c.tabIndex = 0;
  c.setAttribute('role', 'button');
  c.setAttribute('aria-label', rec.name + ' を編集');
  c.dataset.runFrom = run.from;
  c.dataset.runTo = run.to;
  var nm = el('div', 'nm', rec.name);
  if (run.to > run.from) nm.appendChild(el('span', 'span-badge', run.from + '〜' + run.to + '校時'));
  if (rec.grade) nm.appendChild(el('span', 'grade-chip', rec.grade));
  c.appendChild(nm);
  /* カードに出すのは概要だけ（2026-09-09 本人要望で 詳細メモへのフォールバックを廃止）。
     詳細メモ・フィードバックはツールチップでのみ見せる */
  var subTxt = [(rec.place || []).join('・'), rec.summary].filter(Boolean).join(' — ');
  if (subTxt) {
    /* 場所と概要を別 span にしておく（Week の狭い箱では CSS で場所だけ隠して概要を残す） */
    var sub = el('div', 'sub');
    var pl = (rec.place || []).join('・');
    if (pl) sub.appendChild(el('span', 'pl', pl + (rec.summary ? ' — ' : '')));
    if (rec.summary) { sub.appendChild(el('span', 'sm', rec.summary)); c.classList.add('has-sum'); }
    c.appendChild(sub);
  }
  var sl = sciLinkBtn(rec);
  if (sl) c.appendChild(sl);
  relLinkEls(rec).forEach(function (a) { c.appendChild(a); });
  var tip = [rec.name, subTxt,
             rec.memo || '',
             rec.feedback ? '振り返り: ' + rec.feedback : ''].filter(Boolean).join('\n');
  c.title = tip;
  return c;
}
var CARD_STATUS = { 'Done': '✔ 済', 'In Progress': '▶ 進行中', '中断': '⏸ 中断', '確認待ち': '確認待ち' };
function taskCard(task, opts) {
  opts = opts || {};
  var c = el('div', 'taskcard');
  c.dataset.tid = task.id;               /* グリッド上のドラッグ移動で使う */
  c.tabIndex = 0;                        /* 押すと編集画面（2026-12-08） */
  c.setAttribute('role', 'button');
  if (task.status === 'Done') c.classList.add('is-done');
  else if (task.status === 'In Progress') c.classList.add('is-doing');
  else if (task.status === '中断') c.classList.add('is-paused');

  /* ☐ → その場で完了（タスク行のチェックと同じ finishTask）。完了済みなら未完了に戻す */
  var ck = el('button', 'ck', task.status === 'Done' ? '✔' : '');
  ck.type = 'button';
  ck.title = task.status === 'Done' ? '未完了に戻す' : '完了にする';
  ck.setAttribute('aria-label', (task.status === 'Done' ? '未完了に戻す: ' : '完了: ') + task.name);
  ck.addEventListener('click', function (e) { e.stopPropagation(); toggleGridTask(task); });
  c.appendChild(ck);

  var bd = el('div', 'bd');
  bd.appendChild(el('div', 'nm', task.name));
  var sl = CARD_STATUS[task.status];
  if (sl) bd.appendChild(el('div', 'st', sl));
  c.appendChild(bd);
  /* Day の時間帯に置いたタスク: ▶開始／⏸中断をカードの上で押せるように（2026-11-26。一覧から消えるとボタンも消えていた） */
  if (opts.timer && task.status !== 'Done') {
    var doing = task.status === 'In Progress';
    var go = el('button', 'go' + (doing ? ' doing' : ''), doing ? '⏸' : '▶');
    go.type = 'button';
    go.title = doing ? '中断（ここまでの時間を記録）' : (task.status === '中断' ? '再開' : '開始');
    go.setAttribute('aria-label', go.title + ': ' + task.name);
    go.addEventListener('click', function (e) { e.stopPropagation(); doing ? pauseTask(task) : startTask(task); });
    c.appendChild(go);
  }
  /* ✕ コマから外す（日付は残して、校時の割り当てだけ消す。2026-10-23） */
  if (isPlaced(task) && task.status !== 'Done') {
    var un = el('button', 'unplace', '✕');
    un.type = 'button';
    un.title = 'コマから外す（日付は残ります）';
    un.setAttribute('aria-label', 'コマから外す: ' + task.name);
    un.addEventListener('click', function (e) { e.stopPropagation(); setTaskDate(task, task.date); });
    c.appendChild(un);
  }
  c.title = task.name;
  return c;
}
/* グリッド上の写し（state.week.tasks）ではなく DUMMY_TASKS 側の本体を更新する（実績・セッションも確定） */
function toggleGridTask(card) {
  var t = DUMMY_TASKS.find(function (x) { return x.id === card.id; }) || card;
  if (t.status === 'Done') {
    var snap = taskSnap(t);
    t.status = 'Not Started';                        /* spentMin は消さない（タスク行と同じ） */
    syncWeekTask(t);
    Store.updateTask(t.id, { status: 'Not Started' });
    rerenderTasks();
    showToast('「' + t.name + '」を未完了に戻しました', function () { restoreTask(t, snap); });
  } else {
    finishTask(t);
  }
}

/* --- 帯チップ（行事・出張・放課後・土日で共用） --- */
function bandChip(item) {
  var ch = el('span', 'chip soft');
  ch.dataset.color = item.color;
  ch.appendChild(el('time', null, item.rec.time || '終日'));
  ch.appendChild(el('span', null, item.rec.name));
  return ch;
}

/* --- 土日帯: 表示週の金曜の直後の土日。実日付が「直前の土日」なら（土日は翌週に丸めるため）
       その日も先頭に出す。表（グリッド）は月〜金のまま --- */
function renderWeekend(pane) {
  var wrap = $('.js-band-weekend', pane);
  if (!wrap) return;
  wrap.textContent = '';
  var wk = state.week;
  if (!wk) return;
  var real = realToday();
  var schedule = visibleSchedule(wk.schedule);   /* 区分フィルタ（2026-09-18） */
  var days = (wk.weekend || []).slice();
  if ((wk.prevWeekend || []).indexOf(real) >= 0) days = wk.prevWeekend.concat(days);
  days.forEach(function (d) {
    var row = el('div', 'wd');
    if (d === real) row.classList.add('is-today');
    row.appendChild(el('span', 'dl', mdw2(d) + (d === real ? ' 今日' : '')));
    var items = [];
    schedule.forEach(function (rec) {
      if (rec.date !== d) return;
      var c = classify(rec);
      if (c.hidden) return;
      items.push({ rec: rec, color: colorFor(rec, c) || 'events' });
    });
    if (items.length) items.forEach(function (i) { row.appendChild(bandChip(i)); });
    else row.appendChild(el('span', 'empty', state.loading ? '読み込み中…' : '予定なし'));
    wrap.appendChild(row);
  });
}

/* --- クイックリンク: Notion「クイックリンク」DB（週 payload 同梱、サーバーで10分キャッシュ） --- */
function renderLinks(pane) {
  var wrap = $('.js-links', pane);
  if (!wrap) return;
  wrap.textContent = '';
  var L = state.week && state.week.links;
  if (!L) { wrap.appendChild(el('span', 'empty', state.loading ? '読み込み中…' : '—')); return; }
  if (L.error) {
    wrap.appendChild(el('span', 'empty', 'クイックリンク DB を読めません（Notion 側でインテグレーションの接続を確認）: ' + L.error));
    return;
  }
  var items = (L.items || []).slice().sort(function (a, b) {
    var ao = a.order == null ? 1e9 : a.order, bo = b.order == null ? 1e9 : b.order;
    return (ao - bo) || String(a.name).localeCompare(String(b.name), 'ja');
  });
  if (!items.length) {
    var e = el('span', 'empty');
    e.appendChild(document.createTextNode('未登録。'));
    var a0 = el('a', null, 'Notion の「クイックリンク」DB');
    a0.href = QUICK_LINKS_DB_URL; a0.target = '_blank'; a0.rel = 'noopener';
    e.appendChild(a0);
    e.appendChild(document.createTextNode(' に 名前・URL を足すと（次の読み込みで）ここに出ます'));
    wrap.appendChild(e);
    return;
  }
  items.forEach(function (l) {
    if (!/^(https?:|mailto:)/i.test(String(l.url || ''))) return;
    var a = el('a', 'lchip');
    a.href = l.url; a.target = '_blank'; a.rel = 'noopener';
    if (l.kind) a.dataset.kind = l.kind;
    a.appendChild(el('span', null, l.name || l.url));
    a.title = (l.name || '') + (l.memo ? '\n' + l.memo : '');
    wrap.appendChild(a);
  });
  var ed = el('a', 'lchip edit');
  ed.href = QUICK_LINKS_DB_URL; ed.target = '_blank'; ed.rel = 'noopener';
  ed.title = 'Notion の「クイックリンク」DB を開く（追加・並び替え）';
  ed.appendChild(el('span', null, '＋ 編集'));
  wrap.appendChild(ed);
}

/* --- 帯。pane スコープで描く（PC=今日固定 / SP=選択日） --- */
function renderBands(pane, date) {
  var dd = dayData(date);                /* 表示週の中なら週 payload、外なら単日キャッシュ（2026-09-18） */
  var evBand = $('.js-band-events', pane);
  var afBand = $('.js-band-after', pane);
  evBand.textContent = '';
  afBand.textContent = '';

  var evItems = [], afItems = [];
  visibleSchedule(dd.schedule).forEach(function (rec) {
    var c = classify(rec);
    if (c.hidden) return;
    if (c.events.length) evItems.push({ rec: rec, color: c.events[0] });
    if (c.after.length)  afItems.push({ rec: rec, color: afterColorFor(rec, c.after[0]) });
  });

  function chip(item) {
    var ch = el('span', 'chip soft');
    ch.dataset.color = item.color;
    var t = el('time', null, item.rec.time || '終日');
    ch.appendChild(t);
    ch.appendChild(el('span', null, item.rec.name));
    return ch;
  }
  var noneEv = dd.error ? ('この日を読めません: ' + dd.error) : (dd.loading ? '読み込み中…' : '行事・出張はありません');
  var noneAf = dd.error ? '—' : (dd.loading ? '読み込み中…' : '放課後の予定はありません');
  if (evItems.length) evItems.forEach(function (i) { evBand.appendChild(chip(i)); });
  else evBand.appendChild(el('span', 'empty', noneEv));
  if (afItems.length) afItems.forEach(function (i) { afBand.appendChild(chip(i)); });
  else afBand.appendChild(el('span', 'empty', noneAf));

  var title = $('.js-band-title', pane);
  if (title) {
    title.textContent = gameTheme()
      ? gl('events') + (date === resolveToday().date ? '' : '　' + md(date))
      : ((date === resolveToday().date) ? '今日の行事・出張' : mdw(date) + ' の行事・出張');
  }
}

/* --- 日直・連絡・給食の帯（グリッドの上）。pane スコープ --- */
function renderDayStrip(pane, date) {
  var strip = $('.js-daystrip', pane);
  strip.textContent = '';
  var dd = dayData(date);
  var j = dd.journal;
  [['日直', j && j.nichoku, 'bell', 'nichoku'], ['連絡', j && j.renraku, 'letter', 'renraku'], ['給食', j && j.kyushoku, 'plate', 'kyushoku']].forEach(function (pair) {
    var d = el('div', 'ds k-' + pair[3]);
    d.appendChild(iconSpan(pair[2]));
    d.appendChild(el('b', null, pair[0]));
    d.appendChild(el('span', pair[1] ? null : 'none', pair[1] || (dd.loading ? '…' : '—')));
    strip.appendChild(d);
  });
}

