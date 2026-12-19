"use strict";

// Set each value to its full public HTTPS checkout or store URL when sales open.
// A null or invalid URL leaves that store disabled. Never put API keys here.
const CONFIG = Object.freeze({
  polarURL: null,
  steamURL: null
});

const DURATION = 5000;
const WINDOW_MS = 200;
const SETTINGS = [125, 250, 500, 1000, 2000, 4000, 8000];
const LIMITS = [0.05, 0.10, 0.20, 0.35, 0.50, Infinity];

function gradeFor(cv, loss) {
  const worst = Math.max(cv, loss);
  return ["A+", "A", "B", "C", "D", "F"][LIMITS.findIndex(limit => worst <= limit)];
}

function percentile(values, fraction) {
  values.sort((a, b) => a - b);
  return values[Math.ceil(values.length * fraction) - 1];
}

function nominalRate(windows) {
  const hz = percentile(windows.slice(), 0.90) * (1000 / WINDOW_MS);
  const nearest = SETTINGS.reduce((best, rate) =>
    Math.abs(rate - hz) < Math.abs(best - hz) ? rate : best);
  return Math.abs(hz - nearest) <= 0.25 * nearest ? nearest : null;
}

function histogram(intervals, mean) {
  const p99 = percentile(intervals.map(value => Math.abs(value - mean)), 0.99);
  const range = Math.max(0.01, p99);
  const power = 10 ** Math.floor(Math.log10(range));
  const limit = [1, 2, 5, 10].find(n => n * power >= range) * power;
  const bins = new Uint32Array(33);
  const center = (bins.length - 1) / 2;
  for (const value of intervals) {
    const index = center + Math.round((value - mean) / limit * center);
    bins[Math.max(0, Math.min(bins.length - 1, index))]++;
  }
  return { bins, limit };
}

class Capture {
  constructor() {
    this.start = null;
    this.last = null;
    this.deliveries = 0;
    this.hasDetail = true;
    this.windows = new Uint32Array(DURATION / WINDOW_MS);
    this.intervals = [];
  }

  get count() {
    return this.start === null ? 0 : this.intervals.length + 1;
  }

  add(time) {
    if (!Number.isFinite(time) || time < 0 || (this.last !== null && time < this.last)) return false;
    if (this.start === null) this.start = time;
    const elapsed = time - this.start;
    if (elapsed >= DURATION) return false;
    if (this.last !== null) this.intervals.push(time - this.last);
    this.windows[Math.floor(elapsed / WINDOW_MS)]++;
    this.last = time;
    return true;
  }

  // A coalesced list replaces its parent. Count at most one delivery per list.
  record(points, parentTime, armedAt) {
    const before = this.count;
    if (points?.length) {
      for (const point of points) {
        if (point.timeStamp >= armedAt) this.add(point.timeStamp);
      }
    } else if (parentTime >= armedAt && this.add(parentTime)) {
      this.hasDetail = false;
    }
    if (this.count > before) this.deliveries++;
  }

  summarize() {
    if (this.count < 100 || this.windows.filter(n => n > 0).length < 20 ||
        this.last - this.start < DURATION * 0.9) return null;
    const mean = (this.last - this.start) / this.intervals.length;
    const variance = this.intervals.reduce((sum, dt) => sum + (dt - mean) ** 2, 0)
      / this.intervals.length;
    const sigma = Math.sqrt(variance);
    const loss = this.hasDetail ? (this.count - this.deliveries) / this.count : null;
    return {
      count: this.count,
      effective: this.deliveries * (1000 / DURATION),
      nominal: this.hasDetail ? nominalRate(this.windows) : null,
      loss,
      sigma,
      grade: this.hasDetail ? gradeFor(sigma / mean, loss) : null,
      chart: histogram(this.intervals, mean)
    };
  }
}

function storeLink(name, value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (name === "polar" && ["polar.sh", "buy.polar.sh", "checkout.polar.sh"].includes(url.hostname)
      && url.pathname.length > 1) return url.href;
    if (name === "steam" && url.hostname === "store.steampowered.com"
      && /^\/app\/\d+(?:\/|$)/.test(url.pathname)) return url.href;
  } catch {
    return null;
  }
  return null;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { Capture, gradeFor, histogram, nominalRate, storeLink, CONFIG };
} else {
  mount();
}

function mount() {
  const $ = id => document.getElementById(id);
  const raw = window.isSecureContext && "onpointerrawupdate" in window;
  const source = raw ? "pointerrawupdate" : "pointermove";
  const supportsPointer = "PointerEvent" in window;
  const supportsDetail = supportsPointer && typeof PointerEvent.prototype.getCoalescedEvents === "function";
  const language = navigator.language.toLowerCase().startsWith("ja") ? "ja" : "en";
  let ja = language === "ja";
  let phase = "idle", reason = "", result = null, capture = null;
  let frame = 0, timeout = 0, armedAt = 0, lastPaint = 0;
  const trail = [];
  const scope = $("dial");
  const plot = $("histogram");
  const grid = document.createElement("canvas");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const t = (en, jp) => ja ? jp : en;
  const active = () => phase === "armed" || phase === "running";
  const noData = "--";
  const n = value => value == null ? noData : number.format(value);
  const timeLabel = value => value > 0 && value < 0.001 ? "<0.001" : value.toFixed(3);

  function setStore(id, value) {
    const url = storeLink(id, value);
    if (!url) return;
    const button = $(id);
    const link = document.createElement("a");
    link.id = id;
    link.href = url;
    link.rel = "noreferrer";
    link.append(...button.children);
    link.lastElementChild.textContent = "Open store";
    link.lastElementChild.dataset.ja = "ストアを開く";
    button.replaceWith(link);
  }
  setStore("polar", CONFIG.polarURL);
  setStore("steam", CONFIG.steamURL);
  const translated = [...document.querySelectorAll("[data-ja]")].map(el => [el, el.textContent]);

  function localize(lang) {
    ja = lang === "ja";
    document.documentElement.lang = lang;
    for (const [el, en] of translated) el.textContent = ja ? el.dataset.ja : en;
    document.title = document.querySelector("h1").textContent + " - FramePulse 8K";
    for (const code of ["en", "ja"]) $(code).setAttribute("aria-pressed", String(code === lang));
    $("seconds").textContent = t("s", "秒");
    render();
  }

  function render() {
    const status = {
      idle: t("Ready", "待機中"),
      armed: t("Move mouse", "動かして開始"),
      running: t("Recording", "計測中"),
      done: t("Complete", "完了"),
      error: t("Interrupted", "中断")
    };
    const messages = {
      unsupported: t("This browser lacks Pointer Events. Open this page in a desktop browser with mouse support.",
        "このブラウザは Pointer Events 非対応。デスクトップのマウス環境で開いてください。"),
      interrupted: t("Window lost focus. Keep this tab active for the full 5 seconds.",
        "フォーカスが外れたため中断。5秒間このタブを開いたまま計測する。"),
      short: t("Too few continuous samples. Keep moving inside the page for 5 seconds.",
        "連続サンプル不足。ページ内で5秒間動かし続ける。"),
      limited: t("Coalesced detail unavailable. Showing separate browser events and jitter only. Serve over HTTPS with getCoalescedEvents support.",
        "結合サンプルの内訳を取得できないため、個別イベント数とばらつきのみ表示。HTTPS 環境の getCoalescedEvents 対応ブラウザが必要。"),
      uncertain: t("Rate did not match a standard setting within 25%.",
        "標準設定値との差が25%を超えたため、公称レートは未推定。"),
      mouse: t("Mouse input only. Touch and pen events are ignored.",
        "マウス入力のみ対象。タッチ・ペン入力は除外。")
    };
    document.body.dataset.phase = phase;
    $("action").disabled = !supportsPointer;
    $("action-label").textContent = active() ? t("Stop", "中止")
      : phase === "idle" ? t("Start", "開始") : t("Run again", "再計測");
    $("status").textContent = supportsPointer ? status[phase] : t("Unavailable", "非対応");
    $("source").textContent = supportsPointer ? source : "";
    $("effective").textContent = n(result?.effective);
    $("effective").parentElement.dataset.empty = String(result?.effective == null);
    $("nominal").textContent = n(result?.nominal);
    $("loss").textContent = result?.loss == null ? noData : (result.loss * 100).toFixed(1);
    $("sigma").textContent = result ? timeLabel(result.sigma) : noData;
    $("grade").textContent = result?.grade ?? noData;
    $("grade").dataset.grade = result?.grade ?? "";
    $("grade").dataset.empty = String(result?.grade == null);
    $("count").textContent = n(capture?.count ?? result?.count ?? 0);
    if (phase !== "running") $("clock").textContent = "5.0";
    const notice = !supportsPointer ? "unsupported" : reason || (!supportsDetail ? "limited" : "");
    $("notice").hidden = !notice;
    $("notice").textContent = messages[notice] ?? "";
    drawChart();
    paintDial(performance.now());
  }

  function stop() {
    window.removeEventListener(source, onMove, true);
    cancelAnimationFrame(frame);
    clearTimeout(timeout);
    capture = null;
    trail.length = 0;
    phase = reason ? "error" : "idle";
  }

  function cancel(message = "") {
    if (!active()) return;
    reason = message;
    stop();
    render();
  }

  function arm() {
    reason = "";
    result = null;
    capture = new Capture();
    phase = "armed";
    render();
    armedAt = performance.now();
    window.addEventListener(source, onMove, { capture: true, passive: true });
  }

  function finish() {
    if (phase !== "running") return;
    const remaining = capture.start + DURATION - performance.now();
    if (remaining > 0) {
      timeout = setTimeout(finish, Math.ceil(remaining));
      return;
    }
    result = capture.summarize();
    stop();
    phase = result ? "done" : "error";
    reason = !result ? "short" : result.loss === null ? "limited" : !result.nominal ? "uncertain" : "";
    render();
  }

  function onMove(event) {
    if (!event.isTrusted || !event.isPrimary) return;
    if (event.pointerType !== "mouse") {
      if (phase === "armed" && reason !== "mouse") {
        reason = "mouse";
        render();
      }
      return;
    }
    const points = event.getCoalescedEvents?.();
    capture.record(points, event.timeStamp, armedAt);
    if (phase === "armed" && capture.start !== null) {
      phase = "running";
      reason = "";
      lastPaint = 0;
      timeout = setTimeout(finish, Math.max(0, capture.start + DURATION - performance.now()));
      frame = requestAnimationFrame(animate);
      render();
    }
    if (!reducedMotion.matches && (!trail.length || event.timeStamp - trail.at(-1).t >= 3)) {
      trail.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
    }
  }

  function animate(now) {
    if (now - lastPaint >= 100) {
      const remaining = Math.min(DURATION, Math.max(0, capture.start + DURATION - now));
      $("clock").textContent = (Math.ceil(remaining / 100) / 10).toFixed(1);
      $("count").textContent = n(capture.count);
      lastPaint = now;
    }
    paintDial(now);
    frame = requestAnimationFrame(animate);
  }

  const tau = 2 * Math.PI;
  let width = 0, height = 0, radius = 0, ratio = 1, rect;

  function canvasContext(canvas, w, h) {
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return ctx;
  }

  function line(ctx, x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function arc(ctx, r, start, end) {
    ctx.beginPath();
    ctx.arc(0, 0, r, start, end);
    ctx.stroke();
  }

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, 3);
    rect = scope.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    radius = Math.min(width * 0.405, height * 0.353);
    canvasContext(scope, width, height);
    const ctx = canvasContext(grid, width, height);
    // The cached background also erases the preceding frame's trace.
    ctx.fillStyle = "#070a0b";
    ctx.fillRect(0, 0, width, height);
    ctx.translate(width / 2, height / 2);
    const pitch = Math.round(radius / 5);
    if (!pitch) return;
    for (let i = -Math.ceil(width / pitch / 2); i <= width / pitch / 2; i++) {
      ctx.strokeStyle = i ? "#11181a" : "#1f3032";
      line(ctx, i * pitch + 0.5, -height / 2, i * pitch + 0.5, height / 2);
    }
    for (let i = -Math.ceil(height / pitch / 2); i <= height / pitch / 2; i++) {
      ctx.strokeStyle = i ? "#11181a" : "#1f3032";
      line(ctx, -width / 2, i * pitch + 0.5, width / 2, i * pitch + 0.5);
    }
    ctx.strokeStyle = "#263638";
    arc(ctx, radius + 16, 0, tau);
    ctx.fillStyle = "#0a0e10";
    ctx.beginPath();
    ctx.arc(0, 0, radius - 3, 0, tau);
    ctx.fill();
    for (let i = 0; i < 100; i++) {
      const major = i % 20 === 0;
      ctx.strokeStyle = major ? "#7cf0ca" : i % 5 === 0 ? "#3f7d6c" : "#254541";
      ctx.lineWidth = major ? 2 : 1;
      line(ctx, 0, -radius - 3, 0, -radius - (major ? 14 : i % 5 === 0 ? 11 : 7));
      ctx.rotate(tau / 100);
    }
    ctx.strokeStyle = "#243d39";
    ctx.lineWidth = 1.5;
    arc(ctx, radius - 4, 0, tau);
    paintDial(performance.now());
    drawChart();
  }

  function paintDial(now) {
    const ctx = scope.getContext("2d");
    ctx.save();
    ctx.drawImage(grid, 0, 0, width, height);
    ctx.translate(width / 2, height / 2);
    const running = phase === "running";
    const fraction = running ? Math.min(1, Math.max(0, now - capture.start) / DURATION)
      : phase === "done" ? 1 : 0;
    ctx.strokeStyle = "#4be3b5";
    ctx.fillStyle = "#4be3b5";
    if (fraction) {
      ctx.lineWidth = 3;
      arc(ctx, radius - 4, -tau / 4, tau * (fraction - 0.25));
    } else {
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 2; i++) {
        ctx.rotate(Math.PI);
        arc(ctx, radius - 4, -1.35, -0.55);
        ctx.save();
        ctx.rotate(-0.55);
        ctx.beginPath();
        ctx.moveTo(radius - 4, 6);
        ctx.lineTo(radius - 8, -3);
        ctx.lineTo(radius, -3);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
    if (!running || reducedMotion.matches) return;
    while (trail.length && trail[0].t < now - 460) trail.shift();
    ctx.save();
    ctx.strokeStyle = "#7cf0ca";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      ctx.globalAlpha = Math.max(0, Math.min(1, 1 - (now - b.t) / 460));
      line(ctx, a.x - rect.left, a.y - rect.top, b.x - rect.left, b.y - rect.top);
    }
    ctx.restore();
  }

  function drawChart() {
    const { width: w, height: h } = plot.getBoundingClientRect();
    const ctx = canvasContext(plot, w, h);
    const chart = result?.chart;
    const floor = h - 23;
    const peak = chart ? Math.max(...chart.bins) : 0;
    ctx.font = '11px Consolas, "Cascadia Mono", monospace';
    const left = peak ? Math.ceil(ctx.measureText(n(peak)).width) + 9 : 0;
    const span = w - left;
    ctx.strokeStyle = "#232b2e";
    for (let i = 0; i <= 3; i++) {
      const y = Math.round(7 + (floor - 7) * i / 3) + 0.5;
      line(ctx, left, y, w, y);
    }
    ctx.fillStyle = "#8d9b9e";
    if (!chart) {
      const caption = t("Distribution after run", "計測後に分布を表示");
      ctx.textAlign = "center";
      ctx.fillText(caption, w / 2, floor / 2 + 6);
      plot.setAttribute("aria-label", caption);
      return;
    }
    const { bins, limit } = chart;
    const step = span / bins.length;
    ctx.fillText(n(peak), 0, 11);
    ctx.fillText("−" + limit, left, h - 3);
    ctx.textAlign = "center";
    ctx.fillText("0 ms", left + span / 2, h - 3);
    ctx.textAlign = "right";
    ctx.fillText("+" + limit, w, h - 3);
    bins.forEach((count, i) => {
      if (!count) return;
      const size = Math.max(1, (floor - 7) * count / peak);
      ctx.fillStyle = i === 0 || i === bins.length - 1 ? "#e6a952" : "#4be3b5";
      ctx.fillRect(left + step * i + 0.5, floor - size, Math.max(1, step - 1), size);
    });
    plot.setAttribute("aria-label", t(
      "Histogram of " + n(result.count - 1) + " intervals, shown from −" + limit + " to +" + limit + " ms around the mean. Peak count " + n(peak) + ".",
      "平均間隔との差を ±" + limit + " ミリ秒の範囲で集計。全 " + n(result.count - 1) + " 件、最も多い区間は " + n(peak) + " 件。"
    ));
  }

  for (const code of ["en", "ja"]) $(code).addEventListener("click", () => localize(code));
  $("action").addEventListener("click", () => active() ? cancel() : arm());
  window.addEventListener("keydown", e => { if (e.key === "Escape") cancel(); });
  window.addEventListener("blur", () => cancel("interrupted"));
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancel("interrupted"); });
  window.addEventListener("scroll", () => { rect = scope.getBoundingClientRect(); }, { passive: true });
  window.addEventListener("resize", resize);
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(resize);
    observer.observe(scope);
    observer.observe(plot);
  }
  resize();
  localize(language);
}
