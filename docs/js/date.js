/* ==========================================================================
   3. 日付ユーティリティ（TZ 固定。ISO 文字列パース禁止のルールを守る）
   ========================================================================== */
/* 土日帯・リンク集のダミー（file:// 検証用） */
var DUMMY_WEEKEND = [
  { id:'ng-w1', name:'バレー部 練習試合', date:'2026-09-05', time:'9:00',
    periodLabels:['部活'], grade:'部活', place:['体育館'], memo:'' },
  { id:'ng-w2', name:'町民運動会', date:'2026-09-06', time:null,
    periodLabels:['行事'], grade:'その他', place:['グラウンド'], memo:'' }
];
var DUMMY_LINKS = [
  { id:'lk-01', name:'週の時間割', url:'https://www.notion.so/', kind:'仕事', memo:'', order:1 },
  { id:'lk-02', name:'出席簿スプレッドシート', url:'https://docs.google.com/spreadsheets/', kind:'仕事', memo:'毎朝', order:2 },
  { id:'lk-03', name:'家計簿', url:'https://www.notion.so/', kind:'プライベート', memo:'', order:3 },
  { id:'lk-04', name:'GAS エディタ', url:'https://script.google.com/', kind:'ツール', memo:'', order:null }
];
var QUICK_LINKS_DB_URL = 'https://www.notion.so/de46b30dba46422bb78efb1aa27a6623';

/* 校内コマDB（学校全体表示）のダミー（2026-09-09 新設）。実データ投入は別ワークフロー進行中のため
   実機では0件が多い想定。モックは 2026-08-31 週だけデータを持たせ、他の週は空配列（0件表示）を検証する。
   学年・クラスは固定4種ではなく、実データにある値だけ動的にセクション化される（1年/2年/3年に加えて
   「とびのこ１」のような固定リストに無い値も来る想定を再現） */
/* リレーション先のページ名（GAS では getWeek が relationTitles で返すもの。2026-09-09） */
var DUMMY_REL_TITLES = {
  'rel-doc': { title: '科学作品展 実施要項', url: 'https://www.notion.so/' },
  'rel-pj':  { title: 'R8｜科学作品展',     url: 'https://www.notion.so/' }
};

var DUMMY_SCHOOLWIDE = {
  '2026-08-31': {
    weekStart: '2026-08-31',
    relationTitles: DUMMY_REL_TITLES,   /* 学校全体のリレーションリンク検証用（2026-09-10） */
    items: [
      { date:'2026-08-31', period:'1校時', grade:'1年',      subject:'国' },
      { date:'2026-08-31', period:'2校時', grade:'1年',      subject:'数' },
      { date:'2026-08-31', period:'1校時', grade:'2年',      subject:'社',
        relations:[ { id:'rel-doc', kind:'書類' } ] },
      { date:'2026-08-31', period:'3校時', grade:'2年',      subject:'理' },
      { date:'2026-08-31', period:'1校時', grade:'3年',      subject:'英' },
      { date:'2026-09-01', period:'2校時', grade:'1年',      subject:'体' },
      { date:'2026-09-01', period:'4校時', grade:'3年',      subject:'理',
        relations:[ { id:'rel-doc', kind:'書類' }, { id:'rel-pj', kind:'PJ' }, { id:'rel-none', kind:'自分' } ] },
      { date:'2026-09-02', period:'1校時', grade:'とびのこ１', subject:'国' },
      { date:'2026-09-02', period:'2校時', grade:'とびのこ１', subject:'算' },
      { date:'2026-09-03', period:'5校時', grade:'2年',      subject:'音' },
      { date:'2026-09-04', period:'6校時', grade:'3年',      subject:'総' }
    ]
  }
  /* それ以外の週は Store.getSchoolWide のフォールバックで items:[] を返す
     → 「校内コマDBにまだ登録がありません」表示の検証用 */
};

function jstTodayString() {
  /* toISOString() は UTC なので朝9時前に前日を返す。Intl で JST 固定。 */
  /* 書式オブジェクトは作るのが重い（1回約8ms）ので使い回す（2026-11-17） */
  return (jstTodayString._f || (jstTodayString._f = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }))).format(new Date());
}
function jstNowMinutes() {
  var at = !IS_GAS && location.search.match(/[?&]at=(\d\d?):(\d\d)/);   /* 見本だけ */
  if (at) return (+at[1]) * 60 + (+at[2]);
  var p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false })
    .format(new Date()).split(':');
  return (+p[0]) * 60 + (+p[1]);
}
/* "YYYY-MM-DD" の加減算。Date.UTC で組んで UTC のまま読み戻すので TZ の影響を受けない */
function addDays(ymd, n) {
  var a = ymd.split('-');
  var t = Date.UTC(+a[0], +a[1] - 1, +a[2]) + n * 86400000;
  var d = new Date(t);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
function dowOf(ymd) {  /* 0=日 … 6=土 */
  var a = ymd.split('-');
  return new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])).getUTCDay();
}
/* 週の決定: 月曜始まり。土日は【翌週月曜】に丸める（日曜夜は翌週準備を見るのが実運用） */
function mondayOf(ymd) {
  var dw = dowOf(ymd);
  if (dw === 0) return addDays(ymd, 1);        /* 日 → 翌月曜 */
  if (dw === 6) return addDays(ymd, 2);        /* 土 → 翌月曜 */
  return addDays(ymd, -(dw - 1));
}
function md(ymd)   { var a = ymd.split('-'); return (+a[1]) + '/' + (+a[2]); }
var DOW_LABELS = ['日','月','火','水','木','金','土'];
/* ★2026-09-18: 以前は DAY_LABELS[dayIndexOf()]（月〜金のみ）で、土日を渡すと "(undefined)" になっていた。
   週と日付が独立して日ペインが土日も表示できるようになったので、7曜に対応させた */
function mdw(ymd)  { return md(ymd) + '(' + DOW_LABELS[dowOf(ymd)] + ')'; }
function dayIndexOf(ymd) { var dw = dowOf(ymd); return dw >= 1 && dw <= 5 ? dw - 1 : -1; }

