/* ==========================================================================
   Check タブ（AIからの確認。2026-11-11）
   ① AIが登録・補足したタスク・予定（AI追加）② 呼び名確認DB ③ 提案DB
   件数 = ①＋②＋③（反映待ち＝入力済みでエージェント処理待ちは数えない）
   ========================================================================== */
var checks = { data: null, loading: false, error: '', open: { ask: true, look: true, later: false, pend: {} }, goto: '',
               hidden: {}, drafts: {} };
function checkPendingYob(y) { return !!(y.answer && y.answer.trim()); }
function checkPendingTei(t) { return !!(t.approved || t.rejected); }
function checkLists() {
  var d = checks.data || { ai: [], yobina: [], teian: [] };
  var ai = d.ai.filter(function (a) { return !checks.hidden[a.id] && !(window.AP && AP.isHandled(a.id)); });   /* 吹き出しやカードで押した物は、書き込みが届く前に読み直しても戻さない */
  var yob = d.yobina.filter(function (y) { return !checks.hidden[y.id]; });
  var tei = d.teian.filter(function (t) { return !checks.hidden[t.id]; });
  return {
    ai: ai,
    yob: yob.filter(function (y) { return !checkPendingYob(y); }),
    yobPend: yob.filter(checkPendingYob),
    tei: tei.filter(function (t) { return !checkPendingTei(t); }),
    teiPend: tei.filter(checkPendingTei)
  };
}
/* 入口は1つ（2026-12-24）。うでまるの上の3つの数・GTD の印・確認のページの見出しは、同じ分け方で同じ数。
   返事が要る＝AIの質問＋呼び名＋提案／目を通す＝AIが入れたタスク・予定／あとで＝そのうち「あとで」にした分 */
function checkAsks() { return (window.GTD && GTD.asks) ? GTD.asks() : []; }
function checkIsLater(id) { return !!(window.AP && AP.isLater(id)); }
function checkParts() {
  var L = checkLists(), asks = checkAsks();
  var look = L.ai.filter(function (a) { return !checkIsLater(a.id); }), later = L.ai.filter(function (a) { return checkIsLater(a.id); });
  return { L: L, asks: asks, lookList: look, laterList: later, ask: asks.length + L.yob.length + L.tei.length, look: look.length, later: later.length };
}
function checkCount() { var p = checkParts(); return p.ask + p.look + p.later; }
var CHECK_SECS = [['ask', '返事', '返事が要る'], ['look', '目を通す', '目を通す'], ['later', 'あとで', 'あとで']];
function checkNumbers() {
  var p = checkParts(), n = p.ask + p.look + p.later;
  var b = $('#check-badge');
  if (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); }
  var gsn = $('#gtd-sub-n');
  if (gsn) gsn.textContent = n ? n + '件' : '';
  var box = $('#ude-n');
  if (box) {
    var was = box.hidden, sig = [p.ask, p.look, p.later].join();
    box.hidden = !n;
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.textContent = '';
      CHECK_SECS.forEach(function (s) {
        var x = el('button', p[s[0]] ? null : 'zero', s[1]);
        x.type = 'button'; x.dataset.sec = s[0];
        x.appendChild(el('b', null, String(p[s[0]])));
        x.title = s[2] + ' ' + p[s[0]] + '件（押すと開きます）';
        x.setAttribute('aria-label', s[2] + ' ' + p[s[0]] + '件');
        box.appendChild(x);
      });
    }
    if (was !== box.hidden && window.udeFloat) udeFloat.put();
  }
  return n;
}
function syncCheckBadge() {
  var n = checkNumbers();
  var ban = $('#check-banner');
  if (ban) ban.hidden = true;   /* うでまるのひとことに一本化（2026-12-18 本人の指摘） */
  udeSay();
  if (state.mode === 'gtd' && typeof renderGtdTab === 'function' && !document.querySelector('#gtd-root .dlg')) renderGtdTab();   /* 件数が来たら GTD の入口にも出す */
  /* ホーム画面のアイコン（PWA として追加した端末のみ。iOS は通知の許可が要る） */
  try {
    if (checks.data && navigator.setAppBadge) { n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); }
  } catch (e) {}
}
function loadChecks(force) {
  if (checks.loading) return;
  if (!force && checks.data && Date.now() - checks.data._at < 60000) { syncCheckBadge(); return; }
  checks.loading = true;
  Store.getChecks(function (res) {
    checks.loading = false; checks.error = '';
    res = res || { ai: [], yobina: [], teian: [] };
    res._at = Date.now();
    checks.data = res; checks.hidden = {};
    syncCheckBadge();
    if (state.mode === 'check') withTransition(renderCheckTab);
  }, function (err) {
    checks.loading = false;
    checks.error = (err && err.message) || '取得に失敗しました';
    if (state.mode === 'check') renderCheckTab();
  });
}
function checkWrite(fn, args, onFail) {
  if (!IS_GAS) return Promise.resolve(null);
  return gasRun(fn, args).catch(function (err) {
    onSaveFail(err);
    if (onFail) onFail();
    loadChecks(true);
  });
}
function checkHide(id) { checks.hidden[id] = true; syncCheckBadge(); renderCheckTab(); }
function checkUnhide(id) { delete checks.hidden[id]; syncCheckBadge(); renderCheckTab(); }

/* ---- 共通の部品 ---- */
function checkSection(key, icon, title, n, bodyFn, extra, total) {
  if (total == null) total = n;
  var sec = el('section', 'ck-sec' + (total ? '' : ' empty'));
  var h = el('button', 'ck-sh');
  h.type = 'button';
  var open = total > 0 && checks.open[key];
  h.setAttribute('aria-expanded', String(open));
  h.appendChild(el('span', 'ck-ic', icon));
  h.appendChild(el('span', 'ck-t', title));
  h.appendChild(el('span', 'ck-n', String(n)));
  if (extra) h.appendChild(el('span', 'ck-x', extra));
  h.appendChild(el('span', 'ck-car', open ? '▾' : '▸'));
  h.addEventListener('click', function () { checks.open[key] = !checks.open[key]; renderCheckTab(); });
  sec.appendChild(h);
  if (open) { var b = el('div', 'ck-body'); bodyFn(b); sec.appendChild(b); }
  return sec;
}
function ckBtn(label, cls, fn) {
  var b = el('button', 'ck-btn' + (cls ? ' ' + cls : ''), label);
  b.type = 'button';
  b.addEventListener('click', function (e) { e.stopPropagation(); fn(b); });
  return b;
}
function ckOpenLink(url) {
  var a = el('a', 'ck-btn ghost', '開く');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  return a;
}
function ckMd(iso) { var j = toJstMs(Date.parse(iso)); return (j.getUTCMonth() + 1) + '/' + j.getUTCDate() + ' ' + j.getUTCHours() + ':' + ('0' + j.getUTCMinutes()).slice(-2); }
function toJstMs(ms) { return new Date(ms + 9 * 3600000); }

/* 補足として取り消せる行の組: 作成から1時間より後に足され、14日以内のもの */
function ckUndoPairs(a) {
  var c = Date.parse(a.created), lim = Date.now() - 14 * 86400000;
  return (a.pairs || []).filter(function (p) { var t = Date.parse(p.created); return t > c + 3600000 && t > lim; });
}

/* ---- ① AI が登録・補足したタスク・予定 ---- */
function ckAiItem(a) {
  var card = el('div', 'ck-card');
  var top = el('div', 'ck-top');
  top.appendChild(el('span', 'ck-lab ' + (a.kubun === '新規' ? 'new' : 'add'),
    (a.kubun === '新規' ? '🆕 新規' : '➕ 補足') + (a.guessed ? '?' : '')));
  top.appendChild(el('span', 'ck-name', a.name || '（名前なし）'));
  card.appendChild(top);
  var meta = [];
  if (a.db === 'task') {
    if (a.status) meta.push(a.status);
    if (a.date) meta.push('実施 ' + mdw(a.date));
    if (a.deadline) meta.push('期限 ' + mdw(a.deadline));
  } else {
    if (a.date) meta.push(mdw(a.date) + (a.time ? ' ' + a.time : ''));
    if (a.shubetsu) meta.push(a.shubetsu);
    if (a.periods && a.periods.length) meta.push(a.periods.join('・'));
    if (a.summary) meta.push(a.summary);
  }
  if (meta.length) card.appendChild(el('div', 'ck-meta', meta.join(' ／ ')));
  if (a.db === 'task') {   /* AI が付けたプロジェクト。違えばその場で直す（2026-11-17） */
    var pjr = el('div', 'ck-pj');
    pjr.appendChild(el('span', 'ck-cl', 'PJ'));
    pjr.appendChild(pjPicker(a));
    card.appendChild(pjr);
  }
  var pairs = a.kubun === '補足' ? ckUndoPairs(a) : [];
  var lines = a.kubun === '補足' && pairs.length
    ? [].concat.apply([], pairs.map(function (p) { return p.source ? [p.source, p.text] : [p.text]; }))
    : (a.lines || []);
  if (lines.length) {
    var ul = el('ul', 'ck-lines');
    lines.forEach(function (t) { ul.appendChild(el('li', /^出典/.test(t) ? 'src' : null, t)); });
    card.appendChild(ul);
  }
  var row = el('div', 'ck-acts');
  row.appendChild(ckBtn('OK', 'pri', function () {
    checkHide(a.id);
    checkWrite('checkAck', [[{ db: a.db, id: a.id }]], function () { checkUnhide(a.id); });
  }));
  if (a.kubun === '補足' && pairs.length) {
    row.appendChild(ckBtn('補足を取り消す', null, function () {
      if (!confirm('「' + a.name + '」から、AIが足した次の行を消します。\n\n' + lines.join('\n'))) return;
      var ids = [].concat.apply([], pairs.map(function (p) { return p.ids; }));
      checkHide(a.id);
      checkWrite('checkUndoSupplement', [a.db, a.id, ids], function () { checkUnhide(a.id); });
    }));
  }
  row.appendChild(ckBtn('削除', 'warn', function () {
    checkHide(a.id);
    var undone = false;
    var timer = setTimeout(function () { if (!undone) checkWrite('checkTrash', [a.db, a.id], function () { checkUnhide(a.id); }); }, 5000);
    showToast('「' + a.name + '」を削除しました', function () { undone = true; clearTimeout(timer); checkUnhide(a.id); });
  }));
  if (a.url) row.appendChild(ckOpenLink(a.url));
  card.appendChild(row);
  return card;
}
/* 目を通す・あとで の中身。カードは、うでまるの吹き出しと同じ形（approve.js の AP.card）。タスクと予定は左の印で見分ける */
function ckAiBody(box, list) {
  var plain = list.filter(function (a) { return !(window.AP && AP.hasMerge(a)); }), keep = list.length - plain.length;
  if (plain.length > 1) box.appendChild(ckBtn('まとめてOK（' + plain.length + '件）', 'wide', function () {
    if (!confirm(plain.length + '件をそのまま OK にします。' + (keep ? '「まとめる」の案がある ' + keep + '件は残します。' : '') + '\nカードで選び直した日付やプロジェクトは入りません。')) return;
    var items = plain.map(function (a) { return { db: a.db, id: a.id }; });
    items.forEach(function (it) { checks.hidden[it.id] = true; });
    syncCheckBadge(); renderCheckTab();
    checkWrite('checkAck', [items], function () { items.forEach(function (it) { delete checks.hidden[it.id]; }); syncCheckBadge(); renderCheckTab(); });
  }));
  list.forEach(function (a) { box.appendChild(window.AP ? AP.card(a) : ckAiItem(a)); });
}
/* AI の質問。返事はボードのカードでする（選択肢はそこに出ている） */
function ckAskItem(a) {
  var card = el('div', 'ck-card');
  var top = el('div', 'ck-top');
  top.appendChild(el('span', 'ck-lab kind', a.bot || 'AI'));
  top.appendChild(el('span', 'ck-name', a.title || 'タスクのない仕事'));
  card.appendChild(top);
  var qs = a.qs && a.qs.length ? a.qs.map(function (x) { return x.q; }) : (a.q ? [a.q] : []);
  qs.forEach(function (q) { card.appendChild(el('div', 'ck-ctx', q)); });
  var row = el('div', 'ck-acts');
  row.appendChild(ckBtn('ボードで返事する', 'pri', function () {
    var w = document.querySelector('#tabs button[data-mode="week"]');
    if (w) w.click();
    if (window.ONE) ONE.showBoard();
    GTD.showCol('REVIEW');
  }));
  card.appendChild(row);
  return card;
}

/* ---- ② 呼び名 ---- */
function ckYobItem(y, pending) {
  var card = el('div', 'ck-card');
  card.appendChild(el('div', 'ck-name', y.word || '（語なし）'));
  if (y.context) card.appendChild(el('div', 'ck-ctx', y.context));
  var inp = el('input', 'ck-inp');
  inp.type = 'text'; inp.placeholder = '正しい表記';
  inp.value = checks.drafts[y.id] != null ? checks.drafts[y.id] : (y.answer || '');
  inp.addEventListener('input', function () { checks.drafts[y.id] = inp.value; });
  if (y.candidates) {
    var cw = el('div', 'ck-cands');
    cw.appendChild(el('span', 'ck-cl', '候補'));
    y.candidates.split(/[、,／\/]|\s+(?=\S)/).map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 8).forEach(function (c) {
      var b = el('button', 'ck-chip', c); b.type = 'button';
      b.addEventListener('click', function () { inp.value = c; checks.drafts[y.id] = c; inp.focus(); });
      cw.appendChild(b);
    });
    card.appendChild(cw);
  }
  card.appendChild(inp);
  var row = el('div', 'ck-acts');
  row.appendChild(ckBtn(pending ? '直す' : '保存', 'pri', function () {
    var v = inp.value.trim();
    if (!v) { inp.focus(); return; }
    y.answer = v; delete checks.drafts[y.id];
    syncCheckBadge(); renderCheckTab();
    checkWrite('checkAnswerYobina', [y.id, v, false]);
  }));
  if (!pending) row.appendChild(ckBtn('分からない（スルー）', null, function () {
    checkHide(y.id);
    checkWrite('checkAnswerYobina', [y.id, '', true], function () { checkUnhide(y.id); });
  }));
  if (y.sources && y.sources[0]) row.appendChild(ckOpenLink('https://www.notion.so/' + y.sources[0].replace(/-/g, '')));
  card.appendChild(row);
  return card;
}

/* ---- ③ 提案 ---- */
function ckTeiItem(t, pending) {
  var card = el('div', 'ck-card');
  var top = el('div', 'ck-top');
  if (t.kind) top.appendChild(el('span', 'ck-lab kind', t.kind));
  top.appendChild(el('span', 'ck-name', t.title || '（提案）'));
  card.appendChild(top);
  if (t.date) card.appendChild(el('div', 'ck-meta', '提案 ' + mdw(t.date) + (pending ? ' ／ ' + (t.approved ? '承認済み・反映待ち' : '却下済み・反映待ち') : '')));
  if (t.body) card.appendChild(el('div', 'ck-ctx pre', t.body));
  var row = el('div', 'ck-acts');
  if (pending) {
    row.appendChild(ckBtn('取り消す', null, function () {
      t.approved = false; t.rejected = false; syncCheckBadge(); renderCheckTab();
      checkWrite('checkAnswerTeian', [t.id, 'clear']);
    }));
  } else if (t.kind === 'その他') {
    var ta = el('textarea', 'ck-inp');
    ta.rows = 2; ta.placeholder = '回答';
    ta.value = checks.drafts[t.id] || '';
    ta.addEventListener('input', function () { checks.drafts[t.id] = ta.value; });
    card.appendChild(ta);
    row.appendChild(ckBtn('回答する', 'pri', function () {
      var v = ta.value.trim();
      if (!v) { ta.focus(); return; }
      t.approved = true; delete checks.drafts[t.id];
      syncCheckBadge(); renderCheckTab();
      checkWrite('checkAnswerTeian', [t.id, 'answer', v], function () { t.approved = false; renderCheckTab(); });
    }));
    row.appendChild(ckBtn('却下', 'warn', function () {
      t.rejected = true; syncCheckBadge(); renderCheckTab();
      checkWrite('checkAnswerTeian', [t.id, 'reject']);
    }));
  } else {
    row.appendChild(ckBtn('承認', 'pri', function () {
      t.approved = true; syncCheckBadge(); renderCheckTab();
      checkWrite('checkAnswerTeian', [t.id, 'approve']);
    }));
    row.appendChild(ckBtn('却下', 'warn', function () {
      t.rejected = true; syncCheckBadge(); renderCheckTab();
      checkWrite('checkAnswerTeian', [t.id, 'reject']);
    }));
  }
  if (t.url) row.appendChild(ckOpenLink(t.url));
  card.appendChild(row);
  return card;
}
function ckPending(box, key, list, itemFn) {
  if (!list.length) return;
  var open = !!checks.open.pend[key];
  var b = el('button', 'ck-pend', '反映待ち ' + list.length + '件 ' + (open ? '▾' : '▸'));
  b.type = 'button';
  b.addEventListener('click', function () { checks.open.pend[key] = !open; renderCheckTab(); });
  box.appendChild(b);
  if (open) list.forEach(function (x) { box.appendChild(itemFn(x, true)); });
}

function renderCheckTab() {
  var root = $('#check-root');
  if (!root) return;
  root.textContent = '';
  var head = el('div', 'ck-head');
  head.appendChild(el('h2', 'ck-h', '確認'));
  var P = checkParts(), L = P.L, n = P.ask + P.look + P.later;
  head.appendChild(el('span', 'ck-total' + (n ? '' : ' zero'), checks.data ? String(n) : '…'));
  var re = ckBtn('↻ 読み直す', 'ghost', function () { loadChecks(true); renderCheckTab(); });
  head.appendChild(re);
  root.appendChild(head);
  if (!checks.data) {
    if (checks.error) {
      var sb = el('div', 'stateband', '取得に失敗しました。（' + checks.error + '）');
      var rb = el('button', null, '再読み込み');
      rb.addEventListener('click', function () { loadChecks(true); renderCheckTab(); });
      sb.appendChild(rb);
      root.appendChild(sb);
    } else {
      root.appendChild(el('div', 'stateband', '読み込み中…'));
      loadChecks(true);
    }
    return;
  }
  var pend = L.yobPend.length + L.teiPend.length;
  if (!n && !pend) root.appendChild(el('div', 'ck-done', '確認することはありません 🎉'));
  function sub(box, title, count) { var h = el('div', 'ck-sub', title); h.appendChild(el('b', null, String(count))); box.appendChild(h); }
  var secs = {};
  secs.ask = checkSection('ask', '💬', '返事が要る', P.ask, function (b) {
    b.appendChild(el('div', 'ck-desc', 'AIが返事を待っています。'));
    if (P.asks.length) { sub(b, 'AIからの質問', P.asks.length); P.asks.forEach(function (a) { b.appendChild(ckAskItem(a)); }); }
    if (L.yob.length || L.yobPend.length) {
      sub(b, '呼び名の確認', L.yob.length);
      L.yob.forEach(function (y) { b.appendChild(ckYobItem(y, false)); });
      ckPending(b, 'yob', L.yobPend, ckYobItem);
    }
    if (L.tei.length || L.teiPend.length) {
      sub(b, '提案', L.tei.length);
      L.tei.forEach(function (t) { b.appendChild(ckTeiItem(t, false)); });
      ckPending(b, 'tei', L.teiPend, ckTeiItem);
    }
  }, pend ? '反映待ち ' + pend : null, P.ask + pend);
  secs.look = checkSection('look', '👀', '目を通す', P.look, function (b) {
    b.appendChild(el('div', 'ck-desc', 'AIが入れたタスクと予定です。よければ OK を押します。'));
    ckAiBody(b, P.lookList);
  });
  secs.later = checkSection('later', '🕓', 'あとで', P.later, function (b) {
    b.appendChild(el('div', 'ck-desc', '「あとで」にした分です。'));
    ckAiBody(b, P.laterList);
  });
  CHECK_SECS.forEach(function (s) { root.appendChild(secs[s[0]]); });
  if (checks.goto && secs[checks.goto]) { var go = secs[checks.goto]; checks.goto = ''; requestAnimationFrame(function () { go.scrollIntoView({ block: 'start' }); }); }
}
