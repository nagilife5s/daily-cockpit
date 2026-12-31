/* ==========================================================================
   4. Store — google.script.run はここ以外に書かない
   ========================================================================== */
var DUMMY_CHECKS = {
  ai: [
    { id: 'm1', db: 'task', url: '#', created: new Date(Date.now() - 1 * 86400000).toISOString(), kubun: '新規', guessed: false, name: '引越｜新居のネットの手段を決める', status: 'Not Started', projectIds: [], date: addDays(jstTodayString(), 1), deadline: null,
      content: 'やること：新居で使うネット回線を決める\n終わり：申し込みができた', lines: ['出典: 文字起こしログ（架空）19:05'], pairs: [] },
    { id: 'm2', db: 'nagi', url: '#', created: new Date(Date.now() - 1 * 86400000).toISOString(), kubun: '新規', guessed: false, name: '部活動の顧問会', date: addDays(jstTodayString(), 2), time: '16:00', shubetsu: '学校行事', periods: ['放課後'], summary: '会議室。1月の大会の打ち合わせ',
      lines: ['出典: 文字起こしログ（架空）8:20'], pairs: [] },
    { id: 'm3', db: 'task', url: '#', created: new Date(Date.now() - 5 * 86400000).toISOString(), kubun: '補足', guessed: false, name: '卒アル｜校正して直す', status: 'Not Started', projectIds: ['pj-05'], date: addDays(jstTodayString(), 2), deadline: null,
      lines: [], pairs: [{ ids: ['b1', 'b2'], created: new Date(Date.now() - 1 * 86400000).toISOString(), source: '出典: 文字起こしログ（架空）16:02', text: '（録音より）締切が金曜に早まった' }] },
    { id: 'm4', db: 'task', url: '#', created: new Date(Date.now() - 1 * 86400000).toISOString(), kubun: '新規', guessed: false, name: '卒｜記念品を業者に注文する', status: 'Not Started', projectIds: [], date: addDays(jstTodayString(), 3), deadline: null,
      content: 'やること：人数分に予備を2つ足して注文する\n終わり：注文が済んだ', lines: ['出典: 文字起こしログ（架空）12:10'], pairs: [] },
    { id: 'm5', db: 'task', url: '#', created: new Date(Date.now() - 1 * 86400000).toISOString(), kubun: '新規', guessed: false, name: '引越｜引越し業者の見積もりを取る', status: 'Not Started', projectIds: [], date: addDays(jstTodayString(), 3), deadline: null,
      content: 'やること：もう1社にも見積もりを頼む\n終わり：2社の金額がそろった', lines: ['出典: 文字起こしログ（架空）19:20'], pairs: [] }
  ],
  events: [],
  yobina: [{ id: 'y1', url: '#', word: 'ほしみね', context: '「ほしみね先生に封筒を出して」', candidates: '星峰、星嶺', answer: '', sources: [], date: '2026-11-11' }],
  teian: [{ id: 't1', url: '#', title: '「水圧」を用語集に追加', kind: '用語集', body: '「すいあつ」が「水温」に誤変換される', sources: [], date: '2026-11-11', approved: false, rejected: false },
          { id: 't2', url: '#', title: '部活の時間の書き方', kind: 'その他', body: '練習試合の会場が決まっていません。分かったら教えてください', sources: [], date: '2026-11-10', approved: false, rejected: false }]
};
var Store = {
  getWeek: function (weekStart, done, fail) {
    if (IS_GAS) {
      google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(fail)
        .getWeek(weekStart);
      return;
    }
    setTimeout(function () {                    /* 800ms: ローディング状態の検証用 */
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      var w = Object.assign({}, DUMMY_WEEKS[weekStart] || emptyWeek(weekStart));
      w.weekend = [addDays(weekStart, 5), addDays(weekStart, 6)];
      w.prevWeekend = [addDays(weekStart, -2), addDays(weekStart, -1)];
      w.schedule = w.schedule.concat(DUMMY_WEEKEND.filter(function (r) {
        return w.weekend.indexOf(r.date) >= 0 || w.prevWeekend.indexOf(r.date) >= 0;
      }));
      w.links = { items: DUMMY_LINKS };
      w.relationTitles = DUMMY_REL_TITLES;      /* コマ編集フォームのリレーションリンク（2026-09-09） */
      done(w);
    }, 800);
  },
  /* タスクの書き戻し。patch に含めてよいキー: status / date / kind / spentMin / order。
     楽観更新（ローカルは書き換え済み）。書き込みは enqueueWrite で直列化し、
     失敗したら知らせて Notion の状態を取り直す（画面と Notion のずれを残さない） */
  updateTask: function (id, patch, done, fail) { enqueueWrite('updateTask', [id, patch], done, fail); },
  /* Worker は1回の呼び出しで Notion に約50回までしか届かないので、分けて送る（2026-12-24） */
  updateTasks: function (items) { for (var i = 0; i < items.length; i += 20) enqueueWrite('updateTasks', [items.slice(i, i + 20)]); },
  /* 今の値を確かめてから1件書く（選ぶ一覧の「今日に入れる」「元に戻す」。2026-12-25）。
     patch.expect と違っていたら Worker は書かずに { changed: true, task: 今の値 } を返す。
     done(err, res)。失敗しても「あとで送り直す」には入れない（どれが入らなかったかを、その場で見せてやり直すため）。
     ほかの書き込みと同じ列に並べるので、順番は守られる */
  updateTaskChecked: function (id, patch, done) {
    writeEpoch++;
    writeQueue = writeQueue
      .then(function () { return IS_GAS ? gasRun('updateTask', [id, patch]) : { ok: true, checked: true, task: null }; })
      .then(function (res) {
        writeEpoch++;   /* 書き終わった印。この書き込みより前に読み始めた一覧で、画面を上書きさせない */
        try {
          if (res && res.ok) { var p = {}; for (var k in patch) if (k !== 'expect') p[k] = patch[k]; savedLater('updateTask', [id, p]); }
          if (res && res.task) noteServerTasks([res.task]);
        } catch (e) {}
        try { done(null, res || { ok: true }); } catch (e) {}   /* 呼んだ側で何か起きても、後ろの書き込みの列は止めない */
      }, function (err) { try { done(err || new Error('保存できませんでした')); } catch (e) {} });
    return writeQueue;
  },
  updateOrders: function (pairs) { for (var i = 0; i < pairs.length; i += 40) enqueueWrite('updateOrders', [pairs.slice(i, i + 40)]); },
  /* タスクの新規作成（2026-09-15）。Notion のページ ID が要るので、done に作成済みタスクが返る */
  createTask: function (data, done) {
    if (IS_GAS) { enqueueWrite('createTask', [data], done); return; }
    var tm = String(data.date || '').slice(11, 16), per = null;
    for (var k = 1; k <= 6; k++) if (periodTimeStr(k) === tm) per = k;
    var tmH = tm ? String(+tm.slice(0, 2)) + ':' + tm.slice(3) : null;
    setTimeout(function () {
      done({ id: 'tk-new-' + Date.now(), name: data.name, status: 'Not Started',
             date: data.date ? String(data.date).slice(0, 10) : null, period: per, time: tmH, deadline: null,
             kind: data.kind || null, assignee: data.assignee || '自分', mikomi: null, spentMin: 0, order: null, startedAt: null, projectIds: [] });
    }, 300);
  },
  deleteTask: function (id) { enqueueWrite('deleteTask', [id]); },
  /* Today タブ（2026-09-18）。書いてよいキー: setupDone / closeDone / club / clubStart / clubEnd / shukkin。
     楽観更新（ローカルは書き換え済み）。失敗したら onSaveFail → 週を取り直す */
  updateJournalDay: function (date, patch) { enqueueWrite('updateJournalDay', [date, patch]); },
  /* 読み取り前にキューを空にする（書いた直後の取り直しで巻き戻らないように） */
  flush: function (cb) { writeQueue.then(cb, cb); },
  getProjects: function (done, fail) {
    if (IS_GAS) {
      google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(fail)
        .getProjects();
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      done(DUMMY_PROJECTS.map(function (p, i) {
        var ts = projTasksOf(p.id);
        return Object.assign({}, p, { progress: { total: ts.length + i, done: i, next: ts[0] ? { name: ts[0].name, date: ts[0].date } : null } });
      }));
    }, 600);
  },
  getMonth: function (ym, done, fail) {
    if (IS_GAS) {
      google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(fail)
        .getMonth(ym);
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      var evs = [];
      Object.keys(DUMMY_WEEKS).forEach(function (k) { evs = evs.concat(DUMMY_WEEKS[k].schedule); });
      evs = evs.concat(DUMMY_MONTH_EXTRA);
      done({ ym: ym, events: evs.filter(function (r) { return r.date.slice(0, 7) === ym; }) });
    }, 600);
  },
  /* 学校全体（校内コマDB）。「学校全体」に切り替えたときだけ呼ぶ（2026-09-09） */
  getSchoolWide: function (weekStart, done, fail) {
    if (IS_GAS) {
      google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(fail)
        .getSchoolWideTimetable(weekStart);
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      done(DUMMY_SCHOOLWIDE[weekStart] || { weekStart: weekStart, items: [] });
    }, 500);
  },
  getScienceUnits: function (done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).getScienceUnits();
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      var t = realToday();
      function u(id, no, name, hour, nm, status, dates) {
        return { id: id, url: 'https://www.notion.so/' + id, name: nm, grade: '1年', unitNo: no, unitName: name, hour: hour,
          area: '粒子', view: null, goal: '物質の性質を調べる', flow: '', tools: 'ガスバーナー', forms: ['実験'], status: status,
          feedback: '', driveUrl: null, counts: { kahoot: 1, recipe: 1, artifact: 0, worksheet: 1 },
          lessons: (dates || []).map(function (d, i) { return { id: id + i, date: d, time: null, periodLabels: ['3校時'] }; }) };
      }
      done({ today: t, next: { date: addDays(t, 1), unitId: 'm2', grade: '1年' }, units: [
        u('m1', '1', '身のまわりの物質', 1, '物質と物体', 'Done', [addDays(t, -7)]),
        u('m2', '1', '身のまわりの物質', 2, '金属と非金属', 'not', [addDays(t, 1)]),
        u('m3', '1', '身のまわりの物質', 3, '密度', 'not', []),
        u('m4', '2', '身のまわりの現象', 1, '光の進み方', 'not', [])
      ] });
    }, 500);
  },
  getScienceLessons: function (done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).getScienceLessons();
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      var t = realToday();
      function L(id, d, p, seq, unit, sum) { return { id: id, name: '理科【1年】' + p, date: d, time: null, periodLabels: [p + '校時'], grade: '1年', summary: sum || '', memo: '', seq: seq, unitId: unit }; }
      done({ today: t, lessons: [L('l1', addDays(t, -7), 3, 1, 'm1', '物質と物体'), L('l2', addDays(t, 1), 2, null, null, ''), L('l3', addDays(t, 3), 4, null, null, ''), L('l4', addDays(t, 8), 1, null, null, '')] });
    }, 500);
  },
  setLessonSeqs: function (items, done) {            /* Worker の上限（1回20コマ）に合わせて20件ずつ順に送る */
    for (var i = 0; i < items.length; i += 20) {
      var last = i + 20 >= items.length;
      enqueueWrite('setLessonSeqs', [items.slice(i, i + 20)], last ? done : null);
    }
  },
  updateUnitPlan: function (id, patch) { enqueueWrite('updateUnitPlan', [id, patch]); },
  getScienceUnitDetail: function (id, done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).getScienceUnitDetail(id);
      return;
    }
    setTimeout(function () {
      done({ url: 'https://www.notion.so/' + id, worksheets: ['ワークシート.pdf'],
             kahoot: [{ title: '物質クイズ', url: 'https://example.com' }], recipes: [{ title: '金属の性質', url: null }], artifacts: [] });
    }, 400);
  },
  getChecks: function (done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getChecks(); return; }
    setTimeout(function () { done(DUMMY_CHECKS); }, 400);
  },
  getJournalMonth: function (ym, done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getJournalMonth(ym); return; }
    setTimeout(function () {
      done(DUMMY_JOURNAL.filter(function (d) { return d.date.slice(0, 7) === ym; }).map(function (d, i) {
        return Object.assign({ setupDone: i % 3 !== 0, closeDone: i % 2 === 0, shukkin: ['出勤'] }, d);
      }));
    }, 300);
  },
  getDocsHome: function (done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getDocsHome(); return; }
    setTimeout(function () {
      var all = DUMMY_DOCS.map(function (d, i) { return Object.assign({ projectIds: [], created: '2026-11-1' + (i % 7) }, d); });
      done({ due: all.filter(function (d) { return d.deadline; }).slice(0, 3), recent: all.slice(0, 3), often: all.filter(function (d) { return d.hinshutsu; }) });
    }, 400);
  },
  getDocsByKind: function (kind, done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getDocsByKind(kind); return; }
    setTimeout(function () { done(DUMMY_DOCS.filter(function (d) { return (d.kinds || []).indexOf(kind) >= 0; })); }, 300);
  },
  getDocBody: function (id, done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getDocBody(id); return; }
    setTimeout(function () { done({ html: '<p>（ダミーの本文）要項の内容がここに出ます。</p>', files: [{ name: '要項.pdf', url: '#' }] }); }, 300);
  },
  getDocs: function (done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).getDocs();
      return;
    }
    setTimeout(function () {
      if (MOCK_FAIL) { fail(new Error('mock failure')); return; }
      done(DUMMY_DOCS.filter(function (d) { return d.hinshutsu; }));
    }, 600);
  },
  searchDocs: function (q, done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).searchDocs(q);
      return;
    }
    setTimeout(function () {
      done(DUMMY_DOCS.filter(function (d) { return d.name.indexOf(q) >= 0; }));
    }, 400);
  },
  updateDoc: function (id, patch) { enqueueWrite('updateDoc', [id, patch]); },
  updateProject: function (id, patch) { enqueueWrite('updateProject', [id, patch]); },
  /* ---- 時間割コマの編集（Phase 6）。保存後は done で週を取り直す ---- */
  updateLesson: function (id, data, done) {
    if (IS_GAS) { enqueueWrite('updateLesson', [id, data], done); return; }
    var rec = findLesson(id);
    if (rec) {
      if ('name' in data) rec.name = data.name;
      if ('periods' in data) rec.periodLabels = data.periods;
      if ('date' in data) rec.date = data.date;
      if ('time' in data) { rec.time = data.time || null; rec.endTime = data.endTime || null; }
      if ('grade' in data) rec.grade = data.grade;
      if ('place' in data) rec.place = data.place;
      if ('summary' in data) rec.summary = data.summary;
      if ('memo' in data) rec.memo = data.memo;
      if ('feedback' in data) rec.feedback = data.feedback;
      if ('excluded' in data) rec.excluded = !!data.excluded;
    }
    setTimeout(done || hush, 200);
  },
  createLesson: function (data, done) {
    if (IS_GAS) { enqueueWrite('createLesson', [data], done); return; }
    /* 週の中なら週 payload へ、外なら週外キャッシュへ積む（2026-09-18） */
    var bucket = dayInWeek(data.date)
      ? state.week.schedule
      : ((state.days[data.date] = state.days[data.date] ||
          { schedule: [], journal: null, loading: false, error: '' }).schedule);
    bucket.push({
      id: 'ng-new-' + Math.random().toString(36).slice(2, 8),
      name: data.name, date: data.date, time: null,
      periodLabels: data.periods || [], grade: data.grade || null,
      place: data.place || [], summary: data.summary || '',
      memo: data.memo || '', feedback: data.feedback || '',
      excluded: !!data.excluded
    });
    setTimeout(done || hush, 200);
  },
  deleteLesson: function (id, done) {
    if (IS_GAS) { enqueueWrite('deleteLesson', [id], done); return; }
    if (state.week) state.week.schedule = state.week.schedule.filter(function (r) { return r.id !== id; });
    Object.keys(state.days).forEach(function (k) {
      var d = state.days[k];
      if (d && d.schedule) d.schedule = d.schedule.filter(function (r) { return r.id !== id; });
    });
    setTimeout(done || hush, 200);
  },
  /* 週外の日の単日取得（2026-09-18）。モックは DUMMY_WEEKS から切り出す */
  getDay: function (date, done, fail) {
    if (IS_GAS) {
      google.script.run.withSuccessHandler(done).withFailureHandler(fail).getDay(date);
      return;
    }
    setTimeout(function () {
      var sched = [], jour = null;
      Object.keys(DUMMY_WEEKS).forEach(function (k) {
        var w = DUMMY_WEEKS[k];
        (w.schedule || []).forEach(function (r) { if (r.date === date) sched.push(r); });
        if (w.journal && w.journal[date]) jour = w.journal[date];
      });
      DUMMY_WEEKEND.forEach(function (r) { if (r.date === date) sched.push(r); });
      var seen = {};                                  /* getWeek が土日を concat 済みの週があるので重複を落とす */
      sched = sched.filter(function (r) { if (seen[r.id]) return false; seen[r.id] = 1; return true; });
      if (!jour && DUMMY_JOURNAL.some(function (d) { return d.date === date; }))
        jour = { shukkin: ['出勤'], gyouji: 'ダミーの行事', gtdfb: 'ダミーの所見', setupDone: false, closeDone: false };
      done({ date: date, schedule: sched, journal: jour, relationTitles: {},
             tasks: [{ id: 'dd-' + date, name: '済んだタスクの例', status: 'Done', date: date, mikomi: 20, spentMin: 25 }] });
    }, 400);
  },
  getProjectDetail: function (id, done, fail) {
    if (IS_GAS) { google.script.run.withSuccessHandler(done).withFailureHandler(fail).getProjectDetail(id); return; }
    setTimeout(function () {
      done({ tasks: projTasksOf(id).concat([{ id: 'dz1', name: '済んだタスクの例', status: 'Done', date: '2026-11-01', projectIds: [id] }]),
             docs: [{ id: 'dd1', url: '#', name: '進路説明会 要項', kinds: ['進路'], deadline: '2026-11-28' }, { id: 'dd2', url: '#', name: '出願の手引き', kinds: ['通知'], jisshi: '2026-10-02' }],
             schedule: [{ id: 'ds1', name: '進路説明会', date: '2026-11-25', time: '14:30' }, { id: 'ds2', name: '保護者会', date: '2026-10-10', time: null }] });
    }, 400);
  },
  getProjectBody: function (id, done, fail) {
    if (IS_GAS) {
      google.script.run
        .withSuccessHandler(done)
        .withFailureHandler(fail)
        .getProjectBody(id);
      return;
    }
    setTimeout(function () { done({ html: DUMMY_BODIES[id] || '' }); }, 500);
  }
};
function onSaveFail(err) {
  if (err && err.queued) return;   /* 下の帯「保存できていない」に出ている */
  alert('Notion への保存に失敗しました。電波状況を確認して、もう一度操作してください。\n' +
        (err && err.message ? err.message : ''));
}

/* 書き込みキュー: google.script.run は呼び出しごとに独立実行で順序保証が無いので、
   1本の Promise チェーンで直列化する。失敗時は onSaveFail → 週を取り直して画面を Notion に合わせる */
var writeQueue = Promise.resolve();
var writeEpoch = 0;        /* 書き込みを積むたびに増やす。読み込み中に書き込みがあったか（古い応答で上書きしないため）の目印 */
function gasRun(fn, args, meta) {
  return new Promise(function (resolve, reject) {
    var r = google.script.run.withSuccessHandler(resolve).withFailureHandler(reject);
    if (meta && r.withMeta) r = r.withMeta(meta);
    r[fn].apply(r, args);
  });
}
function enqueueWrite(fn, args, done, fail) {
  writeEpoch++;
  writeQueue = writeQueue
    .then(function () { return IS_GAS ? gasRun(fn, args) : null; })
    .then(function (res) {
      savedLater(fn, args);
      if (res && res.task) noteServerTasks([res.task]);
      if (done) done(res);
    }, function (err) {
      if (err) err.queued = true;
      addUnsaved(fn, args, err);
      if (fail) { fail(err); return; }
      loadWeek(state.weekStart, { quiet: true });
    });
  return writeQueue;
}
/* 読んでいる間に書き込みが入ったら、その返事は書く前の中身のことがある。捨てて、書き終わってから読み直す（2026-12-31）。
   週（loadWeek・silentReloadWeek）は前から自分で確かめている。ここは、週の外の日・月・日記・プロジェクト・理科の読み込みの分。
   前は確かめていなかったので、勤務を直す小窓で選んだばかりの部活の種類や出勤区分が、遅れて届いた返事で元に戻ることがあった */
function freshRead(read, done) {
  (function go() {
    Store.flush(function () {
      var ep = writeEpoch;
      read(function (res) { if (ep !== writeEpoch) go(); else done(res); });
    });
  })();
}
['getDay', 'getMonth', 'getJournalDay', 'getJournalMonth', 'getProjects', 'getScienceUnits', 'getScienceLessons'].forEach(function (fn) {
  var raw = Store[fn];
  if (!raw) return;
  Store[fn] = function () {                    /* 最後の2つは done と fail。getProjects・理科は引数なし */
    var a = [].slice.call(arguments), n = raw.length - 2, done = a[n], fail = a[n + 1];
    freshRead(function (ok) { raw.apply(Store, a.slice(0, n).concat([ok, fail])); }, done);
  };
});
function emptyWeek(weekStart) {
  var days = [];
  for (var i = 0; i < 5; i++) days.push(addDays(weekStart, i));
  return { weekStart: weekStart, days: days, schedule: [], tasks: [], journal: {}, kokoroe: '',
           weekend: [addDays(weekStart, 5), addDays(weekStart, 6)],
           prevWeekend: [addDays(weekStart, -2), addDays(weekStart, -1)], links: null };
}

