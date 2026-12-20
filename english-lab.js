(() => {
  "use strict";
  // A SAMI file can interleave independent clocks, including blank end markers.
  function bilingual(source) {
    const tracks = { en: [], kr: [] };
    for (const m of source.matchAll(
      /<sync\b[^>]*?\bstart\s*=\s*["']?(\d+)[^>]*>([\s\S]*?)(?=<sync\b|$)/gi,
    )) {
      for (const p of m[2].matchAll(
        /<p\b[^>]*?\bclass\s*=\s*["']?(en|kr)cc\b[^>]*>([\s\S]*?)(?=<p\b|$)/gi,
      )) {
        tracks[p[1].toLowerCase()].push({ ms: Number(m[1]), body: p[2] });
      }
    }
    if (!tracks.en.length || !tracks.kr.length) return null;
    const read = (events) =>
      parse(
        events
          .sort((a, b) => a.ms - b.ms)
          .map((e) => `<SYNC Start=${e.ms}>${e.body}`)
          .join(""),
      );
    return { en: read(tracks.en), kr: read(tracks.kr) };
  }
  function parse(source) {
    const s = source
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .trim();
    const cues = [];
    function add(start, end, body) {
      const text = body
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ")
        .trim();
      if (text && Number.isFinite(end) && start >= 0 && end > start)
        cues.push({ start, end, text });
    }
    const sync = [
      ...s.matchAll(/<sync\b[^>]*?\bstart\s*=\s*["']?(\d+)[^>]*>/gi),
    ];
    if (sync.length) {
      sync.forEach((m, i) => {
        const next = sync[i + 1],
          start = Number(m[1]) / 1000;
        add(
          start,
          next ? Number(next[1]) / 1000 : start + 3,
          s.slice(m.index + m[0].length, next?.index),
        );
      });
    } else {
      function seconds(x) {
        const [sec, min, hour = 0] = x
          .replace(",", ".")
          .split(":")
          .reverse()
          .map(Number);
        return hour * 3600 + min * 60 + sec;
      }
      const clock = String.raw`(?:\d+:)?[0-5]?\d:[0-5]\d(?:[,.]\d{1,3})?`;
      const range = new RegExp(
        "^(" + clock + ")\\s*-->\\s*(" + clock + ")(?:\\s+.*)?$",
      );
      const point = new RegExp("^\\[(" + clock + ")\\]\\s*(.+)$");
      const points = [];
      for (const block of s.split(/\n[ \t]*\n/)) {
        const lines = block.split("\n").map((l) => l.trim());
        const i = /^\d+$/.test(lines[0]) ? 1 : 0;
        const m = lines[i]?.match(range);
        if (m) add(seconds(m[1]), seconds(m[2]), lines.slice(i + 1).join(" "));
        else
          for (const line of lines) {
            const p = line.match(point);
            if (p) points.push([seconds(p[1]), p[2]]);
          }
      }
      points.forEach(([start, text], i) =>
        add(start, points[i + 1]?.[0] ?? start + 3, text),
      );
    }
    return cues.sort((a, b) => a.start - b.start);
  }
  function credit(cue) {
    return /^(?:한글\s*번역|자막\s*제작|번역자?|제작자?|출처|싱크\s*수정|transcripts?|subtitles?)\s*[:：]/i.test(
      cue.text,
    );
  }
  // Assign each translation once. Partial overlaps at cue boundaries are common.
  function match(en, kr, shift = 0) {
    const result = en.map(() => []);
    let first = 0;
    for (const k of kr) {
      if (credit(k)) continue;
      const start = k.start + shift,
        end = k.end + shift;
      while (first < en.length && en[first].end <= start) first++;
      let best = -1,
        score = 0;
      for (let i = first; i < en.length && en[i].start < end; i++) {
        const overlap = Math.min(en[i].end, end) - Math.max(en[i].start, start);
        if (overlap > score) {
          score = overlap;
          best = i;
        }
      }
      if (best >= 0 && !result[best].includes(k.text))
        result[best].push(k.text);
    }
    return result.map((parts) => parts.join(" / "));
  }
  if (typeof window === "undefined") {
    module.exports = { parse, match, bilingual };
    return;
  }

  if (window.__englishLabV4) {
    window.__englishLabV4.remove();
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  let dead = false,
    timer,
    resize;
  const key = location.origin + location.pathname;
  let en = [],
    kr = [],
    offset = 0,
    selected = new Set(),
    loop = false,
    li = 0,
    showEN = true,
    showKR = true,
    last = -1,
    rate = 1,
    db;
  const esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  root.innerHTML = /* HTML */ `<style>
      :host {
        all: initial;
        position: fixed;
        z-index: 2147483647;
        left: 0;
        bottom: 0;
        width: 100%;
        font-family: system-ui;
        color: #eee;
      }
      * {
        box-sizing: border-box;
      }
      #panel {
        background: #141414;
        border-top: 1px solid #444;
        border-radius: 14px 14px 0 0;
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        font-size: 14px;
      }
      header,
      .bar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 10px;
        flex-wrap: wrap;
      }
      header {
        justify-content: space-between;
      }
      button,
      select,
      input {
        font: inherit;
        color: #eee;
        background: #292929;
        border: 0;
        border-radius: 8px;
        padding: 7px 10px;
      }
      button.active {
        background: #f4d34f;
        color: #161616;
      }
      button {
        cursor: pointer;
      }
      #list {
        overflow: auto;
        flex: 1;
        min-height: 0;
        padding: 0 10px;
      }
      article {
        display: flex;
        gap: 9px;
        padding: 10px 4px;
        border-bottom: 1px solid #292929;
        align-items: flex-start;
      }
      article.now {
        background: #35301e;
        border-left: 3px solid #f4d34f;
      }
      article p {
        margin: 3px 0;
        line-height: 1.4;
      }
      small,
      .ko {
        color: #aaa;
      }
      #settings {
        padding: 8px 12px;
        background: #202020;
        overflow: auto;
        max-height: 45%;
      }
      #settings[hidden] {
        display: none;
      }
      label {
        display: block;
        margin: 6px 0;
      }
      input[type="file"] {
        max-width: 100%;
      }
      #status {
        font-size: 11px;
        color: #aaa;
        padding: 3px 12px;
      }
      #mini {
        display: none;
        color: #f4d34f;
      }
      header,
      .bar {
        padding: 4px 8px;
        gap: 4px;
      }
      header b,
      .now small {
        color: #f4d34f;
      }
      button,
      select {
        min-width: 40px;
        min-height: 40px;
        padding: 6px;
      }
      .bar {
        justify-content: space-between;
        flex-wrap: nowrap;
        overflow: auto;
      }
      #list {
        position: relative;
        overscroll-behavior: contain;
      }
      #settings {
        max-height: none;
        flex: 1;
        min-height: 0;
      }
      #settings:not([hidden]) ~ #list,
      #panel:has(#settings:not([hidden])) .bar {
        display: none;
      }
      #status {
        overflow-wrap: anywhere;
        color: #ccc;
        font-size: 12px;
      }
      article {
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      article input {
        width: 22px;
        height: 22px;
        accent-color: #f4d34f;
        margin: 9px;
      }
      #panel {
        padding-bottom: env(safe-area-inset-bottom);
      }
      @media (orientation: landscape) {
        #panel {
          border-radius: 14px 0 0 14px;
        }
      }
      #grip {
        height: 20px;
        flex: none;
        touch-action: none;
        cursor: ns-resize;
        display: grid;
        place-items: center;
      }
      #grip::before {
        content: "";
        width: 54px;
        height: 4px;
        border-radius: 4px;
        background: #888;
      }
      #follow {
        font-size: 12px;
      }
      #files summary {
        padding: 10px 0;
        color: #f4d34f;
        cursor: pointer;
      }
      #size {
        width: 60%;
        accent-color: #f4d34f;
      }
      header b {
        font-size: 12px;
      }
      header span {
        display: flex;
        gap: 3px;
      }
    </style>
    <div id="panel">
      <div id="grip" title="끌어서 크기 조절"></div>
      <header>
        <b>English Lab <small>v5.4.0</small></b
        ><span
          ><button id="audio">소리 켜기</button>
          <button id="gear">설정</button> <button id="hide">접기</button>
          <button id="close">×</button></span
        >
      </header>
      <div class="bar">
        <button id="prev">‹</button><button id="play">▶Ⅱ</button
        ><button id="next">›</button
        ><select id="speed">
          ${[0.5, 0.65, 0.75, 0.85, 1, 1.15, 1.25, 1.5, 1.75, 2]
            .map(
              (x) =>
                `<option value="${x}" ${x === 1 ? "selected" : ""}>${x}×</option>`,
            )
            .join("")}</select
        ><button id="repeat">반복</button
        ><button id="follow" class="active">따라가기</button>
      </div>
      <div id="settings" hidden>
        <label
          >패널 크기
          <input id="size" type="range" min="30" max="85" value="52" /><output
            id="percent"
          ></output
        ></label>
        <label
          >한국어만 보정 (초)
          <input
            id="koShift"
            type="number"
            step="0.1"
            value="0"
            style="width:75px"
        /></label>
        <small>양수는 한국어를 더 늦은 영어 대사에 연결합니다.</small>
        <label
          ><input id="slider" type="checkbox" /> Disney+ 재생바 우선 사용</label
        >
        <details id="files">
          <summary id="fileTitle">자막 등록</summary>
          <small>영한 통합 SMI는 영어 칸에 한 번만 선택하세요</small
          ><label>영어 <input id="ef" type="file" /></label
          ><label>한국어 <input id="kf" type="file" /></label>
        </details>
        <label
          >전체 싱크 보정 (초)
          <input
            id="offset"
            type="number"
            step="0.1"
            value="0"
            style="width:85px" /></label
        ><small>양수: 자막 구간을 영상에서 더 늦게 재생</small><br /><button
          id="en"
          class="active"
        >
          EN
        </button>
        <button id="kr" class="active">KR</button>
        <button id="clear">선택 해제</button>
      </div>
      <small id="live" style="padding:0 10px;color:#f4d34f"></small>
      <div id="status" role="status">불러오는 중…</div>
      <div id="list"></div>
    </div>
    <button id="mini">English Lab ↑</button>`;
  const $ = (id) => root.getElementById(id);
  const status = (s) => ($("status").textContent = s);
  let collapsed = false,
    ratio = 52,
    follow = true,
    koShift = 0;
  function setSize(n) {
    ratio = Math.max(30, Math.min(85, Math.round(n)));
    $("size").value = ratio;
    $("percent").textContent = ratio + "%";
    layout();
  }
  $("size").oninput = (e) => setSize(+e.target.value);
  $("size").onchange = () => save();
  const grip = $("grip");
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId);
  grip.onpointermove = (e) => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    const v = window.visualViewport,
      w = v?.width || innerWidth,
      h = v?.height || innerHeight;
    setSize(
      100 *
        (1 -
          (w > h && w >= 600
            ? (e.clientX - (v?.offsetLeft || 0)) / w
            : (e.clientY - (v?.offsetTop || 0)) / h)),
    );
  };
  grip.onlostpointercapture = () => save();
  function setFollow(on) {
    follow = on;
    $("follow").classList.toggle("active", on);
    $("follow").textContent = on ? "따라가기" : "현재로";
    if (on) $("list").children[last]?.scrollIntoView({ block: "center" });
  }
  $("follow").onclick = () => setFollow(!follow);
  for (const type of ["wheel", "touchmove"])
    $("list").addEventListener(
      type,
      () => {
        if (follow) setFollow(false);
      },
      { passive: true },
    );
  $("koShift").onchange = () => {
    koShift = Number($("koShift").value) || 0;
    render();
    save();
  };

  function layout() {
    const v = window.visualViewport;
    const w = v?.width || innerWidth,
      h = v?.height || innerHeight;
    const scale = Math.max(1, Math.min(3, 1 / (v?.scale || 1), w / 350));
    const side = w > h && w >= 600;
    grip.style.cursor = side ? "ew-resize" : "ns-resize";
    const width = collapsed
      ? 125 * scale
      : side
        ? Math.max(310 * scale, (w * ratio) / 100)
        : w;
    const height = collapsed
      ? 44 * scale
      : side
        ? h
        : Math.min(h * 0.9, Math.max(265 * scale, (h * ratio) / 100));
    Object.assign(host.style, {
      transformOrigin: "top left",
      transform: "scale(" + scale + ")",
      width: width / scale + "px",
      height: height / scale + "px",
      left: (v?.offsetLeft || 0) + w - width + "px",
      bottom: "auto",
      top: (v?.offsetTop || 0) + (collapsed ? 0 : h - height) + "px",
    });
  }
  resize = layout;
  layout();
  window.visualViewport?.addEventListener("resize", resize);
  window.visualViewport?.addEventListener("scroll", resize);
  window.addEventListener("resize", resize);
  // Scan open shadow roots periodically, not on every playback tick.
  let media = [],
    bars = [],
    scanAt = 0;
  function scan() {
    if (performance.now() < scanAt) return;
    scanAt = performance.now() + 1000;
    media = [];
    bars = [];
    const roots = [document];
    for (const r of roots) {
      media.push(...r.querySelectorAll("video"));
      bars.push(...r.querySelectorAll(".progress-bar__seekable-range"));
      for (const el of r.querySelectorAll("*"))
        if (el !== host && el.shadowRoot) roots.push(el.shadowRoot);
    }
  }
  function area(el) {
    if (!el.isConnected) return 0;
    const r = el.getBoundingClientRect();
    return (
      Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) *
      Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top))
    );
  }
  function video() {
    scan();
    let best = null,
      score = -1;
    for (const v of media) {
      if (!v.isConnected) continue;
      const size = area(v);
      const rank =
        (v.readyState ? 8 : 0) +
        (size ? 4 : 0) +
        (!v.paused && !v.ended ? 2 : 0) +
        size / (innerWidth * innerHeight || 1);
      if (rank > score) {
        best = v;
        score = rank;
      }
    }
    return best && !best.readyState && slider() ? null : best;
  }
  function slider() {
    scan();
    return bars.find((s) => area(s) > 0) || bars.find((s) => s.isConnected);
  }
  let pending = null,
    generation = 0,
    resume = null;
  function cancelPlaybackRequest() {
    generation++;
    pending = null;
    resume = null;
  }
  function seek(t) {
    cancelPlaybackRequest();
    scanAt = 0;
    const v = video();
    const request = {
      t: Math.max(0, t),
      direct: 0,
      bar: 0,
      mode: "",
      at: performance.now(),
    };
    pending = request;
    if (v && (loop || !v.paused)) resume = { tries: 0, after: 0 };
    status(fmt(request.t) + " 이동 중");
    if ($("slider").checked && seekBar(request)) return true;
    if (seekDirect(request, v)) return true;
    if (!$("slider").checked && seekBar(request)) return true;
    waitForBar(request, v);
    return true;
  }
  function seekDirect(request, v) {
    if (!v) return false;
    request.direct++;
    try {
      v.currentTime = request.t;
      request.mode = "direct";
      request.at = performance.now();
      return true;
    } catch {
      return false;
    }
  }
  function waitForBar(request, v) {
    request.mode = "waiting";
    request.at = performance.now();
    request.nextScan = 0;
    status("재생바 확인 중 · 영상 위를 터치해 주세요");
    if (!v) return;
    const rect = v.getBoundingClientRect();
    for (const type of ["pointermove", "mousemove"]) {
      const EventType = type === "pointermove" ? PointerEvent : MouseEvent;
      v.dispatchEvent(
        new EventType(type, {
          bubbles: true,
          composed: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          pointerType: "mouse",
        }),
      );
    }
  }
  function seekBar(request) {
    const t = request.t;
    const s = slider();
    if (!s || !s.getBoundingClientRect().width) return false;
    const max = Number(s.getAttribute("aria-valuemax"));
    if (!(max > 0)) return false;
    const r = s.getBoundingClientRect(),
      x = r.left + r.width * Math.min(1, t / max),
      y = r.top + r.height / 2;
    for (const type of [
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ]) {
      const C = type.startsWith("pointer") ? PointerEvent : MouseEvent;
      s.dispatchEvent(
        new C(type, {
          bubbles: true,
          composed: true,
          clientX: x,
          clientY: y,
          button: 0,
          pointerId: 1,
          pointerType: "mouse",
        }),
      );
    }
    request.mode = "bar";
    request.bar++;
    request.at = performance.now();
    return true;
  }
  function time() {
    const v = video();
    if (v && Number.isFinite(v.currentTime)) return v.currentTime;
    const s = slider();
    return s?.hasAttribute("aria-valuenow")
      ? Number(s.getAttribute("aria-valuenow"))
      : NaN;
  }
  const rows = () => (en.length ? en : kr);
  const fmt = (t) =>
    `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  function render() {
    const a = rows(),
      translations = match(en, kr, koShift);
    $("fileTitle").textContent = a.length
      ? "자막 교체 · EN " + en.length + " / KR " + kr.length
      : "자막 등록";
    if (!a.length) $("files").open = true;
    else if (en.length && kr.length) $("files").open = false;

    $("list").innerHTML = a
      .map((r, i) => {
        const k = en.length ? translations[i] : r.text;
        return `<article data-i="${i}"><input type="checkbox" ${selected.has(i) ? "checked" : ""}><div style="flex:1"><small>${fmt(r.start)}</small>${showEN && en.length ? `<p>${esc(r.text)}</p>` : ""}${showKR && k ? `<p class="ko">${esc(k)}</p>` : ""}</div></article>`;
      })
      .join("");
    last = -1;
    status(
      !a.length
        ? "설정에서 영어와 한국어 자막을 등록하세요"
        : `EN ${en.length} · KR ${kr.length} · 선택 ${selected.size}`,
    );
  }
  const panel = $("panel");
  panel.inert = true;
  function ready(message) {
    if (dead) return;
    setSize(ratio);
    $("koShift").value = koShift;
    panel.inert = false;
    render();
    if (message) status(message);
  }
  function save() {
    if (!db) {
      status("저장소 사용 불가 · 이번 세션에만 적용됩니다");
      return;
    }
    try {
      const tx = db.transaction("episodes", "readwrite");
      tx.onabort = () =>
        status(
          "저장 실패 · 저장 공간과 사이트 권한을 확인하세요 (" +
            (tx.error?.name || "취소됨") +
            ")",
        );
      tx.objectStore("episodes").put(
        {
          en,
          kr,
          offset,
          ratio,
          koShift,
          selected: [...selected],
          rate,
          showEN,
          showKR,
        },
        key,
      );
    } catch (e) {
      status("저장 실패: " + e.message);
    }
  }
  try {
    const req = indexedDB.open("EnglishLabV4", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("episodes");
    req.onblocked = () =>
      status("저장소 대기 중 · 다른 Disney+ 탭을 닫아 주세요");
    req.onerror = () => ready("저장소 접근 실패 · 이번 세션에만 적용됩니다");
    req.onsuccess = () => {
      db = req.result;
      if (dead) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        db = null;
        status("저장소 변경 · 다시 실행하세요");
      };
      const r = db.transaction("episodes").objectStore("episodes").get(key);
      r.onerror = () => {
        db.close();
        db = null;
        ready("불러오기 실패 · 이번 세션에만 적용됩니다");
      };
      r.onsuccess = () => {
        if (dead) return;
        const d = r.result;
        if (d) {
          ({ en, kr, offset, rate, showEN, showKR } = d);
          ratio = d.ratio ?? 52;
          koShift = d.koShift ?? 0;
          const previous = new Set(d.selected.map((i) => rows()[i]));
          en = en.filter((r) => !credit(r));
          kr = kr.filter((r) => !credit(r));
          selected = new Set(
            rows().flatMap((r, i) => (previous.has(r) ? [i] : [])),
          );
          $("offset").value = offset;
          $("speed").value = rate;
          $("en").classList.toggle("active", showEN);
          $("kr").classList.toggle("active", showKR);
        }
        ready();
      };
    };
  } catch {
    ready("저장소 사용 불가 · 이번 세션에만 적용됩니다");
  }
  async function readFile(file) {
    const bytes = await file.arrayBuffer();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("euc-kr", { fatal: true }).decode(bytes);
    }
  }
  function stopLoop() {
    cancelPlaybackRequest();
    loop = false;
    li = 0;
    $("repeat").classList.remove("active");
    $("repeat").textContent = "반복";
  }
  for (const id of ["ef", "kf"])
    $(id).onchange = async () => {
      const input = $(id),
        f = input.files[0];
      if (!f) return;
      input.value = "";
      input.disabled = true;
      try {
        if (!/\.(srt|smi|txt)$/i.test(f.name))
          throw Error("SRT, SMI, TXT 파일만 지원합니다");
        const source = await readFile(f);
        const pair = /\.smi$/i.test(f.name) ? bilingual(source) : null;
        if (pair) {
          pair.en = pair.en.filter((r) => !credit(r));
          pair.kr = pair.kr.filter((r) => !credit(r));
          if (!pair.en.length || !pair.kr.length)
            throw Error("영어 또는 한국어 트랙에 대사가 없습니다");
        }
        const a = pair?.en ?? parse(source).filter((r) => !credit(r));
        if (dead || key !== location.origin + location.pathname) return;
        if (!a.length)
          throw Error(
            "시간 정보가 있는 대사가 없습니다. 형식과 인코딩을 확인하세요",
          );
        if (pair || id === "ef" || !en.length) selected.clear();
        if (pair) ({ en, kr } = pair);
        else if (id === "ef") en = a;
        else kr = a;
        stopLoop();
        render();
        save();
      } catch (e) {
        status(f.name + " 등록 실패: " + e.message);
      } finally {
        input.disabled = false;
      }
    };
  function jump(i) {
    const a = rows();
    if (!a[i] || !seek(a[i].start + offset)) {
      stopLoop();
      return false;
    }
    lastSeek = Date.now();
    if (follow) $("list").children[i]?.scrollIntoView({ block: "center" });
    return true;
  }
  $("list").onclick = (e) => {
    const a = e.target.closest("article");
    if (!a) return;
    const i = Number(a.dataset.i);
    if (e.target.type === "checkbox") {
      const playing = loop ? ordered()[li] : -1;
      e.target.checked ? selected.add(i) : selected.delete(i);
      status(`선택 ${selected.size}개`);
      if (!selected.size) stopLoop();
      else if (selected.has(playing)) li = ordered().indexOf(playing);
      else startLoop(e.target.checked ? i : ordered()[0]);
      save();
    } else {
      stopLoop();
      jump(i);
    }
  };
  $("gear").onclick = () => {
    last = -1;
    $("settings").hidden = !$("settings").hidden;
    render();
  };
  $("offset").onchange = () => {
    offset = Number($("offset").value) || 0;
    save();
  };
  $("clear").onclick = () => {
    selected.clear();
    stopLoop();
    render();
    save();
  };
  $("play").onclick = () => {
    const v = video();
    if (!v) {
      status("영상 요소를 찾지 못했습니다");
      return;
    }
    generation++;
    resume = null;
    if (!v.paused) {
      v.pause();
      return;
    }
    resume = { tries: 0, after: 0 };
    playWhenReady(v);
  };
  // Only the latest request may retry. A deliberate pause invalidates older promises.
  function playWhenReady(v) {
    if (
      !resume ||
      !v ||
      pending ||
      v.seeking ||
      performance.now() < resume.after
    )
      return;
    if (!v.paused) {
      resume = null;
      return;
    }
    const token = generation,
      job = resume;
    job.tries++;
    job.after = Infinity;
    v.play()
      .then(() => {
        if (token === generation && resume === job) resume = null;
      })
      .catch((error) => {
        if (dead || token !== generation || resume !== job) return;
        if (error.name === "AbortError" && job.tries < 2) {
          job.after = performance.now() + 300;
          return;
        }
        resume = null;
        if (v.paused) status("재생 대기 · ▶Ⅱ를 눌러 주세요");
      });
  }
  function verifySeek(now, v) {
    const req = pending;
    if (!req) return;
    const clock = performance.now(),
      elapsed = clock - req.at;
    // A buffering player may publish the requested time before seeking finishes.
    if (v?.seeking) {
      if (elapsed < 8000) return;
      stopLoop();
      status("이동 대기 시간 초과 · 버퍼링 후 다시 시도하세요");
      return;
    }
    if (req.mode === "waiting") {
      if (clock < req.nextScan) return;
      req.nextScan = clock + 250;
      scanAt = 0;
      if (seekBar(req)) return;
      if (elapsed < 2000) return;
    } else {
      if (elapsed < 100) return;
      const tolerance = req.mode === "bar" ? 1 : 0.25;
      if (
        now >= req.t - tolerance &&
        now <= req.t + tolerance + (Math.min(elapsed, 1000) * rate) / 1000
      ) {
        pending = null;
        status(
          fmt(req.t) +
            " 이동 확인 · " +
            (req.mode === "bar" ? "재생바" : "영상"),
        );
        return;
      }
      if (elapsed < (req.mode === "bar" ? 2000 : 850)) return;
    }
    scanAt = 0;
    if (!req.bar && req.mode !== "waiting" && seekBar(req)) return;
    if (req.direct < 2 && seekDirect(req, v)) return;
    if (!req.bar && req.mode !== "waiting") {
      waitForBar(req, v);
      return;
    }
    stopLoop();
    status(
      "이동 미확인 · 목표 " +
        fmt(req.t) +
        " / 현재 " +
        (Number.isFinite(now) ? fmt(now) : "--:--") +
        " · 재생바를 표시한 뒤 다시 눌러 주세요",
    );
  }
  let rateVideo = null,
    attempts = 0,
    nextRate = 0;
  function applyRate(v) {
    if (!v) return;
    if (rateVideo !== v) {
      rateVideo = v;
      attempts = 0;
      nextRate = 0;
    }
    if (v.playbackRate === rate) {
      if (performance.now() > nextRate + 1000) attempts = 0;
      return;
    }
    if (performance.now() < nextRate || attempts > 3) return;
    if (attempts++ === 3) {
      status("배속 적용 실패 · 실제 " + v.playbackRate + "×");
      return;
    }
    nextRate = performance.now() + 400;
    try {
      v.playbackRate = rate;
    } catch (e) {
      status("배속 오류 · " + e.message);
    }
  }
  $("audio").onclick = () => {
    scanAt = 0;
    const v = video();
    if (!v) {
      status("영상 없음 · 접기로 Disney+ 재생바를 확인하세요");
      return;
    }
    v.muted = false;
    if (!v.volume) v.volume = 0.5;
    status("영상 음소거 해제 요청");
  };
  $("speed").onchange = () => {
    rate = Number($("speed").value);
    const v = video();
    rateVideo = null;
    if (v) {
      applyRate(v);
      status("요청 " + rate + "× · 실제 배속은 위에 표시됩니다");
    } else status("영상 요소를 찾지 못했습니다");
    save();
  };
  $("prev").onclick = () => {
    stopLoop();
    const at = time() - offset;
    const i = rows().findLastIndex((r) => r.start < at);
    jump(last >= 0 ? Math.max(0, last - 1) : Math.max(0, i));
  };
  $("next").onclick = () => {
    stopLoop();
    const at = time() - offset;
    const i = rows().findIndex((r) => r.start > at);
    jump(i < 0 ? rows().length - 1 : i);
  };
  $("en").onclick = () => {
    showEN = !showEN;
    $("en").classList.toggle("active", showEN);
    render();
    save();
  };
  $("kr").onclick = () => {
    showKR = !showKR;
    $("kr").classList.toggle("active", showKR);
    render();
    save();
  };
  const ordered = () => [...selected].sort((a, b) => a - b);
  function startLoop(i) {
    loop = true;
    li = ordered().indexOf(i);
    $("repeat").classList.add("active");
    $("repeat").textContent = "중지";
    jump(i);
  }
  $("repeat").onclick = () => {
    if (loop) {
      stopLoop();
      return;
    }
    if (!selected.size) {
      status("대사를 체크하면 반복이 시작됩니다");
      return;
    }
    startLoop(ordered()[0]);
  };
  $("hide").onclick = () => {
    collapsed = true;
    $("panel").style.display = "none";
    $("mini").style.display = "block";
    layout();
  };
  $("mini").onclick = () => {
    collapsed = false;
    render();
    $("panel").style.display = "flex";
    $("mini").style.display = "none";
    layout();
  };
  let lastSeek = 0;
  timer = setInterval(() => {
    if (dead) return;
    if (key !== location.origin + location.pathname) {
      remove();
      return;
    }
    if (panel.inert) return;
    const v = video();
    applyRate(v);
    const now = time();
    verifySeek(now, v);
    playWhenReady(v);
    const live =
      (Number.isFinite(now) ? fmt(now) : "--:--") +
      " · " +
      (v
        ? (v.paused ? "정지" : "재생") +
          " · 실제 " +
          v.playbackRate +
          "×" +
          (v.muted || !v.volume ? " · 음소거" : "")
        : "영상 미감지 · 배속 불가") +
      (loop ? " · 반복 " + (li + 1) + "/" + selected.size : "");
    if ($("live").textContent !== live) $("live").textContent = live;
    const t = now - offset,
      a = rows();
    if (!Number.isFinite(t) || !a.length) return;
    let i = a.findIndex((r) => r.start <= t && t < r.end);
    if (i !== last) {
      $("list").children[last]?.classList.remove("now");
      if (i >= 0) {
        const el = $("list").children[i];
        el?.classList.add("now");
        if (follow && !collapsed && el) {
          const list = $("list");
          if (
            el.offsetTop < list.scrollTop ||
            el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight
          )
            el.scrollIntoView({ block: "nearest" });
        }
      }
      last = i;
    }
    if (
      !pending &&
      loop &&
      selected.size &&
      (!v || !v.paused) &&
      (!v || !v.seeking) &&
      Date.now() - lastSeek > 120
    ) {
      const ids = ordered(),
        r = a[ids[li % ids.length]];
      if (r && t >= r.end) {
        li = (li + 1) % ids.length;
        lastSeek = Date.now();
        jump(ids[li]);
      }
    }
  }, 80);
  function remove() {
    dead = true;
    cancelPlaybackRequest();
    clearInterval(timer);
    window.visualViewport?.removeEventListener("resize", resize);
    window.visualViewport?.removeEventListener("scroll", resize);
    window.removeEventListener("resize", resize);
    db?.close();
    host.remove();
    delete window.__englishLabV4;
  }
  $("close").onclick = remove;
  window.__englishLabV4 = { remove };
})();
