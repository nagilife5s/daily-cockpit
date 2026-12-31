/* ==========================================================================
   Journal のタブ（前の Day のタブ）。
   2026-09-18 に Today（Setup / Close）として作り、2026-12-31 に Setup・Close・一覧をなくした
   （しんすけさんの決定。うでまるのアイテム330）。毎日の「完了にする」「この日を閉じる」はやめて、
     - 朝に見るもの（勤務・授業・⚠ の注意）は Main の上の帯（js/daybrief.js）
     - 出勤区分と部活の直しは「勤務を直す」小窓（js/daybrief.js）
     - タスクの見込みと実績の表は、その日の1ページ（js/daybrief.js の jdTasks）
   に移した。「セットアップ済」「クローズ済」は、画面からは書かない・読まない（保存先の項目は残してある）。
   ここに残すのは、ほかのファイルが使う部品だけ。
   ========================================================================== */
var SHUKKIN_OPTS = ['出勤', '出張', '年休', '特別休暇', '職免', '夏休', '弔休', '休み'];
var CLUB_OPTS = ['通常練習', '練習試合', '大会'];

/* input[type=time] の value は時も2桁の HH:MM でないと黙って空になる（起案書アプリで踏んだ罠）。
   サーバーは 'H:mm' で返してくるのでここで詰める */
function hhmm2(t) {
  if (!t) return '';
  var a = String(t).split(':');
  return ('0' + a[0]).slice(-2) + ':' + ('0' + a[1]).slice(-2);
}

/* state.mode は 'today' のまま（タブの名前だけ Journal に変えた。保存してある設定やほかのコードを動かさないため） */
function renderTodayTab() {
  var root = $('#journal-root');
  if (!root) return;
  root.hidden = false;
  renderJournalTab();
}

/* 土日・祝日・閉庁日・長い休み（表は js/gantt.js の DC_OFF） */
function dayOffInfo(d) {
  var o = window.DC_OFF || { holidays: {}, breaks: [], closed: [] };
  var w = new Date(d + 'T00:00:00Z').getUTCDay();
  var inR = function (list) { return (list || []).some(function (r) { return d >= r[0] && d <= r[1]; }); };
  return { weekend: w === 0 || w === 6, holiday: !!o.holidays[d], closed: inR(o.closed), brk: inR(o.breaks) };
}
