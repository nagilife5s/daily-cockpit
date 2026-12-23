# AIの今を送るプログラム（Mac）

Orca の各ボットの項目と「動いているか」を読み、3分おきにコックピットの裏側（daily-cockpit-api の /ainow）へ送る。
送るのは ボット名・仕事の名前・質問文・状態・時刻・タスクのリンクだけ。会話の本文は送らない。裏側は最新の1回分だけ持つ（Cloudflare KV「AINOW」）。

- 動かしている場所: `~/Library/Application Support/daily-cockpit/ainow.py`（この mac/ainow.py の写し。直したら写し直す）
- 送るときの鍵: `~/.config/daily-cockpit/ainow.key`（Worker の Secret `AINOW_KEY` と同じもの。GitHub には載せない）
- 定期実行: launchd の `com.nagira.daily-cockpit.ainow`（終わって10秒後にまた起動。ほぼ動き続ける。2026-12-19 に180秒から変更）
- 記録: `~/Library/Logs/daily-cockpit-ainow.log`
- 送る中身を見るだけ: `/usr/bin/python3 mac/ainow.py --dry-run`

## Mac を再起動しても動くようにする（管理者のパスワードが要る）
`~/Library/LaunchAgents` が管理者の持ち物なので、ここだけ本人が行う。

    sudo cp "$HOME/Library/Application Support/daily-cockpit/com.nagira.daily-cockpit.ainow.plist" "$HOME/Library/LaunchAgents/"

## 止める・消す
    launchctl bootout gui/$(id -u)/com.nagira.daily-cockpit.ainow
    sudo rm "$HOME/Library/LaunchAgents/com.nagira.daily-cockpit.ainow.plist"   # 上の sudo cp をした場合
    rm -r "$HOME/Library/Application Support/daily-cockpit" ~/.config/daily-cockpit

## コックピットから返事を届ける（2026-12-18）

- 画面で選択肢が押されると、Worker に「合い札・質問の番号・選択肢の番号」だけがたまる。このプログラムが15秒おきに取りに行き、質問がまだ開いているときだけ、Mac が持っている選択肢の文を `orca agent send` でその会話へ送る。
- 会話のIDと合い札の対応は Mac の中だけ（送らない）。同じ質問に2度は送らない。送れなかったときも送り直さない。
- この Mac だけのファイル: `~/Library/Application Support/daily-cockpit/` の `salt`（合い札用の乱数）と `answered.json`（送った返事の記録）。送った記録はログにも残る。

## AIの開始と終わりの時刻（2026-12-24）

- 担当が AI で、欄が空のときだけ、DB_TASK の「開始日時」「終了日時」に書く。書けた分はログに「時刻を書いた」と出る。
- 開始は、項目が In progress になったのを最初に見た時刻（1分おき）。終了は、同じタスクの項目が全部閉じたあとの、一番遅い Done の時刻。
- 動かし始める前に動いていたタスクの開始と、前に終わった項目の終了は書かない。
- このプログラムが5分より長く止まっていた後は、その間に動き始めたタスクの開始は書かない（終了は書く）。
- 見るのは項目に貼った URL のリンクだけ。
- 時刻の記録だけ止める: `touch ~/Library/Application\ Support/daily-cockpit/times.off`
  もう一度動かす: そのファイルを消す（止めていた間の分は書かない）。
