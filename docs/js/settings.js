/* ==== 設定パネル（2026-10-26）: 見た目・壁紙・演出・記録。選んだものは端末に覚える ==== */
var THEME_TILES = [
  { key: '',        name: 'Washi',   sub: '標準',               sw: 'linear-gradient(135deg,#EDF3F6,#C2D4E2)' },
  { key: 'journey', name: 'Journey', sub: '旅のメニュー',       sw: 'linear-gradient(135deg,#DCE8F2,#F3D9BC)' },
  { key: 'block',   name: 'Adventure', sub: 'ぼうけんのしょ',     sw: 'linear-gradient(135deg,#FFF3C4,#E8A21B)' },
  { key: 'cockpit', name: 'Cockpit', sub: 'モビルスーツ風',     sw: 'linear-gradient(135deg,#F7FBFF,#7FD0F0)' }
];
var settingsEl = null;
function closeSettings() {
  if (!settingsEl) return;
  if (settingsEl.parentNode) settingsEl.parentNode.removeChild(settingsEl);
  settingsEl = null;
}
function lookChanged() {
  dcApplyLook();
  withTransition(refresh);
  renderGauge();
  if (settingsEl) renderSettings();
}
function renderSettings() {
  var theme = document.documentElement.dataset.theme || '';
  var panel = settingsEl.querySelector('.dc-settings');
  panel.textContent = '';
  var head = el('div', 'set-head');
  head.appendChild(el('b', null, '設定'));
  var x = el('button', 'set-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', '閉じる');
  x.addEventListener('click', closeSettings);
  head.appendChild(x);
  panel.appendChild(head);

  function sec(title) { var h = el('h3', 'set-h', title); panel.appendChild(h); }

  sec('壁紙');
  if (!theme) {
    panel.appendChild(el('p', 'set-note', 'Washi は壁紙なし（上のバナーが壁紙の代わりです）。Journey / Cockpit を選ぶと壁紙を切り替えられます。'));
  } else {
    var cur = dcLs('dc.wall.' + theme) || DC_WALLS[theme][0].id;
    var wall = el('div', 'set-walls');
    function wbtn(id, name, bg) {
      var b = el('button', 'set-wall'); b.type = 'button';
      b.setAttribute('aria-pressed', String(cur === id));
      if (bg) b.style.backgroundImage = bg;
      b.appendChild(el('span', null, name));
      b.addEventListener('click', function () { dcLsSet('dc.wall.' + theme, id); lookChanged(); });
      return b;
    }
    DC_WALLS[theme].forEach(function (w) { wall.appendChild(wbtn(w.id, w.name, w.css)); });
    var custom = dcLs('dc.wall.custom');
    if (custom) wall.appendChild(wbtn('custom', '自分の画像', 'url("' + custom + '")'));
    var none = wbtn('none', 'なし', null); none.classList.add('is-none');
    wall.appendChild(none);
    panel.appendChild(wall);
    var up = el('label', 'set-up', '＋ 自分の画像を壁紙にする（この端末だけ）');
    var fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*';
    fi.addEventListener('change', function () {
      var f = fi.files && fi.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var im = new Image();
        im.onload = function () {
          var sc = Math.min(1, 1600 / im.width), c = document.createElement('canvas');
          c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          try {
            localStorage.setItem('dc.wall.custom', c.toDataURL('image/jpeg', .8));
            dcLsSet('dc.wall.' + theme, 'custom');
            lookChanged();
          } catch (e) { showToast('画像が大きすぎて保存できませんでした'); }
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
    up.appendChild(fi);
    panel.appendChild(up);
    sec('壁紙のぼかし');
    var bcur = dcLs('dc.blur') || '0', brow = el('div', 'set-walls');
    [['0', 'なし'], ['1', '弱'], ['2', '強']].forEach(function (o) {
      var bb = el('button', 'set-wall is-none'); bb.type = 'button';
      bb.setAttribute('aria-pressed', String(bcur === o[0]));
      bb.appendChild(el('span', null, o[1]));
      bb.addEventListener('click', function () { dcLsSet('dc.blur', o[0]); lookChanged(); });
      brow.appendChild(bb);
    });
    panel.appendChild(brow);
    panel.appendChild(el('p', 'set-note', '職場の画面で目立たせたくないときは「強」。この端末だけの設定です。'));
    panel.appendChild(el('p', 'set-note', '全端末で使いたい壁紙は、画像を themes フォルダに入れて Claude に頼んでください（一覧に追加します）。'));
  }

  sec('完了の演出');
  function toggle(label, key, onVal, offVal, def) {
    var l = el('label', 'set-tg');
    var cb = document.createElement('input'); cb.type = 'checkbox';
    var v = dcLs(key); cb.checked = (v == null ? def : v) === onVal;
    cb.addEventListener('change', function () { dcLsSet(key, cb.checked ? onVal : offVal); if (key === 'dc.sound' && cb.checked) playFx('done'); });
    l.appendChild(cb); l.appendChild(document.createTextNode(label));
    panel.appendChild(l);
  }
  toggle('完了のときの演出（COMPLETE など）', 'dc.fx', '1', '0', '1');
  toggle('効果音（完了のとき）', 'dc.sound', '1', '0', '0');
}
function openSettings() {
  if (settingsEl) { closeSettings(); return; }
  settingsEl = el('div', 'dc-settings-back');
  settingsEl.appendChild(el('div', 'dc-settings'));
  settingsEl.addEventListener('pointerdown', function (e) { if (e.target === settingsEl) closeSettings(); });
  document.body.appendChild(settingsEl);
  renderSettings();
}
$('#settings-btn').addEventListener('click', openSettings);
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSettings(); });
$('#gridmode-pc').addEventListener('click', onGridModeClick);
$('#gridmode-sp').addEventListener('click', onGridModeClick);

/* 区分フィルタ（2026-09-18）。Main は静的 HTML なので委任ハンドラ1本＋初期同期だけでよい */
function onKindFilterChange(e) {
  var cb = e.target.closest('input[type="checkbox"][data-kind]');
  if (!cb) return;
  setKindFilter(cb.dataset.kind, cb.checked);
}
$('#kindfilter-pc').addEventListener('change', onKindFilterChange);
$('#kindfilter-sp').addEventListener('change', onKindFilterChange);
syncKindFilterUI();

/* スワイプ（ライブラリなし）。画面端24pxは iOS エッジスワイプと競合するため無視 */
