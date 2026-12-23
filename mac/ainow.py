#!/usr/bin/python3
"""AIの今を daily-cockpit に送り、コックピットで押された返事を Orca に届ける（2026-12-18）。

送る: Orca から各ボットの項目（Items）と動いているかどうかを読み、コックピットの裏側（Cloudflare Worker）へ送る。
  送るのは ボット名・仕事の名前・質問文と選択肢・状態・時刻・タスクのリンク（Notion のページID）・返事用の合い札 だけ。
  会話の本文も、会話のIDも送らない。Worker は最新の1回分だけ持つ。

返事: コックピットで選択肢が押されると、Worker に「合い札・何番目の質問・何番目の選択肢」の3つだけがたまる。
  この Mac がそれを取りに行き、質問がまだ開いていて番号が合っているときだけ、Mac が持っている選択肢の文を
  その会話へ `orca agent send` で送る。Web から来た文字は一切 Orca に渡さない。同じ質問に2度は送らない。
  送った記録は ~/Library/Logs/daily-cockpit-ainow.log に残る。

おねがい: FOCUS のタスクで「おねがい」が押されると、Worker に「どのタスクか」と Notion のタスク名がたまる。
  この Mac が依頼の文を作り、うでまるのホームの会話へ送る。結果を Worker に返し、届いたときだけ Notion が変わる。

時刻の記録（2026-12-24）: Notion のタスクをリンクした項目について、動き始めた時刻と Done になった時刻を Worker に送る。
  送るのは タスクのページID と時刻だけ。Worker が「担当が AI」「欄が空」を確かめてから、開始日時・終了日時に書く。
  動かし始めた時点で、もう動いていた（終わっていた）タスクの開始は書かず、その前に終わった項目の終了も書かない。
  同じタスクの項目が2つ以上あるときは、開始は早い方、終了は全部が閉じてから一番遅い Done の時刻。
  止めるとき: ~/Library/Application Support/daily-cockpit/times.off という空のファイルを置く（ほかの働きは動いたまま）。

launchd が、終わって10秒後にまた起動する（mac/README.md）。1回起きると約3分のあいだ、15秒おきに返事を見て、60秒おきに状態を送る。

状態:
  ask  … 項目が「Needs you」（しんすけさんの返事待ち）
  run  … 項目が「In progress」で、その会話のAIが動いている
  stop … 項目が「In progress」なのに、AIが動いていない
  wait … 項目が「Waiting」（ほかを待っている）
  項目のない会話でAIが動いているときは、仕事の名前を付けずに run として送る（会話の中身を送らないため）
"""
import hashlib, json, os, re, secrets, subprocess, sys, time, urllib.request

ORCA = '/Applications/Orca.app/Contents/Resources/bin/orca'
BASE = 'https://daily-cockpit-api.nagi-life-5s.workers.dev'
URL = BASE + '/ainow'
KEY_FILE = os.path.expanduser('~/.config/daily-cockpit/ainow.key')
ENV = {'PATH': '/usr/bin:/bin', 'HOME': os.path.expanduser('~')}
DIR = os.path.expanduser('~/Library/Application Support/daily-cockpit')
LAST = os.path.join(DIR, 'last.json')
SALT = os.path.join(DIR, 'salt')          # 合い札を作るための、この Mac だけの乱数
WORK = os.path.join(DIR, 'working.json')   # 直前に分かっていた「動いているAI」
DONE = os.path.join(DIR, 'answered.json')  # 送った返事（合い札 → 質問の番号 → 選択肢の番号）と、処理ずみの受付番号
TIMES = os.path.join(DIR, 'times.json')   # 時刻の記録の控え（いつ動かし始めたか、どのタスクに何を送ったか）
TIMES_OFF = os.path.join(DIR, 'times.off')  # このファイルがある間は、時刻を記録しない
OPEN = ('planned', 'in_progress', 'needs_you', 'waiting')
UDE = 'うでまる'
HEARTBEAT = 300   # 変わっていなくても、この秒数に1回は送る（画面が「新しい情報」と分かるように）
MAX_AGE = 1800    # これより古い返事は送らない（秒）


def orca(*args, timeout=60):
    out = subprocess.run([ORCA] + list(args) + ['--json'], capture_output=True, text=True, env=ENV, timeout=timeout).stdout
    r = json.loads(out)
    if not r.get('ok'):
        raise RuntimeError(str(r.get('error')))
    return r['result']


def load(path, default):
    try:
        return json.load(open(path))
    except Exception:
        return default


def save(path, obj):
    tmp = path + '.tmp'
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
        json.dump(obj, f, ensure_ascii=False)
    os.replace(tmp, path)


def salt():
    try:
        return open(SALT).read().strip()
    except Exception:
        s = secrets.token_hex(16)
        with open(os.open(SALT, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
            f.write(s)
        return s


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
    """戻り値: (Worker に送る中身, 合い札 → この Mac だけが持つ返事先)"""
    working = {}   # 会話ID → (ボット名, いつから)
    try:
        for w in orca('worktree', 'ps', '--since', '2d', timeout=25).get('worktrees', []):
            for a in w.get('agents', []):
                if a.get('state') == 'working' and w.get('bot'):
                    working[a.get('orcaSessionId')] = (w['bot'], a.get('stateStartedAt') or 0)
        save(WORK, {'at': time.time(), 'working': working})
    except Exception as e:
        # Orca が混んでいて読めないことがある。項目の状態（返事待ちが終わった等）は送りたいので、直前の分で続ける
        old = load(WORK, {})
        if time.time() - old.get('at', 0) > 600:
            raise
        working = {k: tuple(v) for k, v in old.get('working', {}).items()}
        print(time.strftime('%m-%d %H:%M:%S'), '動いているAIの一覧を読めなかった（直前の分を使う）', str(e)[:80], file=sys.stderr, flush=True)
    sent = load(DONE, {}).get('sent', {})
    items, seen, book, sl = [], set(), {}, salt()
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
            it = {'bot': name, 'title': i.get('title') or '', 'q': question(i.get('question')) if state == 'ask' else '',
                  'qs': questions(i.get('question')) if state == 'ask' else [],
                  'state': state, 'since': since, 'tasks': task_ids(i.get('links'))}
            if state == 'ask' and chat and (i.get('chat') or {}).get('kind', 'chat') == 'chat' and any(q['opts'] for q in it['qs']):
                # 合い札: 質問が出し直されると変わる。中身からは会話も質問も分からない
                rk = hashlib.sha256((sl + '|' + str(i.get('uid')) + '|' + json.dumps(i.get('question'), sort_keys=True, ensure_ascii=False)).encode()).hexdigest()[:24]
                it['rk'] = rk
                book[rk] = {'chat': chat, 'bot': name, 'number': i.get('number'), 'title': it['title'], 'qs': [dict(q) for q in it['qs']]}
                for n, q in enumerate(it['qs']):
                    s = (sent.get(rk) or {}).get(str(n))
                    if s and s.get('fail'):
                        q['fail'] = True   # 届けられなかった（画面に「Orcaで返事して」と出す）
                    elif s:
                        q['sent'] = s['oi']
            items.append(it)
    for chat, (bot, since) in working.items():
        if chat not in seen:
            items.append({'bot': bot, 'title': '', 'q': '', 'state': 'run', 'since': since, 'tasks': []})
    return {'items': items}, book


def url_task_ids(links):
    """時刻の記録で使うのは、項目に貼った URL のリンクだけ（作業の報告文に出てくるだけのページには書かない）"""
    return task_ids([str(l.get('ref') or '') for l in links or [] if isinstance(l, dict) and l.get('kind') == 'url'])


def item_pages(bot, extra, since=0):
    """1つのボットの項目を、新しい順に。since（ミリ秒）より前に更新されたものが出たら、そこで終わる"""
    cursor = None
    for _ in range(50):
        args = ['bot', 'item', 'list', '--bot', bot, '--limit', '100'] + extra + (['--cursor', cursor] if cursor else [])
        r = orca(*args)
        for i in r.get('items', []):
            if (i.get('updatedAt') or 0) < since:
                return
            yield i
        cursor = r.get('nextCursor')
        if not cursor:
            return
    raise RuntimeError('項目が多すぎて読みきれない')


def times_plan(state, now):
    """Orca の項目から、Worker に書いてもらう時刻を決める。state を書き換え、送る一覧を返す。
    1つでもボットの項目が読めなければ例外（開いている項目を見落として、終了を早く書かないため）"""
    bots = [b['name'] for b in orca('bot', 'list').get('bots', [])]
    if 't0' not in state:
        # 初回: もう動いていた・終わっていたタスクは、開始を書かない
        old = set()
        for b in bots:
            for i in item_pages(b, ['--all']):
                if i.get('status') != 'planned':
                    old.update(url_task_ids(i.get('links')))
        state.update(t0=now, since=now, old=sorted(old), tasks={})
    t0, since, old, tasks = state['t0'], state['since'] - 3600000, set(state['old']), state['tasks']
    gap = now - state['since'] > 300000   # 止まっていた後は、いつ動き始めたか分からないので、開始を書かない
    open_tasks = set()
    for b in bots:
        for i in item_pages(b, []):
            st = i.get('status')
            if st not in OPEN:
                continue
            for t in url_task_ids(i.get('links')):
                open_tasks.add(t)
                if st == 'in_progress' and t not in old:
                    e = tasks.setdefault(t, {})
                    if 'start' not in e:
                        e['start'] = now
                        if gap:
                            e['startSent'] = 'unknown'
        for i in item_pages(b, ['--status', 'done'], since):
            at = i.get('closedAt') or 0
            if i.get('status') != 'done' or at < t0:
                continue
            for t in url_task_ids(i.get('links')):
                e = tasks.setdefault(t, {})
                if at <= e.get('after', 0):
                    continue
                e['closed'] = max(at, e.get('closed', 0))
    state['since'] = now
    # 担当が AI でなかったタスクは、項目が全部閉じたら控えを空にする（後で AI に任せ直した仕事は書けるように。前の分は書かない）
    for t, e in tasks.items():
        if t not in open_tasks and 'not-ai' in (e.get('startSent'), e.get('endSent')):
            tasks[t] = {'after': max(now, e.get('closed', 0))}
    out = []
    for t, e in tasks.items():
        row = {}
        if e.get('start') and not e.get('startSent'):
            row['start'] = e['start']
        if e.get('closed') and not e.get('endSent') and t not in open_tasks:
            row['end'] = e['closed']
        if row:
            out.append(dict(row, task=t))
    return out


def times():
    """AIの開始と終わりの時刻を Worker に送る。戻り値: 書けた数"""
    if os.path.exists(TIMES_OFF):
        # 止めている間の分は、後からもさかのぼって書かない
        if os.path.exists(TIMES):
            os.remove(TIMES)
        return 0
    state = load(TIMES, {})
    now = int(time.time() * 1000)
    rows = times_plan(state, now)
    save(TIMES, state)
    n = 0
    for k in range(0, len(rows), 10):
        chunk = rows[k:k + 10]
        _, txt = post('/ainow/times', {'times': chunk})
        res = {r.get('task'): r for r in json.loads(txt).get('results') or []}
        for row in chunk:
            e, r = state['tasks'][row['task']], res.get(row['task']) or {}
            for f in ('start', 'end'):
                if f not in row:
                    continue
                got = r.get(f, 'error')
                if got == 'error' and now - row[f] < 86400000:
                    continue   # Notion の不調などは、次の回にもう一度
                if got == 'not-ai' and f == 'start' and now - row[f] < 600000:
                    continue   # 担当をAIにする前に項目ができることがあるので、10分は待つ
                e[f + 'Sent'] = got
                if got == 'written':
                    n += 1
                    log('時刻を書いた:', '開始' if f == 'start' else '終了', row['task'][:8])
        save(TIMES, state)
    return n


def post(path, obj):
    key = open(KEY_FILE).read().strip()
    body = obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False)
    req = urllib.request.Request(BASE + path, data=body.encode(), method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Ainow-Key': key, 'User-Agent': 'daily-cockpit-ainow'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.status, r.read().decode()


def send_if_changed(force=False):
    payload, _ = collect()
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    last = load(LAST, {})
    if not force and last.get('body') == body and time.time() - last.get('at', 0) < HEARTBEAT:
        return 'same'
    st, txt = post('/ainow', body)
    save(LAST, {'body': body, 'at': time.time()})
    return '%s %s' % (st, txt[:200])


def log(*a):
    print(time.strftime('%m-%d %H:%M:%S'), *a, flush=True)


def ude_home():
    """うでまるのホームの会話。会話は作り直されることがあるので、送るたびに探す"""
    for c in orca('bot', 'chats', '--bot', UDE).get('chats', []):
        if c.get('home') and c.get('homeOf') == 'owner' and not c.get('closed'):
            return c['id']
    raise RuntimeError('うでまるのホームの会話が見つからない')


def send_request(a, done):
    """「おねがい」を1件、うでまるに届ける。戻り値: 届けたら True。届けられなければ False（Notion は変わらない）"""
    task, title = str(a.get('task') or ''), re.sub(r'\s+', ' ', str(a.get('title') or '')).strip()[:80]
    if not re.fullmatch(r'[0-9a-f]{32}', task):
        log('お願いを送らなかった: タスクの番号がおかしい')
        return False
    if time.time() - (a.get('at') or 0) / 1000.0 > MAX_AGE:
        log('お願いを送らなかった: 古すぎる')
        return False
    asked = done.setdefault('asked', {})
    if time.time() - asked.get(task, 0) < 600:   # 同じタスクは10分以内に2度送らない（前の1回は届いている）
        log('お願いを送らなかった: 同じタスクをさっき送った')
        return True
    text = ('【コックピットからお願い】「%s」をお願いします。\n'
            'タスク: https://app.notion.com/p/%s\n'
            '（しんすけさんがコックピットの「おねがい」ボタンを押しました。このNotionのタスクを使い、新しいタスクは作らないでください。'
            'やること・終わり・期限は、このページを読んでください。ほかの仕事と混ざらないよう、1件ごとに自分の新しいチャットで進めてください）') % (title, task)
    asked[task] = time.time()   # 先に書いてから送る（途中で落ちても2度は送らない）
    save(DONE, done)
    try:
        r = orca('agent', 'send', 'orca_session_id:' + ude_home(), text)
        log('お願いを送った: うでまる', str(r.get('status') or '')[:40])
        return True
    except Exception as e:
        del asked[task]
        log('お願いを送れなかった:', str(e)[:200])
        return False


def answers():
    """コックピットで押された返事と「おねがい」を取りに行き、Orca に届ける。届けた（または断った）ものは Worker から消す"""
    st, txt = post('/ainow/answers', {})
    got = json.loads(txt).get('answers') or []
    done = load(DONE, {})
    handled, sent, results = done.setdefault('handled', []), done.setdefault('sent', {}), done.setdefault('results', {})
    new = [a for a in got if a.get('id') not in handled]
    if not got:
        return 0
    n = 0
    for a in [a for a in new if a.get('task')]:
        handled.append(a.get('id'))
        results[a.get('id')] = False
        results[a.get('id')] = send_request(a, done)
        n += 1 if results[a.get('id')] else 0
        save(DONE, done)
    new = [a for a in new if not a.get('task')]
    if new:
        _, book = collect()   # 送る直前に、質問がまだ開いているかを Orca に確かめる
        for a in new:
            rk, qi, oi, at = str(a.get('rk')), a.get('qi'), a.get('oi'), (a.get('at') or 0) / 1000.0
            b = book.get(rk)
            why = ''
            if not isinstance(qi, int) or not isinstance(oi, int) or isinstance(qi, bool) or isinstance(oi, bool):
                why = '番号がおかしい'
            elif time.time() - at > MAX_AGE:
                why = '古すぎる'
            elif not b:
                why = '質問がもう閉じている'
            elif not (0 <= qi < len(b['qs'])) or not (0 <= oi < len(b['qs'][qi]['opts'])):
                why = '番号が範囲の外'
            elif str(qi) in (sent.get(rk) or {}):
                why = 'この質問にはもう送った'
            handled.append(a.get('id'))
            if why:
                log('返事を送らなかった:', why)
                continue
            q = b['qs'][qi]
            text = ('【コックピットから返事】「%s」の質問「%s」→「%s」\n'
                    '（しんすけさんがコックピットでこの選択肢を押しました）') % (b['title'], q['q'], q['opts'][oi])
            # 先に「送った」と書いてから送る（途中で落ちても2度は送らない）
            sent.setdefault(rk, {})[str(qi)] = {'oi': oi, 'at': time.time()}
            save(DONE, done)
            try:
                r = orca('agent', 'send', 'orca_session_id:' + b['chat'], text)
                log('返事を送った:', b['bot'], '項目', b['number'], '質問', qi + 1, '選択肢', oi + 1, str(r.get('status') or '')[:40])
                n += 1
            except Exception as e:
                sent[rk][str(qi)]['fail'] = True
                log('返事を送れなかった（もう一度は送りません。Orcaで返事してください）:', b['bot'], '項目', b['number'], str(e)[:200])
        # 古い記録を片付ける
        for rk in [k for k, v in sent.items() if all(time.time() - x.get('at', 0) > 7 * 86400 for x in v.values())]:
            del sent[rk]
    done['handled'] = handled[-200:]
    done['results'] = {k: v for k, v in results.items() if k in done['handled']}
    done['asked'] = {k: v for k, v in done.get('asked', {}).items() if time.time() - v < 86400}
    save(DONE, done)
    ids = [a.get('id') for a in got if a.get('id') in done['handled']]
    post('/ainow/answers', {'ack': ids, 'done': {i: done['results'][i] for i in ids if i in done['results']}})
    return n


def main():
    if '--dry-run' in sys.argv:
        p, book = collect()
        print(json.dumps(p, ensure_ascii=False, indent=1))
        print('返事できる質問:', len(book), file=sys.stderr)
        return
    # launchd は終わって10秒後にまた起こす。起きたら約3分のあいだ、15秒おきに返事を見て、60秒おきに状態を送る
    t0 = time.time()
    for n in range(12):
        force = False
        try:
            force = answers() > 0
        except Exception as e:
            print(time.strftime('%m-%d %H:%M:%S'), 'answers error', e, file=sys.stderr, flush=True)
        if n % 4 == 0 or force:
            try:
                r = send_if_changed(force)
                if r != 'same':
                    log(r)
            except Exception as e:
                print(time.strftime('%m-%d %H:%M:%S'), 'error', e, file=sys.stderr, flush=True)
            try:
                times()
            except Exception as e:
                print(time.strftime('%m-%d %H:%M:%S'), 'times error', e, file=sys.stderr, flush=True)
        if n < 11:
            time.sleep(max(0, t0 + (n + 1) * 15 - time.time()))


if __name__ == '__main__':
    main()
