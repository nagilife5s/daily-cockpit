/* ==========================================================================
   2. ダミーデータ（weekStart キー辞書。無い週は空 week を合成）
   実データの汚れを再現: 複数校時またぎ / 非時限値の同居 / 時刻なし /
   同日行事3件 / 非連続校時 / 同一コマ衝突 / private / 休み / スカスカ
   ========================================================================== */
var DUMMY_WEEKS = {
  '2026-08-31': {
    weekStart: '2026-08-31',
    days: ['2026-08-31','2026-09-01','2026-09-02','2026-09-03','2026-09-04'],
    schedule: [
      { id:'ng-01', name:'理科【２年】⑤', date:'2026-08-31', time:'8:35',
        periodLabels:['1校時'], grade:'2年', place:['理科室'], memo:'',
        /* リレーション検証用（2026-09-09）。ページ名は relationTitles から引く。
           rel-x は「名前が取れなかった分」の検証（種別＋「Notion で開く」になる） */
        relations:[ { id:'rel-doc', kind:'書類' }, { id:'rel-pj', kind:'プロジェクト' }, { id:'rel-x', kind:'単元計画' } ] },
      { id:'ng-02', name:'２学期始業式', date:'2026-08-31', time:null,
        periodLabels:['行事'], grade:'全校', place:['体育館'], memo:'' },
      { id:'ng-03', name:'部活動集会', date:'2026-08-31', time:null,
        periodLabels:['行事','部活'], grade:'部活', place:[], memo:'' },

      { id:'ng-04', name:'理科【３年】⑥', date:'2026-09-01', time:'13:30',
        periodLabels:['5校時','6校時'], grade:'3年', place:['理科室'], memo:'実験: イオン' },
      { id:'ng-05', name:'市教研 理科部会', date:'2026-09-01', time:'13:00',
        periodLabels:['出張'], grade:'その他', place:['市民会館'], memo:'' },

      { id:'ng-06', name:'発育測定【1年】', date:'2026-09-02', time:'9:00',
        periodLabels:['行事'], grade:'1年', place:[], memo:'' },
      { id:'ng-07', name:'避難訓練', date:'2026-09-02', time:'10:40',
        periodLabels:['行事'], grade:'全校', place:['グラウンド'], memo:'' },
      { id:'ng-08', name:'専門委員会', date:'2026-09-02', time:null,
        periodLabels:['行事','放課後'], grade:'全校', place:[], memo:'' },
      { id:'ng-09', name:'理科【１年】③', date:'2026-09-02', time:'11:35',
        periodLabels:['4校時'], grade:'1年', place:['理科室'], memo:'' },
      { id:'ng-10', name:'研究授業参観', date:'2026-09-02', time:'11:35',
        periodLabels:['4校時'], grade:'その他', place:['2-A'], memo:'' },   /* ← 同一コマ衝突 */

      { id:'ng-11', name:'理科【とび】①', date:'2026-09-03', time:'8:35',
        periodLabels:['1校時'], grade:'とび', place:['とびのこ教室'], memo:'' },
      { id:'ng-12', name:'学力テスト監督', date:'2026-09-03', time:null,
        periodLabels:['4校時','6校時'], grade:'3年', place:[], memo:'' },   /* ← 非連続校時 */
      { id:'ng-13', name:'バレー部', date:'2026-09-03', time:'15:30',
        periodLabels:['部活','放課後'], grade:'部活', place:['体育館'], memo:'' },
      { id:'ng-14', name:'年休（午後）', date:'2026-09-03', time:null,
        periodLabels:['休み'], grade:'その他', place:[], memo:'' },

      { id:'ng-15', name:'理科【２年】⑥', date:'2026-09-04', time:'10:35',
        periodLabels:['3校時'], grade:'2年', place:['理科室'], memo:'' },
      { id:'ng-16', name:'進路面談【3年】', date:'2026-09-04', time:null,
        periodLabels:['進路'], grade:'3年', place:[], memo:'' },
      { id:'ng-17', name:'通院（皮膚科）', date:'2026-09-04', time:'18:00',
        periodLabels:['private'], grade:'その他', place:[], memo:'' },      /* ← 非表示の検証 */
      { id:'ng-18', name:'音楽【とびのこ】④', date:'2026-09-02', time:'11:35',
        periodLabels:['4校時'], grade:'とびのこ', place:[], memo:'', excluded:true }
      /* ← ng-18 は「関係なし」の検証用。ng-10（同じ4校時・2026-09-02）と重ならず、
         週グリッド・SP日送りリストどちらにも出ないことを確認する */
    ],
    tasks: [
      { id:'tk-01', name:'実験プリント印刷', date:'2026-09-01', period:3, status:'In Progress' }
    ],
    journal: {
      '2026-08-31': { nichoku:'3年A組 田中・佐藤', renraku:'職員会議 16:00〜 / 週報提出は木曜まで',
        kyushoku:'○ごはん ☆さばのコチュジャンやき □さつまいものきんぴら □チンゲンサイのスープ 793kcal ※人気メニューリレー（みどり養護学校）／あおば市・みなみ郡・みどり養護学校',
        tsuin:'09/28 (月) 17:00 歯医者 次回検診（診察券番号:4530）\n09/29 (火) 13:05 ゴリラクリニック 広島院（脱毛・AGA）（平日ヒゲ3部位 6回中2回目）\n12/07 (月) 17:30 たかせ内科 次回受診',
        donnahi:'二百十日。台風シーズンの始まり。', cheerup:'2学期スタート。飛ばさず、まず1週間のリズムを取り戻そう。',
        /* Today タブ（2026-09-18）。通常の勤務日・朝のセットアップ済み・夜は未クローズ */
        gyouji:'始業式', shucchou:'', kyuka:'', kyukaKanri:'', gakki:'２学期',
        shukkin:['出勤'], gtdfb:'', setupDone:true, closeDone:false,
        club:null, clubStart:null, clubEnd:null },
      '2026-09-01': { nichoku:'3年A組 山口・渡辺', renraku:'午後は市教研のため出張',
        kyushoku:'コッペパン・ポークビーンズ・海藻サラダ・牛乳', tsuin:'',
        donnahi:'防災の日。関東大震災から103年。', cheerup:'出張の日こそ準備が効く。荷物は朝のうちに。' },
      '2026-09-02': { nichoku:'3年A組 小林・加藤', renraku:'避難訓練 10:40〜 / 上履きのまま集合',
        kyushoku:'ごはん・鯖の味噌煮・切干大根・すまし汁・牛乳', tsuin:'',
        donnahi:'宝くじの日。', cheerup:'行事が多い日。1つずつ、目の前だけ見て。' },
      '2026-09-03': { nichoku:'3年A組 吉田・松本', renraku:'学力テスト実施日 / 午後は年休',
        kyushoku:'麦ごはん・カレーライス・福神漬け・フルーツポンチ・牛乳', tsuin:'歯科 17:30（○○歯科）',
        donnahi:'ドラえもんの誕生日。\n⚠️ 休暇の食い違い: Daily Journaling は「年休PM2h00m」だが、休暇管理簿に 9/3 の記録がありません。\n提案: 期限が未設定のタスクが2件あります。',
        cheerup:'午後は休み。午前に集中して、あとは委ねる。',
        /* Today タブ: 半日年休（出勤と年休の両方が入る）＋ 休暇管理簿との食い違い＋GTDフィードバックあり */
        gyouji:'学力テスト', shucchou:'', kyuka:'山野（年休PM）', kyukaKanri:'山野: 年休PM3h00m（13:40〜16:40）', gakki:'２学期',
        shukkin:['出勤','年休'],
        gtdfb:'【完了】\n・学力テストの監督をする（見込み90分 / 実績95分）\n【途中・未着手】\n・理科の小テストを作る（In Progress）\n【所見】\n・見込み合計120分に対し実績143分。\n・見込み時間が未入力のタスクが1件。',
        setupDone:true, closeDone:false,
        club:null, clubStart:null, clubEnd:null }
      /* 2026-09-04 は意図的に欠落 — setup-chan 未実行日の表示を検証 */
    },
    kokoroe: '目の前の一兎を丁寧に。積むのは記録、残すのは仕組み。'
  },
  /* 翌週（2026-09-18 追加）。目的は3つ:
     ①週と日付を独立させたことの検証（週送りで日が動かない・日送りで週が動かない）
     ②またぎ行事（職場体験＝1〜6校時）の横にタスクを置けること
     ③同じ校時に授業とタスクが来たときに左右へ分かれること */
  '2026-09-07': {
    weekStart: '2026-09-07',
    days: ['2026-09-07','2026-09-08','2026-09-09','2026-09-10','2026-09-11'],
    schedule: [
      { id:'ng-20', name:'理科【１年】④', date:'2026-09-07', time:'8:35',
        periodLabels:['1校時'], grade:'1年', place:['理科室'], memo:'' },
      { id:'ng-21', name:'３年生職場体験', date:'2026-09-08', time:null,
        periodLabels:['1校時','2校時','3校時','4校時','5校時','6校時'], grade:'3年',
        place:['各事業所'], summary:'各事業所で終日', memo:'巡回の順路は別紙' },
      { id:'ng-22', name:'理科【２年】⑦', date:'2026-09-09', time:'9:35',
        periodLabels:['2校時'], grade:'2年', place:['理科室'], memo:'' },
      { id:'ng-23', name:'職員会議', date:'2026-09-10', time:null,
        periodLabels:['行事','放課後'], grade:'全校', place:['会議室'], memo:'' }
    ],
    tasks: [
      { id:'tk-20', name:'出席簿の点検',               date:'2026-09-08', period:3, status:'Not Started' },
      { id:'tk-21', name:'職場体験の記録を写真で撮る', date:'2026-09-08', period:5, status:'Not Started' },
      { id:'tk-22', name:'理科室の薬品台帳を書く',     date:'2026-09-09', period:2, status:'Not Started' }
    ],
    journal: {
      '2026-09-08': { nichoku:'3年B組 中村・斉藤', renraku:'職場体験 巡回の出発は 9:00',
        kyushoku:'（3年生は事業所で昼食）', tsuin:'',
        donnahi:'白露のころ。', cheerup:'巡回の合間に、溜まっている事務を1つだけ片付けよう。' }
    },
    kokoroe: '目の前の一兎を丁寧に。積むのは記録、残すのは仕組み。'
  },
  /* 今週（2026-09-18 追加・時間帯軸の検証用）。再現したいこと:
     ①短縮日課（9/15）: 時刻が標準からずれる。範囲（endTime）ありとなし
     ②変則日（9/16）: 行事＋1〜4校時を範囲で登録／時刻なしのコマ（点線・時刻未登録）／部活で17時超え＝レンジが伸びる
     ③終了未登録の出張が授業と重なる（9/17）＝横に割れて列が広がる／時刻なしの行事＝終日帯
     ④今日（9/18）: 現在線、授業とタスクが同じ校時、入力ミス（3校時なのに 14:30） */
  '2026-09-14': {
    weekStart: '2026-09-14',
    days: ['2026-09-14','2026-09-15','2026-09-16','2026-09-17','2026-09-18'],
    schedule: [
      { id:'ng-30', name:'理科【１年】⑤', date:'2026-09-14', time:'8:35', endTime:null,
        periodLabels:['1校時'], grade:'1年', place:['理科室'], summary:'密度の計算' },
      { id:'ng-31', name:'理科【３年】⑦', date:'2026-09-14', time:'10:35', endTime:null,
        periodLabels:['3校時'], grade:'3年', place:['理科室'], summary:'' },
      { id:'ng-44', name:'教育相談週間（〜9/18）', date:'2026-09-14', time:null, endTime:null,
        periodLabels:['行事'], grade:'全校', place:[], summary:'' },
      { id:'ng-45', name:'みどり養護学校 巡回相談', date:'2026-09-14', time:null, endTime:null,
        periodLabels:['出張'], grade:'その他', place:[], summary:'' },
      { id:'ng-50', name:'職場体験TEL打ち合わせ', date:'2026-09-14', time:null, endTime:null,
        periodLabels:['行事'], grade:'3年', place:[], summary:'' },
      { id:'ng-51', name:'教育相談事前アンケート（期限）', date:'2026-09-14', time:null, endTime:null,
        periodLabels:['行事'], grade:'全校', place:[], summary:'' },

      { id:'ng-32', name:'理科【２年】⑧', date:'2026-09-15', time:'9:30', endTime:'10:15',
        periodLabels:['2校時'], grade:'2年', place:['理科室'], summary:'短縮日課' },
      { id:'ng-33', name:'理科【３年】⑧', date:'2026-09-15', time:'11:20', endTime:null,
        periodLabels:['4校時'], grade:'3年', place:['3-A'], summary:'' },
      { id:'ng-34', name:'校内研修', date:'2026-09-15', time:'15:00', endTime:'16:30',
        periodLabels:['行事'], grade:'全校', place:['図書室'], summary:'' },

      { id:'ng-35', name:'体育祭予行', date:'2026-09-16', time:'8:40', endTime:'12:10',
        periodLabels:['行事','1校時','2校時','3校時','4校時'], grade:'全校', place:['グラウンド'], summary:'' },
      { id:'ng-36', name:'理科【１年】⑥', date:'2026-09-16', time:null, endTime:null,
        periodLabels:['6校時'], grade:'1年', place:['理科室'], summary:'' },   /* ← 時刻なし */
      { id:'ng-37', name:'バレー部', date:'2026-09-16', time:'16:00', endTime:'18:00',
        periodLabels:['部活'], grade:'部活', place:['体育館'], summary:'' },

      { id:'ng-38', name:'理科【２年】⑨', date:'2026-09-17', time:'13:30', endTime:null,
        periodLabels:['5校時','6校時'], grade:'2年', place:['理科室'], summary:'実験: 電流' },
      { id:'ng-39', name:'学年会', date:'2026-09-17', time:null, endTime:null,
        periodLabels:['行事'], grade:'3年', place:[], summary:'' },
      { id:'ng-40', name:'教育事務所 訪問', date:'2026-09-17', time:'14:00', endTime:null,
        periodLabels:['出張'], grade:'その他', place:['あおば'], summary:'' },   /* ← 終了未登録 */

      { id:'ng-41', name:'理科【３年】⑨', date:'2026-09-18', time:'8:35', endTime:null,
        periodLabels:['1校時'], grade:'3年', place:['理科室'], summary:'' },
      { id:'ng-42', name:'理科【１年】⑦', date:'2026-09-18', time:'11:35', endTime:null,
        periodLabels:['4校時'], grade:'1年', place:['理科室'], summary:'' },
      { id:'ng-43', name:'道徳【３年】', date:'2026-09-18', time:'14:30', endTime:null,
        periodLabels:['3校時'], grade:'3年', place:['3-A'], summary:'' },      /* ← 入力ミス（3校時なのに 14:30） */
      /* 2026-09-18 追加（重なりの並べ方の検証。本人スクショの再現）:
         長い予定の終わり際に後から始まる予定／少しずれて始まる部活と面談 → 横に割らず字下げして重ねる */
      { id:'ng-46', name:'３年生職場体験', date:'2026-09-17', time:null, endTime:null,
        periodLabels:['行事','1校時','2校時','3校時','4校時'], grade:'3年', place:['各事業所'], summary:'' },
      { id:'ng-47', name:'あおば東高校 第2回学校説明会', date:'2026-09-17', time:'11:50', endTime:'12:40',
        periodLabels:['出張'], grade:'その他', place:[], summary:'' },
      { id:'ng-48', name:'バレー部練習（〜17:30）', date:'2026-09-18', time:'16:00', endTime:'17:30',
        periodLabels:['部活'], grade:'部活', place:['体育館'], summary:'' },
      { id:'ng-49', name:'みなみ高｜部活動紹介面談', date:'2026-09-18', time:'16:30', endTime:'17:00',
        periodLabels:['行事'], grade:'その他', place:[], summary:'' }
    ],
    tasks: [
      { id:'tk-30', name:'体育祭の係分担を確認する', date:'2026-09-15', period:3, status:'Not Started' },
      { id:'tk-31', name:'教材研究（電流）',         date:'2026-09-17', period:3, status:'Not Started' },
      { id:'tk-32', name:'小テストの採点',           date:'2026-09-18', period:2, status:'Not Started' },
      { id:'tk-33', name:'薬品の発注メモ',           date:'2026-09-18', period:4, status:'Not Started' }
    ],
    journal: {
      '2026-09-18': { nichoku:'3年A組 田中・佐藤', renraku:'', kyushoku:'', tsuin:'',
        donnahi:'', cheerup:'' }
    },
    kokoroe: '目の前の一兎を丁寧に。積むのは記録、残すのは仕組み。'
  }
};

/* DB_TASK のダミー（タスクタブ・今日のタスク欄用）。実DBの構造を反映:
     date=実施予定日 / period=校時割り当て / deadline=期限 /
     kind=タスク種別（▶次に取るべき行動リスト・💡いつかやる・☎連絡待ち・📃資料・🗑ゴミ箱・null）/
     mikomi=だいたい見込み時間（分）
   Notion 側の運用（Daily Journaling GTD セクションのビュー定義そのまま）:
     INBOX＝実施予定日が空の未完了 / 積み残し＝実施予定日が過去の未完了（adjust-today対象）
   ▶️開始/✅完了ボタン → 開始日時/終了日時/実績時間は実績用。予定に流用しない。
   Phase 2 の本実装では週 payload と同じサーバー整形層から出す */
var DUMMY_TASKS = [
  /* 今日（8/31想定週の月曜）に割り当て済み。
     startedAt=進行中セッションの開始時刻(ms) / spentMin=累積実績(分)
     ※「中断」status と累積実績は【モック先行】。良ければ Notion 側の
       DB_TASK に status「中断」＋ number「累積実績(分)」を追加する */
  { id:'tk-01', name:'実験プリント印刷',            status:'In Progress', date:'2026-09-01', period:3,    deadline:'2026-09-02', kind:'▶次に取るべき行動リスト', mikomi:20, spentMin:0, startedAt: Date.now() - 8 * 60000 },
  { id:'tk-02', name:'職場体験のデータを揃える',    status:'Not Started', date:'2026-08-31', period:null, deadline:null,         kind:'▶次に取るべき行動リスト', mikomi:45, projectIds:['pj-01'], dateEnd:'2026-09-03' },
  { id:'tk-03', name:'給食の入力',                  status:'Not Started', date:'2026-08-31', period:null, deadline:null,         kind:'▶次に取るべき行動リスト', mikomi:5 },
  { id:'tk-04', name:'成績データ入力',              status:'Done',        date:'2026-08-31', period:null, deadline:null,         kind:'▶次に取るべき行動リスト', mikomi:30, spentMin:25, projectIds:['pj-01'] },
  /* 期間のあるタスク（タイムラインの棒を動かす試し用） */
  { id:'tk-r1', name:'体験先への依頼状を送る',      status:'Not Started', date:'2026-09-02', dateEnd:'2026-09-08', period:null, deadline:'2026-09-11', kind:'▶次に取るべき行動リスト', mikomi:null, projectIds:['pj-01'] },
  { id:'tk-r2', name:'卒アルの原稿を校正する',      status:'Not Started', date:'2026-09-07', dateEnd:'2026-09-11', period:null, deadline:null,         kind:'▶次に取るべき行動リスト', mikomi:null, projectIds:['pj-05'] },
  { id:'tk-r3', name:'引っ越し業者を決める',        status:'Not Started', date:'2026-09-05', period:null, deadline:'2026-09-09', kind:'▶次に取るべき行動リスト', mikomi:null, projectIds:['pj-04'] },
  /* 積み残し（実施予定日が過去・未完了 → adjust-today 対象）。tk-05 は中断中 */
  { id:'tk-05', name:'理科室の片付けをする',        status:'中断',        date:'2026-08-29', period:null, deadline:null,         kind:'▶次に取るべき行動リスト', mikomi:360, spentMin:90, projectIds:['pj-02'] },
  { id:'tk-06', name:'職員会議の書類を取り込む',    status:'Not Started', date:'2026-08-28', period:null, deadline:'2026-08-27', kind:'▶次に取るべき行動リスト', mikomi:15 },
  /* INBOX（実施予定日が空の未完了） */
  { id:'tk-07', name:'kintone受領文書「理科教育研究会 会誌20号の送付」を確認する', status:'Not Started', date:null, period:null, deadline:'2026-09-01', kind:'▶次に取るべき行動リスト', mikomi:10 },
  { id:'tk-08', name:'科学作品展のチラシを配布する', status:'Not Started', date:null, period:null, deadline:null,               kind:'▶次に取るべき行動リスト', mikomi:null },
  { id:'tk-09', name:'地区大会の参加可否を事務局に回答する', status:'Not Started', date:null, period:null, deadline:'2026-09-30', kind:'☎連絡待ち', mikomi:null },
  { id:'tk-10', name:'こうさいかいの論文',          status:'Not Started', date:null, period:null, deadline:null,               kind:'💡いつかやる・たぶんやる', mikomi:null },
  { id:'tk-11', name:'無料AIデザインツール・制作物 | KAWAI DESIGN', status:'Not Started', date:null, period:null, deadline:null, kind:'📃資料', mikomi:null },
  { id:'tk-12', name:'マナー講座の講師への謝礼が出せるかどうか', status:'Not Started', date:null, period:null, deadline:null, kind:null, mikomi:null },
  /* 2026-09-18 追加。翌週（2026-09-07 週）に置いたタスク。
     tk-20/21 は職場体験（1〜6校時のまたぎ行事）の空き時間に置いたもの＝2列表示の検証、
     tk-22 は授業と同じ校時に置いたもの＝同一コマの重なりを左右に並べる検証 */
  { id:'tk-20', name:'出席簿の点検',                status:'Not Started', date:'2026-09-08', period:3, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:20 },
  { id:'tk-21', name:'職場体験の記録を写真で撮る',  status:'Not Started', date:'2026-09-08', period:5, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:15 },
  { id:'tk-22', name:'理科室の薬品台帳を書く',      status:'Not Started', date:'2026-09-09', period:2, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:30 },
  /* 2026-09-18 追加。今週（2026-09-14 週）＝時間帯軸の検証用 */
  { id:'tk-30', name:'体育祭の係分担を確認する',    status:'Not Started', date:'2026-09-15', period:3, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:15 },
  { id:'tk-31', name:'教材研究（電流）',            status:'Not Started', date:'2026-09-17', period:3, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:40 },
  { id:'tk-32', name:'小テストの採点',              status:'Not Started', date:'2026-09-18', period:2, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:30 },
  { id:'tk-33', name:'薬品の発注メモ',              status:'Not Started', date:'2026-09-18', period:4, deadline:null, kind:'▶次に取るべき行動リスト', mikomi:10 },
  /* 承認カードの見本（2026-12-22）。似たタスク・日付の食い違い・プロジェクトの案 */
  { id:'tk-40', name:'引越｜ガスの開栓を予約する',  status:'Not Started', date:null, period:null, deadline:null, kind:'▶次に取るべき行動リスト', projectIds:['pj-04'] },
  { id:'tk-41', name:'卒｜記念品の注文',            status:'Not Started', date:addDays(jstTodayString(), 3), period:null, deadline:null, kind:'▶次に取るべき行動リスト', projectIds:['pj-05'] },
  { id:'tk-42', name:'引越し業者の見積もりを複数取る', status:'Not Started', date:addDays(jstTodayString(), 1), period:null, deadline:null, kind:'▶次に取るべき行動リスト', projectIds:['pj-04'] }
];
if (IS_GAS) DUMMY_TASKS = [];   /* 実機ではダミーを出さない（週 payload の allTasks が来るまで空） */

/* DB_PROJECT のダミー（プロジェクトタブ用）。配下タスクは DUMMY_TASKS の
   projectIds から引く（GAS でも同じ経路。getWeek の allTasks に同梱される） */
var DUMMY_PROJECTS = [
  { id:'pj-04', name:'引っ越し', kind:'プライベート', status:'In Progress', importance:'⭐⭐⭐', url:'https://www.notion.so/', periodStart:null, periodEnd:null, goal:'', plan:'', naiyo:'' },
  { id:'pj-05', name:'卒業アルバム', kind:'仕事', status:'In Progress', importance:'⭐⭐⭐', url:'https://www.notion.so/', periodStart:null, periodEnd:null, goal:'', plan:'', naiyo:'' },
  { id:'pj-01', name:'職場体験の運営', kind:'仕事', status:'In Progress', importance:'⭐⭐⭐⭐',
    url:'https://www.notion.so/', periodStart:'2026-08-20', periodEnd:'2026-10-15',
    goal:'2年生全員が3日間の体験を無事故で終える', plan:'1. 事業所確定 → 2. 依頼状送付 → 3. 事前指導 → 4. 実施',
    naiyo:'2年生の職場体験。事業所18か所。' },
  { id:'pj-02', name:'理科室の環境整備', kind:'仕事', status:'Not Started', importance:'⭐⭐',
    url:'https://www.notion.so/', periodStart:null, periodEnd:null, goal:'', plan:'', naiyo:'薬品庫の整理と実験机の補修。' },
  { id:'pj-03', name:'資産形成2026', kind:'プライベート', status:'In Progress', importance:'⭐⭐⭐⭐⭐',
    url:'https://www.notion.so/', periodStart:'2026-01-01', periodEnd:'2026-12-31',
    goal:'現金比率を保ちつつ積立を継続する', plan:'', naiyo:'' }
];

/* 月タブのダミー追加分（DUMMY_WEEKS に無い週の行事・部活・休み・授業） */
var DUMMY_MONTH_EXTRA = [
  { id:'mx-1', name:'あおば高オープンハイスクール', date:'2026-09-05', time:'9:00', periodLabels:['行事'], grade:'3年', place:['あおば高校'], memo:'' },
  { id:'mx-2', name:'職員会議', date:'2026-09-07', time:'16:00', periodLabels:['放課後'], grade:'その他', place:[], memo:'' },
  { id:'mx-3', name:'新人大会（バレー）', date:'2026-09-12', time:null, periodLabels:['部活'], grade:'部活', place:['みなみ中'], memo:'' },
  { id:'mx-4', name:'中間テスト', date:'2026-09-17', time:null, periodLabels:['1校時','2校時','3校時'], grade:'全校', place:[], memo:'' },
  { id:'mx-5', name:'年休（終日）', date:'2026-09-24', time:null, periodLabels:['休み'], grade:'その他', place:[], memo:'' },
  { id:'mx-6', name:'進路説明会', date:'2026-09-18', time:'14:30', periodLabels:['6校時','進路'], grade:'3年', place:['体育館'], memo:'' },
  { id:'mx-7', name:'理科【２年】⑦', date:'2026-09-08', time:'8:35', periodLabels:['1校時'], grade:'2年', place:['理科室'], memo:'' },
  { id:'mx-8', name:'理科【１年】④', date:'2026-09-08', time:'10:35', periodLabels:['3校時'], grade:'1年', place:['理科室'], memo:'' }
];

/* 書類DB のダミー（Docs タブ用） */
var DUMMY_DOCS = [
  { id:'dc-01', name:'週報テンプレート', url:'https://www.notion.so/', memo:'毎週木曜までに提出',
    shinchoku:'R8 2学期分を運用中', deadline:null, jisshi:null,
    kinds:['学校予定・全体'], years:['R8'], files:['週報_R8.xlsx'], hinshutsu:true },
  { id:'dc-02', name:'科学作品展 実施要項', url:'https://www.notion.so/', memo:'出品目録は9/1〆切。1学級2点まで',
    shinchoku:'作品選定中', deadline:'2026-09-01', jisshi:'2026-09-20',
    kinds:['教科', '提出物'], years:['R8'], files:['実施要項.pdf', '出品目録.xlsx'], hinshutsu:true },
  { id:'dc-03', name:'職場体験 実施計画', url:'https://www.notion.so/', memo:'',
    shinchoku:'事業所確定済み', deadline:null, jisshi:'2026-10-08',
    kinds:['学校予定・全体'], years:['R8'], files:['実施計画.docx'], hinshutsu:true },
  { id:'dc-04', name:'旅費関係書類（出張精算）', url:'https://www.notion.so/', memo:'様式は事務室の共有フォルダにもある',
    shinchoku:'', deadline:null, jisshi:null,
    kinds:['事務書類'], years:['R8'], files:[], hinshutsu:false },
  { id:'dc-05', name:'避難訓練 実施要項', url:'https://www.notion.so/', memo:'',
    shinchoku:'', deadline:null, jisshi:'2026-09-02',
    kinds:['学校予定・全体'], years:['R8'], files:['要項.pdf'], hinshutsu:false }
];

/* 本文のダミー（サーバーの getProjectBody が返す簡易 HTML を再現） */
var DUMMY_BODIES = {
  'pj-01': '<h4>段取り</h4><ol><li>事業所の確定（18か所）</li><li>依頼状の送付<ul><li>校長印をもらってから</li></ul></li><li>事前指導（マナー・面接）</li></ol>' +
           '<div class="todo">☐ バスの手配（9月中）</div><div class="todo">☑ <s>事業所アポ取り</s></div>' +
           '<div class="co">💡 昨年の反省: 緊急連絡網を初日に配ること</div>' +
           '<p>詳細は <a href="#">実施要項</a> を参照。</p>',
  'pj-02': '<p>薬品庫の整理と実験机の補修。</p><hr><blockquote>長期休業中にやる</blockquote>'
};

