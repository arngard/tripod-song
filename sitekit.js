/* 사이트 화면 사이의 공용 코드. 브라우저에서는 전역 SiteKit이고, 시험(test_tripod.py)은 node로 불러 쓴다. 이 사이트의 화면(메인 web/main.js,
   현황 web/tripod.js, 테스트와 분석 탭 web/comparison.js, 역사 반복 탭 web/replay.js)이 함께 쓴다. 다른 도구와 함께 쓰는 차트 공통 코드는
   공유 모듈의 chartkit.js다. DOM과 차트 라이브러리를 쓰는 함수도 있지만 부를 때만 쓴다. 파일을 읽는 것만으로는 DOM에 손대지 않는다. */
var SiteKit = (function () {
  "use strict";

  /* 세금을 반영한 평가금 계산. tripod-song-backtest/backtest/simulate.py의 simulate를 연산 순서까지 그대로 옮긴 것이다. 순서를 바꾸면
     백테스트 값과 비트 수준에서 어긋난다 (명세: tripod-flavor-comparison/assumptions/backtest-parity.md).
     i0 종가에 시드를 넣고 i1까지 돈다(금액은 원). 시드는 보유 주식, 예비금(현금), 세무 유보금으로 이루어진다.
     매도로 그해 예상 양도세가 늘면 늘어난 만큼 예비금에서 세무 유보금으로 옮기고, 같은 해 손실로 줄면
     줄어든 만큼 예비금으로 되돌린다. 예상 양도세는 그해 누적 실현 손익에 연 공제(deduct)와 세율(cgt)을
     적용한 값이다. 유보금으로는 사지 못하고 이자도 붙지 않으며, 수익률과 차트에 넣지 않는다. 납부일에
     유보금이 시드를 떠나지만 차트와 수익률에 영향이 없으므로 따로 계산하지 않는다.
     inp는 날마다의 배열 fx(원/달러), rate(단기금리, 소수), yr(세금의 연도), ret({배율: 일간 수익})과 상수 seed, dt, int_tax, cgt,
     deduct, cost다. 배열의 색인은 i0, i1과 같은 날짜 색인이다. wantAt(i)는 그날 들고 있어야 할 배분이고 weights[배분]은 {배율: 비중}이다.
     돌려주는 배열은 i0부터의 날마다 값이다. acct는 보유 주식과 예비금의 원화 평가액(유보금 제외), liq는 그날 보유분까지 전부 팔았을 때
     더 생기는 예상 양도세를 뺀 값, gain은 원화 미실현 손익, swAt과 taxAt은 그날까지의 배분 전환 수와 유보한 양도세 누계다. */
  function simulate(inp, i0, i1, wantAt, weights) {
    var fx = inp.fx, rate = inp.rate, yr = inp.yr, ret = inp.ret, n = i1 - i0 + 1;
    var pos = new Map(), basis = new Map(), cash = inp.seed / fx[i0], cur = null;
    var realized = new Map(), reserveY = new Map();
    var taxReserved = 0, switches = -1;
    var acct = new Array(n), liq = new Array(n), gain = new Array(n), swAt = new Array(n), taxAt = new Array(n);
    for (var i = i0; i <= i1; i++) {
      var y = yr[i], m, v, gross;
      if (i > i0) {
        pos.forEach(function (val, key) { pos.set(key, val * (1 + ret[key][i])); });
        cash += cash * rate[i] * inp.dt * (1 - inp.int_tax);
      }
      var want = wantAt(i);
      if (want !== cur) {                                // 전량 청산, 세무 유보금 조정, 새 배분 매수
        var w = weights[want], sw = 0;
        if (!w) throw new Error("Unknown allocation: " + want + ". 배분의 비중을 모른다.");
        gross = 0; pos.forEach(function (val) { gross += val; });
        pos.forEach(function (val, key) {
          realized.set(y, (realized.get(y) || 0) + val * fx[i] - basis.get(key));
        });
        var due = inp.cgt * Math.max(0, (realized.get(y) || 0) - inp.deduct);
        var delta = due - (reserveY.get(y) || 0);             // 음수면 같은 해 손실로 줄어든 만큼 예비금으로 되돌린다
        reserveY.set(y, due);
        taxReserved += delta;
        var total = cash + gross - delta / fx[i];
        for (m in w) sw += w[m];
        var buy = total * sw;
        total -= (gross + buy) * inp.cost;
        pos = new Map(); basis = new Map();
        for (m in w) pos.set(+m, total * w[m]);
        pos.forEach(function (val, key) { basis.set(key, val * fx[i]); });
        var spent = 0; pos.forEach(function (val) { spent += val; });
        cash = total - spent;
        cur = want;
        switches++;
      }
      gross = 0; pos.forEach(function (val) { gross += val; });
      v = (cash + gross) * fx[i];
      var unreal = 0;
      pos.forEach(function (val, key) { unreal += val * fx[i] - basis.get(key); });
      var r = realized.get(y) || 0;
      var liqTax = inp.cgt * Math.max(0, r + unreal - inp.deduct) - inp.cgt * Math.max(0, r - inp.deduct);
      acct[i - i0] = v;
      liq[i - i0] = v - liqTax;
      gain[i - i0] = unreal;
      swAt[i - i0] = switches;
      taxAt[i - i0] = taxReserved;
    }
    return { acct: acct, liq: liq, gain: gain, taxReserved: taxReserved, switches: switches, swAt: swAt, taxAt: taxAt };
  }

  /* ---- 보는 구간의 끝 ----
     기간 버튼(applyView)과 시간 창 띠 끌기가 잡는 구간의 오른쪽 끝은 화면마다 다르다. 현황(tripod.js)은 끝 봉 다음 빈 칸의 오른쪽
     가장자리(n + 0.5)까지 잡고, 메인(main.js)은 끝 봉의 오른쪽 가장자리(n - 0.5)까지다. 두 조작이 같은 값을 써야 띠를 오른쪽 끝까지
     끈 구간이 기간 버튼의 최신 구간과 같다. 시험(test_tripod.py check_strip_edges)이 아래 셋이 맞물리는지 본다. */
  var EDGE = { status: 0.5, main: -0.5 };
  /* 마지막 len개 봉이 보이는 구간. n은 오른쪽 끝 봉의 번호 + 1이다. */
  function view(n, len, edge) { return { from: Math.max(0, n - len) - 0.5, to: n + edge }; }
  /* 띠의 봉 위치 at을 가운데로 하는 r과 같은 폭의 구간. 왼쪽은 첫 봉의 왼쪽 가장자리, 오른쪽은 view의 끝(n + edge)을 넘지 않는다. */
  function stripRange(at, r, n, edge) {
    var span = r.to - r.from, from = Math.max(-0.5, Math.min(n + edge - span, at - span / 2));
    return { from: from, to: from + span };
  }
  /* 현황이 기억하는 보는 구간(tripod.js trackWindow). 오른쪽 끝이 마지막 봉에 닿아 있으면 최신을 보는 중이다. end는 오른쪽 끝 봉의
     번호다. view는 끝 봉 다음 칸의 오른쪽 가장자리(끝 + 1.5)까지 잡으므로 그 칸을 빼야 되살릴 때마다 하루씩 밀리지 않는다.
     그 빈 칸 없이 마지막 봉을 오른쪽 끝에 붙인 구간(마지막 봉의 가운데 n - 1이 보임)도 최신이다. 과거 구간을 되살린 to(끝 + 1.5)는
     끝이 n - 3 이하라 n - 1.5를 넘지 않아 최신으로 뒤집히지 않는다. */
  function statusWindow(to, n) {
    return { atLatest: to >= n - 1, end: Math.max(0, Math.min(n - 1, Math.floor(to - 1))) };
  }

  /* ---- 시간 창 띠 ----
     차트 아래에 자료 전체를 로그 눈금으로 깔고 지금 보는 구간을 상자로 덮는다. 누르거나 끌면 그 자리로 구간을 옮긴다(명세:
     tripod-song-site/chart-rules.md "시간 창 띠"). 높이와 위아래 여백은 어느 띠나 같다. */
  var STRIP_H = 70, STRIP_M = { l: 0, r: 0, t: 6, b: 20 };
  function stripX(W, n) { var m = STRIP_M; return function (i) { return m.l + i / (n - 1) * (W - m.l - m.r); }; }

  /* 띠의 SVG. 폭 W에 n개 점을 깐다. value(i)가 없거나 유한하지 않거나 0 이하인 날은 선을 끊는다. year(i)는 그날의 연도이고, 해가 바뀌는 첫 날에
     연도를 단다. 앞 라벨과 40픽셀보다 가까우면 건너뛰고 양 끝에서 잘리는 라벨은 뺀다. 값이 하나도 없으면 null이다. */
  function stripSvg(W, n, value, year, ink, line) {
    if (!W || n < 2) return null;
    var m = STRIP_M, H = STRIP_H, lo = Infinity, hi = -Infinity, i, v;
    for (i = 0; i < n; i++) { v = value(i); if (v === null || v === undefined || !isFinite(v) || v <= 0) continue; v = Math.log(v); if (v < lo) lo = v; if (v > hi) hi = v; }
    if (lo === Infinity) return null;
    if (hi === lo) hi = lo + 1;
    var X = stripX(W, n);
    var Y = function (v) { return m.t + (1 - (Math.log(v) - lo) / (hi - lo)) * (H - m.t - m.b); };
    var step = Math.max(1, Math.floor(n / Math.max(1, W - m.l - m.r)));
    var p = "", pen = false;
    for (i = 0; i < n; i += step) {
      v = value(i);
      if (v === null || v === undefined || !isFinite(v) || v <= 0) { pen = false; continue; }   /* 빈 날은 선을 끊는다 */
      p += (pen ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1);
      pen = true;
    }
    var s = "<svg viewBox=\"0 0 " + W + " " + H + "\"><path d=\"" + p + "\" fill=\"none\" stroke=\"" + ink + "\" stroke-width=\"1\"/>";
    var cur = year(0), last = -Infinity;
    for (i = 1; i < n; i++) {
      var y = year(i);
      if (y === cur) continue;
      cur = y;
      if (X(i) - last < 40 || X(i) < m.l + 16 || X(i) > W - m.r - 16) continue;
      s += "<text x=\"" + X(i).toFixed(1) + "\" y=\"" + (H - 4) + "\" text-anchor=\"middle\">" + y + "</text>";
      last = X(i);
    }
    return s + "<rect class=\"box\" y=\"" + (m.t - 2) + "\" height=\"" + (H - m.t - m.b + 4) + "\" fill=\"" + line +
      "\" fill-opacity=\".18\" stroke=\"" + ink + "\" stroke-width=\"1.5\" rx=\"2\"/></svg>";
  }

  /* 띠 요소 el에 띠를 그리고 el.geo({W, m, n, X})를 둔다. plot은 위 차트의 그림 영역(세로축 왼쪽) 폭이다. 그리지 못하면 비우고 null이다.
     그림 영역 폭이 아직 0이면(페이지를 막 열어 차트가 크기를 받기 전) 그리지 않는다. 상자 폭으로 대신하면 띠가 세로축 자리까지 넓게
     깔린다. 차트가 크기를 받으면 시간축 크기 변화 신호가 다시 그린다. */
  function strip(el, plot, n, value, year) {
    el.geo = null;
    var svg = el.clientWidth && plot && n >= 2 ? stripSvg(plot, n, value, year, ChartKit.css("--ink-soft"), ChartKit.css("--line")) : null;
    if (!svg) { el.innerHTML = ""; return null; }
    /* 띠 요소의 폭을 차트 그림 영역(세로축 왼쪽)에 맞춘다. 세로축 아래는 띠 밖의 빈자리가 되어 누름과 끌기를 받지 않고,
       모바일에서 그 자리를 잡고 끌면 페이지가 스크롤된다(`@arngard` 2026-11-27). */
    el.style.width = plot + "px";
    el.innerHTML = svg;
    el.geo = { W: plot, m: STRIP_M, n: n, X: stripX(plot, n) };
    return el.geo;
  }

  /* 띠의 상자를 봉 위치 i0 ~ i1에 놓는다. 띠 밖으로 나가는 쪽은 띠 끝에 붙인다. */
  function stripBox(el, i0, i1) {
    var g = el.geo, box = el.querySelector(".box");
    if (!g || !box) return;
    var x0 = g.X(Math.max(0, i0)), x1 = g.X(Math.min(g.n - 1, i1));
    box.setAttribute("x", x0.toFixed(1));
    box.setAttribute("width", Math.max(2, x1 - x0).toFixed(1));
  }

  /* 누른 자리의 봉 위치(0 ~ n - 1, 소수). */
  function stripAt(el, ev) {
    var g = el.geo, rect = el.getBoundingClientRect(), px = (ev.clientX - rect.left) * g.W / rect.width;
    return (px - g.m.l) / (g.W - g.m.l - g.m.r) * (g.n - 1);
  }

  /* 띠를 누르거나 끌면 go(ev)를 부른다. 띠가 그려져 있지 않은 동안(el.geo가 없을 때)은 부르지 않는다. */
  function wireStrip(el, go) {
    var down = false;
    el.addEventListener("pointerdown", function (ev) { if (!el.geo) return; down = true; el.setPointerCapture(ev.pointerId); go(ev); });
    el.addEventListener("pointermove", function (ev) { if (down && el.geo) go(ev); });
    el.addEventListener("pointerup", function () { down = false; });
    el.addEventListener("pointercancel", function () { down = false; });
  }

  /* ---- 차트 위의 그리기 층과 시장 사건 ---- */

  /* 배분의 색(4색). 현금 빨강, QQQ 노랑, 혼합 파랑, TQQQ 녹색. 배분이 바뀐 날의 세로선과 역사 반복의 접합일 점선이 쓴다.
     글자의 색은 prerender.ALLOC_CLASS. */
  var ALLOC_VAR = { "현금 100%": "--a-cash", "QQQ 100%": "--a-qqq", "QQQ 50% + QLD 50%": "--a-mix", "TQQQ 100%": "--a-tqqq" };

  /* 시장 차트(메인, 현황, 테스트 탭 진입일 탐색, 역사 반복)의 공통 옵션. 기간 버튼이 유일한 기간 조작이라 확대를 두지 않고(공유 차트
     규율의 예외), 세로축도 늘 자동 맞춤이다. 가장 긴 20년(약 5,040거래일)이 좁은 폭에도 다 들어가게 봉 간격의 하한을 낮춘다(기본 0.5픽셀이면
     850픽셀에 7년 남짓만 들어간다). 시장 사건 띠를 캔버스 밑에 깔도록 바탕은 상자(CSS)가 칠한다. scroll이 거짓이면 라이브러리의
     끌기와 스크롤을 끈다(역사 반복 탭은 끌기로 원천 기준일을 옮긴다). 참이면 가로 스크롤과 끌기로 옮기고 세로 휠은 페이지로 돌려준다. */
  function chartOptions(scroll) {
    var o = ChartKit.options();
    o.timeScale.minBarSpacing = 0.01;
    o.layout.background = { type: "solid", color: "transparent" };
    o.handleScroll = scroll ? { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false } : false;
    o.handleScale = false;
    o.rightPriceScale.entireTextOnly = true;   // 위아래 끝에서 반쯤 잘릴 세로축 눈금은 그리지 않는다
    return o;
  }

  /* 위아래로 놓인 차트들의 세로축 폭을 넓은 쪽에 맞춰 같은 날이 같은 가로 자리에 놓이게 한다(지수는 다섯 자리, VIX는 두 자리라 축 폭이
     갈린다). 축 폭을 바꾼 차트는 다음 프레임에 새 폭으로 다시 배치되므로, 그 위에 긋는 선(then)은 한 프레임 더 기다려 그린다. 그 전에
     그리면 옛 폭의 좌표로 그려져 같은 날 세로선이 축 폭 차이만큼 어긋난다. */
  function matchScales(charts, then) {
    charts.forEach(function (c) { c.applyOptions({ rightPriceScale: { minimumWidth: 0 } }); });
    requestAnimationFrame(function () {
      var w = Math.max.apply(null, charts.map(function (c) { return c.priceScale("right").width(); }));
      if (w) charts.forEach(function (c) { c.applyOptions({ rightPriceScale: { minimumWidth: w } }); });
      requestAnimationFrame(then);
    });
  }

  /* 판정 지표 차트(현황, 역사 반복)의 선과 범례. [키, 이름, 색 토큰, 범례의 소수 자리]. 위의 조심선은 넘으면 상승에서 조심이 되는 선이라
     노랑, 아래의 부활선은 그 아래로 내려가면 하락에서 부활이 되는 선이라 파랑이다. */
  var LINE_LEGEND = {
    price: [["ndx", "NDX", "--ink", 0], ["up", "상승 전환선", "--j-pos", 0], ["down", "하락 전환선", "--j-neg", 0], ["dd", "낙폭 한도선", "--j-neu", 0]],
    vix: [["vix10", "VIX 평균", "--ink", 2], ["vix_cap", "조심선", "--j-neu", 2], ["vix_floor", "부활선", "--j-pos", 2]]
  };

  /* 차트 상자 host의 그리기 층을 비워 돌려준다. 없으면 만든다. cls는 공백으로 나눈 클래스 목록이고, 모두 가진 층을 다시 쓴다. */
  function layer(host, cls) {
    var el = host.querySelector("." + cls.split(" ").join("."));
    if (!el) { el = document.createElement("div"); el.className = cls; host.appendChild(el); }
    el.textContent = "";
    return el;
  }

  /* 시장 사건(tripod/events.py). 페이지에 실린 목록이고 없으면 비어 있다. */
  function events() {
    var el = document.getElementById("eventsData");
    try { return el ? JSON.parse(el.textContent) : []; } catch (e) { return []; }
  }

  /* 사건 구간을 옅은 띠로 칠하고 띠 위에 말풍선 태그로 이름을 단다. 띠는 캔버스 밑 층(bands, .evbands), 태그는 맨 위 층(tags, .evtags)이다.
     돌려준 함수에 보이는 띠 부분의 왼쪽, 오른쪽 x(그림 영역 폭 W 안)와 이름(태그를 달지 않으면 null)을 넘긴다. 태그는 보이는 띠 부분의
     가운데에 달고, 앞 태그와 겹치면 한 줄 아래로 내린다. 어떤 사건을 어디에 칠할지는 화면이 정한다. */
  function eventPainter(bands, tags, W) {
    var ends = [];
    return function (x0, x1, name) {
      var band = document.createElement("b");
      band.style.left = x0 + "px";
      band.style.width = Math.max(2, x1 - x0) + "px";
      bands.appendChild(band);
      if (!name) return;
      var tag = document.createElement("span");
      tag.textContent = name;
      tags.appendChild(tag);
      var w = tag.offsetWidth, x = Math.min(Math.max((x0 + x1) / 2, w / 2 + 2), W - w / 2 - 2), row = 0;
      while (ends[row] !== undefined && ends[row] > x - w / 2 - 4) row++;
      ends[row] = x + w / 2;
      tag.style.left = x + "px";
      tag.style.top = 6 + row * 24 + "px";
    };
  }

  /* ---- 배수 구획 ----
     테스트 탭의 진입일 탐색(comparison.js)과 역사 반복 탭의 배수 차트(replay.js)가 같은 모양을 쓴다(명세: tripod-replay/screen.md
     "배수 차트는 진입일 탐색과 같은 모양으로 반복 구간만 그린다"). 분석 탭의 장세별 선택(comparison.js Choice)도 계열 순서와 범례를 함께 쓴다. */

  /* 범례, 90% 범위 버튼, 표의 순서. 기준인 QQQ와 TQQQ 보유를 앞에 두고 플레이버는 flavor.py의 정의 순서를 따른다.
     서버가 주는 flavors를 읽지 않는 고정 목록이라, 플레이버를 더하면(Demeter 등) 여기, DRAW, 색 토큰을 함께 고친다. */
  var KEYS = ["QQQ", "TQQQ", "persephone", "phrixus", "amphion", "icarus", "song", "omphalos"];
  /* 차트에 선을 얹는 순서. 뒤에 얹은 선이 위에 그려진다. 기준선인 QQQ가 플레이버 선에 가리지 않게 보유 둘을 뒤에 둔다. */
  var DRAW = ["phrixus", "amphion", "icarus", "song", "omphalos", "persephone", "QQQ", "TQQQ"];
  var HOLDS = { QQQ: 1, TQQQ: 1 };
  var FIXED = { QQQ: true };        // 끌 수 없는 계열. 모든 비교의 기준선이다
  var FLOOR = 0.01;                 // 세로축 하한(배)
  /* 키의 화면 표기. 첫 글자만 올리므로 QQQ, TQQQ는 그대로다(tripod/flavor.py의 title과 같다). */
  function title(k) { return k.charAt(0).toUpperCase() + k.slice(1); }
  /* 계열의 색 토큰(site.css의 --e-*). 오르내림의 뜻은 없고 계열끼리의 상대 비교가 목적이다. 플레이버마다 색을 둔다(Phrixus 파랑,
     Icarus 빨강, Amphion 녹색, Song 노랑, Persephone 보라). */
  function color(k) { return "--e-" + k.toLowerCase(); }

  function times(v) {
    if (v === null || v === undefined || !isFinite(v)) return "-";
    if (v >= 100) return v.toFixed(0) + "배";
    if (v >= 10) return v.toFixed(1) + "배";
    if (v >= 0.01) return v.toFixed(2) + "배";
    return v.toPrecision(2) + "배";
  }
  function pct(v, d) { return v === null || v === undefined ? "-" : (v * 100).toFixed(d === undefined ? 1 : d) + "%"; }
  function won(v) { return (v / 1e8).toFixed(2) + "억 원"; }

  /* 계열 선. QQQ는 모든 비교의 기준선이라 흰 실선으로 두고, TQQQ는 회색 점선으로 물러서 둔다. 선은 모두 1픽셀이다. 라이브러리의
     점선(Dotted)은 굵기만큼 끊어 1픽셀에서는 실선처럼 보이므로, 굵기의 두 배로 끊는 Dashed로 2픽셀 점, 2픽셀 빈칸을 낸다. 범례 견본도
     같은 무늬로 그린다(legendToggles). 세로축은 0.01배 아래를 자른다. extra는 옵션을 덮어쓴다. */
  function growLine(chart, key, extra) {
    var LS = window.LightweightCharts.LineStyle;
    var opts = ChartKit.line({
      color: ChartKit.css(color(key)), lineWidth: 1, lineStyle: key === "TQQQ" ? LS.Dashed : LS.Solid,
      priceFormat: { type: "custom", minMove: 0.0001, formatter: times }, lastValueVisible: false,
      autoscaleInfoProvider: function (original) {
        var r = original();
        if (r && r.priceRange) r.priceRange.minValue = Math.max(r.priceRange.minValue, FLOOR);
        return r;
      }
    });
    Object.keys(extra || {}).forEach(function (k) { opts[k] = extra[k]; });
    return chart.addSeries(window.LightweightCharts.LineSeries, opts);
  }

  /* 원금(1배) 기준선. 끌 수 없는 QQQ 계열에 붙여 늘 보이게 하고, 축에 값 라벨을 달아 1배 눈금이 어떤 구간에서도 남게 한다. */
  function baseLine(series) {
    series.createPriceLine({ price: 1, color: ChartKit.css("--e-base"), lineWidth: 1, lineStyle: window.LightweightCharts.LineStyle.Dashed,
                             axisLabelVisible: true, title: "" });
  }

  /* 범례 상자 box의 n번째 항목이 keys[n]이다. 누르면(Enter, 스페이스도) flip(키)를 부른다. 기준선(FIXED)은 끌 수 없다. 견본은
     차트 선의 무늬와 맞추고(TQQQ 점선), 키가 없는 항목(90% 범위)은 칠한 상자다. */
  function legendToggles(box, keys, flip) {
    box.classList.add("toggles");
    Array.prototype.forEach.call(box.querySelectorAll(".item"), function (row, n) {
      var key = keys[n], dot = row.querySelector("i");
      if (!key) { if (dot) dot.classList.add("fill"); return; }
      row.dataset.k = key;
      if (key === "TQQQ" && dot) {
        dot.style.width = "20px";
        dot.style.background = "repeating-linear-gradient(90deg, " + ChartKit.css(color(key)) + " 0 2px, transparent 2px 4px)";
      }
      if (FIXED[key]) { row.classList.add("fixed"); row.title = "기준선이라 끌 수 없다"; return; }
      row.setAttribute("role", "button");
      row.tabIndex = 0;
      row.addEventListener("click", function () { flip(key); });
      row.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(key); }
      });
    });
  }

  /* 켜고 끈 상태(shown[키]가 false면 꺼짐)를 계열과 범례 항목에 반영한다. 꺼진 계열은 세로축 범위 계산에서도 빠진다. */
  function applyShown(box, keys, series, shown) {
    keys.forEach(function (k) {
      var on = shown[k] !== false;
      if (series[k]) series[k].applyOptions({ visible: on });
      box.querySelectorAll(".item[data-k=\"" + k + "\"]").forEach(function (row) {
        row.classList.toggle("off", !on);
        if (!FIXED[k]) row.setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
  }

  /* 결과 표. 구간 끝(j번째 날)에서의 값과 세금이다. 연 수익률과 가장 큰 칸 표시는 평가금을 따른다. 세금은 매도 때 유보한 것과 구간 끝에 전부
     팔면 더 생길 것(평가금과 세후 금액의 차이)으로 가른다. 보유 두 계열은 팔기 전까지 유보금이 0이고 세금이 모두 뒤쪽에 쌓인다. 평가금은
     이 미실현분을 빼지 않으므로 세금을 미루는 보유 계열에 유리하게 기운다. 그 크기를 이 열과 세후 열로 보인다. */
  var RESULT_HEAD = "<thead><tr><th>계열</th>" +
    "<th class=\"num\">평가금</th><th class=\"num\">전부 팔았을 때 세후</th>" +
    "<th class=\"num\">연 수익률</th><th class=\"num\">최대 낙폭</th><th class=\"num\">배분 전환</th>" +
    "<th class=\"num\">매도로 생긴 양도세</th><th class=\"num\">전부 팔 때 더 낼 세금</th></tr></thead>";
  /* rows는 [{key, label, r}]이고 r은 simulate의 결과(구간 첫날부터), seed는 원금이다. */
  function resultTable(rows, j, seed) {
    var yrs = j / 252;
    /* 전부 팔 때 더 낼 세금이 0이면 이유를 붙인다. 원화 기준 미실현 손익이 손실이면 평가손실, 없으면(현금만 들었거나 막 산 경우)
       미실현 손익 없음, 이익이 남은 연 공제 이하면 공제 이내다. 고점 진입에서는 보유 계열이 구간 끝에 원금 아래인 경우가 많아, 이유가
       없으면 계산 누락처럼 보인다. 올해 실현 이익이 있는데 평가손실이면 전부 팔 때 올해 유보금 일부가 예비금으로 돌아오므로 음수가 된다. */
    var due = function (r) {
      var v = r.acct[j] - r.liq[j];
      if (v > 0.5) return won(v);
      if (v < -0.5) return "-" + won(-v) + " <span class=\"why\">(올해 세금 감소)</span>";
      var g = r.gain[j], why = g < -0.5 ? "평가손실" : g <= 0.5 ? "미실현 손익 없음" : "공제 이내";
      return won(0) + " <span class=\"why\">(" + why + ")</span>";
    };
    var mdd = function (a) {
      var pk = -Infinity, w = 0;
      for (var q = 0; q <= j; q++) { if (a[q] > pk) pk = a[q]; var d = a[q] / pk - 1; if (d < w) w = d; }
      return w;
    };
    var sel = rows.map(function (x) { return x.r.acct[j] / seed; }), mx = Math.max.apply(null, sel);
    var body = rows.map(function (x, n) {
      var r = x.r;
      return "<tr><td><i class=\"key\" style=\"background:" + ChartKit.css(color(x.key)) + "\"></i>" + x.label + "</td>" +
        "<td class=\"num" + (sel[n] === mx ? " best" : "") + "\">" + times(sel[n]) + "</td>" +
        "<td class=\"num\">" + times(r.liq[j] / seed) + "</td>" +
        "<td class=\"num\">" + (yrs > 0.05 ? pct(Math.pow(Math.max(sel[n], 1e-9), 1 / yrs) - 1) : "-") + "</td>" +
        "<td class=\"num\">" + pct(mdd(r.acct)) + "</td>" +
        "<td class=\"num\">" + (HOLDS[x.key] ? "-" : r.swAt[j] + "회") + "</td>" +
        "<td class=\"num\">" + won(r.taxAt[j]) + "</td>" +
        "<td class=\"num\">" + due(r) + "</td></tr>";
    }).join("");
    return "<table>" + RESULT_HEAD + "<tbody>" + body + "</tbody></table>";
  }

  /* 플레이버 드롭다운의 폭을 가장 긴 항목에 맞춘다. 글꼴은 기기마다 달라 고정 최소 폭(site.css)으로는 글자가
     잘릴 수 있다. 항목을 같은 글꼴로 실제로 그려 재고, 좌우 여백(오른쪽은 화살표 자리)과 테두리를 더한다. 그 폭이 놓인 자리보다
     넓으면(좁은 화면) 자리를 채우고 글자를 그만큼 줄인다. 12px 밑으로는 줄이지 않는다(공유 모듈의 글자 크기 하한).
     웹 글꼴이 늦게 오거나 폭이 바뀌면 다시 잰다. */
  function fitSelect(select) {
    function fit() {
      select.style.fontSize = "";
      var cs = getComputedStyle(select), probe = document.createElement("span");
      probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
      ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing"].forEach(function (k) { probe.style[k] = cs[k]; });
      document.body.appendChild(probe);
      var wide = 0;
      Array.prototype.forEach.call(select.options, function (o) {
        probe.textContent = o.textContent;
        wide = Math.max(wide, probe.getBoundingClientRect().width);
      });
      probe.remove();
      var extra = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
        .reduce(function (sum, k) { return sum + parseFloat(cs[k]) || sum; }, 0) + 6;
      var room = select.parentElement.clientWidth, size = parseFloat(cs.fontSize);
      // shortcut: 폭 약 344px 미만에서는 12px 하한 때문에 가장 긴 이름이 여전히 잘린다. 그런 기기가 보이면 이름을 줄여 쓴다.
      if (wide && wide + extra > room) select.style.fontSize = Math.max(12, Math.floor(size * (room - extra) / wide * 10) / 10) + "px";
      select.style.minWidth = "min(100%, max(23.1em, " + Math.ceil(wide + extra) + "px))";   // 좁은 화면에서 본문 폭을 넘지 않는다
    }
    fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    addEventListener("resize", fit);
  }

  /* ---- 화면 상태 기억 ----
     조작 상태는 이 브라우저 탭의 세션 저장소를 먼저 보고, 없으면(새 탭) 마지막으로 고른 상태(localStorage)를 읽어 이 탭에 옮겨 둔다.
     저장은 이 탭의 값이 바뀔 때만 localStorage에도 적는다. 페이지를 열거나 떠날 때의 저장이 다른 탭에서 고른 마지막 상태를 덮지 않게
     하려는 것이다. 열린 탭끼리는 서로의 상태를 바꾸지 않고, 탭을 닫고 다시 열어도 마지막 상태로 연다 (`@arngard` 2026-12-16).
     값이 JSON 객체면 이 탭이 바꾼 필드만 마지막 상태에 얹는다. 첫 방문에 연 두 탭이 서로 다른 조작을 해도, 나중에 떠나는 탭이
     바꾸지 않은 필드로 다른 탭의 선택을 덮지 않게 하려는 것이다. 첫 방문 탭에는 견줄 상태가 없으므로 화면이 연 시점의 상태를 open으로
     이 탭에만 남긴다. 저장소를 쓸 수 없으면 던지므로 부르는 쪽이 try로 감싼다. */
  function asObject(s) {
    try { var o = JSON.parse(s); return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch (e) { return null; }
  }
  var memo = {
    get: function (k) {
      var v = sessionStorage.getItem(k);
      if (v === null && (v = localStorage.getItem(k)) !== null) sessionStorage.setItem(k, v);
      return v;
    },
    set: function (k, v) {
      v = String(v);
      var mine = sessionStorage.getItem(k);
      if (mine !== v) {
        var now = asObject(v), was = asObject(mine), last = asObject(localStorage.getItem(k));
        if (now && was && last) {
          Object.keys(now).forEach(function (f) { if (JSON.stringify(now[f]) !== JSON.stringify(was[f])) last[f] = now[f]; });
          localStorage.setItem(k, JSON.stringify(last));
        } else localStorage.setItem(k, v);
      }
      sessionStorage.setItem(k, v);
    },
    /* 이 탭에 기억이 없을 때(첫 방문) 연 시점의 상태를 이 탭에만 둔다. 마지막 상태(localStorage)에는 적지 않는다. */
    open: function (k, v) {
      if (sessionStorage.getItem(k) === null) sessionStorage.setItem(k, String(v));
    }
  };

  /* ---- 누르면 뜨는 설명 ----
     뜻이 title에만 있는 요소(TIP)를 누르면 그 아래에 작은 설명 상자를 겹쳐 띄운다. 터치 기기는 title 툴팁을 보이지 않기 때문이다.
     상자는 본문 위에 떠서 화면 배치를 바꾸지 않는다. 같은 요소나 다른 곳을 누르거나, Esc를 누르거나, 폭이 바뀌면 닫는다. 높이만 바뀌는
     크기 변화(폰 주소창이 접히고 펴질 때)에는 닫지 않는다. 스크롤하다 닫히면 읽을 수 없기 때문이다.
     title은 그대로 두어 마우스로는 전처럼 보인다. 대상은 Tab으로 갈 수 있게 하고(tabindex, 나중에 그린 표의 것도 붙인다)
     Enter나 Space로도 같은 상자를 열고 닫는다. 화면마다 시작할 때 한 번 부른다(두 번 불러도 한 번만 건다).
     낡은 생성 시각(.stale-time, freshness)의 사유도 이 상자로 연다. 그 tabindex는 freshness가 단다. */
  var TIP = "th[title], td[title], dt[title], .lead[title], .mark[title], .legend .item.fixed[title], .stamp .v.stale-time[title]";
  var tipsOn = false;
  function tips() {
    if (tipsOn) return;
    tipsOn = true;
    var box = null, from = null;
    function close() { if (box) box.remove(); box = from = null; }
    function toggle(el) {
      var same = el && el === from;
      close();
      if (!el || same || !el.title) return;
      from = el;
      box = document.createElement("div");
      box.className = "tipbox";
      box.setAttribute("role", "tooltip");
      box.textContent = el.title;
      document.body.appendChild(box);
      var r = el.getBoundingClientRect(), W = document.documentElement.clientWidth;
      box.style.left = (Math.max(8, Math.min(r.left, W - box.offsetWidth - 8)) + window.scrollX) + "px";
      box.style.top = (r.bottom + 6 + window.scrollY) + "px";
    }
    document.addEventListener("click", function (ev) { toggle(ev.target.closest && ev.target.closest(TIP)); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") { close(); return; }
      if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches && ev.target.matches(TIP)) { ev.preventDefault(); toggle(ev.target); }
    });
    var width = window.innerWidth;
    window.addEventListener("resize", function () { if (window.innerWidth !== width) { width = window.innerWidth; close(); } });
    function focusable() {
      document.querySelectorAll(TIP).forEach(function (el) { if (!el.hasAttribute("tabindex")) el.tabIndex = 0; });
    }
    focusable();
    new MutationObserver(focusable).observe(document.body, { childList: true, subtree: true });
  }

  /* ---- 차트 라이브러리 ----
     페이지는 차트 라이브러리(CDN)를 async로 싣는다(tripod/site.py CHARTS). 그래서 화면 코드가 CDN의 응답을 기다리지 않고 먼저 돌아,
     차트와 무관한 부분(플레이버 전환, 표, 설명, 낡음 표시, 새 버전 확인)은 CDN이 멈추거나 실패해도 돈다. 태그의 onload, onerror가
     data-charts에 결과를 남겨 이 코드가 돌기 전에 끝난 결과도 놓치지 않는다. 받으면 라이브러리로 풀리고, 받지 못하면 거절되는 Promise다. */
  function charts() {
    return new Promise(function (ok, fail) {
      var tag = document.querySelector("script[data-charts]");
      function done() {
        if (window.LightweightCharts) ok(window.LightweightCharts);
        else fail(new Error("차트 코드를 받지 못했다."));
      }
      if (window.LightweightCharts || !tag || tag.dataset.charts !== "wait") { done(); return; }
      tag.addEventListener("load", done);
      tag.addEventListener("error", done);
    });
  }

  /* ---- 생성 시각의 신선도와 새 버전 확인 ----
     판정을 보이는 페이지(메인, 현황, 역사 반복)가 함께 쓴다(명세: tripod-song-site/screen-rules.md, build-and-deploy/site-output.md).
     신선도: 생성 시각(#tGenerated)은 그 뒤로 새 종가가 나왔는데 아직 반영하지 못했으면 빨갛게 깜빡인다. 낡은 판정을 보고 판단하지
     않게 하려는 것이다. 낡는 시각은 생성(market_calendar.stale_after)이 장 달력으로 정해 body의 data-stale에 넘긴다 - 반영한 종가의
     다음 거래일 폐장 뒤 확정 유예가 지난 때라, 주말과 휴장일에는 낡지 않는다. 화면은 방문자의 시계로 그 시각이 지났는지만 보고,
     페이지를 오래 열어 둘 수 있어 그 시각에 맞춰 다시 칠한다. 낡은 사유는 title에 두고 누르거나 Enter로 연다(tips).
     새 버전: GitHub Pages는 페이지를 10분 캐시하고 이 값은 바꿀 수 없다. 그래서 페이지가 자기 빌드 시각(body의 data-build, UTC)을
     version.json의 시각과 비교해, 그쪽이 더 늦으면 새로고침한다 - 페이지를 열 때, 그 페이지로 브라우저에 돌아올 때, 띄워 둔 동안
     3시간마다. 생성 시각이 낡은 뒤에는 배포가 곧 올 때라 30분마다 본다. 스스로 거는 확인은 30분보다 잦게 하지 않고, 브라우저를
     잇달아 오가도 1분 안에는 다시 받지 않는다. 시각이 같으면 새로고침하지 않는다(자료는 배포 때만 바뀐다).
     같은 빌드로 새로고침했는데도 옛 페이지면(캐시) 30분 안에는 되풀이하지 않는다. 그 기록(reloadKey)은 페이지마다 따로 둔다. 같이 두면
     한 페이지가 먼저 새로고침한 빌드를 다른 페이지가 캐시로 옛 페이지를 받았을 때 30분 동안 바로잡지 못한다. 저장소를 쓸 수 없으면
     되풀이를 막을 수 없으니 새로고침하지 않는다. 돌려주는 함수는 생성 시각을 다시 칠한다(현황이 플레이버를 바꿔 시각 표기를 갈아 끼운 뒤 부른다). */
  function freshness(reloadKey) {
    var body = document.body, staleAt = Date.parse(body.dataset.stale || ""), BUILD = body.dataset.build, HOUR = 3600 * 1000;
    var checkedAt = 0, timer = null, stale = false;
    function reloadFor(next) {
      try {
        var last = null;
        try { last = JSON.parse(sessionStorage.getItem(reloadKey) || "null"); } catch (e) { /* 옛 형식은 기록 없음으로 본다 */ }
        if (last && last.build === next && Date.now() - last.at < 30 * 60000) return;
        sessionStorage.setItem(reloadKey, JSON.stringify({ build: next, at: Date.now() }));
      } catch (e) { return; }
      location.reload();
    }
    function check() {
      if (!BUILD || BUILD.indexOf("__") === 0) return;   /* 생성기를 거치지 않은 틀 */
      if (document.hidden || Date.now() - checkedAt < 60000) return;
      checkedAt = Date.now();
      /* 하위 페이지(status/ 등)는 사이트 뿌리(body의 data-root)를 앞에 붙인다. */
      fetch((body.dataset.root || "") + "version.json?t=" + Date.now())
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (v) {
          if (!v || !v.build || v.build <= BUILD) return;
          if (document.hidden) { checkedAt = 0; return; }   /* 받는 동안 숨겨졌으면 돌아올 때 다시 본다 */
          reloadFor(v.build);
        })
        .catch(function () { /* 확인에 실패하면 지금 페이지를 그대로 쓴다 */ });
    }
    function mark() {
      var node = document.getElementById("tGenerated"), left = isNaN(staleAt) ? Infinity : staleAt - Date.now(), was = stale;
      stale = left <= 0;
      if (node) {
        node.classList.toggle("stale-time", stale);
        node.title = stale ? "생성 뒤에 나온 종가를 아직 반영하지 못했다" : "";
        if (stale) node.tabIndex = 0; else node.removeAttribute("tabindex");
      }
      if (stale && !was) check();   /* 낡는 순간 새 버전이 나와 있는지 본다 */
      clearTimeout(timer);
      /* setTimeout은 약 24.8일을 넘는 지연을 받지 못한다. 그보다 멀면 하루 뒤에 다시 잰다. */
      if (left > 0 && left < Infinity) timer = setTimeout(mark, Math.min(left + 1000, 86400000));
    }
    setInterval(function () { if (stale || Date.now() - checkedAt >= 3 * HOUR) check(); }, 30 * 60000);
    document.addEventListener("visibilitychange", check);
    mark();
    check();
    return mark;
  }

  /* 시각 표기(.tripod .stamp)가 한 줄에 다 들어가는지 재서, 아니면 항목마다 한 줄로 쌓는다(site.css .stamp.stacked). 한 줄 폭은
     내용(조기 폐장, VIX 날짜)에 따라 달라 고정된 기준 폭으로는 정할 수 없다. 처음 부를 때 창 크기 변화에도 건다. */
  var stampOn = false;
  function layoutStamp() {
    if (!stampOn) { stampOn = true; window.addEventListener("resize", function () { layoutStamp(); }); }
    var stamp = document.querySelector(".tripod .stamp");
    if (!stamp) return;
    stamp.classList.remove("stacked");
    var segs = stamp.querySelectorAll(".seg");
    if (segs.length < 2) return;
    stamp.classList.toggle("stacked", segs[segs.length - 1].offsetTop !== segs[0].offsetTop);
  }

  /* 기간, 기준 같은 고르는 버튼(.ranges button)의 선택 상태(on 클래스)를 화면 낭독기에도 aria-pressed로 알린다. 화면마다 on을 다는
     곳이 여럿이고 나중에 그리는 버튼도 있어, 클래스가 바뀌거나 버튼이 생길 때마다 맞춘다. 화면마다 시작할 때 한 번 부른다. */
  var pressedOn = false;
  function pressed() {
    if (pressedOn) return;
    pressedOn = true;
    function sync() {
      document.querySelectorAll(".ranges button").forEach(function (b) {
        var v = b.classList.contains("on") ? "true" : "false";
        if (b.getAttribute("aria-pressed") !== v) b.setAttribute("aria-pressed", v);
      });
    }
    sync();
    /* 차트를 끌 때마다 다시 그리는 덧그림(세로선, 띠)의 변화에는 맞추지 않는다. 버튼이 든 노드가 들어오거나 버튼의 클래스가 바뀔 때만 본다. */
    var buttonsIn = function (n) { return n.nodeType === 1 && (n.matches(".ranges, .ranges button") || !!n.querySelector(".ranges button")); };
    new MutationObserver(function (records) {
      if (records.some(function (r) {
        return r.type === "childList" ? Array.prototype.some.call(r.addedNodes, buttonsIn) : r.target.matches(".ranges button");
      })) sync();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  /* 끌기로만 옮기던 것(진입일, 원천 기준일)을 키보드로도 옮긴다. el을 Tab으로 갈 수 있게 하고 왼쪽, 오른쪽 화살표에 move(-1, +1)를
     부른다. Shift를 함께 누르면 move(-21, +21)이다(한 달쯤). 오른쪽이 더 늦은 날이다. 지금 값은 부르는 쪽이 aria-valuetext로 단다. */
  function arrowKeys(el, label, move) {
    el.tabIndex = 0;
    el.setAttribute("role", "slider");
    el.setAttribute("aria-label", label + ". 왼쪽, 오른쪽 화살표로 옮긴다");
    el.addEventListener("keydown", function (ev) {
      var d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      ev.preventDefault();
      move(ev.shiftKey ? d * 21 : d);
    });
  }

  /* 메인의 한 줄 설명에서 평균 수익률을 모든 날의 평균과 견준 맺음말. items는 [이름, 평균]이다. 화면에 보이는 자리(0.1%)로 견줘
     같은 수를 보이면서 유리했다고 하지 않는다. 명세: epistemic-structure/specification/tripod-main-page/indicator-charts.md */
  function versus(items, base) {
    var shown = function (v) { return parseFloat((v * 100).toFixed(1)); };
    var has = function (v) { return v !== null && v !== undefined; };
    var known = items.filter(function (i) { return has(i[1]); });
    if (!has(base) || !known.length) return "과 견줄 수 없다.";
    var better = known.filter(function (i) { return shown(i[1]) > shown(base); });
    if (better.length === items.length) return "보다 유리했다.";
    if (!better.length) return "보다 유리하지 않았다.";
    return "보다 유리한 것은 " + better.map(function (i) { return i[0]; }).join(", ") + "이었다.";
  }

  return { simulate: simulate, EDGE: EDGE, view: view, versus: versus, stripRange: stripRange, statusWindow: statusWindow,
           stripSvg: stripSvg, strip: strip, stripBox: stripBox, stripAt: stripAt, wireStrip: wireStrip,
           ALLOC_VAR: ALLOC_VAR, chartOptions: chartOptions, matchScales: matchScales, LINE_LEGEND: LINE_LEGEND, layer: layer, events: events, eventPainter: eventPainter,
           KEYS: KEYS, DRAW: DRAW, HOLDS: HOLDS, FIXED: FIXED, title: title, color: color, times: times, pct: pct, won: won,
           growLine: growLine, baseLine: baseLine, legendToggles: legendToggles, applyShown: applyShown,
           RESULT_HEAD: RESULT_HEAD, resultTable: resultTable, fitSelect: fitSelect, tips: tips, memo: memo,
           charts: charts, freshness: freshness, layoutStamp: layoutStamp, pressed: pressed, arrowKeys: arrowKeys };
})();
if (typeof module !== "undefined") module.exports = SiteKit;
