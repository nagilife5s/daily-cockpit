#!/usr/bin/python3
"""AIの今を daily-cockpit に送る（2026-12-18）。

Orca から各ボットの項目（Items）と動いているかどうかを読み、コックピットの裏側（Cloudflare Worker）へ送る。
送るのは ボット名・仕事の名前・質問文・状態・時刻・タスクのリンク（Notion のページID）だけ。会話の本文は送らない。
Worker は最新の1回分だけ持つ。launchd が数分おきに動かす（mac/README.md）。

状態:
  ask  … 項目が「Needs you」（しんすけさんの返事待ち）
  run  … 項目が「In progress」で、その会話のAIが動いている
  stop … 項目が「In progress」なのに、AIが動いていない
  wait … 項目が「Waiting」（ほかを待っている）
  項目のない会話でAIが動いているときは、仕事の名前を付けずに run として送る（会話の中身を送らないため）
"""
import json, os, re, subprocess, sys, time, urllib.request

ORCA = '/Applications/Orca.app/Contents/Resources/bin/orca'
URL = 'https://daily-cockpit-api.nagi-life-5s.workers.dev/ainow'
KEY_FILE = os.path.expanduser('~/.config/daily-cockpit/ainow.key')
ENV = {'PATH': '/usr/bin:/bin', 'HOME': os.path.expanduser('~')}


def orca(*args):
    out = subprocess.run([ORCA] + list(args) + ['--json'], capture_output=True, text=True, env=ENV, timeout=60).stdout
    r = json.loads(out)
    if not r.get('ok'):
        raise RuntimeError(str(r.get('error')))
    return r['result']


def task_ids(links):
    """項目のリンクのうち Notion のページ（32桁のID）だけ拾う"""
    ids = []
    for l in links or []:
        s = json.dumps(l, ensure_ascii=False) if not isinstance(l, str) else l
        if 'notion' not in s:
            continue
        for m in re.findall(r'[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', s):
            ids.append(m.replace('-', ''))
    return ids[:5]


def questions(q):
    """質問ごとの文と選択肢"""
    out = []
    for d in (q or {}).get('decisions') or []:
        if d.get('question'):
            out.append({'q': str(d['question'])[:200], 'opts': [str(r.get('label') or '')[:60] for r in (d.get('replies') or [])][:5]})
    return out[:4]


def question(q):
    if not q:
        return ''
    ds = [d.get('question', '') for d in (q.get('decisions') or []) if d.get('question')]
    return ' ／ '.join(ds)[:400] if ds else str(q.get('gist') or '')[:400]


def collect():
    working = {}   # 会話ID → (ボット名, いつから)
    for w in orca('worktree', 'ps', '--since', '2d').get('worktrees', []):
        for a in w.get('agents', []):
            if a.get('state') == 'working' and w.get('bot'):
                working[a.get('orcaSessionId')] = (w['bot'], a.get('stateStartedAt') or 0)
    items, seen = [], set()
    for b in orca('bot', 'list').get('bots', []):
        name = b['name']
        try:
            its = orca('bot', 'item', 'list', '--bot', name, '--limit', '100').get('items', [])
        except Exception as e:   # 1つのボットで失敗しても、ほかは送る
            print('items', name, e, file=sys.stderr)
            continue
        for i in its:
            st, chat = i.get('status'), (i.get('chat') or {}).get('id')
            if st == 'needs_you':
                state, since = 'ask', i.get('updatedAt') or 0
            elif st == 'waiting':
                state, since = 'wait', (i.get('wait') or {}).get('at') or i.get('updatedAt') or 0
            elif st == 'in_progress':
                if chat in working:
                    state, since = 'run', working[chat][1]
                else:
                    state, since = 'stop', i.get('lastActivityAt') or i.get('updatedAt') or 0
            else:
                continue   # これからの予定（Planned）などは送らない
            seen.add(chat)
            items.append({'bot': name, 'title': i.get('title') or '', 'q': question(i.get('question')) if state == 'ask' else '',
                          'qs': questions(i.get('question')) if state == 'ask' else [],
                          'state': state, 'since': since, 'tasks': task_ids(i.get('links'))})
    for chat, (bot, since) in working.items():
        if chat not in seen:
            items.append({'bot': bot, 'title': '', 'q': '', 'state': 'run', 'since': since, 'tasks': []})
    return {'items': items}


LAST = os.path.expanduser('~/Library/Application Support/daily-cockpit/last.json')
HEARTBEAT = 300   # 変わっていなくても、この秒数に1回は送る（画面が「新しい情報」と分かるように）


def send_if_changed():
    payload = collect()
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    try:
        last = json.load(open(LAST))
    except Exception:
        last = {}
    if last.get('body') == body and time.time() - last.get('at', 0) < HEARTBEAT:
        return 'same'
    key = open(KEY_FILE).read().strip()
    req = urllib.request.Request(URL, data=body.encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Ainow-Key': key, 'User-Agent': 'daily-cockpit-ainow'})
    with urllib.request.urlopen(req, timeout=30) as r:
        res = '%s %s' % (r.status, r.read().decode()[:200])
    json.dump({'body': body, 'at': time.time()}, open(LAST, 'w'))
    return res


def main():
    if '--dry-run' in sys.argv:
        print(json.dumps(collect(), ensure_ascii=False, indent=1))
        return
    # launchd は180秒おきに起こす。1回起きたら 0秒・60秒・120秒の3回見るので、実質1分おき
    for n in range(3):
        t0 = time.time()
        try:
            r = send_if_changed()
            if r != 'same':
                print(time.strftime('%m-%d %H:%M:%S'), r, flush=True)
        except Exception as e:
            print(time.strftime('%m-%d %H:%M:%S'), 'error', e, file=sys.stderr, flush=True)
        if n < 2:
            time.sleep(max(0, 60 - (time.time() - t0)))


if __name__ == '__main__':
    main()
