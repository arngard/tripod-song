/* 트라이팟 송 공개 사이트의 메인 페이지. 명세: epistemic-structure/specification/tripod-main-page.md
   신호등과 지표 목록은 생성(tripod/prerender.lights, web/tripod-site.html)이 그려 두었다. 이 코드는 세 가지만 한다.
   - 신호등의 플레이버 이름은 현황 페이지를 그 플레이버의 해시로 가리킨다(현황이 그 플레이버로 열고 기억한다). 이 링크는 생성이 그린다.
   - 생성 시각이 새 종가를 반영하지 못했으면 현황과 같이 빨갛게 칠하고, 더 새 배포가 있으면 새로고침한다.
   - 저가 판단 차트(VIX / VIX3M, HYG / IEF 5일 지수이동평균). 하이일드 차트는 구매에 유리했던 구간(신용 회복)을 파란 띠로 깔고,
     VIX 차트는 VIX / VIX3M이 1.1, 1.2, 1.3을 넘어간 날에 배분 노랑, 배분 파랑, 배분 녹색 세로선을 긋는다. 차트마다 아래에 시간 창 띠를 둔다. */
(function () {
  "use strict";

  function byId(id) { return document.getElementById(id); }
  var root = document.querySelector(".tripod.main");
  if (!root) return;
  if (window.SiteKit) SiteKit.tips();   // 아이콘의 뜻을 누르면 보인다

  /* ---- 생성 시각의 신선도와 새 버전 ----
     현황과 같은 규칙이다(SiteKit.freshness). 신호등도 오늘의 판정이라 낡은 것을 최신으로 읽지 않게 한다. 새로고침 기록은 페이지마다 따로 둔다.
     sitekit.js를 받지 못하면 낡음 표시와 새 버전 확인도 하지 않는다. 신호등과 지표 목록은 미리 그려져 그대로 보인다. */
  if (window.SiteKit) { SiteKit.freshness("tripod-main-reload-for"); SiteKit.layoutStamp(); SiteKit.pressed(); }

  /* ---- 저가 판단 차트 ----
     VIX / VIX3M 비율과 HYG / IEF 5일 지수이동평균 두 차트가 같은 구간을 본다. 구매에 유리했던 구간을 파란 띠(판정 긍정색 --j-pos)로
     캔버스 밑에 깐다. 띠는 하이일드 차트의 신용 회복 구간뿐이다. VIX 차트는 띠 대신 문턱선을 긋는다(`@arngard` 2026-11-25). */
  var box = root.querySelector(".vixterm");
  if (!box) return;
  var LC = null, css = window.ChartKit && ChartKit.css;   // 차트 라이브러리는 async로 온다(SiteKit.charts)
  var ratioBox = byId("mChartRatio"), hyBox = byId("mChartHy");
  var RANGE_KEY = "tripod-main-range";

  function notice(msg) {
    [ratioBox, hyBox].forEach(function (el) {
      el.classList.toggle("unavailable", !!msg);
      el.dataset.msg = msg || "";
    });
  }
  if (!css || !window.SiteKit) { notice("차트 코드를 받지 못했다."); return; }
  if (!box.dataset.src) { notice(box.dataset.problems || "자료가 없다."); return; }

  function pct(v) { return v === null || v === undefined ? "-" : (v >= 0 ? "+" : "") + (v * 100).toFixed(1) + "%"; }

  /* 한 줄 설명. 수치는 생성 때 다시 계산한 값이다. 두 지표는 자료가 시작하는 날(since)이 달라 '모든 날'의 평균도 다르므로
     그 시작일을 밝힌다. */
  function paintStats(d) {
    var a = d.stats.all["63"], x = d.stats.cross || {};
    var m = function (k) { return x[k] ? pct(x[k]["63"].mean) : "-"; };
    var allDays = function (since) { return (since ? since + " 이후 " : "") + "모든 날"; };
    root.querySelector('[data-e="mStats"]').textContent =
      "30일 내재변동성(VIX)을 3개월 내재변동성(VIX3M)으로 나눈 비율이 1.1을 넘은 날(노란 선)에 나스닥100을 사면 63거래일 뒤 평균 " +
      m("1.1") + ", 1.2를 넘은 날(파란 선)은 " + m("1.2") + ", 1.3을 넘은 날(녹색 선)은 " + m("1.3") + "로, " + allDays(d.stats.since) + "(" + pct(a.mean) + ")" +
      SiteKit.versus([["1.1을", "1.1"], ["1.2를", "1.2"], ["1.3을", "1.3"]].map(function (c) { return [c[0] + " 넘은 날", x[c[1]] && x[c[1]]["63"].mean]; }), a.mean);
    var g = d.relief_stats, el = root.querySelector('[data-e="mHyStats"]');
    el.textContent = !g ? "" :
      "하이일드 회사채 ETF와 중기 국채 ETF의 가격 비율이 크게 내렸다가 반등하기 시작한 구간(파란 띠)에 나스닥100을 사면 63거래일 뒤 평균 " +
      pct(g.relief["63"].mean) + "로, " + allDays(g.since) + "(" + pct(g.all["63"].mean) + ")" +
      SiteKit.versus([["이 구간", g.relief["63"].mean]], g.all["63"].mean);
  }

  function opts() {
    var o = SiteKit.chartOptions(true);
    o.rightPriceScale.mode = LC.PriceScaleMode.Normal;
    return o;
  }

  /* 세로선을 긋는 문턱과 색(`@arngard` 2026-11-25). 키는 bottoms.json "cross"의 키이고, 색은 배분 노랑, 배분 파랑, 배분 녹색(1.3, `@arngard` 2026-11-27)이다.
     뒤의 문턱이 위에 그려진다. 색만으로 가르기 어려운 독자(적록 색각이상)도 가르도록 선 종류(점선, 파선, 실선)를 함께 다르게 둔다. */
  var CROSS = [{ key: "1.1", color: "--a-qqq", dash: "dotted" }, { key: "1.2", color: "--a-mix", dash: "dashed" },
               { key: "1.3", color: "--a-tqqq", dash: "solid" }];
  var CROSS_LEGEND = CROSS.map(function (c) { return { key: "x" + c.key, label: "VIX / VIX3M " + c.key + " 넘은 날", color: c.color }; });

  var data = null, charts = null, view = 756, bandCell = null;
  /* 기억한 기간이 지금 버튼에 있을 때만 쓴다. 없는 값(바뀐 버튼의 옛 값)은 버리고 기본 기간으로 연다. */
  try { var saved = parseInt(SiteKit.memo.get(RANGE_KEY), 10); if (byId("mRange").querySelector("button[data-n=\"" + saved + "\"]")) view = saved; } catch (e) { /* 처음 상태 */ }

  function drawMarks() {
    if (!charts || !data) return;
    var pos = css("--j-pos");
    var rel = (data.relief || []).map(function (b) { return [b[0], b[1], b[0] + " ~ " + b[1] + " 신용 회복"]; });
    [[ratioBox, charts.ratio, [], CROSS], [hyBox, charts.hy, rel, []]].forEach(function (pane) {
      var host = pane[0], ts = pane[1].timeScale(), W = ts.width();
      var bands = SiteKit.layer(host, "evbands goodbands"), drawn = 0;
      if (!W) return;
      pane[2].forEach(function (b) {
        var x0 = ts.timeToCoordinate(b[0]), x1 = ts.timeToCoordinate(b[1]);
        if (x0 === null || x1 === null || x1 < 0 || x0 > W) return;
        var el = document.createElement("b");
        el.style.left = Math.max(0, x0 - 1) + "px";
        el.style.width = Math.max(2, Math.min(W, x1 + 1) - Math.max(0, x0 - 1)) + "px";
        el.style.background = pos;
        el.title = b[2];
        bands.appendChild(el);
        drawn++;
      });
      /* 보이는 구간에 띠가 하나도 없으면 범례에 그렇다고 적는다. 범례만 있고 띠가 없으면 표시가 빠진 것처럼 보인다. */
      if (pane[1] === charts.hy && bandCell) bandCell.textContent = drawn || host.classList.contains("unavailable") ? "" : "이 기간에 없음";
      /* VIX / VIX3M이 문턱을 넘어간 날의 세로선. VIX 차트에만 긋는다 - 두 차트는 서로의 표시를 넘보지 않는다(`@arngard` 2026-11-25). */
      var lines = SiteKit.layer(host, "vlines");
      if (host.classList.contains("unavailable")) return;   /* 자료가 없는 패널은 사유만 보인다 */
      pane[3].forEach(function (c) {
        ((data.cross || {})[c.key] || []).forEach(function (t) {
          var x = ts.timeToCoordinate(t);
          if (x === null || x < 0 || Math.round(x) >= W) return;   /* 그은 자리(반올림)가 그림 영역 밖이면 거른다 */
          var el = document.createElement("i");
          el.style.left = Math.round(x) + "px";
          el.style.borderLeftColor = css(c.color);
          el.style.borderLeftStyle = c.dash;
          el.title = t + " VIX / VIX3M " + c.key + " 넘음";
          lines.appendChild(el);
        });
      });
    });
  }

  /* ---- 시간 창 띠 ----
     차트마다 아래에 자료 전체를 로그 눈금으로 깔고, 지금 보이는 구간을 상자로 덮는다(SiteKit.strip). 누르거나 끌면 그 자리를 가운데로 하는
     같은 폭의 구간으로 옮긴다. 두 차트는 같은 구간을 보므로 두 띠의 상자도 함께 움직인다. 모양과 조작은 현황의 시간 창 띠와 같다. */
  var STRIPS = [["mStripRatio", "ratio", "ratio"], ["mStripHy", "hy", "hy"]];

  function drawStrips() {
    if (!charts) return;
    STRIPS.forEach(function (st) {
      var vals = data[st[1]] || [];
      SiteKit.strip(byId(st[0]), charts[st[2]].timeScale().width(), vals.length,
                    function (i) { return vals[i]; }, function (i) { return data.time[i].slice(0, 4); });
    });
    drawStripBoxes();
  }

  function drawStripBoxes() {
    if (!charts) return;
    var r = charts.ratio.timeScale().getVisibleLogicalRange();
    if (r) STRIPS.forEach(function (st) { SiteKit.stripBox(byId(st[0]), r.from + 0.5, r.to - 0.5); });
  }

  function wireStrips() {
    STRIPS.forEach(function (st) {
      var el = byId(st[0]);
      SiteKit.wireStrip(el, function (ev) {
        var r = charts && charts.ratio.timeScale().getVisibleLogicalRange();
        if (!r) return;
        /* 오른쪽 끝은 applyView의 구간(끝 봉까지)과 같다. */
        charts.ratio.timeScale().setVisibleLogicalRange(SiteKit.stripRange(SiteKit.stripAt(el, ev), r, el.geo.n, SiteKit.EDGE.main));
      });
    });
  }

  function applyView() {
    if (!charts || !charts.ratio.timeScale().width()) { requestAnimationFrame(applyView); return; }
    var n = data.time.length;
    charts.ratio.timeScale().setVisibleLogicalRange(SiteKit.view(n, view, SiteKit.EDGE.main));
    Array.prototype.forEach.call(byId("mRange").querySelectorAll("button"), function (b) {
      b.classList.toggle("on", parseInt(b.dataset.n, 10) === view);   // 선택 상태는 SiteKit.pressed가 aria-pressed로도 알린다
    });
  }

  /* 값이 없는 날은 빈 봉으로 둔다. 두 차트는 봉 번호로 동기하므로 봉 수가 같아야 한다. */
  function points(vals) {
    return data.time.map(function (t, i) { var v = vals ? vals[i] : null; return v === null || v === undefined ? { time: t } : { time: t, value: v }; });
  }
  function lastOf(vals) {
    for (var i = (vals || []).length - 1; i >= 0; i--) if (vals[i] !== null && vals[i] !== undefined) return vals[i];
    return null;
  }

  function build() {
    var ratio = LC.createChart(ratioBox, opts()), hyc = LC.createChart(hyBox, opts());
    var r = ratio.addSeries(LC.LineSeries, ChartKit.line({ color: css("--ink") }));
    /* 하이일드 대리 지표의 세로축은 소수 넷째 자리까지 보인다(비율이 0.5 ~ 0.9다). */
    var hy = hyc.addSeries(LC.LineSeries, ChartKit.line({ color: css("--ink"), priceFormat: { type: "price", precision: 4, minMove: 0.0001 } }));
    /* 기준선 1.0. 넘으면 역전이다. */
    r.createPriceLine({ price: 1, color: css("--ink-soft"), lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    r.setData(points(data.ratio));
    hy.setData(points(data.hy));
    if (lastOf(data.hy) === null) { hyBox.classList.add("unavailable"); hyBox.dataset.msg = data.hy_problem || "하이일드 자료가 없다."; }
    charts = { ratio: ratio, hy: hyc };

    /* 띠 이름의 근거는 앞 기간에서 규칙을 고르고 뒤 기간에서 확인한 시험이다. epistemic-structure/knowledge/market-bottom-indicators/high-yield-oas.md "신용 회복 구간" */
    var cells = {
      ratio: ChartKit.legend(byId("mLegendRatio"), [{ key: "r", label: "VIX / VIX3M", color: "--ink" }].concat(CROSS_LEGEND)),
      hy: ChartKit.legend(byId("mLegendHy"), [{ key: "hy", label: "HYG / IEF 5일 지수이동평균", color: "--ink" },
                                               { key: "band", label: "구매에 유리했던 구간", color: "--j-pos" }])
    };
    /* 띠 범례의 표본은 선이 아니라 차트의 띠처럼 칠한 사각형이다. */
    bandCell = cells.hy.band;
    bandCell.style.fontFamily = "inherit";   // "이 기간에 없음"은 값 칸의 숫자 글꼴이 아니라 본문 글꼴로 쓴다
    bandCell.parentNode.firstChild.classList.add("fill");
    /* 문턱 범례의 표본을 세로선과 같은 선 종류로 그린다. */
    CROSS.forEach(function (c) {
      var dot = cells.ratio["x" + c.key].parentNode.firstChild;
      dot.style.background = "none";
      dot.style.height = "0";
      dot.style.borderTop = "2px " + c.dash + " " + css(c.color);
    });
    /* 한 차트의 십자선이 두 범례를 함께 채운다. 두 차트 모두 points()로 data.time 전체를 넣어(값 없는 날은 빈 점)
       논리 인덱스가 곧 자료 인덱스다. 가리키지 않는 차트의 seriesData에는 그 계열이 없어 인덱스로 읽는다. */
    function value(p, vals, digits) {
      var v = p ? (vals || [])[Math.round(p.logical)] : lastOf(vals);
      return v === null || v === undefined ? "" : ChartKit.format(v, digits);
    }
    function legend(p) {
      p = p && p.time && p.logical !== undefined ? p : null;
      cells.ratio.r.textContent = value(p, data.ratio, 2);
      cells.hy.hy.textContent = value(p, data.hy, 4);
    }
    [ratio, hyc].forEach(function (c) { c.subscribeCrosshairMove(legend); });
    legend(null);

    /* 두 차트가 같은 구간을 본다. 한 차트를 끌면 다른 차트가 따라온다. 하이일드 자료가 없는 날(패널에 사유만 보임)은 묶지
       않는다. 값이 하나도 없는 차트는 받은 구간을 자료 맨 앞으로 되당겨 VIX 차트까지 끌고 간다(tripod.js vixHidden과 같다). */
    var syncing = false, all = [ratio, hyc];
    all.forEach(function (from) {
      from.timeScale().subscribeVisibleLogicalRangeChange(function (range) {
        if (!syncing && range && !hyBox.classList.contains("unavailable")) {
          syncing = true;
          all.forEach(function (to) { if (to !== from) to.timeScale().setVisibleLogicalRange(range); });
          syncing = false;
        }
        requestAnimationFrame(drawMarks);
        drawStripBoxes();
      });
    });
    ratio.timeScale().subscribeSizeChange(function () { requestAnimationFrame(function () { drawMarks(); drawStrips(); }); });
    window.addEventListener("resize", function () { requestAnimationFrame(drawStrips); });
    wireStrips();
    /* 두 차트의 세로축 폭을 맞춰 같은 날이 같은 가로 자리에 놓이게 한다. */
    SiteKit.matchScales(all, function () { drawMarks(); drawStrips(); });

    byId("mRange").addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b) return;
      view = parseInt(b.dataset.n, 10);
      try { SiteKit.memo.set(RANGE_KEY, String(view)); } catch (e) { /* 기억하지 못해도 지금 페이지는 바뀐다 */ }
      applyView();
    });
    applyView();
  }

  /* 한 줄 설명은 자료만 있으면 쓴다. 차트는 자료와 차트 라이브러리가 모두 온 뒤 그린다. 라이브러리를 받지 못해도 설명은 남는다. */
  notice("자료를 받는 중이다.");
  var got = fetch(box.dataset.src).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }).then(function (d) {
    if (!d.ok) throw new Error((d.problems || []).join("; ") || "자료 없음");
    data = d;
    paintStats(d);
  });
  got.catch(function (error) { notice("정보를 얻지 못했다(" + (error && error.message || error) + ")."); });
  /* 라이브러리 실패가 자료보다 먼저 와도 사유를 자료 뒤에 낸다. 자료를 받지 못한 사유는 위에서 냈다. */
  got.then(function () {
    if (!window.LightweightCharts) notice("차트 코드를 받는 중이다.");   // CDN이 멈춰 있으면 이 문구로 남는다
    return SiteKit.charts();
  }).then(function (lib) {
    LC = lib;
    notice("");
    build();
  }, function () {
    if (data) notice("차트 코드를 받지 못했다.");
  });
})();
