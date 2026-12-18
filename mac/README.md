# AIの今を送るプログラム（Mac）

Orca の各ボットの項目と「動いているか」を読み、3分おきにコックピットの裏側（daily-cockpit-api の /ainow）へ送る。
送るのは ボット名・仕事の名前・質問文・状態・時刻・タスクのリンクだけ。会話の本文は送らない。裏側は最新の1回分だけ持つ（Cloudflare KV「AINOW」）。

- 動かしている場所: `~/Library/Application Support/daily-cockpit/ainow.py`（この mac/ainow.py の写し。直したら写し直す）
- 送るときの鍵: `~/.config/daily-cockpit/ainow.key`（Worker の Secret `AINOW_KEY` と同じもの。GitHub には載せない）
- 定期実行: launchd の `com.nagira.daily-cockpit.ainow`（180秒おき）
- 記録: `~/Library/Logs/daily-cockpit-ainow.log`
- 送る中身を見るだけ: `/usr/bin/python3 mac/ainow.py --dry-run`

## Mac を再起動しても動くようにする（管理者のパスワードが要る）
`~/Library/LaunchAgents` が管理者の持ち物なので、ここだけ本人が行う。

    sudo cp "$HOME/Library/Application Support/daily-cockpit/com.nagira.daily-cockpit.ainow.plist" "$HOME/Library/LaunchAgents/"

## 止める・消す
    launchctl bootout gui/$(id -u)/com.nagira.daily-cockpit.ainow
    sudo rm "$HOME/Library/LaunchAgents/com.nagira.daily-cockpit.ainow.plist"   # 上の sudo cp をした場合
    rm -r "$HOME/Library/Application Support/daily-cockpit" ~/.config/daily-cockpit
