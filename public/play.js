// Tutorial-short free games powered by Escalation Ledger's frozen v3 model and prospective forecasts.
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = p => (100 * Number(p)).toFixed(1) + "%";
  const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const FLAGS = {
    CHN: "🇨🇳", TWN: "🇹🇼", PHL: "🇵🇭", IND: "🇮🇳", PAK: "🇵🇰", PRK: "🇰🇵", KOR: "🇰🇷",
    ISR: "🇮🇱", IRN: "🇮🇷", VEN: "🇻🇪", GUY: "🇬🇾", ETH: "🇪🇹", ERI: "🇪🇷", AZE: "🇦🇿",
    ARM: "🇦🇲", RUS: "🇷🇺", EST: "🇪🇪", TUR: "🇹🇷", GRC: "🇬🇷", THA: "🇹🇭", KHM: "🇰🇭",
  };
  const flag = code => FLAGS[code] || "🏳️";

  // ---------------- Procedural Tactical Sound Engine (Web Audio API) ----------------
  window.__sfxLog = window.__sfxLog || [];
  const SFX = (() => {
    let ctx = null, muted = false;
    function ac() {
      if (muted) return null;
      if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); }
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    }
    function logEvt(name) {
      const t = Math.round(performance.now());
      window.__sfxLog.push({ name, t });
      window.dispatchEvent(new CustomEvent("ledger:sfx", { detail: { name, t } }));
    }
    function tone(freq, dur, type = "triangle", gain = 0.14, delay = 0, endFreq = null) {
      const c = ac(); if (!c) return;
      const t0 = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function noise(dur, gain = 0.18, cutoff = 900) {
      const c = ac(); if (!c) return;
      const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = c.createBufferSource(); src.buffer = buf;
      const flt = c.createBiquadFilter(); flt.type = "lowpass"; flt.frequency.value = cutoff;
      const g = c.createGain();
      g.gain.setValueAtTime(gain, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
      src.connect(flt).connect(g).connect(c.destination);
      src.start();
    }
    return {
      isMuted: () => muted,
      toggle: () => { muted = !muted; return muted; },
      click: () => { logEvt("click"); tone(520, 0.045, "triangle", 0.08, 0, 260); },
      flag: () => { logEvt("flag"); tone(660, 0.06, "sine", 0.10, 0); tone(880, 0.07, "sine", 0.10, 0.06); },
      safe: (step = 1) => { logEvt("safe"); const f = 420 + step * 55; tone(f, 0.11, "sine", 0.13, 0); tone(f * 1.25, 0.14, "triangle", 0.10, 0.05); },
      mine: () => { logEvt("mine"); tone(160, 0.36, "sawtooth", 0.16, 0, 38); noise(0.35, 0.24, 700); },
      profit: () => { logEvt("profit"); tone(523, 0.10, "triangle", 0.13, 0); tone(659, 0.12, "triangle", 0.13, 0.07); tone(784, 0.18, "sine", 0.14, 0.14); },
      loss: () => { logEvt("loss"); tone(240, 0.24, "sawtooth", 0.13, 0, 95); noise(0.18, 0.14, 500); },
      oracle: (p = 0.2) => { logEvt("oracle"); const f = 260 + Math.min(1, Math.max(0, p)) * 540; tone(f, 0.22, "sine", 0.14, 0, f * 1.15); },
      stamp: () => { logEvt("stamp"); tone(140, 0.12, "triangle", 0.2, 0, 60); tone(587, 0.18, "sine", 0.12, 0.06); tone(880, 0.22, "sine", 0.12, 0.12); },
    };
  })();

  const sfxBtn = document.getElementById("sfx-toggle");
  if (sfxBtn) {
    sfxBtn.onclick = () => {
      const m = SFX.toggle();
      sfxBtn.textContent = m ? "🔇 Mute" : "🔊 SE";
      if (!m) SFX.click();
    };
  }

  let data = null;
  let activeGame = "sweeper"; // "sweeper" | "underwriter" | "oracle"
  let roundResult = null;
  let swState = null, uwState = null, orState = null;

  async function ensureInit() {
    if (data) return data;
    const r = await fetch("/api/play/init");
    data = await r.json();
    updateBadge(data.ledger?.total_plays || 0);
    return data;
  }

  function updateBadge(n) {
    const el = document.getElementById("play-count");
    if (!el) return;
    if (n > 0) { el.style.display = "inline-block"; el.textContent = `${n} plays`; }
  }

  async function pingEvent(game, event) {
    try {
      const r = await fetch("/api/play/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game, event }) });
      const j = await r.json();
      if (j.total_plays != null) updateBadge(j.total_plays);
    } catch {}
  }

  function jumpToLive(attacker, defender) {
    const qa = document.getElementById("qa"), qd = document.getElementById("qd");
    if (qa && qd) { qa.value = attacker; qd.value = defender; }
    if (window.setView) window.setView("quick");
  }

  // ---------------- 1. Sweeper (3x3, 2 mines) ----------------
  function initSweeper() {
    roundResult = null;
    const minesPool = shuffle(data.cases.filter(c => c.p_v3 >= 0.44)).slice(0, 2);
    const safePool = shuffle(data.cases.filter(c => c.p_v3 <= 0.28)).slice(0, 7);
    const tiles = shuffle([
      ...minesPool.map(c => ({ ...c, isMine: true, open: false, flag: false })),
      ...safePool.map(c => ({ ...c, isMine: false, open: false, flag: false })),
    ]);
    tiles.forEach((t, idx) => {
      const r = Math.floor(idx / 3), col = idx % 3;
      let adj = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr, nc = col + dc;
        if (nr >= 0 && nr < 3 && nc >= 0 && nc < 3 && tiles[nr * 3 + nc].isMine) adj++;
      }
      t.adj = adj;
    });
    swState = { tiles, flagMode: false, status: "playing", ticker: "Dodge the 2 high-risk mines (real p_v3 ≥ 44%)." };
    pingEvent("sweeper", "start");
    renderPlay();
  }

  function clickSweeper(idx, forceFlag = false) {
    if (!swState || swState.status !== "playing") return;
    const t = swState.tiles[idx];
    if (t.open) return;
    if (forceFlag || swState.flagMode) {
      t.flag = !t.flag;
      SFX.flag();
      renderPlay();
      return;
    }
    if (t.flag) return;
    t.open = true;
    if (t.isMine) {
      swState.status = "lost";
      swState.tiles.forEach(x => { x.open = true; });
      SFX.mine();
      swState.ticker = `BOOM! ${t.short_title} has real p_v3 = ${pct(t.p_v3)}.`;
      const openedSafe = swState.tiles.filter(x => !x.isMine && x.open).length;
      roundResult = { game: "sweeper", score_label: `Cleared ${openedSafe}/7 (hit ${t.attacker_code}→${t.defender_code})`, summary: `3x3 Sweeper · real p_v3 ${pct(t.p_v3)}`, pair: [t.attacker, t.defender] };
    } else {
      const opened = swState.tiles.filter(x => !x.isMine && x.open).length;
      const rem = 7 - opened;
      swState.ticker = `${t.short_title}: SAFE (${pct(t.p_v3)}). ${rem} safe left.`;
      if (rem === 0) {
        swState.status = "won";
        swState.tiles.forEach(x => { x.open = true; });
        SFX.stamp();
        roundResult = { game: "sweeper", score_label: "Cleared 7/7 (3x3)", summary: "3x3 Sweeper · all 7 lower-risk crises cleared", pair: [t.attacker, t.defender] };
      } else {
        SFX.safe(opened);
      }
    }
    renderPlay();
  }

  // ---------------- 2. Underwriter (3 ships) ----------------
  function initUnderwriter() {
    roundResult = null;
    const low = shuffle(data.cases.filter(c => c.p_v3 < 0.16))[0];
    const mid = shuffle(data.cases.filter(c => c.p_v3 >= 0.16 && c.p_v3 < 0.35))[0];
    const high = shuffle(data.cases.filter(c => c.p_v3 >= 0.35))[0];
    uwState = { contracts: shuffle([low, mid, high]), step: 0, capital: 100, lastDelta: null, log: [] };
    pingEvent("underwriter", "start");
    renderPlay();
  }

  function actUnderwriter(action) {
    if (!uwState || uwState.step >= 3) return;
    const c = uwState.contracts[uwState.step];
    let delta = 0, note = "", stamp = "SKIPPED";
    if (action === "insure") {
      const hit = Math.random() < c.p_v3;
      delta = hit ? -60 : 30;
      note = hit ? `Escalation hit (-$60k)` : `Safe passage (+$30k)`;
      stamp = hit ? "SUNK" : "INSURED";
      if (hit) SFX.loss(); else SFX.profit();
    } else {
      note = `Skipped ($0k)`;
      SFX.click();
    }
    uwState.capital += delta;
    uwState.lastDelta = delta;
    uwState.log.push({ c, action, delta, note, stamp });
    uwState.step++;
    if (uwState.step >= 3) {
      const net = uwState.capital - 100;
      SFX.stamp();
      roundResult = {
        game: "underwriter",
        score_label: `$${uwState.capital}k (${net >= 0 ? "+" : ""}$${net}k)`,
        summary: `Underwriter's Desk · 3 ships · ${uwState.log.map(x => `${x.c.attacker_code}→${x.c.defender_code} ${pct(x.c.p_v3)}`).join(", ")}`,
        pair: [c.attacker, c.defender],
      };
    }
    renderPlay();
  }

  // ---------------- 3. Black-Box Oracle (3 probes + 1 guess) ----------------
  function initOracle() {
    roundResult = null;
    const ch = data.challenges[Math.floor(Math.random() * data.challenges.length)];
    orState = { levers: { J2: "low", J8: "low", J7: "low" }, probes: [], lastP: null, challenge: ch, answered: null, busy: false };
    pingEvent("oracle", "start");
    renderPlay();
  }

  async function probeOracleUI() {
    if (!orState || orState.busy || orState.probes.length >= 3 || orState.answered) return;
    orState.busy = true; renderPlay();
    try {
      const r = await fetch("/api/play/oracle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ levers: orState.levers }) });
      const j = await r.json();
      orState.lastP = j.p_war;
      orState.probes.push({ levers: { ...orState.levers }, p_war: j.p_war, band: j.band });
      SFX.oracle(j.p_war);
    } finally {
      orState.busy = false; renderPlay();
    }
  }

  function answerOracle(key) {
    if (!orState || orState.answered) return;
    orState.answered = key;
    const ok = key === orState.challenge.answer;
    if (ok) SFX.stamp(); else SFX.loss();
    roundResult = {
      game: "oracle",
      score_label: `${ok ? "Solved" : "Missed"} in ${orState.probes.length}/3 probes`,
      summary: `Black-Box Oracle · real model_v3.json (${orState.challenge.id})`,
      pair: ["China", "Taiwan"],
    };
    renderPlay();
  }

  // ---------------- Signature Pad & 1200x630 PNG Card ----------------
  let sigHasInk = false;
  function wireSigPad() {
    const cv = document.getElementById("sig-pad");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    ctx.strokeStyle = "#15263b"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
    let drawing = false;
    sigHasInk = false;
    const pos = e => {
      const r = cv.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      return [(pt.clientX - r.left) * (cv.width / r.width), (pt.clientY - r.top) * (cv.height / r.height)];
    };
    const start = e => { drawing = true; sigHasInk = true; const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); e.preventDefault(); };
    const move = e => { if (!drawing) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); e.preventDefault(); };
    const end = () => { drawing = false; };
    cv.onmousedown = start; cv.onmousemove = move; window.addEventListener("mouseup", end);
    cv.ontouchstart = start; cv.ontouchmove = move; cv.ontouchend = end;
    const clr = document.getElementById("sig-clear");
    if (clr) clr.onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); sigHasInk = false; SFX.click(); };
  }

  function buildSharePng(record) {
    const out = document.createElement("canvas");
    out.width = 1200; out.height = 630;
    const ctx = out.getContext("2d");

    ctx.fillStyle = "#e5ebf0"; ctx.fillRect(0, 0, 1200, 630);
    ctx.fillStyle = "#fbfcfd"; ctx.fillRect(40, 40, 1120, 550);
    ctx.fillStyle = "#15263b"; ctx.fillRect(40, 40, 1120, 92);
    ctx.fillStyle = "#b0123c"; ctx.fillRect(40, 132, 1120, 8);

    ctx.fillStyle = "#fbfcfd";
    ctx.font = "700 42px 'Barlow Condensed', Arial, sans-serif";
    ctx.fillText("ESCALATION LEDGER · PLAY CERTIFICATE", 76, 100);
    ctx.font = "600 20px 'Source Sans 3', Arial, sans-serif";
    ctx.fillStyle = "#c3d2e0";
    ctx.fillText("Telegraph Testnet · model_v3.json", 840, 98);

    const gameNames = { sweeper: "3x3 FLASHPOINT SWEEPER", underwriter: "UNDERWRITER'S DESK", oracle: "BLACK-BOX ORACLE" };
    ctx.fillStyle = "#51647a";
    ctx.font = "700 24px 'Barlow Condensed', Arial, sans-serif";
    ctx.fillText(gameNames[record.game] || record.game.toUpperCase(), 76, 200);

    ctx.fillStyle = "#b0123c";
    ctx.font = "700 68px 'Barlow Condensed', Arial, sans-serif";
    ctx.fillText(record.score_label, 76, 276);

    ctx.fillStyle = "#15263b";
    ctx.font = "400 22px 'Source Sans 3', Arial, sans-serif";
    ctx.fillText(record.summary.slice(0, 88), 76, 326);

    ctx.strokeStyle = "#b7c7d6"; ctx.lineWidth = 2;
    ctx.strokeRect(76, 368, 460, 130);
    ctx.fillStyle = "#51647a"; ctx.font = "600 16px 'Source Sans 3', Arial, sans-serif";
    ctx.fillText(`SIGNED BY: ${record.handle}`, 92, 394);

    const sigPad = document.getElementById("sig-pad");
    if (sigPad && sigHasInk) {
      ctx.drawImage(sigPad, 92, 404, 300, 72);
    } else {
      ctx.fillStyle = "#15263b";
      ctx.font = "italic 700 36px Georgia, serif";
      ctx.fillText(record.handle, 104, 462);
    }

    ctx.fillStyle = "#51647a"; ctx.font = "600 18px monospace";
    ctx.fillText(`record_hash: ${record.record_hash.slice(0, 26)}...`, 580, 404);
    ctx.fillText(`signed_at:   ${record.signed_at}`, 580, 438);
    if (record.telegraph_signal_hash) {
      ctx.fillStyle = "#0d6b60";
      ctx.fillText(`live_signal: ${record.telegraph_signal_hash.slice(0, 26)}...`, 580, 472);
    } else {
      ctx.fillText("consent:     v1 (testnet demo)", 580, 472);
    }

    ctx.fillStyle = "#15263b"; ctx.font = "700 20px 'Source Sans 3', Arial, sans-serif";
    ctx.fillText("escalation-ledger.onrender.com/#play", 76, 556);
    return out.toDataURL("image/png");
  }

  async function submitSign(e) {
    e.preventDefault();
    if (!roundResult) return;
    const handle = document.getElementById("sig-handle").value;
    const agreed = document.getElementById("sig-agree").checked;
    const msg = document.getElementById("sig-msg");
    msg.textContent = "Signing…";
    try {
      const r = await fetch("/api/play/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle, agreed,
          game: roundResult.game,
          score_label: roundResult.score_label,
          summary: roundResult.summary,
          telegraph_signal_hash: window.__lastSignalHash || null,
        }),
      });
      const j = await r.json();
      if (!r.ok) { msg.textContent = j.error || "Sign failed"; return; }
      data.ledger = j.ledger;
      SFX.stamp();
      msg.textContent = `Signed (${j.record.record_hash.slice(0, 14)}…)`;
      const pngUrl = buildSharePng(j.record);
      const wrap = document.getElementById("png-preview");
      wrap.innerHTML = `<img src="${pngUrl}" alt="Play certificate" style="width:100%;max-width:600px;border:1px solid var(--line);margin-top:10px;display:block">
        <div class="row" style="margin-top:8px">
          <a href="${pngUrl}" download="escalation-ledger-${esc(j.record.game)}.png"><button type="button">Download PNG</button></a>
          <button type="button" class="alt" id="copy-share">Copy Share Text</button>
        </div>`;
      document.getElementById("copy-share").onclick = () => {
        const txt = `Escalation Ledger (${j.record.game}): ${j.record.score_label} — signed by ${j.record.handle} (${j.record.record_hash.slice(0, 12)}…) https://escalation-ledger.onrender.com/#play`;
        navigator.clipboard?.writeText(txt);
        msg.textContent = "Copied share text!";
      };
      renderRecentLedger();
    } catch (err) {
      msg.textContent = String(err);
    }
  }

  function renderRecentLedger() {
    const el = document.getElementById("recent-ledger");
    if (!el || !data?.ledger) return;
    const rows = data.ledger.recent_signed || [];
    el.innerHTML = rows.length
      ? rows.slice(0, 8).map(r => `<div class="mono" style="padding:4px 0;border-bottom:1px solid #dde6ee"><b>${esc(r.handle)}</b> · ${esc(r.game)} · ${esc(r.score_label)} · <span class="muted">${esc(r.record_hash.slice(0, 12))}…</span></div>`).join("")
      : `<div class="muted">No signed runs yet. Be the first!</div>`;
  }

  // ---------------- Render ----------------
  function renderPlay() {
    const root = document.getElementById("play-root");
    if (!root || !data) return;

    const shortsOn = document.body.classList.contains("shortsmode");
    const tabs = `<div class="play-tabs">
      <button type="button" class="${activeGame === "sweeper" ? "" : "alt"}" data-g="sweeper">3×3 Sweeper</button>
      <button type="button" class="${activeGame === "underwriter" ? "" : "alt"}" data-g="underwriter">Underwriter</button>
      <button type="button" class="${activeGame === "oracle" ? "" : "alt"}" data-g="oracle">Oracle</button>
      <button type="button" class="alt" id="shorts-toggle" style="margin-left:auto">${shortsOn ? "📱 9:16 ON" : "📱 Shorts"}</button>
    </div>`;

    let body = "";
    if (activeGame === "sweeper" && swState) {
      const opened = swState.tiles.filter(x => !x.isMine && x.open).length;
      const pctDone = Math.round((opened / 7) * 100);
      body = `<div class="play-stage">
        <div class="row" style="justify-content:space-between">
          <div class="stage-hook">CAN YOU DODGE 2 WAR MINES?</div>
          ${swState.status !== "playing" ? `<span class="stamp-badge ${swState.status === "won" ? "ok" : "bad"}">${swState.status === "won" ? "CLEARED" : "BUSTED"}</span>` : ""}
        </div>
        <div class="row" style="justify-content:space-between;font-size:13px">
          <span class="muted">SAFE LEFT: <b>${7 - opened}/7</b></span>
          <div class="row">
            <button type="button" class="alt" id="sw-mode" style="margin:0;padding:5px 10px;font-size:14px">${swState.flagMode ? "🚩 Flag Mode" : "🔍 Open Mode"}</button>
            <button type="button" class="alt" id="sw-reset" style="margin:0;padding:5px 10px;font-size:14px">↻ New</button>
          </div>
        </div>
        <div class="prog-track"><div class="prog-fill" style="width:${pctDone}%"></div></div>
        <div class="sweeper-grid">
          ${swState.tiles.map((t, i) => {
            const cls = t.open ? (t.isMine ? "sw-tile mine" : "sw-tile open") : (t.flag ? "sw-tile flag" : "sw-tile");
            const dot = t.trigger === "violent_act" ? `<span class="dot-clash">● CLASH</span>` : `<span class="dot-drills">● DRILLS</span>`;
            const inner = t.open
              ? (t.isMine ? `<b>💥 MINE</b><span>${esc(pct(t.p_v3))}</span>` : `<span class="sw-num n${Math.min(2, t.adj)}">${t.adj}</span><span class="muted">${esc(pct(t.p_v3))}</span>`)
              : (t.flag ? `<b>🚩 FLAG</b><span>${flag(t.attacker_code)}→${flag(t.defender_code)}</span>` : `<b>${flag(t.attacker_code)} ${esc(t.attacker_code)}→${esc(t.defender_code)} ${flag(t.defender_code)}</b>${dot}`);
            return `<button type="button" class="${cls}" data-sw="${i}">${inner}</button>`;
          }).join("")}
        </div>
        <div class="muted" style="text-align:center">${esc(swState.ticker)}</div>
      </div>`;
    } else if (activeGame === "underwriter" && uwState) {
      const done = uwState.step >= 3;
      const cur = !done ? uwState.contracts[uwState.step] : null;
      const deltaBadge = uwState.lastDelta != null && uwState.lastDelta !== 0
        ? `<span class="uw-delta ${uwState.lastDelta > 0 ? "up" : "dn"}">${uwState.lastDelta > 0 ? "+" : ""}$${uwState.lastDelta}k</span>` : "";
      body = `<div class="play-stage">
        <div class="row" style="justify-content:space-between">
          <div class="stage-hook">3 SHIPS · REAL WAR ODDS</div>
          <button type="button" class="alt" id="uw-reset" style="margin:0;padding:5px 10px;font-size:14px">↻ New</button>
        </div>
        <div class="uw-cap">$${uwState.capital}k${deltaBadge}</div>
        ${cur ? `
          <div style="margin:12px 0;padding:12px;background:rgba(255,255,255,.06);border-left:3px solid #fbbf24">
            <div style="font:700 20px/1.2 var(--head)">CONTRACT ${uwState.step + 1}/3: ${flag(cur.attacker_code)} ${esc(cur.route)}</div>
            <div class="muted">${esc(cur.attacker)} → ${esc(cur.defender)} (${esc(cur.trigger_label)})</div>
          </div>
          <div class="row">
            <button type="button" id="uw-insure" style="background:var(--accent);border-color:var(--accent)">Insure (+$30k / -$60k)</button>
            <button type="button" class="alt" id="uw-skip">Skip ($0k)</button>
            <button type="button" class="alt" id="uw-live">Telegraph Live →</button>
          </div>` : `<div style="margin:12px 0"><span class="stamp-badge ${uwState.capital >= 100 ? "ok" : "bad"}">${uwState.capital >= 100 ? "PROFIT" : "LOSS"} · $${uwState.capital}k</span></div>`}
        ${uwState.log.length ? `<div style="margin-top:12px">${uwState.log.map(x => `<div class="mono"><b>${esc(x.stamp)}</b> · ${esc(x.c.attacker_code)}→${esc(x.c.defender_code)} (real p_v3 ${pct(x.c.p_v3)}) · ${esc(x.note)}</div>`).join("")}</div>` : ""}
      </div>`;
    } else if (activeGame === "oracle" && orState) {
      const ch = orState.challenge;
      body = `<div class="play-stage">
        <div class="row" style="justify-content:space-between">
          <div class="stage-hook">CRACK THE HIDDEN WAR LAW</div>
          <button type="button" class="alt" id="or-reset" style="margin:0;padding:5px 10px;font-size:14px">↻ New</button>
        </div>
        <div class="oracle-dial">${orState.lastP != null ? pct(orState.lastP) : "??.?%"}</div>
        <div class="muted">Probes used: ${orState.probes.length}/3 · real <code>model_v3.json</code></div>
        <div class="row" style="margin-top:10px">
          ${[["J2", "Defender's stakes"], ["J8", "Attacker's power"], ["J7", "Ruler's risk"]].map(([k, lbl]) =>
            `<button type="button" class="${orState.levers[k] === "high" ? "" : "alt"}" data-lever="${k}" style="margin:0;padding:6px 12px">${esc(lbl)}: <b>${esc(orState.levers[k].toUpperCase())}</b></button>`
          ).join("")}
        </div>
        <button type="button" id="or-probe" style="background:var(--accent);border-color:var(--accent)" ${orState.busy || orState.probes.length >= 3 || orState.answered ? "disabled" : ""}>Probe Oracle</button>
        ${orState.probes.length ? `<div style="margin-top:10px">${orState.probes.map((p, i) => `<div class="mono">#${i + 1} [J2:${p.levers.J2} J8:${p.levers.J8} J7:${p.levers.J7}] → <b>${pct(p.p_war)}</b> (${p.band})</div>`).join("")}</div>` : ""}
        <div style="margin-top:14px;border-top:1px solid rgba(255,255,255,.15);padding-top:10px">
          <b>${esc(ch.question)}</b>
          <div class="row" style="margin-top:8px">
            ${ch.options.map(o => `<button type="button" class="${orState.answered === o.key ? "" : "alt"}" data-ans="${o.key}" ${orState.answered ? "disabled" : ""} style="margin:0;padding:6px 12px">${esc(o.label)}</button>`).join("")}
          </div>
          ${orState.answered ? `<p style="margin-top:8px"><span class="stamp-badge ${orState.answered === ch.answer ? "ok" : "bad"}">${orState.answered === ch.answer ? "LAW CRACKED" : "MISSED"}</span> <span class="muted" style="margin-left:8px">${esc(ch.explanation)}</span></p>` : ""}
        </div>
      </div>`;
    }

    const signBox = roundResult ? `<form id="sig-form" class="card" style="margin-top:12px">
      <div class="tag ok">Round complete · ${esc(roundResult.score_label)}</div>
      <p class="muted">Enter your name, sign, and agree to the testnet terms to generate a shareable PNG certificate.</p>
      <div class="grid">
        <div>
          <label>Name / Handle (required)<input id="sig-handle" maxlength="32" placeholder="e.g. alice" required></label>
          <label style="display:flex;gap:8px;align-items:flex-start;margin-top:10px;cursor:pointer">
            <input type="checkbox" id="sig-agree" style="width:auto;margin-top:3px" required>
            <span>I agree this is a testnet demo and consent to record my handle &amp; score on the public play ledger.</span>
          </label>
        </div>
        <div>
          <label>Signature (draw below, or leave blank to auto-stamp)</label>
          <canvas id="sig-pad" class="sig-pad" width="300" height="72"></canvas>
          <button type="button" class="alt" id="sig-clear" style="margin-top:6px;padding:4px 10px;font-size:13px">Clear</button>
        </div>
      </div>
      <div class="row" style="margin-top:12px">
        <button type="submit">Sign &amp; Generate PNG</button>
        <button type="button" class="alt" id="play-live-cta">Verify a route live on Telegraph →</button>
      </div>
      <div id="sig-msg" class="muted" style="margin-top:6px"></div>
      <div id="png-preview"></div>
    </form>` : "";

    const ledgerBox = `<div id="recent-ledger-card" class="card" style="margin-top:12px">
      <div class="tag">Recent Signed Ledger</div>
      <div id="recent-ledger" style="margin-top:6px"></div>
    </div>`;

    root.innerHTML = tabs + body + signBox + ledgerBox;

    document.getElementById("shorts-toggle").onclick = () => {
      document.body.classList.toggle("shortsmode");
      SFX.click();
      renderPlay();
    };

    root.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
      SFX.click();
      activeGame = b.dataset.g;
      if (activeGame === "sweeper" && !swState) initSweeper();
      else if (activeGame === "underwriter" && !uwState) initUnderwriter();
      else if (activeGame === "oracle" && !orState) initOracle();
      else { roundResult = null; renderPlay(); }
    });

    if (activeGame === "sweeper") {
      document.getElementById("sw-mode").onclick = () => { swState.flagMode = !swState.flagMode; SFX.click(); renderPlay(); };
      document.getElementById("sw-reset").onclick = () => { SFX.click(); initSweeper(); };
      root.querySelectorAll("[data-sw]").forEach(b => {
        const i = Number(b.dataset.sw);
        b.onclick = () => clickSweeper(i, false);
        b.oncontextmenu = e => { e.preventDefault(); clickSweeper(i, true); };
      });
    } else if (activeGame === "underwriter") {
      document.getElementById("uw-reset").onclick = () => { SFX.click(); initUnderwriter(); };
      const ins = document.getElementById("uw-insure"); if (ins) ins.onclick = () => actUnderwriter("insure");
      const skp = document.getElementById("uw-skip"); if (skp) skp.onclick = () => actUnderwriter("skip");
      const liv = document.getElementById("uw-live"); if (liv) liv.onclick = () => { const c = uwState.contracts[uwState.step]; jumpToLive(c.attacker, c.defender); };
    } else if (activeGame === "oracle") {
      document.getElementById("or-reset").onclick = () => { SFX.click(); initOracle(); };
      document.getElementById("or-probe").onclick = probeOracleUI;
      root.querySelectorAll("[data-lever]").forEach(b => b.onclick = () => {
        SFX.click();
        const k = b.dataset.lever; orState.levers[k] = orState.levers[k] === "low" ? "high" : "low"; renderPlay();
      });
      root.querySelectorAll("[data-ans]").forEach(b => b.onclick = () => answerOracle(b.dataset.ans));
    }

    if (roundResult) {
      wireSigPad();
      document.getElementById("sig-form").onsubmit = submitSign;
      document.getElementById("play-live-cta").onclick = () => jumpToLive(roundResult.pair[0], roundResult.pair[1]);
    }
    renderRecentLedger();
  }

  window.initPlayTab = async function () {
    await ensureInit();
    if (!swState) initSweeper();
    else renderPlay();
  };

  if (location.hash === "#play") window.initPlayTab();
})();
