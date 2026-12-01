// Tutorial-short free games powered by Escalation Ledger's frozen v3 model and prospective forecasts.
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = p => (100 * Number(p)).toFixed(1) + "%";
  const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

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
    swState = { tiles, flagMode: false, status: "playing", ticker: "Open the 7 lower-risk tiles. Avoid the 2 high-risk mines (p_v3 >= 44%)." };
    pingEvent("sweeper", "start");
    renderPlay();
  }

  function clickSweeper(idx, forceFlag = false) {
    if (!swState || swState.status !== "playing") return;
    const t = swState.tiles[idx];
    if (t.open) return;
    if (forceFlag || swState.flagMode) { t.flag = !t.flag; renderPlay(); return; }
    if (t.flag) return;
    t.open = true;
    if (t.isMine) {
      swState.status = "lost";
      swState.tiles.forEach(x => { x.open = true; });
      swState.ticker = `Boom! ${t.short_title} has p_v3 = ${pct(t.p_v3)}.`;
      const openedSafe = swState.tiles.filter(x => !x.isMine && x.open).length;
      roundResult = { game: "sweeper", score_label: `Cleared ${openedSafe}/7 (hit ${t.attacker_code}→${t.defender_code})`, summary: `3x3 Sweeper · real p_v3 ${pct(t.p_v3)}`, pair: [t.attacker, t.defender] };
    } else {
      const rem = swState.tiles.filter(x => !x.isMine && !x.open).length;
      swState.ticker = `${t.short_title}: safe (${pct(t.p_v3)}). ${rem} safe tile(s) left.`;
      if (rem === 0) {
        swState.status = "won";
        swState.tiles.forEach(x => { x.open = true; });
        roundResult = { game: "sweeper", score_label: "Cleared 7/7 (3x3)", summary: "3x3 Sweeper · all 7 lower-risk crises cleared", pair: [t.attacker, t.defender] };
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
    uwState = { contracts: shuffle([low, mid, high]), step: 0, capital: 100, log: [] };
    pingEvent("underwriter", "start");
    renderPlay();
  }

  function actUnderwriter(action) {
    if (!uwState || uwState.step >= 3) return;
    const c = uwState.contracts[uwState.step];
    let delta = 0, note = "";
    if (action === "insure") {
      const hit = Math.random() < c.p_v3;
      delta = hit ? -60 : 30;
      note = hit ? `Crisis escalated (-$60k)` : `Safe passage (+$30k)`;
    } else {
      note = `Skipped ($0k)`;
    }
    uwState.capital += delta;
    uwState.log.push({ c, action, delta, note });
    uwState.step++;
    if (uwState.step >= 3) {
      const net = uwState.capital - 100;
      roundResult = {
        game: "underwriter",
        score_label: `$${uwState.capital}k (${net >= 0 ? "+" : ""}$${net}k)`,
        summary: `Underwriter's Desk · 3 contracts · ${uwState.log.map(x => `${x.c.attacker_code}→${x.c.defender_code} ${pct(x.c.p_v3)}`).join(", ")}`,
        pair: [c.attacker, c.defender],
      };
    }
    renderPlay();
  }

  // ---------------- 3. Black-Box Oracle (3 probes + 1 guess) ----------------
  function initOracle() {
    roundResult = null;
    const ch = data.challenges[Math.floor(Math.random() * data.challenges.length)];
    orState = { levers: { J2: "low", J8: "low", J7: "low" }, probes: [], challenge: ch, answered: null, busy: false };
    pingEvent("oracle", "start");
    renderPlay();
  }

  async function probeOracleUI() {
    if (!orState || orState.busy || orState.probes.length >= 3 || orState.answered) return;
    orState.busy = true; renderPlay();
    try {
      const r = await fetch("/api/play/oracle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ levers: orState.levers }) });
      const j = await r.json();
      orState.probes.push({ levers: { ...orState.levers }, p_war: j.p_war, band: j.band });
    } finally {
      orState.busy = false; renderPlay();
    }
  }

  function answerOracle(key) {
    if (!orState || orState.answered) return;
    orState.answered = key;
    const ok = key === orState.challenge.answer;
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
    if (clr) clr.onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); sigHasInk = false; };
  }

  function buildSharePng(record) {
    const out = document.createElement("canvas");
    out.width = 1200; out.height = 630;
    const ctx = out.getContext("2d");

    // Background & top navy/crimson editorial frame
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

    // Signature box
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

    // Metadata box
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
          handle,
          agreed,
          game: roundResult.game,
          score_label: roundResult.score_label,
          summary: roundResult.summary,
          telegraph_signal_hash: window.__lastSignalHash || null,
        }),
      });
      const j = await r.json();
      if (!r.ok) { msg.textContent = j.error || "Sign failed"; return; }
      data.ledger = j.ledger;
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

    const tabs = `<div class="play-tabs">
      <button type="button" class="${activeGame === "sweeper" ? "" : "alt"}" data-g="sweeper">3×3 Sweeper</button>
      <button type="button" class="${activeGame === "underwriter" ? "" : "alt"}" data-g="underwriter">Underwriter (3 ships)</button>
      <button type="button" class="${activeGame === "oracle" ? "" : "alt"}" data-g="oracle">Black-Box Oracle</button>
    </div>`;

    let body = "";
    if (activeGame === "sweeper" && swState) {
      body = `<div class="card">
        <div class="row" style="justify-content:space-between">
          <div class="tag">3×3 Flashpoint Sweeper</div>
          <div class="row">
            <button type="button" class="alt" id="sw-mode" style="margin:0;padding:6px 12px">${swState.flagMode ? "Mode: Flag" : "Mode: Open"}</button>
            <button type="button" class="alt" id="sw-reset" style="margin:0;padding:6px 12px">New 3×3</button>
          </div>
        </div>
        <div class="muted" style="margin-top:6px">${esc(swState.ticker)}</div>
        <div class="sweeper-grid">
          ${swState.tiles.map((t, i) => {
            const cls = t.open ? (t.isMine ? "sw-tile mine" : "sw-tile open") : (t.flag ? "sw-tile flag" : "sw-tile");
            const inner = t.open
              ? (t.isMine ? `<b>MINE</b><span>${esc(pct(t.p_v3))}</span>` : `<span class="sw-num">${t.adj}</span><span class="muted">${esc(pct(t.p_v3))}</span>`)
              : (t.flag ? `<b>FLAG</b><span>${esc(t.attacker_code)}→${esc(t.defender_code)}</span>` : `<b>${esc(t.attacker_code)}→${esc(t.defender_code)}</b><span class="muted">${esc(t.trigger_label)}</span>`);
            return `<button type="button" class="${cls}" data-sw="${i}">${inner}</button>`;
          }).join("")}
        </div>
      </div>`;
    } else if (activeGame === "underwriter" && uwState) {
      const done = uwState.step >= 3;
      const cur = !done ? uwState.contracts[uwState.step] : null;
      body = `<div class="card">
        <div class="row" style="justify-content:space-between">
          <div class="tag">Underwriter's Desk · Capital: $${uwState.capital}k</div>
          <button type="button" class="alt" id="uw-reset" style="margin:0;padding:6px 12px">New run</button>
        </div>
        ${cur ? `
          <p style="margin:12px 0 4px"><b>Contract ${uwState.step + 1}/3:</b> ${esc(cur.route)}</p>
          <div class="muted">${esc(cur.attacker)} → ${esc(cur.defender)} (${esc(cur.trigger_label)})</div>
          <div class="row" style="margin-top:10px">
            <button type="button" id="uw-insure">Insure (+$30k / -$60k)</button>
            <button type="button" class="alt" id="uw-skip">Skip ($0k)</button>
            <button type="button" class="alt" id="uw-live">Check live on Telegraph →</button>
          </div>` : `<p class="ok" style="margin-top:10px"><b>Desk closed.</b> Final capital: $${uwState.capital}k.</p>`}
        ${uwState.log.length ? `<div style="margin-top:12px">${uwState.log.map(x => `<div class="mono">${esc(x.c.attacker_code)}→${esc(x.c.defender_code)} (real p_v3 ${pct(x.c.p_v3)}): ${esc(x.note)}</div>`).join("")}</div>` : ""}
      </div>`;
    } else if (activeGame === "oracle" && orState) {
      const ch = orState.challenge;
      body = `<div class="card">
        <div class="row" style="justify-content:space-between">
          <div class="tag">Black-Box Oracle (Probes: ${orState.probes.length}/3)</div>
          <button type="button" class="alt" id="or-reset" style="margin:0;padding:6px 12px">New challenge</button>
        </div>
        <p class="muted" style="margin:6px 0 10px">Toggle 3 hidden-weight levers, probe the real <code>model_v3.json</code>, then answer.</p>
        <div class="row">
          ${[["J2", "Defender's stakes"], ["J8", "Attacker's power"], ["J7", "Ruler's risk"]].map(([k, lbl]) =>
            `<button type="button" class="alt" data-lever="${k}" style="margin:0;padding:6px 12px">${esc(lbl)}: <b>${esc(orState.levers[k].toUpperCase())}</b></button>`
          ).join("")}
        </div>
        <button type="button" id="or-probe" ${orState.busy || orState.probes.length >= 3 || orState.answered ? "disabled" : ""}>Probe Oracle</button>
        ${orState.probes.length ? `<div style="margin-top:10px">${orState.probes.map((p, i) => `<div class="mono">#${i + 1} [J2:${p.levers.J2} J8:${p.levers.J8} J7:${p.levers.J7}] → <b>${pct(p.p_war)}</b> (${p.band})</div>`).join("")}</div>` : ""}
        <div style="margin-top:14px;border-top:1px solid #dde6ee;padding-top:10px">
          <b>${esc(ch.question)}</b>
          <div class="row" style="margin-top:6px">
            ${ch.options.map(o => `<button type="button" class="${orState.answered === o.key ? "" : "alt"}" data-ans="${o.key}" ${orState.answered ? "disabled" : ""} style="margin:0;padding:6px 12px">${esc(o.label)}</button>`).join("")}
          </div>
          ${orState.answered ? `<p class="${orState.answered === ch.answer ? "ok" : "warn"}" style="margin-top:8px">${orState.answered === ch.answer ? "Correct!" : "Not quite."} ${esc(ch.explanation)}</p>` : ""}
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

    const ledgerBox = `<div class="card" style="margin-top:12px">
      <div class="tag">Recent Signed Ledger</div>
      <div id="recent-ledger" style="margin-top:6px"></div>
    </div>`;

    root.innerHTML = tabs + body + signBox + ledgerBox;

    root.querySelectorAll("[data-g]").forEach(b => b.onclick = () => {
      activeGame = b.dataset.g;
      if (activeGame === "sweeper" && !swState) initSweeper();
      else if (activeGame === "underwriter" && !uwState) initUnderwriter();
      else if (activeGame === "oracle" && !orState) initOracle();
      else { roundResult = null; renderPlay(); }
    });

    if (activeGame === "sweeper") {
      document.getElementById("sw-mode").onclick = () => { swState.flagMode = !swState.flagMode; renderPlay(); };
      document.getElementById("sw-reset").onclick = initSweeper;
      root.querySelectorAll("[data-sw]").forEach(b => {
        const i = Number(b.dataset.sw);
        b.onclick = () => clickSweeper(i, false);
        b.oncontextmenu = e => { e.preventDefault(); clickSweeper(i, true); };
      });
    } else if (activeGame === "underwriter") {
      document.getElementById("uw-reset").onclick = initUnderwriter;
      const ins = document.getElementById("uw-insure"); if (ins) ins.onclick = () => actUnderwriter("insure");
      const skp = document.getElementById("uw-skip"); if (skp) skp.onclick = () => actUnderwriter("skip");
      const liv = document.getElementById("uw-live"); if (liv) liv.onclick = () => { const c = uwState.contracts[uwState.step]; jumpToLive(c.attacker, c.defender); };
    } else if (activeGame === "oracle") {
      document.getElementById("or-reset").onclick = initOracle;
      document.getElementById("or-probe").onclick = probeOracleUI;
      root.querySelectorAll("[data-lever]").forEach(b => b.onclick = () => {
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
