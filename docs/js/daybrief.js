/* ==========================================================================
   今日の一覧と、確認カード（2026-12-31 見本）。Setup・Close をなくした後の形。
   - Main：上の帯に「勤務（出勤区分・出張・休暇・部活）」と「授業（校時・名前・概要）」を足す。
     行事・日直・連絡・給食・今日のタスクは、前から Main に出ているので重ねない
   - 確認カード：食い違い・抜けのある日だけ出す。カードの中で答えて終わる。自動では直さない
     出す所は Notice のタブ（パスキーの入口）。Notice がない入口では、Main から開く小窓に出す
   - 勤務を直す小窓：カードが出ない日・過去の日でも、出勤区分と部活を自分で直せる
   書くのは前と同じ updateJournalDay（出勤区分・部活）だけ。「セットアップ済」「クローズ済」は書かない
   ========================================================================== */
(function () {
  'use strict';
  var LEAVE = ['年休', '特別休暇', '職免', '夏休', '弔休'];
  var RANGE = 14;                 /* 何日前までの食い違いを見るか */
  var days = null;                /* 判定に使う日 [{ date, journal, schedule }] */
  var done = {};                  /* 答えたカード { id: { ask, text, undo } }。開いている間だけ覚える（本物では保存先に持つ） */
  var pick = {};                  /* カードの中で開いている入力 { id: 'kubun' | 'club' } */
  var dlg = null;                 /* 勤務を直す小窓 { date } / 確認の小窓 { asks: true } */

  function mk(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(cls, text, fn) { var b = mk('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function filled(v) { return !!String(v || '').trim(); }
  function has(rec, label) { return (rec.periodLabels || []).indexOf(label) >= 0; }
  function isOff(d) { var i = dayOffInfo(d); return i.weekend || i.holiday || i.closed; }
  function offWord(d) { var i = dayOffInfo(d); return i.holiday ? '祝日' : i.closed ? '閉庁日' : i.weekend ? '土日' : ''; }
  function recText(r) { return (r.time ? r.time + (r.endTime ? '〜' + r.endTime : '') + ' ' : '') + r.name; }

  /* ---------------------------------------------------------------- データ */
  function dayOf(date) { return (days || []).filter(function (d) { return d.date === date; })[0] || null; }
  /* 表示と直しは、今の画面のデータ（週・その日）を先に見る。判定用の写し（days）は、画面にない日だけ */
  function jOf(date) { var dd = dayData(date); if (dd && dd.journal) return dd.journal; var d = dayOf(date); if (d && d.journal) return d.journal; var p = state.jrDays && state.jrDays[date] && state.jrDays[date].data; return (p && p.shukkin) ? p : null; }
  function schedOf(date) { var dd = dayData(date); if (dd && dd.journal && dd.schedule) return dd.schedule; var d = dayOf(date); return d ? (d.schedule || []) : ((dd && dd.schedule) || []); }
  /* 同じ日の写しが何か所かにある（週・判定用・その日の1ページ・月の一覧）。全部に同じ値を入れる */
  function copies(date) {
    var out = [], add = function (j) { if (j && out.indexOf(j) < 0) out.push(j); };
    var dd = dayData(date); add(dd && dd.journal);
    var d = dayOf(date); add(d && d.journal);
    add(state.jrDays && state.jrDays[date] && state.jrDays[date].data);
    (((state.jrMonths || {})[date.slice(0, 7)]) || []).forEach(function (r) { if (r.date === date) add(r); });
    return out;
  }
  /* 先に画面へ入れてから送る。保存できなかったら、最後に保存できていた値へ戻し、小窓に理由を出す。
     続けて直したときは、その項目に最後に送った保存が失敗したときだけ戻す（途中の失敗で、後の直しを消さない）。
     「保存できていない」の知らせと送り直しは、前からある仕組みが出す */
  var saveErr = {}, saveSeq = 0, kept = {};      /* kept[日付][項目] = { base: 最後に保存できていた値, seq: 最後に送った番号 } */
  function save(date, patch, onFail) {
    var keys = Object.keys(patch), n = ++saveSeq, K = kept[date] || (kept[date] = {});
    var cur = copies(date)[0] || {};
    keys.forEach(function (k) { if (!K[k]) K[k] = { base: cur[k] }; K[k].seq = n; });
    copies(date).forEach(function (j) { keys.forEach(function (k) { j[k] = patch[k]; }); });
    delete saveErr[date];
    var okd = function () {
      keys.forEach(function (k) { if (!K[k]) return; if (K[k].seq === n) delete K[k]; else K[k].base = patch[k]; });
      if (saveErr[date] && !Object.keys(K).length) { delete saveErr[date]; redraw(); }      /* 後の保存が通ったら、前の失敗の文は消す */
    };
    var failed = function (err) {
      var back = keys.filter(function (k) { return K[k] && K[k].seq === n; });
      back.forEach(function (k) { var v = K[k].base; copies(date).forEach(function (j) { j[k] = v; }); delete K[k]; });
      var m = String((err && err.message) || '').replace(/\s+/g, ' ').slice(0, 120), nopage = /ページがまだありません/.test(m);
      if (nopage) dropUnsaved(date, patch);      /* 送り直しても通らないので、「保存できていない」の一覧には残さない */
      if (back.length) saveErr[date] = nopage ? 'この日の日誌のページがまだ無いので、保存できませんでした。画面は元に戻しました。ページができてから直してください。'
        : '保存できていません。画面は元に戻しました。下の「保存できていない」の「送り直す」で送り直せます。' + (m ? '（' + m + '）' : '');
      if (back.length && onFail) { try { onFail(); } catch (e) {} }
      var ae = document.activeElement;      /* 時刻や種類の欄に入ったままだと小窓を描き直せないので、先に外す（小窓・カードの外の入力は触らない） */
      if (ae && ae.closest && ae.closest('#db-veil, .db-asks')) blur();
      if (typeof loadWeek === 'function') loadWeek(state.weekStart, { quiet: true });
      redraw();
    };
    if (typeof enqueueWrite === 'function') enqueueWrite('updateJournalDay', [date, patch], okd, failed);
    else Store.updateJournalDay(date, patch);
    redraw();
  }
  function dropUnsaved(date, patch) {
    try {
      if (typeof unsaved === 'undefined' || !unsaved.length) return;
      var want = JSON.stringify(patch);
      for (var i = unsaved.length - 1; i >= 0; i--) {
        var u = unsaved[i];
        if (u.fn === 'updateJournalDay' && u.args[0] === date && JSON.stringify(u.args[1]) === want) { unsaved.splice(i, 1); keepUnsaved(); if (typeof drawUnsaved === 'function') drawUnsaved(); return; }
      }
    } catch (e) {}
  }
  function load() {
    var src = window.DC_ASK_SOURCE || (Store.getAskDays ? function (lo, hi, cb) { Store.getAskDays(lo, hi, cb, function () { cb(null); }); } : null);
    if (!src) return;
    var t = realToday();
    freshRead(function (ok) { src(addDays(t, -RANGE), t, ok); }, function (list) { if (list) { days = list; redraw(); } });
  }

  /* ---------------------------------------------------------------- 判定（見つけるだけ。直さない） */
  function judge(d, today) {
    var j = d.journal, out = [];
    if (!j) return out;
    var sk = j.shukkin || [], sched = d.schedule || [], past = d.date < today, off = isOff(d.date);
    var trips = sched.filter(function (r) { return has(r, '出張'); });
    var rests = sched.filter(function (r) { return has(r, '休み'); });
    var clubs = sched.filter(function (r) { return has(r, '部活') && !r.excluded; });
    var leaves = sk.filter(function (k) { return LEAVE.indexOf(k) >= 0; });
    var ask = function (rule, o) { o = o || {}; o.rule = rule; o.date = d.date; o.id = d.date + '|' + rule; out.push(o); };
    if (past && !off && !sk.length) ask('kubun');
    else {
      if (trips.length && sk.indexOf('出張') < 0) ask('trip', { recs: trips });
      if (!trips.length && !filled(j.shucchou) && sk.indexOf('出張') >= 0) ask('notrip');
      if (leaves.length && !filled(j.kyukaKanri)) ask('leave', { kinds: leaves });
      if (!leaves.length && sk.length && sk.indexOf('休み') < 0 && (filled(j.kyukaKanri) || rests.length)) ask('noleave', { recs: rests });
    }
    /* 休みの日でも、出勤区分に「出勤」がある日（土曜の授業など）は勤務日なので聞かない */
    if (past && off && sk.indexOf('出勤') < 0 && clubs.length && !j.club) ask('club', { recs: clubs });
    return out;
  }
  function openAsks() {
    var t = realToday(), out = [];
    (days || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (d) {
      if (d.date > t) return;
      judge(d, t).forEach(function (a) { if (!done[a.id]) out.push(a); });
    });
    return out;
  }
  function doneAsks() { return Object.keys(done).sort().reverse().map(function (k) { return done[k]; }); }

  /* ---------------------------------------------------------------- 部品：出勤区分と部活 */
  function kubunChips(cur, onToggle) {
    var w = mk('div', 'tdy-chips db-kubun');
    SHUKKIN_OPTS.forEach(function (name) {
      var b = btn('tdy-chip', name, function () { onToggle(name); });
      b.setAttribute('aria-pressed', String(cur.indexOf(name) >= 0));
      w.appendChild(b);
    });
    return w;
  }
  function toggled(list, name) { var n = list.slice(), i = n.indexOf(name); if (i >= 0) n.splice(i, 1); else n.push(name); return n; }
  var drawLate = false;      /* 時刻を選ぶ板が開いている間に来た描き直し（閉じてから描く） */
  var flushClub = null;      /* 待っている時刻の保存（小窓を閉じる・日を移る前に送る） */
  function clubRow(v, onChange) {
    var row = mk('div', 'tdy-club db-club');
    var sel = mk('select'); sel.setAttribute('aria-label', '部活の種類');
    var o0 = mk('option', null, '—（出ていない）'); o0.value = ''; sel.appendChild(o0);
    CLUB_OPTS.forEach(function (n) { var o = mk('option', null, n); o.value = n; if (v.club === n) o.selected = true; sel.appendChild(o); });
    /* 時刻は共通の部品（datepick.js）で選ぶ（2026-12-31。前はブラウザの時刻の欄）。校時のボタンは、勤務日以外の部活では使わないので出さない */
    var field = function (key, label) {
      var f = DP.timeField({ value: hhmm2(v[key]), label: label, ctx: function () { return { periods: false, onClose: shut }; } });
      f.querySelector('.dp-fb').setAttribute('data-k', key);      /* 小窓を描き直しても、同じ欄に戻る */
      return f;
    };
    var i1 = field('clubStart', '始めた時刻'), i2 = field('clubEnd', '終わった時刻');
    /* 種類はすぐ保存。時刻は、選ぶ板を閉じたときに1回だけ保存する（時を選んだだけの途中の時刻は書かない）。×で消したときは 0.7 秒待つ。種類が空なら時刻は送らない */
    var timer = null;
    var send = function () { if (timer) { clearTimeout(timer); timer = null; } if (flushClub === send) flushClub = null; onChange({ club: sel.value || null, clubStart: sel.value ? (hhmm2(i1.value) || null) : null, clubEnd: sel.value ? (hhmm2(i2.value) || null) : null }); };
    var later = function () { if (!sel.value) return; if (timer) clearTimeout(timer); timer = DP.isOpen() ? null : setTimeout(send, 700); flushClub = send; };
    var shut = function () { if (flushClub === send) send(); if (drawLate) { drawLate = false; redraw(); } };
    sel.addEventListener('change', function () { if (!sel.value) { i1.value = ''; i2.value = ''; } send(); });
    [i1, i2].forEach(function (x) { x.addEventListener('change', later); });
    var tm = mk('span', 'db-times'); tm.appendChild(i1); tm.appendChild(mk('span', 'st', '〜')); tm.appendChild(i2);
    row.appendChild(sel); row.appendChild(tm);
    return row;
  }
  function kinmuText(j, date) {
    if (!j) return '';
    var a = [(j.shukkin || []).join('・') || (date && isOff(date) ? '休みの日' : '未入力')];
    if (filled(j.kyukaKanri)) a.push('休暇 ' + String(j.kyukaKanri).split('\n')[0]);
    if (j.club) a.push('部活 ' + j.club + (j.clubStart ? ' ' + j.clubStart + (j.clubEnd ? '〜' + j.clubEnd : '') : ''));
    return a.join(' ／ ');
  }
  function kinmuBtn(date, cls) {
    var j = jOf(date), dd = dayData(date) || {};
    var b = btn('db-kinmu ' + (cls || ''), null, function () { openKinmu(date); });
    b.appendChild(mk('b', null, '勤務'));
    var empty = j && !(j.shukkin || []).length && !isOff(date) && date <= realToday();
    b.appendChild(mk('span', empty ? 'warn' : null, j ? kinmuText(j, date) : (dd.loading ? '…' : '—')));
    b.appendChild(mk('i', null, '直す'));
    b.title = '出勤区分と部活を直す';
    if (!j) b.disabled = true;
    return b;
  }
  function askPill(cls) {
    var n = openAsks().length;
    if (!n) return null;
    var b = btn('db-ask ' + (cls || ''), null, showAsks);
    b.appendChild(mk('b', null, '答える ' + n + '件'));
    b.appendChild(mk('i', null, '›'));
    b.title = '出張・休み・部活の記録で、答えてほしいことがあります';
    b.setAttribute('aria-label', '答えてほしいことが' + n + '件あります。開く');
    return b;
  }

  /* ---------------------------------------------------------------- Main：今日の一覧に足すもの */
  function lessons(date) {
    var out = [];
    schedOf(date).forEach(function (r) {
      if (r.excluded) return;
      var c = classify(r);
      if (c.hidden || !c.runs.length) return;
      out.push({ rec: r, from: c.runs[0].from, label: c.runs.map(function (x) { return x.from === x.to ? String(x.from) : x.from + '-' + x.to; }).join('・') + '限' });
    });
    return out.sort(function (a, b) { return a.from - b.from; });
  }
  function lessonChip(L) {
    var c = mk('span', 'db-les' + (L.rec.summary ? '' : ' nosum'));
    c.appendChild(mk('b', null, L.label));
    c.appendChild(mk('span', 'nm', L.rec.name || '—'));
    c.appendChild(mk('span', 'sm', L.rec.summary || '概要なし'));
    c.title = L.rec.name + (L.rec.summary ? '\n' + L.rec.summary : '\n概要がまだ入っていません');
    var sb = typeof sciLinkBtn === 'function' ? sciLinkBtn(L.rec) : null;      /* 押すと Science のその本時へ（受けるのは editor.js の共通の受け口） */
    if (sb) { sb.textContent = '単元 ↗'; c.appendChild(sb); }
    return c;
  }
  /* セットアップちゃんが「今日はどんな日」に書いた ⚠ の行（休暇の食い違いなど）。前は Setup のいちばん上に出していた */
  function warnBox(date) {
    var j = jOf(date);
    var lines = String((j && j.donnahi) || '').split(/\r?\n/).filter(function (l) { return /^[\s・\-]*⚠/.test(l); });
    if (!lines.length) return null;
    var w = mk('div', 'db-warn'); w.setAttribute('role', 'note');
    var b = mk('div'); lines.forEach(function (l) { b.appendChild(mk('p', null, l.trim())); });
    w.appendChild(b);
    return w;
  }
  /* 広い画面：行事の帯に、勤務・授業・確認の印を足す */
  function band(pane, date) {
    var bd = pane && pane.querySelector('.js-band-events');
    if (!bd) return;
    [].forEach.call(bd.querySelectorAll('.db-kinmu, .db-les, .db-ask, .db-sep, .db-warn'), function (n) { n.remove(); });
    bd.insertBefore(kinmuBtn(date), bd.firstChild);
    var ls = lessons(date);
    if (ls.length) { bd.appendChild(mk('span', 'db-sep', '授業')); ls.forEach(function (L) { bd.appendChild(lessonChip(L)); }); }
    var p = askPill(); if (p) bd.appendChild(p);
    var w = warnBox(date); if (w) bd.appendChild(w);
  }
  /* せまい画面：まとめの箱（one.js の brief）に授業の行を足し、その下に勤務と確認の1行を置く */
  var lastBrief = null;
  function brief(box, date, open) {
    lastBrief = { box: box, date: date, open: open };
    var ls = lessons(date);
    if (ls.length) {
      var row = mk('span', 'br db-br'); row.appendChild(mk('b', null, '授業'));
      var sp = mk('span');
      if (open) ls.forEach(function (L) { var l = mk('span', 'db-bl'); l.appendChild(mk('b', null, L.label)); l.appendChild(document.createTextNode(L.rec.name + '　' + (L.rec.summary || '概要なし'))); if (!L.rec.summary) l.classList.add('nosum'); var sb = typeof sciLinkBtn === 'function' ? sciLinkBtn(L.rec) : null; if (sb) { sb.textContent = '単元 ↗'; sb.classList.add('db-sci'); l.appendChild(sb); } sp.appendChild(l); });
      else sp.textContent = ls.map(function (L) { return L.label + ' ' + L.rec.name + (L.rec.summary ? '' : '（概要なし）'); }).join(' ／ ');
      row.appendChild(sp);
      var first = box.querySelector('.br');
      if (first && first.nextSibling) box.insertBefore(row, first.nextSibling); else box.appendChild(row);
    }
    /* 勤務は、まとめの箱の中に（2026-12-31 案A。前は箱の下の1行で、最初のタスクが下がった）。
       閉じているときは右の列のボタン（区分と「直す」）だけで、行は増やさない。開くと、休暇・部活まで入った行も出る */
    var j = jOf(date), dd = dayData(date) || {};
    var empty = j && !(j.shukkin || []).length && !isOff(date) && date <= realToday();
    var full = j ? kinmuText(j, date) : (dd.loading ? '…' : '—');
    var fx = mk('span', 'db-kfix'); fx.setAttribute('role', 'button');
    fx.appendChild(mk('b', null, '勤務')); fx.appendChild(mk('span', empty ? 'warn' : null, full.split(' ／ ')[0])); fx.appendChild(mk('i', null, '直す'));
    fx.setAttribute('aria-label', '勤務 ' + full + '。直す（出勤区分と部活）'); fx.title = full;
    if (j) fx.tabIndex = 0; else fx.setAttribute('aria-disabled', 'true');
    fx.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (jOf(date)) { openKinmu(date); opener = fx; } } });
    fx.addEventListener('keyup', function (e) { if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); } });
    var bm = box.querySelector('.bm');
    if (open) { var kr = mk('span', 'br db-kr'); kr.appendChild(mk('b', null, '勤務')); kr.appendChild(mk('span', empty ? 'warn' : null, full)); box.insertBefore(kr, bm); }
    box.appendChild(fx);
    var n = box.querySelectorAll('.br').length;
    if (bm) bm.style.gridRow = open ? '' : '1 / span ' + Math.max(1, n - 2);
    fx.style.gridRow = open ? n + ' / span 1' : Math.max(1, n - 1) + ' / span 2';
    box.dataset.dbDate = date;
    var host = box.parentNode;
    if (host && !host.dbTap) {      /* 箱はボタンなので、中の「直す」は、箱が開け閉めする前にここで受ける */
      host.dbTap = true;
      host.addEventListener('click', function (e) {
        var bx = e.target.closest ? e.target.closest('.one-brief') : null; if (!bx) return;
        var hit = [].some.call(bx.querySelectorAll('.db-kr, .db-kfix'), function (x) { var r = x.getBoundingClientRect(); return x.contains(e.target) || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom && (e.clientX || e.clientY)); });
        if (!hit) return;
        e.stopPropagation(); e.preventDefault();
        var d = bx.dataset.dbDate; if (d && jOf(d)) { openKinmu(d); opener = bx.querySelector('.db-kfix') || bx; }
      }, true);
    }
    var line = document.getElementById('db-line');
    var p = askPill('slim');
    if (p) {
      if (!line) { line = mk('div', 'db-line'); line.id = 'db-line'; box.parentNode.insertBefore(line, box.nextSibling); }
      line.textContent = ''; line.appendChild(p);
    } else if (line) { line.remove(); line = null; }
    var ow = document.getElementById('db-warn'); if (ow) ow.remove();
    var w = warnBox(date); if (w) { w.id = 'db-warn'; box.parentNode.insertBefore(w, (line || box).nextSibling); }
  }
  function drawMain() {
    var date = state.selectedDate || realToday();
    band(document.getElementById('pane-pc'), date);
    if (lastBrief && lastBrief.box.isConnected) {
      [].forEach.call(lastBrief.box.querySelectorAll('.db-br, .db-kr, .db-kfix'), function (x) { x.remove(); });
      brief(lastBrief.box, lastBrief.date, lastBrief.open);
    }
  }

  /* ---------------------------------------------------------------- 確認カード */
  var TAG = { kubun: ['出勤区分', 'k'], trip: ['出張', 't'], notrip: ['出張', 't'], leave: ['休暇', 'l'], noleave: ['休暇', 'l'], club: ['部活', 'c'] };
  function blur() { var ae = document.activeElement; if (ae && ae.blur && /^(INPUT|SELECT)$/.test(ae.tagName)) ae.blur(); }
  /* 取り消すときは、このカードが変えた所だけを戻す（同じ日のほかの直しは、そのまま） */
  function finish(a, text, patch) {
    blur();
    var u = null;
    if (patch && patch.shukkin) {
      var was = (jOf(a.date) || {}).shukkin || [];
      u = { add: patch.shukkin.filter(function (k) { return was.indexOf(k) < 0; }), cut: was.filter(function (k) { return patch.shukkin.indexOf(k) < 0; }) };
    } else if (patch && 'club' in patch) u = { club: patch };
    done[a.id] = { ask: a, text: text, undo: u };
    delete pick[a.id];
    if (patch) save(a.date, patch, function () { delete done[a.id]; }); else redraw();      /* 保存できなければ、カードを「答える前」に戻す */
  }
  function undo(d) {
    blur();
    delete done[d.ask.id];
    var u = d.undo, j = jOf(d.ask.date) || {};
    if (u && u.club) { if (j.club === u.club.club && hhmm2(j.clubStart) === hhmm2(u.club.clubStart) && hhmm2(j.clubEnd) === hhmm2(u.club.clubEnd)) { save(d.ask.date, { club: null, clubStart: null, clubEnd: null }); return; } }
    else if (u) {
      var now = (j.shukkin || []).filter(function (k) { return u.add.indexOf(k) < 0; });
      u.cut.forEach(function (k) { if (now.indexOf(k) < 0) now.push(k); });
      now.sort(function (x, y) { return SHUKKIN_OPTS.indexOf(x) - SHUKKIN_OPTS.indexOf(y); });
      save(d.ask.date, { shukkin: now }); return;
    }
    redraw();
  }
  function facts(rows) {
    var dl = mk('dl', 'db-facts');
    rows.forEach(function (r) { if (!r) return; dl.appendChild(mk('dt', null, r[0])); dl.appendChild(mk('dd', r[2] ? 'none' : null, r[1])); });
    return dl;
  }
  function guessClub(recs) {
    var n = recs.map(function (r) { return r.name; }).join(' ');
    return /大会/.test(n) ? '大会' : /練習試合|試合/.test(n) ? '練習試合' : '通常練習';
  }
  function askCard(a) {
    var j = jOf(a.date) || {}, sk = j.shukkin || [], skText = sk.join('・') || '入っていません';
    var c = mk('article', 'db-card r-' + TAG[a.rule][1]);
    var head = mk('div', 'db-chead');
    head.appendChild(mk('span', 'db-date', mdw(a.date)));
    head.appendChild(mk('span', 'db-tag', TAG[a.rule][0]));
    c.appendChild(head);
    var q = mk('p', 'db-q'), acts = mk('div', 'db-acts'), rows = [];
    var act = function (text, fn, main) { acts.appendChild(btn('db-b' + (main ? ' main' : ''), text, fn)); };
    var own = function () { act(pick[a.id] === 'kubun' ? '区分を選ぶのをやめる' : '区分を自分で選ぶ', function () { pick[a.id] = pick[a.id] === 'kubun' ? null : 'kubun'; redraw(); }); };
    var recs = (a.recs || []).map(recText).join('、');

    if (a.rule === 'kubun') {
      q.textContent = 'この日の出勤区分が入っていません。どれでしたか？';
      rows = [['出張の予定', filled(j.shucchou) ? j.shucchou : 'なし', !filled(j.shucchou)], ['休暇の記録', filled(j.kyukaKanri) ? j.kyukaKanri : 'なし', !filled(j.kyukaKanri)]];
      pick[a.id] = 'kubun';
    } else if (a.rule === 'trip') {
      var now = a.date === realToday();     /* 今日の分は、まだ行く前のこともある */
      q.textContent = (now ? '今日は予定に出張がありますが、' : '予定に出張がありますが、') + '出勤区分に「出張」が入っていません。';
      rows = [['予定', recs], ['出勤区分', skText, !sk.length]];
      act(now ? '出張に行く（区分に「出張」を足す）' : '出張に行った（区分に「出張」を足す）', function () { finish(a, (now ? '出張に行く' : '出張に行った') + ' → 出勤区分に「出張」を足しました', { shukkin: sk.concat(['出張']) }); }, true);
      act(now ? '行かない（出勤区分は変えない）' : '行かなかった（出勤区分は変えない）', function () { finish(a, (now ? '出張には行かない' : '出張には行かなかった') + ' → 出勤区分はそのまま'); });
      own();
    } else if (a.rule === 'notrip') {
      q.textContent = '出勤区分に「出張」がありますが、予定に出張が見当たりません。';
      rows = [['予定', '出張なし', true], ['出勤区分', skText]];
      act('出張に行った（出勤区分は変えない）', function () { finish(a, '出張に行った → 出勤区分はそのまま'); }, true);
      act('行かなかった（「出張」を外す）', function () { finish(a, '出張には行かなかった → 出勤区分から「出張」を外しました', { shukkin: sk.filter(function (k) { return k !== '出張'; }) }); });
      own();
    } else if (a.rule === 'leave') {
      var kinds = a.kinds.join('・');
      q.textContent = '出勤区分は「' + kinds + '」ですが、休暇の記録に見当たりません。';
      rows = [['出勤区分', skText], ['休暇の記録', 'この日の記録なし', true]];
      act(kinds + 'を取った（休暇の記録に足すよう頼む）', function () { finish(a, kinds + 'を取った → 休暇の記録への追加を、うでまるに頼みました（見本では送りません）'); }, true);
      act('取らなかった（「' + kinds + '」を外す）', function () { finish(a, '休暇は取らなかった → 出勤区分から「' + kinds + '」を外しました', { shukkin: sk.filter(function (k) { return LEAVE.indexOf(k) < 0; }) }); });
      own();
    } else if (a.rule === 'noleave') {
      q.textContent = '休みの予定か休暇の記録がありますが、出勤区分に休暇が入っていません。';
      rows = [recs ? ['予定', recs] : null, filled(j.kyukaKanri) ? ['休暇の記録', j.kyukaKanri] : null, ['出勤区分', skText]];
      act('休暇を取った（区分を選ぶ）', function () { pick[a.id] = 'kubun'; redraw(); }, true);
      act('取らなかった（出勤区分は変えない）', function () { finish(a, '休暇は取らなかった → 出勤区分はそのまま'); });
    } else if (a.rule === 'club') {
      q.textContent = offWord(a.date) + 'に部活の予定があります。出ましたか？';
      rows = [['予定', recs]];
      if (pick[a.id] !== 'club') {
        act('出た（種類と時刻を入れる）', function () { pick[a.id] = 'club'; redraw(); }, true);
        act('出なかった', function () { finish(a, '部活には出なかった → 記録なし'); });
      }
    }
    c.appendChild(q); c.appendChild(facts(rows));

    if (pick[a.id] === 'kubun') {
      var st = askCard.tmp[a.id] = askCard.tmp[a.id] || sk.slice();
      var box = mk('div', 'db-form');
      box.appendChild(kubunChips(st, function (name) { askCard.tmp[a.id] = toggled(st, name); redraw(); }));
      box.appendChild(mk('p', 'db-hint', '全日の休暇は「出勤」を外す。半日・時間休は「出勤」と両方入れる。'));
      var ok = btn('db-b main', st.length ? '「' + st.join('・') + '」で決める' : '区分を選ぶと決められます', function () {
        var v = askCard.tmp[a.id].slice(); delete askCard.tmp[a.id];
        finish(a, '出勤区分を「' + v.join('・') + '」にしました', { shukkin: v });
      });
      ok.disabled = !st.length;
      box.appendChild(ok);
      c.appendChild(box);
    } else delete askCard.tmp[a.id];
    if (pick[a.id] === 'club') {
      var r0 = (a.recs || [])[0] || {};
      var cv = askCard.tmp[a.id + 'c'] = askCard.tmp[a.id + 'c'] || { club: guessClub(a.recs || []), clubStart: r0.time || null, clubEnd: r0.endTime || null };
      var cb = mk('div', 'db-form');
      cb.appendChild(mk('p', 'db-hint', '予定から入れてあります。実際と違う所だけ直してください。'));
      var ready = function () { var v = askCard.tmp[a.id + 'c'], ok = !!(v.club && v.clubStart && v.clubEnd); go.disabled = !ok; go.textContent = ok ? '記録する' : '種類と時刻を入れると記録できます'; };
      cb.appendChild(clubRow(cv, function (v) { askCard.tmp[a.id + 'c'] = v; ready(); }));
      var go = btn('db-b main', '記録する', function () {
        if (flushClub) flushClub();      /* 待っている時刻を先に入れる */
        var v = askCard.tmp[a.id + 'c']; if (!v) return; delete askCard.tmp[a.id + 'c'];
        v = { club: v.club, clubStart: hhmm2(v.clubStart), clubEnd: hhmm2(v.clubEnd) };   /* 時刻は、入力欄と同じ2桁の形で持つ */
        finish(a, '部活に出た → ' + v.club + (v.clubStart ? ' ' + v.clubStart + (v.clubEnd ? '〜' + v.clubEnd : '') : '') + ' を記録しました', v);
      });
      ready();
      var row = mk('div', 'db-acts'); row.appendChild(go); row.appendChild(btn('db-b', 'やめる', function () { blur(); pick[a.id] = null; delete askCard.tmp[a.id + 'c']; redraw(); }));
      cb.appendChild(row);
      c.appendChild(cb);
    }
    if (acts.children.length) c.appendChild(acts);
    return c;
  }
  askCard.tmp = {};
  function doneCard(d) {
    var a = d.ask, c = mk('article', 'db-card done r-' + TAG[a.rule][1]);
    var head = mk('div', 'db-chead');
    head.appendChild(mk('span', 'db-date', mdw(a.date)));
    head.appendChild(mk('span', 'db-tag', TAG[a.rule][0]));
    head.appendChild(mk('span', 'db-ok', '✓ 答えました'));
    head.appendChild(btn('db-undo', '取り消す', function () { undo(d); }));
    c.appendChild(head);
    c.appendChild(mk('p', 'db-res', d.text));
    return c;
  }
  function asksBox(inDialog) {
    var open = openAsks(), dn = doneAsks();
    var box = mk('section', 'db-asks');
    if (!open.length && !dn.length) { box.hidden = true; return box; }
    var h = mk('div', 'db-ahead');
    h.appendChild(mk('h3', null, '答えてほしいこと'));
    h.appendChild(mk('span', 'db-n' + (open.length ? '' : ' zero'), open.length ? open.length + '件' : '全部答えました'));
    if (!inDialog) h.appendChild(mk('p', null, '出張・休暇・部活の記録に、食い違いや抜けがある日だけ出ます。カードのボタンで答えると終わりです（上の「全部確認」では消えません）。自動では直しません。'));
    box.appendChild(h);
    open.forEach(function (a) { box.appendChild(askCard(a)); });
    dn.forEach(function (d) { box.appendChild(doneCard(d)); });
    return box;
  }

  /* ---------------------------------------------------------------- Notice のタブに出す */
  function noticeBtn() { return document.querySelector('#tabs button[data-mode="notice"]'); }
  function putNotice(fresh) {
    var root = document.getElementById('notice-root');
    if (!root) return;
    if (!root._db) { root._db = true; new MutationObserver(function () { if (!root.querySelector('.db-asks')) putNotice(true); }).observe(root, { childList: true }); }
    var old = root.querySelector('.db-asks');
    var keep = old && document.activeElement && old.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName);
    if (keep) return;
    if (old && window.DP && DP.isOpen() && old.querySelector('.dp-fb[aria-expanded="true"]')) { drawLate = true; return; }      /* カードの時刻を選んでいる間は描き直さない */
    if (old) old.remove();
    var head = root.querySelector('.nt-pagehead'), box = asksBox(false);
    if (head) root.insertBefore(box, head.nextSibling); else root.insertBefore(box, root.firstChild);
    var bd = document.getElementById('notice-badge');
    if (bd) {
      if (fresh || bd.dataset.base == null) bd.dataset.base = bd.hidden ? '0' : (parseInt(bd.textContent, 10) || 0);
      var n = (+bd.dataset.base || 0) + openAsks().length;
      bd.hidden = !n; bd.textContent = n > 99 ? '99+' : String(n);
    }
  }
  function showAsks() {
    var nb = noticeBtn();
    if (nb) { nb.click(); window.scrollTo(0, 0); return; }
    opener = document.activeElement; dlg = { asks: true }; drawDlg();
  }

  /* ---------------------------------------------------------------- 小窓（勤務を直す／Notice がない入口の確認） */
  var opener = null;
  function closeDlg() {
    if (flushClub) { var fc = flushClub; flushClub = null; fc(); }
    saveErr = {}; dlg = null; var v = document.getElementById('db-veil'); if (v) v.remove(); document.removeEventListener('keydown', onKey, true);
    document.documentElement.classList.remove('db-lock');
    var o = opener; opener = null;
    if (o && o.isConnected) o.focus({ preventScroll: true });
    else { var k = [].filter.call(document.querySelectorAll('#journal-root .db-jd, #pane-pc .db-kinmu, .one-brief .db-kfix'), function (x) { return x.offsetParent; })[0]; if (k && k.offsetParent) k.focus({ preventScroll: true }); }
  }
  function onKey(e) {
    if (window.DP && DP.isOpen()) return;      /* 上に時刻の板が出ている間は、板のキー操作に任せる */
    if (e.key === 'Escape' && !e.isComposing) { e.stopPropagation(); closeDlg(); return; }
    if (e.key !== 'Tab') return;
    var box = document.querySelector('.db-dlg'); if (!box) return;
    var f = [].filter.call(box.querySelectorAll('button, select, input, a[href]'), function (n) { return !n.disabled && n.offsetParent; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], ae = document.activeElement;
    if (!box.contains(ae)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && ae === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && ae === last) { e.preventDefault(); first.focus(); }
  }
  function openKinmu(date) { opener = document.activeElement; dlg = { date: date }; if (typeof ensureDay === 'function') ensureDay(date); drawDlg(); }
  function drawDlg() {
    var old = document.getElementById('db-veil'), keepFocus = null, top0 = 0;
    if (old && dlg && window.DP && DP.isOpen()) { drawLate = true; return; }
    if (old) { var ob = old.querySelector('.db-dlg'); top0 = ob ? ob.scrollTop : 0; var ae = document.activeElement; if (ae && old.contains(ae) && /^(INPUT|SELECT)$/.test(ae.tagName)) return; keepFocus = ae && old.contains(ae) ? (ae.getAttribute('data-k') || ae.textContent) : null; old.remove(); }
    if (!dlg) return;
    var veil = mk('div', 'db-veil'); veil.id = 'db-veil';
    veil.addEventListener('mousedown', function (e) { if (e.target === veil) closeDlg(); });
    var box = mk('div', 'db-dlg'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    var top = mk('div', 'db-dtop');
    var x = btn('db-x', '×', closeDlg); x.setAttribute('aria-label', 'とじる');
    if (dlg.asks) {
      box.setAttribute('aria-label', '答えてほしいこと');
      top.appendChild(mk('h2', null, '答える')); top.appendChild(x); box.appendChild(top);
      var ab = asksBox(true);
      if (ab.hidden) box.appendChild(mk('p', 'db-none', '答えてほしいことはありません。'));
      else box.appendChild(ab);
    } else {
      var date = dlg.date, j = jOf(date), dd = dayData(date) || {};
      box.setAttribute('aria-label', '勤務を直す');
      top.appendChild(mk('h2', null, '勤務を直す'));
      var nav = mk('div', 'db-dnav');
      var go = function (n) { return function () { blur(); delete saveErr[date]; dlg.date = addDays(date, n); ensureDay(dlg.date); drawDlg(); }; };
      var p = btn('db-nb', '‹', go(-1)); p.setAttribute('aria-label', '前の日');
      var nx = btn('db-nb', '›', go(1)); nx.setAttribute('aria-label', '次の日');
      nav.appendChild(p); nav.appendChild(mk('b', null, mdw(date) + (date === realToday() ? '　今日' : ''))); nav.appendChild(nx);
      top.appendChild(nav); top.appendChild(x); box.appendChild(top);
      var waiting = !!dd.loading && !(typeof dayInWeek === 'function' && dayInWeek(date));      /* 週の外の日：読み終わる前に直すと、後から届いた古い中身で見え方が戻る */
      if (!j || waiting) {
        box.appendChild(mk('p', 'db-none', dd.error && !waiting ? 'この日を読めません。' : dd.loading ? '読み込み中…' : 'この日の日誌のページがまだありません（ページができてから直せます）。'));
        if (dd.loading) { clearTimeout(drawDlg.wait); drawDlg.wait = setTimeout(function () { if (dlg && dlg.date === date) drawDlg(); }, 400); }
      } else {
        if (saveErr[date]) { var er = mk('p', 'db-err', saveErr[date]); er.setAttribute('role', 'alert'); box.appendChild(er); }
        var s1 = mk('section', 'db-sec'); s1.appendChild(mk('h3', null, '出勤区分'));
        s1.appendChild(kubunChips(j.shukkin || [], function (name) { save(date, { shukkin: toggled(j.shukkin || [], name) }); }));
        s1.appendChild(mk('p', 'db-hint', '全日の休暇は「出勤」を外す。半日・時間休は「出勤」と両方入れる。押すとすぐ保存します。'));
        box.appendChild(s1);
        var trips = schedOf(date).filter(function (r) { return has(r, '出張'); }).map(recText).join('、');
        box.appendChild(facts([['出張の予定', trips || (filled(j.shucchou) ? j.shucchou : 'なし'), !trips && !filled(j.shucchou)], ['休暇の記録', filled(j.kyukaKanri) ? j.kyukaKanri : 'なし', !filled(j.kyukaKanri)]]));
        var s2 = mk('section', 'db-sec'); s2.appendChild(mk('h3', null, '部活動（勤務日以外に出た日だけ）'));
        s2.appendChild(clubRow(j, function (v) { save(date, v); }));
        box.appendChild(s2);
        var mine = openAsks().filter(function (a) { return a.date === date; });
        if (mine.length) { var w = btn('db-ask slim', null, function () { closeDlg(); showAsks(); }); w.appendChild(mk('b', null, 'この日に答えてほしいこと ' + mine.length + '件')); w.appendChild(mk('i', null, '›')); box.appendChild(w); }
      }
    }
    var foot = mk('div', 'db-dfoot'); foot.appendChild(btn('db-b main', 'とじる', closeDlg)); box.appendChild(foot);
    veil.appendChild(box); document.body.appendChild(veil);
    document.documentElement.classList.add('db-lock'); box.scrollTop = top0;
    document.removeEventListener('keydown', onKey, true); document.addEventListener('keydown', onKey, true);
    var f = null;
    if (keepFocus) f = [].filter.call(box.querySelectorAll('button'), function (b) { return (b.getAttribute('data-k') || b.textContent) === keepFocus; })[0];
    (f || x).focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------- 描き直し */
  function redraw() {
    try { if (state.mode === 'week') drawMain(); } catch (e) {}
    try { putNotice(false); } catch (e) {}
    try { if (dlg) drawDlg(); } catch (e) {}
    try { if (typeof jrShown === 'function' && jrShown() && state.jrDay) renderJournalTab(); } catch (e) {}
  }
  var bands0 = window.renderBands;
  window.renderBands = function (pane, date) { bands0(pane, date); try { if (pane && pane.id === 'pane-pc') band(pane, date); } catch (e) {} };

  /* Setup にあった外へのリンク3つ。クイックリンク（Notion の表）に同じ行き先が入ったら、こちらは出さない（移し終えたら、この3行ごと消す） */
  var OLD_LINKS = [['Gmail', 'https://mail.google.com/', 'mail.google.com'],
    ['コドモン（保育園日記）', 'https://app.notion.com/p/05267eaa071e42daa262b440c626d7ef', '05267eaa071e42daa262b440c626d7ef'],
    ['受領文書（kintone）', 'https://town-yoshika.cybozu.com/k/380/?view=5520215', 'cybozu.com/k/380']];
  var links0 = window.renderLinks;
  window.renderLinks = function (pane) {
    links0(pane);
    try {
      var wrap = pane && pane.querySelector('.js-links'); if (!wrap) return;
      var have = [].map.call(wrap.querySelectorAll('a[href]'), function (a) { return a.getAttribute('href'); });
      var like = [].filter.call(wrap.querySelectorAll('a[href]'), function (a) { return !/編集/.test(a.textContent); })[0];
      var last = wrap.lastElementChild && /編集/.test(wrap.lastElementChild.textContent) ? wrap.lastElementChild : null;
      OLD_LINKS.forEach(function (L) {
        if (have.some(function (h) { return h.indexOf(L[2]) >= 0; })) return;
        var a = mk('a', like ? like.className : 'tdy-chip'); a.classList.add('db-oldlink');
        a.href = L[1]; a.target = '_blank'; a.rel = 'noopener'; a.appendChild(mk('span', null, L[0]));
        wrap.insertBefore(a, last);
      });
    } catch (e) {}
  };

  /* その日の1ページ：タスクの見込みと実績（前は Close にあった表。見るだけ）。その日のタスクは getDay が返す */
  var jdT = {};
  function jdTasks(page, date) {
    var c = jdT[date];
    if (!c || (!c.loading && Date.now() - c.at > 120000)) {
      c = jdT[date] = { loading: true, tasks: c ? c.tasks : [], at: Date.now() };
      var back = function (r) { jdT[date] = r ? { tasks: r.tasks || [], at: Date.now() } : { tasks: c.tasks || [], failed: true, at: Date.now() - 90000 }; if (typeof jrShown === 'function' && jrShown() && state.jrDay === date) renderJournalTab(); };
      Store.getDay(date, back, function () { back(null); });
    }
    var all = (state.week && state.week.allTasks) || [];
    var ts = all.filter(function (t) { return onTodayList(t, date); });
    (c.tasks || []).forEach(function (t) { if (!all.some(function (x) { return x.id === t.id; })) ts.push(t); });
    ts = ts.filter(function (t) { return t.kind !== '🗑ゴミ箱'; });
    if (!ts.length && !c.failed) return;
    var sec = mk('section', 'jd-sec tasks'); sec.appendChild(mk('h3', null, 'タスクの実績'));
    if (c.failed) sec.appendChild(mk('p', 'db-hint', ts.length ? 'この日のタスクを読めませんでした。出ている分だけの表です（少し後に開き直すと読み直します）。' : 'この日のタスクを読めませんでした（少し後に開き直すと読み直します）。'));
    if (!ts.length) { page.appendChild(sec); return; }
    var tb = mk('table', 'tdy-tbl'), th = mk('thead'), hr = mk('tr'), body = mk('tbody'), sumM = 0, sumS = 0, dn = 0;
    ['タスク', '見込み', '実績'].forEach(function (x, i) { hr.appendChild(mk('th', i ? 'n' : null, x)); });
    th.appendChild(hr); tb.appendChild(th);
    var word = { 'Done': '✓ 完了', 'In Progress': '進行中', '中断': '中断', '確認待ち': '確認待ち' };
    ts.slice().sort(function (a, b) { return (a.status === 'Done' ? 1 : 0) - (b.status === 'Done' ? 1 : 0); }).forEach(function (t) {
      var tr = mk('tr'), td = mk('td');
      td.appendChild(mk('div', 'db-tn', t.name));
      td.appendChild(mk('div', 'st' + (t.status === 'Done' ? ' done' : ''), word[t.status] || '未着手'));
      tr.appendChild(td);
      var m = typeof t.mikomi === 'number' ? t.mikomi : 0, sp = t.spentMin || 0;
      sumM += m; sumS += sp; if (t.status === 'Done') dn++;
      tr.appendChild(mk('td', 'n', m ? m + '分' : '—')); tr.appendChild(mk('td', 'n', sp ? sp + '分' : '—'));
      body.appendChild(tr);
    });
    var sr = mk('tr', 'sum');
    sr.appendChild(mk('td', null, '合計（' + dn + '/' + ts.length + ' 完了）'));
    sr.appendChild(mk('td', 'n', sumM ? sumM + '分' : '—')); sr.appendChild(mk('td', 'n', sumS ? sumS + '分' : '—'));
    body.appendChild(sr); tb.appendChild(body); sec.appendChild(tb);
    if (date === realToday()) sec.appendChild(mk('p', 'db-ts', '今日の分は、前の日から残っているタスクも入ります。'));
    page.appendChild(sec);
  }

  /* その日の1ページ（Journal）の見出しに「勤務を直す」を足す */
  function jdEdit(head, date) {
    var row = head.querySelector('.jd-chips');
    if (!row) { row = mk('div', 'jd-chips'); head.appendChild(row); }
    row.appendChild(btn('jd-btn db-jd', '勤務を直す', function () { openKinmu(date); }));
  }

  /* 「送り直す」の後：その日の1ページの写しを捨てて読み直し、前の失敗の文も消す（週の外の日が、戻した値のまま残らないように） */
  function resent() {
    saveErr = {}; kept = {};
    if (state.jrDays) state.jrDays = {};
    load();
    if (typeof jrShown === 'function' && jrShown() && typeof renderJournalTab === 'function') renderJournalTab();
    if (dlg && dlg.date && typeof ensureDay === 'function') ensureDay(dlg.date);
    redraw();
  }
  /* 画面を離れる・閉じるとき：待っている時刻の保存を先に送る */
  var leave = function () { if (flushClub) { var f = flushClub; flushClub = null; try { f(); } catch (e) {} } };
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leave(); });
  window.addEventListener('pagehide', leave);
  window.DayBrief = { resent: resent, brief: brief, jdEdit: jdEdit, jdTasks: jdTasks, openKinmu: openKinmu, showAsks: showAsks, judge: judge, asks: openAsks, reload: load, redraw: redraw };
  function start() {
    load();
    var tries = 0, t = setInterval(function () { if (document.getElementById('notice-root')) { putNotice(false); clearInterval(t); } else if (++tries > 60) clearInterval(t); }, 500);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') load(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
