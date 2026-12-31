/* ==== 日付と時刻を選ぶ部品（2026-12-31）。コックピットのどの画面も、これ1つを使う ====
   ・月曜始まり。土曜は青、日曜と祝日は赤。今日は輪、選んでいる日は塗り。
   ・パソコンと iPad は押した所のそばに小さく出る。iPhone の幅では下から出る板。
   ・キーボード：矢印で日、PageUp/PageDown で月、Enter で決める、Esc でやめる、T で今日。
   使い方：
     DP.open({ anchor, value, title, onPick, clear, min, max, marks, range, note, lines })   カレンダーを出す
     DP.field({ value, label, clear, placeholder, icon, ctx })                        入力欄（押すとカレンダー）。el.value と change が使える
     DP.timeField({ value, label })                                                   時刻の欄（押すと時刻を選ぶ板）
     DP.close()
   marks = { 'YYYY-MM-DD': 'due' | 'do' }（期限の旗・やる日の点）、range = [から, まで]（期間の帯） */
(function () {
  'use strict';
  var WD = ['月', '火', '水', '木', '金', '土', '日'], WD7 = ['日', '月', '火', '水', '木', '金', '土'];
  var cur = null;                                       /* 今開いている板 { root, veil, o, ym, focus, mode, kind } */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { var t = new Date(Date.UTC(y, m, d)); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
  function parts(v) { var a = String(v).split('-'); return [+a[0], +a[1] - 1, +a[2]]; }
  function add(v, n) { var p = parts(v); return ymd(p[0], p[1], p[2] + n); }
  function addM(v, n) {                                 /* 月を動かす。31日から2月へは月末に寄せる */
    var p = parts(v), last = new Date(Date.UTC(p[0], p[1] + n + 1, 0)).getUTCDate();
    return ymd(p[0], p[1] + n, Math.min(p[2], last));
  }
  function dow(v) { var p = parts(v); return new Date(Date.UTC(p[0], p[1], p[2])).getUTCDay(); }
  function today() { return typeof realToday === 'function' ? realToday() : ymd(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()); }
  function valid(v) { return /^\d{4}-\d\d-\d\d$/.test(String(v || '')); }
  function holiday(v) { var h = window.DC_OFF && window.DC_OFF.holidays; return h && h[v] ? h[v] : ''; }
  function diff(a, b) { var p = parts(a), q = parts(b); return Math.round((Date.UTC(q[0], q[1], q[2]) - Date.UTC(p[0], p[1], p[2])) / 864e5); }
  /* 「1月8日（金）」。今年でなければ年も付ける */
  function fmt(v, short) {
    if (!valid(v)) return '';
    var p = parts(v), y = p[0] !== parts(today())[0] && Math.abs(diff(today(), v)) > 183 ? p[0] + '年' : '';   /* 年は、半年より離れた日にだけ付ける */
    return short ? (y ? p[0] + '/' : '') + (p[1] + 1) + '/' + p[2] + '（' + WD7[dow(v)] + '）' : y + (p[1] + 1) + '月' + p[2] + '日（' + WD7[dow(v)] + '）';
  }
  /* 「今日」「明日」「あと8日」「3日前」 */
  function rel(v) {
    if (!valid(v)) return '';
    var n = diff(today(), v);
    return n === 0 ? '今日' : n === 1 ? '明日' : n === -1 ? 'きのう' : n > 0 ? 'あと' + n + '日' : -n + '日前';
  }
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, label) { var b = h('button', cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); return b; }
  var ICON = {
    cal: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.8h11M5.6 2v3M10.4 2v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    flag: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14.5v-12M3.5 3h8l-2 3 2 3h-8" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    end: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h8M8 4.8L11.2 8 8 11.2M13.5 3.5v9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8V8l2.2 1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
  };

  /* ---- 出す・しまう ---- */
  function narrow() { return window.matchMedia('(max-width: 700px)').matches; }
  function close(keepFocus) {
    if (!cur) return;
    var c = cur; cur = null;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    if (c.veil.parentNode) c.veil.parentNode.removeChild(c.veil);
    if (c.root.parentNode) c.root.parentNode.removeChild(c.root);
    if (c.o.anchor) { c.o.anchor.setAttribute('aria-expanded', 'false'); if (keepFocus !== false && c.o.anchor.focus) try { c.o.anchor.focus({ preventScroll: true }); } catch (e) {} }
    if (c.o.onClose) c.o.onClose();
  }
  function onResize() { if (!cur) return; if (cur.root.classList.contains('sheet') !== narrow()) close(false); else place(); }
  function mount(kind, o, label) {
    close(false);
    var veil = h('div', 'dp-veil'), root = h('div', 'dp-pop dp-' + kind);
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', label);
    if (narrow()) { veil.classList.add('sheet'); root.classList.add('sheet'); }
    if (document.body.classList.contains('touch')) root.classList.add('big');
    /* 幕で外の押しを受ける。下にある編集画面の「外を押したら閉じる」まで動かさない */
    veil.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); });
    veil.addEventListener('click', function (e) { e.stopPropagation(); close(); });
    veil.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });   /* 後ろの画面を動かさない */
    root.addEventListener('click', function (e) { e.stopPropagation(); });
    root.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    document.body.appendChild(veil); document.body.appendChild(root);
    cur = { root: root, veil: veil, o: o, kind: kind };
    if (o.anchor) o.anchor.setAttribute('aria-expanded', 'true');
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return cur;
  }
  /* 押した所のすぐ下に。入らなければ上に、それも入らなければ画面の中に寄せる */
  function place() {
    var c = cur; if (!c) return;
    var r = c.root; r.style.left = r.style.top = '';
    if (r.classList.contains('sheet')) return;
    var a = c.o.anchor && c.o.anchor.getBoundingClientRect ? c.o.anchor.getBoundingClientRect() : null;
    var W = r.offsetWidth, H = r.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, x, y;
    if (!a || (!a.width && !a.height)) { x = (vw - W) / 2; y = (vh - H) / 2; }
    else {
      x = c.o.align === 'right' ? a.right - W : a.left;
      y = a.bottom + 6;
      if (y + H > vh - 8) y = a.top - H - 6 >= 8 ? a.top - H - 6 : vh - H - 8;
    }
    r.style.left = Math.round(Math.max(8, Math.min(x, vw - W - 8))) + 'px';
    r.style.top = Math.round(Math.max(8, y)) + 'px';
  }

  /* ---- カレンダー ---- */
  function open(o) {
    o = o || {};
    var c = mount('cal', o, (o.title || '日付') + 'を選ぶ');
    var v = valid(o.value) ? o.value : '';
    c.focus = v || (valid(o.base) ? o.base : today());
    c.ym = c.focus.slice(0, 7);
    c.mode = 'days';
    draw();
    place();
    focusDay();
    return c.root;
  }
  function allowed(v) { var o = cur.o; return !(o.min && v < o.min) && !(o.max && v > o.max); }
  function pick(v) {
    var o = cur.o;
    if (v && !allowed(v)) return;
    close();
    if (o.onPick) o.onPick(v);
  }
  function quickList(o) {
    if (o.quick === false) return [];
    if (o.quick) return o.quick;
    var t = today(), nextMon = add(t, ((8 - dow(t)) % 7) || 7);
    var q = [['今日', t], ['明日', add(t, 1)]];
    q.push(nextMon === add(t, 1) ? ['あさって', add(t, 2)] : ['来週の月曜', nextMon]);
    return q;
  }
  function draw() {
    var c = cur, o = c.o, r = c.root, t = today(), sel = valid(o.value) ? o.value : '';
    r.textContent = '';
    /* 見出し：何の日付か と 今の値 */
    var head = h('div', 'dp-head');
    head.appendChild(h('b', 'dp-title', o.title || '日付'));
    var now = h('span', 'dp-now' + (sel ? '' : ' none'), sel ? fmt(sel) : 'まだ決めていません');
    head.appendChild(now);
    if (sel) head.appendChild(h('span', 'dp-rel' + (o.state && o.state(sel) === 'late' ? ' late' : ''), o.relText ? o.relText(sel) : rel(sel)));
    var shut = btn('dp-shut', '', 'やめる'); shut.innerHTML = ICON.x; shut.addEventListener('click', function () { close(); });
    head.appendChild(shut);
    r.appendChild(head);
    if (o.name) r.appendChild(h('div', 'dp-name', o.name));
    /* すぐ選べる日 */
    var q = quickList(o);
    if (q.length || o.clear) {
      var qr = h('div', 'dp-quick');
      q.forEach(function (x) {
        if (!allowed(x[1])) return;
        var b = btn('dp-q' + (x[1] === sel ? ' on' : ''), null, x[0] + ' ' + fmt(x[1]));
        b.appendChild(h('span', null, x[0])); b.appendChild(h('small', null, fmt(x[1], true)));
        b.addEventListener('click', function () { pick(x[1]); });
        qr.appendChild(b);
      });
      if (o.clear && sel) {
        var cb = btn('dp-q none', null, (o.clearLabel || '日付なし') + 'にする');
        cb.appendChild(h('span', null, o.clearLabel || '日付なし'));
        cb.addEventListener('click', function () { pick(''); });
        qr.appendChild(cb);
      }
      r.appendChild(qr);
    }
    /* 月を送る */
    var p = parts(c.ym + '-01');
    var nav = h('div', 'dp-nav');
    var prev = btn('dp-arrow prev', '‹', c.mode === 'days' ? '前の月' : '前の年');
    var next = btn('dp-arrow next', '›', c.mode === 'days' ? '次の月' : '次の年');
    var lab = btn('dp-month', null, c.mode === 'days' ? '月と年を選ぶ' : '日付にもどる');
    lab.appendChild(h('span', null, c.mode === 'days' ? p[0] + '年 ' + (p[1] + 1) + '月' : p[0] + '年'));
    lab.appendChild(h('i', 'dp-caret' + (c.mode === 'days' ? '' : ' up')));
    lab.setAttribute('aria-expanded', String(c.mode !== 'days'));
    var tb = btn('dp-today', '今日', '今日の月を見る');
    tb.disabled = c.mode === 'days' && c.ym === t.slice(0, 7);
    prev.addEventListener('click', function () { step(c.mode === 'days' ? -1 : -12); });
    next.addEventListener('click', function () { step(c.mode === 'days' ? 1 : 12); });
    lab.addEventListener('click', function () { c.mode = c.mode === 'days' ? 'months' : 'days'; draw(); (r.querySelector(c.mode === 'days' ? '.dp-d[tabindex="0"]' : '.dp-m.cur, .dp-m') || lab).focus(); });
    tb.addEventListener('click', function () { c.mode = 'days'; c.focus = t; c.ym = t.slice(0, 7); draw(); focusDay(); });
    nav.appendChild(lab); nav.appendChild(prev); nav.appendChild(next); nav.appendChild(tb);
    r.appendChild(nav);
    if (c.mode === 'months') { r.appendChild(monthsGrid(p[0], sel, t)); return; }
    /* 曜日と日 */
    var grid = h('div', 'dp-grid');
    grid.setAttribute('role', 'grid');
    WD.forEach(function (w, i) { var x = h('span', 'dp-w' + (i === 5 ? ' sat' : i === 6 ? ' sun' : ''), w); x.setAttribute('aria-hidden', 'true'); grid.appendChild(x); });
    var first = c.ym + '-01', start = add(first, -((dow(first) + 6) % 7));
    var marks = Object.assign({}, o.marks || {}), rg = o.range && valid(o.range[0]) && valid(o.range[1]) && o.range[0] <= o.range[1] ? o.range : null;
    if (sel && (!o.self || marks[sel] === o.self)) delete marks[sel];
    var lines = o.lines || {};   /* lines = { 'YYYY-MM-DD': 'load' | 'over' }。日の下の線（タイムラインの混み具合。太い線ははみ出し） */
    for (var i = 0; i < 42; i++) (function (d, col) {
      var out = d.slice(0, 7) !== c.ym, hol = holiday(d);
      var cls = 'dp-d' + (out ? ' out' : '') + (col === 5 ? ' sat' : '') + (col === 6 || hol ? ' sun' : '') + (d === t ? ' today' : '') + (d === sel ? ' on' : '');
      if (rg && d >= rg[0] && d <= rg[1]) cls += ' in' + (d === rg[0] ? ' in-a' : '') + (d === rg[1] ? ' in-b' : '');
      if (marks[d]) cls += ' mk-' + marks[d];
      var b = btn(cls, null, fmt(d) + (d === t ? ' 今日' : '') + (hol ? ' ' + hol : '') + (marks[d] === 'due' ? ' 期限' : marks[d] === 'do' ? ' 実施予定' : '') + (d === sel ? ' 選んでいます' : ''));
      b.appendChild(h('span', null, String(parts(d)[2])));
      if (marks[d]) b.appendChild(h('i', 'dp-mk'));
      if (lines[d]) { b.classList.add('ln-' + lines[d]); b.appendChild(h('u', 'dp-ln')); b.setAttribute('aria-label', b.getAttribute('aria-label') + (lines[d] === 'over' ? ' タスクがはみ出す日' : ' タスクのある日')); }
      b.dataset.d = d; b.tabIndex = d === c.focus ? 0 : -1;
      if (hol) b.title = hol;
      if (!allowed(d)) b.disabled = true;
      b.addEventListener('click', function () { pick(d); });
      grid.appendChild(b);
    })(add(start, i), i % 7);
    grid.addEventListener('wheel', function (e) {       /* 回すと月が送れる。細かい揺れでは動かさない */
      e.preventDefault();
      var now = Date.now(), going = c.wheelAt && now - c.wheelAt < 160;   /* 指を離した後も届く回転は、同じ1回として数える */
      c.wheelAt = now;
      if (going || Math.abs(e.deltaY) < 4) return;
      step(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    swipe(grid);
    r.appendChild(grid);
    /* 印の説明と、ひとこと */
    var keys = Object.keys(marks).filter(function (k) { return k >= start && k <= add(start, 41); }).map(function (k) { return marks[k]; });
    if (keys.length || rg || o.note || o.lines) {
      var foot = h('div', 'dp-foot');
      if (keys.indexOf('do') >= 0) { var a = h('span', 'dp-lg do'); a.appendChild(h('i')); a.appendChild(document.createTextNode('実施予定')); foot.appendChild(a); }
      if (rg) { var g = h('span', 'dp-lg in'); g.appendChild(h('i')); g.appendChild(document.createTextNode('期間')); foot.appendChild(g); }
      if (keys.indexOf('due') >= 0) { var e2 = h('span', 'dp-lg due'); e2.appendChild(h('i')); e2.appendChild(document.createTextNode('期限')); foot.appendChild(e2); }
      if (o.lines) { var l1 = h('span', 'dp-lg ln'); l1.appendChild(h('i')); l1.appendChild(document.createTextNode('自分のタスクがある日')); foot.appendChild(l1); var l2 = h('span', 'dp-lg ln over'); l2.appendChild(h('i')); l2.appendChild(document.createTextNode('はみ出し')); foot.appendChild(l2); }
      if (o.note) foot.appendChild(h('span', 'dp-note', o.note));
      r.appendChild(foot);
    }
  }
  function monthsGrid(y, sel, t) {
    var g = h('div', 'dp-months');
    for (var m = 0; m < 12; m++) (function (m) {
      var key = y + '-' + pad(m + 1);
      var b = btn('dp-m' + (key === t.slice(0, 7) ? ' today' : '') + (sel && key === sel.slice(0, 7) ? ' on' : '') + (key === cur.ym ? ' cur' : ''), (m + 1) + '月', y + '年' + (m + 1) + '月');
      b.addEventListener('click', function () { cur.ym = key; cur.focus = key + '-01'; cur.mode = 'days'; draw(); focusDay(); });
      g.appendChild(b);
    })(m);
    return g;
  }
  function step(n) {
    var c = cur, keep = document.activeElement && c.root.contains(document.activeElement) ? document.activeElement.className : '';
    c.focus = addM(c.focus.slice(0, 7) === c.ym ? c.focus : c.ym + '-01', n);
    c.ym = c.focus.slice(0, 7);
    draw();
    if (/dp-d\b/.test(keep)) focusDay();
    else if (/dp-arrow/.test(keep)) { var a = c.root.querySelectorAll('.dp-arrow')[n > 0 ? 1 : 0]; if (a) a.focus(); }
  }
  function focusDay() { var b = cur && cur.root.querySelector('.dp-d[tabindex="0"]'); if (b) b.focus({ preventScroll: true }); }
  function swipe(node) {
    var x0 = null, y0 = 0;
    node.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    node.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  function onKey(e) {
    if (!cur) return;
    var c = cur, k = e.key;
    if (k === 'Escape') { if (e.isComposing || e.keyCode === 229) return; e.preventDefault(); e.stopPropagation(); close(); return; }
    if (k === 'Tab') { trap(e); return; }
    if (c.kind !== 'cal' || c.mode !== 'days') { if (k !== 'Enter' && k !== ' ') e.stopPropagation(); return; }
    var on = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('dp-d');
    var move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[k];
    var to = null;
    if (move && on) to = add(c.focus, move);
    else if (k === 'PageUp') to = addM(c.focus, e.shiftKey ? -12 : -1);
    else if (k === 'PageDown') to = addM(c.focus, e.shiftKey ? 12 : 1);
    else if (k === 'Home' && on) to = add(c.focus, -((dow(c.focus) + 6) % 7));
    else if (k === 'End' && on) to = add(c.focus, 6 - ((dow(c.focus) + 6) % 7));
    else if ((k === 't' || k === 'T') && !e.metaKey && !e.ctrlKey) to = today();
    if (to) {
      e.preventDefault(); e.stopPropagation();
      if (c.o.min && to < c.o.min) to = c.o.min;
      if (c.o.max && to > c.o.max) to = c.o.max;
      c.focus = to; c.ym = to.slice(0, 7);
      draw(); focusDay();
      return;
    }
    if (k !== 'Enter' && k !== ' ') e.stopPropagation();   /* 下の画面のキー操作（Enter で保存 など）を動かさない */
  }
  function trap(e) {                                    /* Tab は板の中だけを回る */
    var f = Array.prototype.filter.call(cur.root.querySelectorAll('button:not([disabled]), input'), function (x) { return x.tabIndex >= 0 && x.getClientRects().length; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    e.stopPropagation();
    if (!cur.root.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }

  /* ---- 時刻 ---- */
  function hm(v) { var m = String(v || '').match(/^(\d\d?):(\d\d)$/); return m ? [+m[1], +m[2]] : null; }
  function hmStr(a) { return pad(a[0]) + ':' + pad(a[1]); }
  function openTime(o) {
    o = o || {};
    var c = mount('time', o, (o.title || '時刻') + 'を選ぶ');
    c.t = hm(o.value);
    drawTime(); place();
    var f = c.root.querySelector('.dp-h.on, .dp-pd.on') || c.root.querySelector('.dp-pd, .dp-h');
    if (f) f.focus({ preventScroll: true });
  }
  function drawTime() {
    var c = cur, o = c.o, r = c.root;
    r.textContent = '';
    c.pm = null;                                        /* 時より先に押した分（時を押すまで決めない） */
    var head = h('div', 'dp-head');
    head.appendChild(h('b', 'dp-title', o.title || '時刻'));
    var now = h('span', 'dp-now'); head.appendChild(now);
    var nb = btn('dp-q none dp-notime', '時刻なしにする', '時刻を消す'); nb.addEventListener('click', function () { set(null, true); });
    if (o.clear !== false) head.appendChild(nb);
    var shut = btn('dp-shut', '', 'とじる'); shut.innerHTML = ICON.x; shut.addEventListener('click', function () { close(); });
    head.appendChild(shut);
    r.appendChild(head);
    function same(a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; }
    function paint() {                                  /* 板は作り直さない（押している途中のボタンを消さないため）。印だけ付けかえる */
      var t = c.t;
      now.textContent = t ? hmStr(t) : c.pm != null ? '時を選んでください' : '時刻なし';
      now.className = 'dp-now' + (t ? '' : ' none');
      nb.hidden = !t;
      Array.prototype.forEach.call(r.querySelectorAll('[data-k]'), function (b) {
        var k = b.dataset.k, n = +k.slice(1);
        b.classList.toggle('on', k.charAt(0) === 'p' ? same(t, b._a) : k.charAt(0) === 'h' ? !!t && t[0] === n : t ? t[1] === n : c.pm === n);
      });
      if (document.activeElement !== inp) { inp.value = t ? hmStr(t) : ''; bad(''); }
    }
    function set(a, done) {
      c.t = a; c.pm = null;
      if (o.onPick) o.onPick(a ? hmStr(a) : '');
      if (done) close(); else paint();
    }
    /* 校時から選ぶ（その校時の始まりの時刻が入る） */
    var P = typeof PERIOD_MIN !== 'undefined' && PERIOD_MIN ? PERIOD_MIN : [];
    if (P.length && o.periods !== false) {
      r.appendChild(h('div', 'dp-sub', '校時から'));
      var pr = h('div', 'dp-periods');
      P.forEach(function (min, i) {
        var a = [Math.floor(min / 60), min % 60];
        var b = btn('dp-pd', null, (i + 1) + '校時 ' + hmStr(a));
        b.dataset.k = 'p' + i; b._a = a;
        b.appendChild(h('span', null, (i + 1) + '校時')); b.appendChild(h('small', null, a[0] + ':' + pad(a[1])));
        b.addEventListener('click', function () { set(a, true); });
        pr.appendChild(b);
      });
      r.appendChild(pr);
    }
    r.appendChild(h('div', 'dp-sub', '時'));
    var hg = h('div', 'dp-hours');
    for (var x = 6; x <= 21; x++) (function (x) {
      var b = btn('dp-h', String(x), x + '時');
      b.dataset.k = 'h' + x;
      b.addEventListener('click', function () { set([x, c.t ? c.t[1] : c.pm != null ? c.pm : 0]); });
      hg.appendChild(b);
    })(x);
    r.appendChild(hg);
    r.appendChild(h('div', 'dp-sub', '分'));
    var mg = h('div', 'dp-mins');
    for (var m = 0; m < 60; m += 5) (function (m) {
      var b = btn('dp-mi', pad(m), m + '分');
      b.dataset.k = 'm' + m;
      b.addEventListener('click', function () { if (c.t) set([c.t[0], m], true); else { c.pm = m; paint(); } });
      mg.appendChild(b);
    })(m);
    r.appendChild(mg);
    /* 5分きざみに無い時刻や、朝早く・夜おそくは、じかに打てる */
    var foot = h('div', 'dp-tfoot');
    var lab = h('label', 'dp-type'); lab.appendChild(h('span', null, 'じかに入れる'));
    var inp = h('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.placeholder = '例 13:42'; inp.maxLength = 5;
    inp.setAttribute('aria-label', '時刻をじかに入れる');
    var warn = h('div', 'dp-bad'); warn.setAttribute('aria-live', 'polite'); warn.hidden = true;
    function bad(text) { inp.classList.toggle('bad', !!text); warn.textContent = text; warn.hidden = !text; }
    function typed() {                                  /* 打った字を読む。読めたら入れる。true＝そのまま閉じてよい */
      var s = inp.value.replace(/[：.]/g, ':').replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 65248); }).trim();
      if (/^\d{1,2}$/.test(s)) s = s + ':00';
      else if (/^\d{3,4}$/.test(s)) s = s.slice(0, -2) + ':' + s.slice(-2);
      var a = hm(s);
      if (!s) { if (c.t) set(null); bad(''); return true; }
      if (!a || a[0] > 23 || a[1] > 59) { bad('「13:42」や「1342」のように入れてください。'); return false; }
      bad(''); if (!same(a, c.t)) set(a); inp.value = hmStr(a);
      return true;
    }
    inp.addEventListener('change', typed);
    inp.addEventListener('input', function () { if (inp.classList.contains('bad')) bad(''); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (typed()) close(); } });
    lab.appendChild(inp); foot.appendChild(lab);
    var ok = btn('dp-ok', '決める', '決める'); ok.addEventListener('click', function () { if (typed()) close(); else inp.focus(); });
    foot.appendChild(ok);
    r.appendChild(foot);
    r.appendChild(warn);
    if (o.note) r.appendChild(h('div', 'dp-foot')).appendChild(h('span', 'dp-note', o.note));
    paint();
  }

  /* ---- 入力欄 ----
     見た目はボタン。el.value で値を読み書きでき、変わったら change が飛ぶ（ブラウザの input と同じ使い方） */
  function makeField(kind, o) {
    o = o || {};
    var box = h('span', 'dp-field dp-f-' + kind + (o.cls ? ' ' + o.cls : ''));
    var b = btn('dp-fb', null, o.label);
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    var ic = h('i', 'dp-fi'); ic.innerHTML = ICON[o.icon || (kind === 'time' ? 'clock' : 'cal')];
    var tx = h('span', 'dp-ft'), sub = h('small', 'dp-fs');
    var fw = h('span', 'dp-fw'); fw.appendChild(tx); fw.appendChild(sub);
    b.appendChild(ic); b.appendChild(fw);
    var x = btn('dp-fx', '', (o.label || '') + 'を消す'); x.innerHTML = ICON.x; x.title = (o.label || '') + 'を消す';
    box.appendChild(b); if (o.clear !== false) box.appendChild(x);
    var val = '';
    function show() {
      var has = !!val;
      box.classList.toggle('empty', !has);
      var st = o.state ? o.state(val) || '' : '';
      if (o.state) box.dataset.state = st;
      tx.textContent = has ? (kind === 'time' ? val : fmt(val, !!st)) : (o.placeholder || (kind === 'time' ? '時刻なし' : '日付なし'));   /* 知らせ（過ぎた・もうすぐ）があるときは日付を短くして、知らせを必ず見せる */
      sub.textContent = has && kind === 'date' && o.rel !== false ? (o.relText ? o.relText(val) : rel(val)) : '';
      x.hidden = !has;
      b.setAttribute('aria-label', (o.label || '') + ' ' + (has ? tx.textContent : (o.placeholder || 'なし')) + '（押すと選べます）');
    }
    function set(v, fire) {
      v = v || '';
      if (kind === 'time' && v) { var a = hm(v); v = a ? hmStr(a) : ''; }
      if (v === val) { show(); return; }
      val = v; show();
      if (fire) { box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    Object.defineProperty(box, 'value', { get: function () { return val; }, set: function (v) { set(v, false); } });
    box.focus = function () { b.focus(); };
    box.refresh = show;
    box.open = function () {
      var ctx = o.ctx ? o.ctx() || {} : {};
      var base = { anchor: b, value: val, title: o.label, clear: o.clear !== false, clearLabel: o.clearLabel, relText: o.relText, state: o.state, onPick: function (v) { set(v, true); } };
      Object.keys(ctx).forEach(function (k) { base[k] = ctx[k]; });
      if (kind === 'time') openTime(base); else open(base);
    };
    b.addEventListener('click', function () { box.open(); });
    b.addEventListener('keydown', function (e) { if ((e.key === 'Backspace' || e.key === 'Delete') && val && o.clear !== false) { e.preventDefault(); set('', true); } });
    x.addEventListener('click', function () { set('', true); b.focus(); });
    set(o.value || '', false); show();
    return box;
  }

  window.DP = {
    open: open, openTime: openTime, close: function () { close(); },
    field: function (o) { return makeField('date', o); },
    timeField: function (o) { return makeField('time', o); },
    fmt: fmt, rel: rel, diff: diff, isOpen: function () { return !!cur; }, icon: ICON
  };
})();
