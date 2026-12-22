(function attachSwipe() {
  var pane = $('#pane-sp');
  var sx = null, sy = null;
  pane.addEventListener('touchstart', function (e) {
    var t = e.changedTouches[0];
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) { sx = null; return; }
    sx = t.clientX; sy = t.clientY;
  }, { passive: true });
  pane.addEventListener('touchcancel', function () { sx = null; }, { passive: true });
  pane.addEventListener('touchend', function (e) {
    if (sx == null) return;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) moveDay(dx < 0 ? 1 : -1);
  }, { passive: true });
})();

/* 起動 */
injectIcons();
window.addEventListener('pagehide', saveWeekCache);
loadWeek(mondayOf(MOCK_TODAY || jstTodayString()), { cache: true });   /* 前回の週があれば即表示して裏で最新に（2026-12-08） */
