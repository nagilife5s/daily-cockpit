/* Apps：自作アプリの入口（2026-12-30）。
   リンクを並べるだけ。データは読まないし、書かない。ほかのアプリの中身にも触らない。
   タブのボタン・画面・スタイルは、このファイルが自分で足す（index.html には <script> の1行だけ）。
   アプリを足す・外すときは、下の DC_APPS を直す。
   アイコンの絵は appicons/<icon>.png（184px の正方形。2026-12-30。元の絵は daily-cockpit/見本｜Appsアイコン）。icon がないアプリは mark の文字が出る。
   ★この一覧はだれでも読める場所に置かれる。アドレスを知られて困るものは入れない
     （入れてよいのは、だれでも開けるものか、開くのにログインが要るもの）。 */
(function () {
  'use strict';
  var SELF = document.currentScript;
  var ICON_VER = '?v=20261230i1';   /* アイコンの絵を差しかえたら上げる */

  /* lock: 'pass'＝合言葉 / 'key'＝パスキー / 'google'＝Googleログイン / ''＝だれでも開ける
     who : 'me'＝自分だけ / 'class'＝授業で生徒も使う / 'family'＝家族も使う */
  /* Universe と理科シミュレーションは SCIENCE DECK から開けるので、ここには出さない（2026-12-30 しんすけさん）。アプリ自体は残す */
  var DC_APPS = [
    { group: '理科の授業', items: [
      { name: 'SCIENCE DECK', use: '授業の教材の目次（スライド・ワークシート・フォーム）', url: 'https://rika-form.nagi-life-5s.workers.dev/admin', lock: 'pass', who: 'me', mark: 'SD', color: '#3E86AC', icon: 'sciencedeck' },
      { name: 'Qraft', use: 'クラス対戦のクイズとリカリア（先生は Google ログイン）', url: 'https://nagilife5s.github.io/qraft/', lock: '', who: 'class', mark: 'Q', color: '#7A6FB0', icon: 'qraft' },
      { name: 'Qraft の記録', use: 'おうちで練習の記録を見る', url: 'https://nagilife5s.github.io/qraft/records.html', lock: 'google', who: 'me', mark: 'Q記', color: '#7A6FB0', icon: 'qraft-records' }
    ] },
    { group: '自分と家族', items: [
      { name: 'Crate', use: '自分の音源と YouTube を聴くプレーヤー', url: 'https://crate.nagi-life-5s.workers.dev/', lock: 'pass', who: 'me', mark: 'C', color: '#B0566A', icon: 'crate' },
      { name: 'Sprout', use: '積立の将来額と取り崩しを見る', url: 'https://nagilife5s.github.io/sprout/', lock: '', who: 'family', mark: 'Sp', color: '#4E9A6B', icon: 'sprout' },
      { name: 'Sage', use: '電卓', url: 'https://nagilife5s.github.io/calculator/', lock: '', who: 'me', mark: 'Sg', color: '#A87F2E', icon: 'sage' },
      { name: '保育園日記', use: '子どもの日記を、日ごとに写真と読む', url: 'https://hoiku-diary.nagi-life-5s.workers.dev/', lock: 'pass', who: 'family', mark: '日', color: '#D08A4A', icon: 'hoiku' },
      { name: 'ミニゲーム', use: '子ども向けの学習ミニゲーム集', url: 'https://nagilife5s.github.io/kids-minigames/', lock: '', who: 'family', mark: '遊', color: '#D08A4A', icon: 'minigames' },
      { name: 'バレーボールボード', use: '部活の形（フォーメーション）のボード', url: 'https://nagilife5s.github.io/volleyball/', lock: '', who: 'class', mark: 'V', color: '#3E86AC', icon: 'volleyball' }
    ] },
    { group: 'しくみ', items: [
      { name: '全体像', use: 'うでまるとチームの全体像の図', url: 'https://cockpit.nagi-life-5s.workers.dev/zentai/', lock: 'key', who: 'me', mark: '全', color: '#223348', icon: 'zentai' },
      { name: 'データの実体', use: '日誌の保存先と控えの様子', url: 'https://cockpit.nagi-life-5s.workers.dev/data', lock: 'key', who: 'me', mark: 'D', color: '#52616E', icon: 'data' }
    ] }
  ];

  var LOCK = { pass: '合言葉', key: 'パスキー', google: 'Googleログイン', '': 'だれでも開ける' };
  var WHO = { 'class': '授業で使う', family: '家族も使う', me: '' };
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>';

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function card(a) {
    var c = mk('a', 'dapp-card');
    c.href = a.url; c.target = '_blank'; c.rel = 'noopener noreferrer';
    var m = mk('span', 'dapp-mark', a.mark);
    m.style.background = a.color;
    if (a.mark.length > 1) m.classList.add('sm');
    c.appendChild(m);
    if (a.icon) {
      /* 絵のアイコン（appicons/<名前>.png）。読めなかったら、下の文字の印がそのまま見える */
      var im = new Image();
      im.alt = ''; im.width = 46; im.height = 46; im.decoding = 'async';
      im.onload = function () { m.textContent = ''; m.classList.add('pic'); m.style.background = '#fff'; m.appendChild(im); };
      im.src = 'appicons/' + a.icon + '.png' + ICON_VER;
    }
    var b = mk('span', 'dapp-body');
    b.appendChild(mk('span', 'dapp-name', a.name));
    b.appendChild(mk('span', 'dapp-use', a.use));
    var t = mk('span', 'dapp-tags');
    t.appendChild(mk('span', 'dapp-tag' + (a.lock ? ' lock' : ' open'), LOCK[a.lock]));
    if (WHO[a.who]) t.appendChild(mk('span', 'dapp-tag who', WHO[a.who]));
    b.appendChild(t);
    c.appendChild(b);
    c.appendChild(mk('span', 'dapp-go', '↗'));
    c.setAttribute('aria-label', a.name + '（新しいタブで開く）');
    return c;
  }

  function render(root) {
    root.textContent = '';
    var head = mk('div', 'dapp-head');
    head.appendChild(mk('h2', 'dapp-title', 'Apps'));
    head.appendChild(mk('p', 'dapp-lead', '押すと、新しいタブで開きます。'));
    root.appendChild(head);
    DC_APPS.forEach(function (g) {
      var s = mk('section', 'dapp-sec');
      s.appendChild(mk('h3', 'dapp-group', g.group));
      var grid = mk('div', 'dapp-grid');
      g.items.forEach(function (a) { grid.appendChild(card(a)); });
      s.appendChild(grid);
      root.appendChild(s);
    });
  }

  function setup() {
    var tabs = document.getElementById('tabs'), shell = document.getElementById('shell');
    if (!tabs || !shell || document.getElementById('tab-apps')) return;

    var me = SELF || document.querySelector('script[src*="js/apps.js"]');
    var ver = me && me.src.indexOf('?') >= 0 ? me.src.slice(me.src.indexOf('?')) : '';
    var css = mk('link'); css.rel = 'stylesheet'; css.href = 'apps.css' + ver;
    document.head.appendChild(css);

    var btn = mk('button');
    btn.setAttribute('role', 'tab'); btn.dataset.mode = 'apps';
    btn.setAttribute('aria-selected', 'false'); btn.setAttribute('aria-controls', 'tab-apps');
    var ic = mk('span', 'hicon'); ic.innerHTML = ICON;
    btn.appendChild(ic);
    btn.appendChild(mk('span', 'tl', 'Apps'));
    var face = mk('img', 'tface'); face.src = 'chara/bukiya.jpg'; face.alt = ''; face.title = 'ブキヤさん'; face.width = 24; face.height = 24;
    btn.appendChild(face);
    tabs.appendChild(btn);

    var pane = mk('div', 'tab'); pane.id = 'tab-apps';
    var root = mk('div'); root.id = 'apps-root';
    pane.appendChild(root);
    var last = document.getElementById('tab-check');
    if (last && last.parentNode) last.parentNode.insertBefore(pane, last.nextSibling); else shell.appendChild(pane);
    render(root);
  }

  window.DC_APPS = DC_APPS;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
