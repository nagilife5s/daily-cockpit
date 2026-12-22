/* ==== Docs タブ（2026-11-17 作り直し）。検索 → 〆切が近い → 最近届いた → 頻出 → 種類ごと（たたむ）
   書類を押すと、本文と添付をその場で開く。書けるのは 頻出 だけ ==== */
var DOC_KINDS = ['進路', 'クラス', '学校予定・全体', '提出物', '事務書類', '出張', '生徒指導', '保健・給食',
                 '教務部', '研究部', '生徒会', '教科', '部活・剣道', '学校基本情報', '資料'];
function docItem(doc, sec) {
  var okey = (sec || '') + ':' + doc.id;   /* 同じ書類が複数の節に出るので、開くのは押した節だけ */
  var item = el('div', 'doc-item' + (state.docOpenId === okey ? ' open' : ''));
  var head = el('button', 'doc-head');
  head.appendChild(el('span', 'tn', doc.name));
  (doc.projectIds || []).slice(0, 1).forEach(function (pid) {
    var pn = state.projectNames && state.projectNames[pid];
    if (pn) head.appendChild(el('span', 'doc-pj', pn));
  });
  (doc.kinds || []).slice(0, 2).forEach(function (k) { head.appendChild(el('span', 'doc-kind', k)); });
  var meta = el('span', 'meta');
  if (doc.deadline) meta.appendChild(el('span', 'due' + (doc.deadline <= todayStr() ? ' urgent' : ''), '〆' + mdw(doc.deadline)));
  else if (doc.jisshi) meta.appendChild(el('span', null, md(doc.jisshi)));
  if (doc.hinshutsu) meta.appendChild(el('span', 'star', '★'));
  if (doc.shori) meta.appendChild(el('span', 'shori', '✓処理済'));
  if (meta.children.length) head.appendChild(meta);
  head.addEventListener('click', function () {
    state.docOpenId = state.docOpenId === okey ? null : okey;
    renderDocsTab();
  });
  item.appendChild(head);

  if (state.docOpenId === okey) {
    var dt = el('div', 'doc-detail');
    [['メモ', doc.memo], ['進捗状況', doc.shinchoku],
     ['〆切', doc.deadline ? mdw(doc.deadline) : ''], ['実施日', doc.jisshi ? mdw(doc.jisshi) : ''],
     ['年度', (doc.years || []).join('・')]].forEach(function (pair) {
      if (!pair[1]) return;
      var row = el('div', 'row');
      row.appendChild(el('b', null, pair[0]));
      row.appendChild(el('span', null, pair[1]));
      dt.appendChild(row);
    });
    /* 添付と本文（開いたときに取り直す。添付の URL は1時間で切れる） */
    var body = state.docBodies[doc.id];
    var files = el('div', 'doc-files');
    var bd = el('div', 'pj-body doc-body');
    if (body === undefined) {
      state.docBodies[doc.id] = null;
      Store.getDocBody(doc.id, function (res) {
        state.docBodies[doc.id] = res || { html: '', files: [] };
        if (state.mode === 'often' && state.docOpenId === okey) renderDocsTab();
      }, function () {
        state.docBodies[doc.id] = { html: '<p class="none">本文の取得に失敗しました。「Notion で開く」から確認してください。</p>', files: [] };
        if (state.mode === 'often' && state.docOpenId === okey) renderDocsTab();
      });
    }
    if (!body) {
      bd.innerHTML = '<p class="none">読み込み中…</p>';
      (doc.files || []).forEach(function (n) { files.appendChild(el('span', 'doc-file wait', '📎 ' + n)); });
    } else {
      (body.files || []).forEach(function (f) {
        var a = document.createElement('a');
        a.className = 'doc-file'; a.href = f.url; a.target = '_blank'; a.rel = 'noopener';
        a.textContent = '📎 ' + f.name;
        files.appendChild(a);
      });
      bd.innerHTML = body.html || '<p class="none">本文はありません</p>';
    }
    if (files.children.length) dt.appendChild(files);
    dt.appendChild(bd);

    var acts = el('div', 'acts');
    if (doc.url) {
      var a2 = document.createElement('a');
      a2.className = 'act open'; a2.href = doc.url; a2.target = '_blank'; a2.rel = 'noopener';
      a2.textContent = 'Notion で開く ↗';
      acts.appendChild(a2);
    }
    var pin = el('button', 'act pin', doc.hinshutsu ? '★ 頻出から外す' : '☆ 頻出に追加');
    pin.addEventListener('click', function () { toggleHinshutsu(doc); });
    acts.appendChild(pin);
    var sh = el('button', 'act', doc.shori ? '↺ 未処理に戻す' : '✓ 処理済みにする');
    sh.addEventListener('click', function () { setDocShori(doc); });
    acts.appendChild(sh);
    dt.appendChild(acts);
    item.appendChild(dt);
  }
  return item;
}

function toggleHinshutsu(doc) {
  doc.hinshutsu = !doc.hinshutsu;
  Store.updateDoc(doc.id, { hinshutsu: doc.hinshutsu });
  var h = state.docsHome;
  if (h) {
    h.often = h.often.filter(function (d) { return d.id !== doc.id; });
    if (doc.hinshutsu) h.often.push(doc);
  }
  /* 同じ書類が別の節にも出ているので、全部に反映する */
  [state.docResults || []].concat(h ? [h.due, h.recent] : [], Object.keys(state.docKinds).map(function (k) { return state.docKinds[k] || []; }))
    .forEach(function (list) { list.forEach(function (d) { if (d.id === doc.id) d.hinshutsu = doc.hinshutsu; }); });
  renderDocsTab();
}

function docSort(a, b) {
  var ad = a.deadline || '9999-99-99', bd = b.deadline || '9999-99-99';
  if (ad !== bd) return ad < bd ? -1 : 1;
  return a.name < b.name ? -1 : 1;
}
var DOC_SORTS = [['due', '〆切の近い順'], ['new', '新しい順'], ['often', '頻出を先に']];
function docSortBy(list) {
  var k = lsGetSafe('dc.docSort', 'due');
  return list.slice().sort(function (a, b) {
    if (k === 'new') return (b.created || '').localeCompare(a.created || '');
    if (k === 'often' && a.hinshutsu !== b.hinshutsu) return a.hinshutsu ? -1 : 1;
    return docSort(a, b);
  });
}
function setDocShori(doc) {
  doc.shori = !doc.shori;
  Store.updateDoc(doc.id, { shori: doc.shori });
  var h = state.docsHome;
  var snapDue = h ? h.due.slice() : null, snapRecent = h ? h.recent.slice() : null;
  if (h && doc.shori) {             /* 処理済みは「〆切が近い」「最近届いた」から外す */
    h.due = h.due.filter(function (d) { return d.id !== doc.id; });
    h.recent = h.recent.filter(function (d) { return d.id !== doc.id; });
  }
  state.docOpenId = null;
  renderDocsTab();
  showToast('「' + doc.name + '」を' + (doc.shori ? '処理済みにしました' : '未処理に戻しました'), function () {
    doc.shori = !doc.shori;
    Store.updateDoc(doc.id, { shori: doc.shori });
    if (h) { h.due = snapDue; h.recent = snapRecent; }
    renderDocsTab();
  });
}
function docSection(root, icon, title, list, emptyText, note, key) {
  var sec = el('div', 'doc-sec');
  var h = el('h2', 'sec-h');
  h.appendChild(iconSpan(icon));
  h.appendChild(document.createTextNode(title + ' '));
  h.appendChild(el('span', 'cnt', String(list.length)));
  if (note) h.appendChild(el('span', 'note', note));
  sec.appendChild(h);
  if (!list.length) sec.appendChild(el('div', 'doc-empty', emptyText));
  var grid = el('div', 'doc-grid');
  list.forEach(function (d) { grid.appendChild(docItem(d, key)); });
  sec.appendChild(grid);
  root.appendChild(sec);
}

function renderDocsTab() {
  var root = $('#docs-root');
  var y = window.scrollY;
  root.textContent = '';

  /* 検索（名前とメモ） */
  var bar = el('div', 'docsearch');
  var inp = document.createElement('input');
  inp.type = 'search';
  inp.placeholder = '書類を検索（名前・メモ）';
  inp.value = state.docQuery;
  var go = el('button', null, '検索');
  function doSearch() {
    var q = inp.value.trim();
    state.docQuery = q;
    if (!q) { state.docResults = null; renderDocsTab(); return; }
    state.docResults = [];
    renderDocsTab();
    Store.searchDocs(q, function (list) {
      if (state.mode !== 'often' || state.docQuery !== q) return;
      state.docResults = list || [];
      state.docResults._done = true;
      renderDocsTab();
    }, function () {
      if (state.mode !== 'often') return;
      state.docResults = [];
      state.docResults._done = true;
      renderDocsTab();
    });
  }
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
  go.addEventListener('click', doSearch);
  bar.appendChild(inp);
  bar.appendChild(go);
  var dsel = document.createElement('select');
  dsel.className = 'ksel doc-sort';
  dsel.title = '頻出・種類ごと・検索結果の並び';
  DOC_SORTS.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; dsel.appendChild(op); });
  dsel.value = lsGetSafe('dc.docSort', 'due');
  dsel.addEventListener('change', function () { lsSetSafe('dc.docSort', dsel.value); renderDocsTab(); });
  bar.appendChild(dsel);
  root.appendChild(bar);

  if (state.docResults) {
    var rs = el('div', 'doc-sec');
    var rh = el('h2', 'sec-h');
    rh.appendChild(iconSpan('inbox'));
    rh.appendChild(document.createTextNode('検索結果 '));
    rh.appendChild(el('span', 'cnt', String(state.docResults.length)));
    var clr = el('button', 'doc-clear', '× 閉じる');
    clr.addEventListener('click', function () { state.docQuery = ''; state.docResults = null; renderDocsTab(); });
    rh.appendChild(clr);
    rs.appendChild(rh);
    if (!state.docResults.length) rs.appendChild(el('div', 'doc-empty', state.docResults._done ? '見つかりませんでした' : '検索中…'));
    var rg = el('div', 'doc-grid');
    docSortBy(state.docResults).forEach(function (d) { rg.appendChild(docItem(d, 'q')); });
    rs.appendChild(rg);
    root.appendChild(rs);
  }

  var h = state.docsHome;
  if (!h) {
    root.appendChild(el('div', 'stateband', '読み込み中…'));
    if (renderDocsTab._loading) return;
    renderDocsTab._loading = true;
    Store.getDocsHome(function (res) {
      renderDocsTab._loading = false;
      state.docsHome = res || { due: [], recent: [], often: [] };
      if (state.mode === 'often') withTransition(renderDocsTab);
    }, function () {
      renderDocsTab._loading = false;
      if (state.mode !== 'often') return;
      root.textContent = '';
      root.appendChild(bar);
      var sb = el('div', 'stateband', '取得に失敗しました。');
      var b = el('button', null, '再読み込み');
      b.addEventListener('click', function () { renderDocsTab(); });
      sb.appendChild(b);
      root.appendChild(sb);
    });
    return;
  }

  docSection(root, 'deadline', '〆切が近い', h.due.slice().sort(docSort), '2週間以内に〆切の書類はありません', '2週間以内', 'due');
  docSection(root, 'inbox', '最近届いた', h.recent, 'この1週間に届いた書類はありません', '7日以内', 'recent');
  docSection(root, 'often', '頻出', docSortBy(h.often), '頻出の書類はまだありません。書類を開いて「☆ 頻出に追加」', null, 'often');

  /* 種類ごと（開いたときだけ取る） */
  var ks = el('div', 'doc-sec');
  var kh = el('h2', 'sec-h');
  kh.appendChild(iconSpan('book'));
  kh.appendChild(document.createTextNode('種類ごと'));
  ks.appendChild(kh);
  DOC_KINDS.forEach(function (k) {
    var open = state.docKindOpen === k;
    var b = el('button', 'doc-kindrow' + (open ? ' open' : ''), (open ? '▾ ' : '▸ ') + k);
    b.addEventListener('click', function () {
      state.docKindOpen = open ? null : k;
      if (!open && state.docKinds[k] === undefined) {
        state.docKinds[k] = null;
        Store.getDocsByKind(k, function (list) {
          state.docKinds[k] = list || [];
          if (state.mode === 'often') renderDocsTab();
        }, function () { state.docKinds[k] = []; if (state.mode === 'often') renderDocsTab(); });
      }
      renderDocsTab();
    });
    ks.appendChild(b);
    if (open) {
      var list = state.docKinds[k];
      if (!list) ks.appendChild(el('div', 'doc-empty', '読み込み中…'));
      else if (!list.length) ks.appendChild(el('div', 'doc-empty', 'この種類の書類はありません'));
      else {
        var kg = el('div', 'doc-grid');
        docSortBy(list).forEach(function (d) { kg.appendChild(docItem(d, 'k')); });
        ks.appendChild(kg);
        if (list.length >= 60) ks.appendChild(el('div', 'doc-empty', '新しい順に60件まで。古いものは検索で探してください'));
      }
    }
  });
  root.appendChild(ks);
  window.scrollTo(0, y);
}


