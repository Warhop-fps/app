/*
 * Date: 06NOV2026
 * Author: Minkyu Jung
 * Purpose: 첫 로딩 화면(index.html #pc-boot)의 진행 막대. 게임 모듈을 받는 동안은 받은 바이트로, 받은 뒤에는 main.js가 알려 주는 부팅 단계로 채운다.
 *          모듈이 아닌 일반 스크립트라 main.js보다 먼저 돌고, 게임 코드가 깨져도 로딩 화면은 움직인다.
 */
/**
 * 받은 바이트: <html data-boot-bytes="N">(tools/build-site.mjs가 처음 받는 파일 크기의 합을 넣는다)이 있으면
 *   PerformanceObserver(resource)로 끝난 요청의 크기를 더해 0~80%를 채운다. 없으면(저장소에서 바로 연 개발 화면) 시간으로 천천히 채운다.
 * 부팅 단계: window.__bootProgress(0..1) — main.js가 렌더러·맵 목록·플러그인·메뉴 순서로 부른다. 1이면 100%.
 * 막대는 뒤로 가지 않는다. 로딩 화면이 사라지면(main.js hideBoot) 타이머를 멈춘다.
 */
(function () {
  'use strict';
  var boot = document.getElementById('pc-boot');
  if (!boot) return;
  var fill = boot.querySelector('.core-boot-fill');
  var pct = boot.querySelector('.core-boot-pct');
  var bar = boot.querySelector('.core-boot-bar');
  var expected = Number(document.documentElement.getAttribute('data-boot-bytes')) || 0;
  var DOWNLOAD_SHARE = 0.8;   // 받기가 차지하는 몫. 나머지는 부팅 단계
  var started = Date.now();
  var loaded = 0, stage = 0, shown = 0, timer = 0;
  var seen = {};

  function target() {
    var dl;
    if (expected > 0) dl = DOWNLOAD_SHARE * Math.min(1, loaded / expected);
    else dl = DOWNLOAD_SHARE * (1 - Math.exp(-(Date.now() - started) / 5000));   // 크기를 모르면 5초 시정수로 다가간다
    return Math.max(stage, dl);
  }

  function paint() {
    var next = target();
    // 막대가 한 번에 튀지 않게 남은 거리의 35%씩 다가간다. 거의 다 왔으면 그대로 맞춘다
    shown = next - shown < 0.004 ? Math.max(shown, next) : shown + (next - shown) * 0.35;
    var p = Math.max(0, Math.min(100, Math.round(shown * 100)));
    if (fill) fill.style.transform = 'scaleX(' + (shown > 1 ? 1 : shown).toFixed(4) + ')';
    if (pct) pct.textContent = p + '%';
    if (bar) bar.setAttribute('aria-valuenow', String(p));
    if (!boot.isConnected || boot.classList.contains('is-done')) { clearInterval(timer); timer = 0; }
  }

  if (expected > 0 && typeof PerformanceObserver === 'function') {
    try {
      new PerformanceObserver(function (list) {
        var entries = list.getEntries();
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (seen[e.name]) continue;
          seen[e.name] = 1;
          loaded += e.decodedBodySize || e.encodedBodySize || e.transferSize || 0;   // 기준(파일 크기)과 같은 압축 전 크기
        }
      }).observe({ type: 'resource', buffered: true });
    } catch (err) { expected = 0; }
  }

  window.__bootProgress = function (f) {
    var v = Number(f);
    if (!(v >= 0)) return;
    stage = Math.max(stage, Math.min(1, v));
    paint();
  };
  timer = setInterval(paint, 120);
  paint();
})();
