/* 暦の計算（画面と試しで同じものを使う）。日は「1970-01-01 からの日数」で持つ */
(function (g) {
  var DAY = 864e5, WD = '日月火水木金土';
  /* 'YYYY-MM-DD' はそのまま。時刻つきは日本時間の日にする */
  function parse(s) {
    if (!s) return null;
    if (s.length === 10) return Math.round(Date.parse(s + 'T00:00:00Z') / DAY);
    return Math.floor((Date.parse(s) + 9 * 36e5) / DAY);
  }
  /* 終わりの日は、その日を含む。時刻つきで日本時間の0時ちょうどに終わる物は、前の日まで */
  function parseEnd(start, end) {
    var a = parse(start), b = parse(end);
    if (b == null) return a;
    if (end.length > 10 && (Date.parse(end) + 9 * 36e5) % DAY === 0) b -= 1;
    return Math.max(a, b);
  }
  var date = function (n) { return new Date(n * DAY); };
  var iso = function (n) { return date(n).toISOString().slice(0, 10); };
  var dow = function (n) { return date(n).getUTCDay(); };
  var md = function (n) { var d = date(n); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); };
  var mdw = function (n) { return md(n) + '(' + WD[dow(n)] + ')'; };
  var monday = function (n) { return n - ((dow(n) + 6) % 7); };

  /* cal = { holidays:{日:名前}, breaks:[[から,まで]], closed:[[から,まで]], events:[{d,type,home}], lessons:{日:コマ} } */
  function make(cal) {
    var inRange = function (list, n) { var k = iso(n); return (list || []).some(function (r) { return k >= r[0] && k <= r[1]; }); };
    var c = {};
    c.holiday = function (n) { return cal.holidays[iso(n)] || null; };
    /* 色: 祝日・日曜は赤（土曜と祝日が重なれば赤） */
    c.color = function (n) { return dow(n) === 0 || c.holiday(n) ? 'sun' : dow(n) === 6 ? 'sat' : ''; };
    c.weekend = function (n) { return dow(n) === 0 || dow(n) === 6 || !!c.holiday(n); };
    c.school = function (n) { return !c.weekend(n) && !inRange(cal.breaks, n) && !inRange(cal.closed, n); };
    var has = function (n, type) { return cal.events.some(function (e) { return e.d === n && !e.home && e.type === type; }); };
    /* ★や「送る」の行き先にしてよい日 */
    c.canPlace = function (n, home) { return home ? true : c.school(n) && !has(n, 'trip') && !has(n, 'ceremony'); };
    /* 使える枠 = 6コマ − 授業 − 予定。出張・式の日は0。学校がない日は、家の予定だけ引く */
    c.slots = function (n) {
      var school = c.school(n);
      if (school && (has(n, 'trip') || has(n, 'ceremony'))) return 0;
      var ev = cal.events.filter(function (e) { return e.d === n && (school ? !e.home : !!e.home); }).length;
      return Math.max(0, 6 - (school ? (cal.lessons[iso(n)] || 0) : 0) - ev);
    };
    /* 何日もかかる仕事の日数: 学校の日に始まる仕事は、学校の日だけ数える。休みの日にわざと置いた物と家の物は、暦の日数 */
    var bySchool = function (s, home) { return !home && c.school(s); };
    c.days = function (s, e, home) {
      if (!bySchool(s, home)) return e - s + 1;
      var k = 0; for (var n = s; n <= e; n++) if (c.school(n)) k++;
      return Math.max(1, k);
    };
    c.endFor = function (s, count, home) {
      if (!bySchool(s, home)) return s + count - 1;
      var n = s, k = 1;
      while (k < count) { n++; if (c.school(n)) k++; }
      return n;
    };
    /* その仕事が、その日に手を動かす物か */
    c.works = function (s, e, home, n) { return n >= s && n <= e && (!bySchool(s, home) || c.school(n)); };
    return c;
  }
  var api = { parse: parse, parseEnd: parseEnd, iso: iso, date: date, dow: dow, md: md, mdw: mdw, monday: monday, make: make, WD: WD };
  if (typeof module !== 'undefined') module.exports = api; else g.DT = api;
})(this);
