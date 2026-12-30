/* BOMBER-BENCH — Experiment #01 Neo-Arcade Interactive Engine.
   100% real data from opencode-cup-v2: 4+4 Group Stage -> Grand Final,
   Real 9x9 recorded match replay cinema + playable WASD+Space mode,
   FLIP leaderboard, Cost-vs-Survival & Death Anatomy charts, Awards & Quotes,
   VS Mode, and 8-bit Web Audio chiptune SFX. Zero dependencies. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const trim = v => String(+Number(v || 0).toFixed(1));

  const FULL = {
    int: v => nf.format(Math.round(v)),
    pct: v => Number(v).toFixed(1) + "%",
    dec: v => Number(v).toFixed(2),
    ticks: v => Number(v).toFixed(1) + "t",
    sec1: v => Number(v).toFixed(1) + "s",
    usd: v => (v > 0 && v < 0.01 ? "$" + Number(v).toFixed(4) : v < 1 ? "$" + Number(v).toFixed(3) : "$" + Number(v).toFixed(2)),
  };
  const SHORT = {
    int: v => (Math.abs(v) >= 1e3 ? trim(v / 1e3) + "k" : String(Math.round(v))),
    pct: v => trim(v) + "%",
    dec: v => trim(v),
    ticks: v => Math.round(v) + "t",
    sec1: v => trim(v) + "s",
    usd: v => "$" + (v < 0.1 && v > 0 ? Number(v).toFixed(2) : trim(v)),
  };
  const fmt = (m, v) => (v == null ? "—" : FULL[m.format](v));

  const ICONS = {
    points: "🏆",
    win_rate: "👑",
    survival: "⏱️",
    kills: "☠️",
    self_blast: "💣",
    latency_sec: "⚡",
    think_tokens: "🧠",
    cost_usd: "🪙",
  };

  /* ---------- 8-bit Web Audio SFX ---------- */
  let sfxOn = false;
  let audioCtx = null;
  function playSfx(kind) {
    if (!sfxOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (kind === "click") {
        osc.type = "square";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.05);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.start(now); osc.stop(now + 0.06);
      } else if (kind === "bomb") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(110, now + 0.09);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now); osc.stop(now + 0.09);
      } else if (kind === "boom") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(130, now);
        osc.frequency.exponentialRampToValueAtTime(36, now + 0.2);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        osc.start(now); osc.stop(now + 0.21);
      } else if (kind === "powerup") {
        osc.type = "square";
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(660, now + 0.05);
        osc.frequency.setValueAtTime(880, now + 0.1);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now); osc.stop(now + 0.16);
      }
    } catch {}
  }

  const sfxBtn = $("#sfx-btn");
  if (sfxBtn) {
    sfxBtn.addEventListener("click", () => {
      sfxOn = !sfxOn;
      sfxBtn.setAttribute("aria-pressed", sfxOn);
      sfxBtn.innerHTML = `<span class="sfx-dot"></span> SFX: ${sfxOn ? "ON" : "OFF"}`;
      if (sfxOn) playSfx("powerup");
    });
  }

  const state = { metric: "points", lab: "", finalist: false };
  let data, metrics, tabMetrics, arms, company, rows;
  let loadRealReplayByURL = null;

  /* ---------- tooltip helper ---------- */
  const tip = $("#tip");
  function showTipAt(x, y, html) {
    tip.innerHTML = html;
    const clampedX = Math.min(Math.max(8, x), innerWidth - 260);
    const clampedY = Math.max(8, y);
    tip.style.transform = `translate(${clampedX}px, ${clampedY}px)`;
    tip.classList.add("on");
  }
  function hideTip() { tip.classList.remove("on"); }

  /* ---------- scale & ordering ---------- */
  function niceStep(span, count) {
    const raw = span / count;
    const pow = 10 ** Math.floor(Math.log10(raw || 1));
    const n = raw / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
  }

  function scale(values) {
    let lo = Math.min(0, ...values), hi = Math.max(...values);
    if (!(hi > lo)) hi = lo + 1;
    const step = niceStep(hi - lo, 5);
    hi = Math.ceil(hi / step) * step;
    if (lo < 0) lo -= (hi - lo) * 0.02;
    const ticks = [];
    for (let t = Math.ceil(lo / step) * step; t <= hi + step / 2; t += step) ticks.push(+t.toFixed(6));
    return { lo, hi, ticks, x: v => ((v - lo) / (hi - lo)) * 100 };
  }

  const valOf = (arm, m) => arm.medians[m.key];

  function compare(m) {
    const dir = m.lower_is_better ? 1 : -1;
    return (a, b) => {
      const va = valOf(a, m), vb = valOf(b, m);
      if (va == null || vb == null) return (va == null) - (vb == null) || a.order - b.order;
      return (va - vb) * dir || a.order - b.order;
    };
  }

  function visibleArms() {
    return arms.filter(a => (!state.lab || a.company === state.lab) && (!state.finalist || a.finalist));
  }

  function syncURL() {
    const url = new URL(location.href);
    const set = (k, v) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    set("m", state.metric === tabMetrics[0].key ? "" : state.metric);
    set("lab", state.lab);
    set("finalist", state.finalist ? "1" : "");
    history.replaceState(null, "", url);
  }

  /* ---------- HERO & PODIUM ---------- */
  function renderPodium() {
    const finalStage = (data.stages || []).find(s => s.id === "grand_final");
    const top3 = finalStage
      ? finalStage.standings.slice(0, 3).map(s => ({
          name: s.display_name,
          stat: `${s.points} pts · ${s.kills}K`,
        }))
      : arms.slice(0, 3).map(a => ({ name: a.model, stat: `${a.medians.points} pts` }));

    if (top3.length >= 3) {
      const steps = [
        { cls: "p2", medal: "2ND", item: top3[1] },
        { cls: "p1", medal: "1ST 🏆", item: top3[0] },
        { cls: "p3", medal: "3RD", item: top3[2] },
      ];
      $("#podium-steps").innerHTML = steps.map(s =>
        `<div class="p-step ${s.cls}"><span class="medal">${s.medal}</span><b>${esc(s.item.name)}</b><em>${esc(s.item.stat)}</em></div>`
      ).join("");
    }

    $("#fact-models").textContent = arms.length;
    $("#fact-matches").textContent = nf.format(data.setup.total_calls);
    $("#fact-matches-sub").textContent = `${data.setup.matches_total} matches · ${(data.setup.total_reasoning_tokens / 1e6).toFixed(2)}M tok`;
    $("#fact-leader").textContent = data.champion_name || top3[0]?.name || "—";
    $("#fact-leader-name").textContent = `10p tiebreak · 0 self-blasts`;
  }

  /* ---------- 1. CUP TREE (GROUP A + GROUP B -> GRAND FINAL) ---------- */
  function renderCup() {
    const grid = $("#cup-grid");
    if (!grid || !Array.isArray(data.stages)) return;
    if (data.setup?.scoring) $("#cup-scoring").textContent = data.setup.scoring + " · Tiebreak: Wins → Kills → Survival";

    const replayLookup = {
      group_a: ["data/replays/group_a_m1.jsonl", "data/replays/group_a_m2.jsonl"],
      group_b: ["data/replays/group_b_m1.jsonl", "data/replays/group_b_m2.jsonl"],
      grand_final: ["data/replays/grand_final_m1.jsonl"],
    };

    grid.innerHTML = data.stages.map(st => {
      const isFinal = st.id === "grand_final";
      const rowsHtml = (st.standings || []).map((s, idx) => {
        const cls = s.champion ? "champ" : (s.qualified ? "qual" : "");
        const tag = s.champion ? "🏆 " : (s.qualified ? "✅ " : `${idx + 1}. `);
        const costStr = FULL.usd(s.cost_usd || 0);
        return `<div class="cup-row ${cls}">
          <div>
            <b>${tag}${esc(s.display_name)}</b>
            <small>${s.wins}W · ${s.kills} Kill · ${s.self_destructs} Self · ${costStr}</small>
          </div>
          <span class="cup-pts">${s.points}p</span>
        </div>`;
      }).join("");

      const rFiles = replayLookup[st.id] || [];
      const pills = rFiles.map((url, i) =>
        `<button type="button" class="replay-chip" data-replay="${esc(url)}">▶ Watch ${isFinal ? "Grand Final" : "Match " + (i + 1)}</button>`
      ).join("");

      return `<article class="cup-stage ${isFinal ? "is-final" : ""}">
        <div class="cup-stage-head">
          <span>${isFinal ? "🏆 " : ""}${esc(st.name)}</span>
          <small>${FULL.usd(st.total_cost_usd)}</small>
        </div>
        ${rowsHtml}
        <div class="cup-replays">${pills}</div>
      </article>`;
    }).join("");

    grid.querySelectorAll("[data-replay]").forEach(btn => {
      btn.addEventListener("click", () => {
        playSfx("powerup");
        if (loadRealReplayByURL) loadRealReplayByURL(btn.dataset.replay);
        $("#arena").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  /* ---------- 2. FLIP LEADERBOARD ---------- */
  function chips(arm) {
    let html = "";
    if (arm.champion) html += `<span class="chip" style="background:var(--ink);color:var(--gold)">🏆 CHAMP</span>`;
    else if (arm.finalist) html += `<span class="chip" style="background:var(--c)">FINALIST</span>`;
    if (arm.playstyle) html += `<span class="chip style-tag">${esc(arm.playstyle)}</span>`;
    return html;
  }

  function armMeta(arm) {
    const t = arm.totals || {};
    return `${esc(arm.client)} · ${esc(arm.effort_label)} · ${t.matches || arm.games.length} matches · ${t.wall_bonks || 0} wall bonks`;
  }

  function buildRow(arm) {
    const row = document.createElement("div");
    row.className = "lrow";
    row.style.setProperty("--c", company[arm.company].color);
    const id = "games-" + arm.key;
    const dots = arm.games.map((_, i) => `<span class="layer"><span class="dot" data-i="${i}"></span></span>`).join("");
    row.innerHTML =
      `<button class="lhead" type="button" aria-expanded="false" aria-controls="${id}">` +
      `<span class="rk"></span>` +
      `<span class="who"><b>${esc(arm.model)}${chips(arm)}</b><small>${armMeta(arm)}</small></span>` +
      `<span class="strip" aria-hidden="true"><span class="grid"></span><span class="fill-bar"></span><span class="layer range"></span>${dots}<span class="layer"><span class="med"></span></span></span>` +
      `<span class="val"></span><span class="caret" aria-hidden="true"></span></button>` +
      `<div class="drawer" id="${id}"><div><div class="drawer-in"></div></div></div>`;
    row.firstChild.addEventListener("click", () => { playSfx("click"); toggleRow(row, arm); });
    row._arm = arm;
    return row;
  }

  function toggleRow(row, arm) {
    const open = !row.classList.contains("open");
    const inner = $(".drawer-in", row);
    if (open && !inner.firstChild) {
      const t = arm.totals || {};
      const note = arm.note
        ? `<div class="scout-note"><strong>Scouting Report (${esc(arm.suicide_profile || "Fighter")}):</strong> ${esc(arm.note)} <br><small style="color:var(--muted)">Total bombs: ${t.bombs_placed} · Bricks: ${t.bricks_destroyed} · WAIT rate: ${t.wait_pct}% · Most expensive WAIT: ${FULL.usd(t.most_expensive_wait_usd || 0)}</small></div>`
        : "";
      inner.innerHTML = note + gamesTable([arm], { grouped: false, label: `${arm.model} matches` });
    }
    row.classList.toggle("open", open);
    row.firstChild.setAttribute("aria-expanded", open);
  }

  function place(layer, pct) { layer.style.transform = `translateX(${pct}%)`; }

  function update(animate) {
    const m = metrics[state.metric];
    const board = $("#board");
    const shown = visibleArms().sort(compare(m));
    const values = shown.flatMap(a => [valOf(a, m), ...a.games.map(g => g[m.key])]).filter(v => v != null);
    const s = scale(values.length ? values : [0]);
    const flip = animate && !reduced && board.classList.contains("drawn");
    const before = new Map();
    if (flip) for (const r of rows) if (!r.classList.contains("hidden")) before.set(r, r.getBoundingClientRect().top);

    const shownSet = new Set(shown);
    const order = [...shown.map(a => rows.find(r => r._arm === a)), ...rows.filter(r => !shownSet.has(r._arm))];
    for (const row of rows) row.classList.toggle("hidden", !shownSet.has(row._arm));
    if (order.some((r, i) => board.children[i] !== r)) {
      for (const r of order) board.append(r);
      board.offsetHeight;
    }

    let rank = 0;
    shown.forEach((arm, i) => {
      const row = order[i];
      const med = valOf(arm, m);
      row.classList.toggle("is-first", rank === 0 && med != null);
      $(".rk", row).textContent = med == null ? "–" : ++rank;
      const val = $(".val", row);
      val.textContent = med == null ? "n/a" : fmt(m, med);
      val.classList.toggle("na", med == null);

      const strip = $(".strip", row);
      $(".grid", strip).innerHTML = s.ticks.map(t => `<i style="left:${s.x(t)}%"></i>`).join("");
      const fill = $(".fill-bar", strip);
      fill.style.transform = med == null ? "scaleX(0)" : `scaleX(${Math.max(0, Math.min(1, s.x(med) / 100))})`;

      const layers = strip.querySelectorAll(".layer");
      const gameVals = arm.games.map(g => g[m.key]);
      const known = gameVals.filter(v => v != null);
      const range = layers[0];
      if (known.length) {
        const a = s.x(Math.min(...known)), b = s.x(Math.max(...known));
        range.style.transform = `translateX(${a}%) scaleX(${Math.max((b - a) / 100, 0.0001)})`;
        range.style.opacity = "";
      } else {
        range.style.opacity = "0";
      }
      gameVals.forEach((v, gi) => {
        const layer = layers[gi + 1];
        layer.style.opacity = v == null ? "0" : "";
        place(layer, s.x(v == null ? s.lo : v));
      });
      const medLayer = layers[layers.length - 1];
      medLayer.style.opacity = med == null ? "0" : "";
      if (med != null) place(medLayer, s.x(med));
    });

    $("#axis").innerHTML = s.ticks.map(t => `<span style="left:${s.x(t)}%">${SHORT[m.format](t)}</span>`).join("");
    $("#board-empty").textContent = shown.length ? "" : "No fighters match these filters.";
    $("#metric-note").textContent = m.definition;

    if (flip) {
      const moved = [];
      for (const row of rows) {
        if (row.classList.contains("hidden")) continue;
        const was = before.get(row);
        const now = row.getBoundingClientRect().top;
        if (was !== undefined && was !== now) {
          row.style.transition = "none";
          row.style.transform = `translateY(${was - now}px)`;
          moved.push(row);
        }
      }
      board.offsetHeight;
      for (const row of moved) { row.style.transition = ""; row.style.transform = ""; }
    }
    renderAllGames();
  }

  function countFilters() {
    const n = [state.lab, state.finalist].filter(Boolean).length;
    const badge = $("#filter-count");
    badge.textContent = n;
    badge.hidden = n === 0;
  }

  function filterMenu() {
    const btn = $("#filter-btn"), panel = $("#filters");
    const open = on => { panel.hidden = !on; btn.setAttribute("aria-expanded", on); };
    btn.addEventListener("click", () => { playSfx("click"); open(panel.hidden); });
    document.addEventListener("pointerdown", e => { if (!panel.hidden && !e.target.closest(".filter-menu")) open(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) open(false); });
    countFilters();
  }

  function buildBoard() {
    const board = $("#board");
    board.textContent = "";
    rows = arms.map(buildRow);
    rows.forEach(r => board.append(r));
    board.classList.remove("loading");

    const tabs = $("#tabs");
    tabs.innerHTML = tabMetrics
      .map(m => `<button class="tab" type="button" data-m="${m.key}" aria-pressed="${m.key === state.metric}"><span>${ICONS[m.key] || ""}</span>${esc(m.label)}</button>`)
      .join("");
    tabs.addEventListener("click", e => {
      const b = e.target.closest(".tab");
      if (!b || b.dataset.m === state.metric) return;
      playSfx("click");
      state.metric = b.dataset.m;
      for (const t of tabs.children) t.setAttribute("aria-pressed", t.dataset.m === state.metric);
      syncURL();
      update(true);
    });

    const lab = $("#f-lab");
    lab.insertAdjacentHTML("beforeend", data.companies.map(c => `<option value="${c.key}">${esc(c.name)}</option>`).join(""));
    lab.value = state.lab;
    lab.addEventListener("change", () => { playSfx("click"); state.lab = lab.value; syncURL(); countFilters(); update(true); });

    const finBox = $("#f-finalist");
    finBox.checked = state.finalist;
    finBox.addEventListener("change", () => { playSfx("click"); state.finalist = finBox.checked; syncURL(); countFilters(); update(true); });

    filterMenu();

    board.addEventListener("pointerover", e => {
      const dot = e.target.closest(".dot");
      if (!dot || e.pointerType !== "mouse") return;
      const arm = dot.closest(".lrow")._arm;
      const game = arm.games[+dot.dataset.i];
      const m = metrics[state.metric];
      const r = dot.getBoundingClientRect();
      showTipAt(r.left + r.width / 2 - 90, r.top - 52, `<b>${fmt(m, game[m.key])}</b>${esc(arm.model)} · ${esc(game.episode)}`);
    });
    board.addEventListener("pointerout", e => { if (e.target.closest(".dot")) hideTip(); });
    addEventListener("scroll", hideTip, { passive: true });

    update(false);
    board.classList.add("drawn");
  }

  /* ---------- 3. EXPERIMENT LAB: FINDINGS & SVG CHARTS ---------- */
  function renderLab() {
    const fastest = [...arms].sort((a, b) => a.medians.latency_sec - b.medians.latency_sec)[0];
    const slowest = [...arms].sort((a, b) => b.medians.latency_sec - a.medians.latency_sec)[0];
    const speedRatio = (slowest.medians.latency_sec / Math.max(0.1, fastest.medians.latency_sec)).toFixed(1);

    const bestVal = [...arms].sort((a, b) => (b.medians.survival / Math.max(0.001, b.medians.cost_usd)) - (a.medians.survival / Math.max(0.001, a.medians.cost_usd)))[0];
    const champ = arms.find(a => a.champion) || arms[0];
    const costRatio = Math.round(champ.medians.cost_usd / Math.max(0.001, bestVal.medians.cost_usd));

    const totalDeaths = arms.reduce((s, a) => s + (a.totals.deaths || 0), 0);
    const totalSelf = arms.reduce((s, a) => s + (a.totals.self_destructs || 0), 0);
    const totalKills = arms.reduce((s, a) => s + (a.totals.kills || 0), 0);
    const selfPct = totalDeaths ? Math.round((100 * totalSelf) / totalDeaths) : 0;

    const topThink = [...arms].sort((a, b) => b.medians.think_tokens - a.medians.think_tokens)[0];

    const findings = [
      {
        k: "⚡ 16× SPEED GAP",
        title: `${fastest.model} (${fastest.medians.latency_sec}s) vs ${slowest.model} (${slowest.medians.latency_sec}s)`,
        body: `Running at identical medium effort, ${fastest.model} decided ${speedRatio}× faster per move and still won Group B & sniped Kimi in the Final.`
      },
      {
        k: "💎 $0.06 MIRACLE",
        title: `${bestVal.model} reached the Final for ${FULL.usd(bestVal.medians.cost_usd)}`,
        body: `${costRatio}× cheaper than champion ${champ.model} (${FULL.usd(champ.medians.cost_usd)}), surviving an average of ${bestVal.medians.survival} ticks per match.`
      },
      {
        k: "💣 #1 KILLER: OWN BOMB",
        title: `${selfPct}% of all eliminations were self-blasts (${totalSelf}/${totalDeaths})`,
        body: `AIs scored ${totalKills} direct opponent kills across 5 matches, but trapped themselves in their own blast lines ${totalSelf} times.`
      },
      {
        k: "🧠 OVERTHINKING TRAP",
        title: `${topThink.model}: ${nf.format(topThink.medians.think_tokens)} tokens/move`,
        body: `Spent ${FULL.usd(topThink.totals.most_expensive_wait_usd)} thinking about a single WAIT move — and still blew itself up twice.`
      }
    ];
    $("#findings-grid").innerHTML = findings.map(f =>
      `<article class="finding-tile"><span class="finding-k">${esc(f.k)}</span><h3>${esc(f.title)}</h3><p>${esc(f.body)}</p></article>`
    ).join("");

    renderScatter();
    renderSpeedBars();
    renderAnatomy(totalDeaths, totalSelf, totalKills);
  }

  function renderScatter() {
    const svg = $("#scatter-svg");
    const W = 540, H = 300;
    const pad = { l: 48, r: 24, t: 22, b: 42 };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;

    const maxCost = Math.max(0.1, ...arms.map(a => a.medians.cost_usd));
    const maxSurv = Math.max(55, ...arms.map(a => a.medians.survival)) * 1.12;
    const minSurv = Math.max(0, Math.min(...arms.map(a => a.medians.survival)) - 6);

    const xOf = c => pad.l + (Math.sqrt(Math.max(0, c)) / Math.sqrt(maxCost)) * pw;
    const yOf = s => pad.t + ph - ((s - minSurv) / Math.max(1, maxSurv - minSurv)) * ph;

    let html = `<rect x="${pad.l}" y="${pad.t}" width="${pw * 0.48}" height="${ph * 0.46}" fill="#e6faee" stroke="#19a95c" stroke-width="2" stroke-dasharray="5 4" rx="8"/>`;
    html += `<text x="${pad.l + 8}" y="${pad.t + 17}" fill="#0f7840" font-size="10.5" font-weight="800" font-family="JetBrains Mono,monospace">✨ SWEET SPOT (Cheap + High Survival)</text>`;

    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ph / 4) * i;
      const v = maxSurv - ((maxSurv - minSurv) / 4) * i;
      html += `<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="rgba(22,24,38,0.12)" stroke-width="1"/>`;
      html += `<text x="${pad.l - 7}" y="${y + 4}" text-anchor="end" fill="#525772" font-size="10.5" font-family="JetBrains Mono,monospace">${Math.round(v)}t</text>`;
    }
    [0, maxCost * 0.05, maxCost * 0.25, maxCost * 0.6, maxCost].forEach(c => {
      const x = xOf(c);
      html += `<line x1="${x}" y1="${pad.t}" x2="${x}" y2="${pad.t + ph}" stroke="rgba(22,24,38,0.1)" stroke-dasharray="2 3"/>`;
      html += `<text x="${x}" y="${H - 22}" text-anchor="middle" fill="#525772" font-size="10.5" font-family="JetBrains Mono,monospace">${FULL.usd(c)}</text>`;
    });

    html += `<text x="${pad.l + pw / 2}" y="${H - 4}" text-anchor="middle" fill="#525772" font-size="11" font-weight="700">Total Tournament List Cost ($, sqrt scale) →</text>`;
    html += `<text x="14" y="${pad.t + ph / 2}" text-anchor="middle" fill="#525772" font-size="11" font-weight="700" transform="rotate(-90 14 ${pad.t + ph / 2})">Avg Survival Ticks →</text>`;

    arms.forEach((a, i) => {
      const cx = xOf(a.medians.cost_usd);
      const cy = yOf(a.medians.survival);
      const act = (a.totals.bombs_placed || 0) + (a.totals.bricks_destroyed || 0);
      const r = Math.max(8, Math.min(18, 6 + Math.sqrt(act) * 2));
      const col = company[a.company].color;
      const dx = cx > W - 135 ? -(r + 6) : (r + 6);
      const anchor = cx > W - 135 ? "end" : "start";
      html += `<g class="sc-dot" data-i="${i}" style="cursor:pointer">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" stroke="#161826" stroke-width="2.5"/>
        <text x="${cx + dx}" y="${cy + 4}" text-anchor="${anchor}" fill="#161826" font-size="11" font-weight="700">${esc(a.model)}</text>
      </g>`;
    });

    svg.innerHTML = html;
    svg.querySelectorAll(".sc-dot").forEach(g => {
      const a = arms[+g.dataset.i];
      g.addEventListener("pointermove", e => {
        showTipAt(e.clientX + 12, e.clientY - 70,
          `<b>${esc(a.model)}</b>Cost: ${FULL.usd(a.medians.cost_usd)} · Avg Survival: ${a.medians.survival}t<br>${a.totals.wins}W · ${a.totals.kills}K · ${a.totals.self_destructs} Self-blasts · ${a.medians.latency_sec}s/tick`);
      });
      g.addEventListener("pointerleave", hideTip);
    });
  }

  function renderSpeedBars() {
    const sorted = [...arms].sort((a, b) => b.medians.think_tokens - a.medians.think_tokens);
    const maxTok = Math.max(100, ...sorted.map(a => a.medians.think_tokens));
    $("#speed-bars").innerHTML = sorted.map(a => {
      const pct = Math.max(4, Math.round((100 * a.medians.think_tokens) / maxTok));
      const col = company[a.company].color;
      return `<div class="sbar-row">
        <div class="sbar-top"><b>${esc(a.model)}</b><span>${nf.format(a.medians.think_tokens)} tok/t · ⏱ ${a.medians.latency_sec}s</span></div>
        <div class="sbar-track"><div class="sbar-fill" style="width:${pct}%;background:${col}"></div></div>
      </div>`;
    }).join("");
  }

  function renderAnatomy(totalDeaths, selfD, kills) {
    const sd = Math.max(0, totalDeaths - selfD - kills);
    const parts = [
      { label: "💣 Own Bomb (Self-Blast)", val: selfD, col: "#ff5a1f", sub: "Trapped inside their own 4-tick fuse blast" },
      { label: "☠️ Direct Opponent Kill", val: kills, col: "#19a95c", sub: "Outplayed and blown up by another AI" },
      { label: "🧱 Sudden Death Wall", val: sd, col: "#1d4ed8", sub: "Crushed by closing spiral steel blocks (tick 30+)" },
    ];
    const r = 70, cx = 100, cy = 100, circ = 2 * Math.PI * r;
    let offset = 0;
    let arcs = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#f4efe0" stroke-width="28"/>`;
    if (totalDeaths > 0) {
      parts.forEach(p => {
        if (!p.val) return;
        const len = (p.val / totalDeaths) * circ;
        arcs += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.col}" stroke-width="28"
          stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})"/>`;
        offset += len;
      });
    }
    arcs += `<circle cx="${cx}" cy="${cy}" r="54" fill="#fff" stroke="#161826" stroke-width="3"/>`;
    arcs += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#161826" font-size="28" font-family="Bungee,sans-serif">${totalDeaths}</text>`;
    arcs += `<text x="${cx}" y="${cy + 16}" text-anchor="middle" fill="#525772" font-size="10" font-weight="800" font-family="JetBrains Mono,monospace">DEATHS</text>`;
    $("#donut-svg").innerHTML = arcs;

    $("#anatomy-list").innerHTML = parts.map(p => {
      const pct = totalDeaths ? Math.round((100 * p.val) / totalDeaths) : 0;
      return `<div class="anatomy-item">
        <div><span class="anatomy-dot" style="background:${p.col}"></span><b>${esc(p.label)}</b><div style="font-size:12px;color:var(--muted)">${esc(p.sub)}</div></div>
        <strong style="font-family:var(--mono);font-size:15px">${p.val} (${pct}%)</strong>
      </div>`;
    }).join("");
  }

  /* ---------- 4. AWARDS & AI BRAIN QUOTES ---------- */
  const QUOTE_TABS = [
    ["famous_last_words", "💀 Famous Last Words"],
    ["overthinking_moments", "🧠 Overthinking Moments"],
    ["kill_quotes", "☠️ Kill Quotes"],
    ["wall_bonk_quotes", "🧱 Wall Bonks"],
    ["top_quotes", "⭐ All Highlights"],
  ];
  let activeQTab = "famous_last_words";

  function renderAwardsAndQuotes() {
    const awards = data.awards || [];
    $("#awards-grid").innerHTML = awards.map(aw => `
      <article class="award-tile">
        <div class="ae">${esc(aw.emoji || "🏅")}</div>
        <h3>${esc(aw.title)}</h3>
        <div class="aw">${esc(aw.winner_name)}</div>
        <p>${esc(aw.roast)}</p>
      </article>
    `).join("");

    const h = data.highlights || {};
    const drawQuotes = () => {
      $("#quote-tabs").innerHTML = QUOTE_TABS.map(([k, label]) =>
        `<button type="button" class="qtab ${activeQTab === k ? "on" : ""}" data-q="${k}">${esc(label)} (${(h[k] || []).length})</button>`
      ).join("");
      $("#quote-tabs").querySelectorAll(".qtab").forEach(b => {
        b.addEventListener("click", () => { playSfx("click"); activeQTab = b.dataset.q; drawQuotes(); });
      });
      const list = h[activeQTab] || [];
      $("#quotes-grid").innerHTML = list.map(q => {
        const meta = [`M${q.match}`, `T${q.tick}`, q.action];
        if (q.reasoning_tokens) meta.push(`🧠 ${nf.format(q.reasoning_tokens)}t`);
        if (q.cost_usd) meta.push(FULL.usd(q.cost_usd));
        return `<article class="quote-tile">
          <div class="quote-top"><strong>${esc(q.display_name || q.agent_id)}</strong><span>${esc(meta.join(" · "))}</span></div>
          <p>“${esc(q.reasoning || q.thinking_excerpt || "")}”</p>
        </article>`;
      }).join("");
    };
    drawQuotes();
  }

  /* ---------- 5. VS MODE COMPARATOR ---------- */
  function initVS() {
    const selA = $("#vs-a"), selB = $("#vs-b"), board = $("#vs-board");
    const opts = arms.map(a => `<option value="${a.key}">${esc(a.model)}</option>`).join("");
    selA.innerHTML = opts;
    selB.innerHTML = opts;
    selA.value = arms[0]?.key || "";
    selB.value = arms[2]?.key || arms[1]?.key || ""; // Default: Grok 4.7 vs GPT-6 Luna!

    const compareKeys = ["points", "win_rate", "survival", "kills", "self_blast", "latency_sec", "think_tokens", "cost_usd"];
    function renderVS() {
      const a = arms.find(x => x.key === selA.value);
      const b = arms.find(x => x.key === selB.value);
      if (!a || !b) return;
      const colA = company[a.company].color;
      const colB = company[b.company].color;
      board.innerHTML = compareKeys.map(k => {
        const m = metrics[k];
        const va = valOf(a, m), vb = valOf(b, m);
        const maxV = Math.max(va || 0, vb || 0, 1);
        const wa = va == null ? 0 : Math.round((va / maxV) * 100);
        const wb = vb == null ? 0 : Math.round((vb / maxV) * 100);
        let winA = false, winB = false;
        if (va != null && vb != null && va !== vb) {
          winA = m.lower_is_better ? va < vb : va > vb;
          winB = !winA;
        }
        return `<div class="vs-row">` +
          `<span class="vs-num left${winA ? " win" : ""}">${fmt(m, va)}</span>` +
          `<div class="vs-track left"><div class="vs-bar" style="width:${wa}%;background:${colA}"></div></div>` +
          `<span class="vs-label">${ICONS[k] || ""} ${esc(m.short)}</span>` +
          `<div class="vs-track"><div class="vs-bar" style="width:${wb}%;background:${colB}"></div></div>` +
          `<span class="vs-num right${winB ? " win" : ""}">${fmt(m, vb)}</span>` +
          `</div>`;
      }).join("");
    }

    selA.addEventListener("change", () => { playSfx("click"); renderVS(); });
    selB.addEventListener("change", () => { playSfx("click"); renderVS(); });
    $("#vs-random").addEventListener("click", () => {
      playSfx("powerup");
      const i = Math.floor(Math.random() * arms.length);
      let j = Math.floor(Math.random() * arms.length);
      if (j === i) j = (i + 1) % arms.length;
      selA.value = arms[i].key;
      selB.value = arms[j].key;
      renderVS();
    });
    renderVS();
  }

  /* ---------- 6. RAW TABLES ---------- */
  function gamesTable(list, { grouped, label }) {
    const cols = [metrics.points, metrics.survival, metrics.kills, metrics.self_blast, metrics.cost_usd, metrics.calls];
    const head = `<thead><tr><th scope="col">${grouped ? "Model / Match" : "Match"}</th><th scope="col">Rank</th>${cols.map(m => `<th scope="col">${esc(m.short)}</th>`).join("")}<th scope="col">Outcome</th></tr></thead>`;
    const bodies = list.map(arm => {
      let body = "";
      if (grouped) body += `<tr class="grp" style="--c:${company[arm.company].color}"><th scope="rowgroup" colspan="${cols.length + 3}">${esc(arm.model)}</th></tr>`;
      for (const g of arm.games) {
        body += `<tr><th scope="row">${esc(g.episode)}</th><td>#${g.rank}</td>${cols.map(m => `<td>${fmt(m, g[m.key])}</td>`).join("")}<td><code>${esc(g.death_cause)}</code></td></tr>`;
      }
      body += `<tr class="median"><th scope="row">Total / Avg</th><td>—</td>${cols.map(m => `<td>${fmt(m, arm.medians[m.key])}</td>`).join("")}<td>${esc(arm.suicide_profile)}</td></tr>`;
      return `<tbody>${body}</tbody>`;
    }).join("");
    return `<div class="tscroll" role="region" tabindex="0" aria-label="${esc(label)}"><table>${head}${bodies}</table></div>`;
  }

  function renderAllGames() {
    const shown = visibleArms().sort(compare(metrics.points));
    const games = shown.reduce((n, a) => n + a.games.length, 0);
    $("#games-sub").textContent = `${games} fighter-match entries · ${shown.length} models`;
    $("#all-games").innerHTML = gamesTable(shown, { grouped: true, label: "All real tournament matches" });
  }

  /* ---------- 7. ARCADE CABINET: REAL 9x9 REPLAYS + PLAYABLE HUMAN MODE ---------- */
  function initArena() {
    const canvas = $("#arena-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const SPRITES = [
      { body: "#ffffff", suit: "#1d4ed8", accent: "#ff4785", color: "#38bdf8" },
      { body: "#5cb8ff", suit: "#1c4899", accent: "#ffd43b", color: "#ffd43b" },
      { body: "#ff6659", suit: "#9e1c1c", accent: "#ffd84d", color: "#ff5a1f" },
      { body: "#353947", suit: "#1b1e26", accent: "#ff4e6a", color: "#a78bfa" },
    ];

    let mode = "replay"; // "replay" | "play"
    let running = true;
    let speed = 2;

    // Real replay state
    const rep = {
      list: data.replays || [],
      activeIdx: 0,
      meta: null,
      ticks: [],
      result: null,
      idx: 0,
      lastTickTs: 0,
      pauseUntil: 0,
    };

    // Playable sandbox state (9x9)
    const SB_N = 9;
    let sb = { grid: [], players: [], bombs: [], flames: [], powerups: [], clock: 90, tick: 0 };

    function drawBombermanTileGrid(grid, bombs, flames, powerups, players, highlightHuman) {
      const rows = grid.length, cols = grid[0].length;
      const TILE = Math.floor(Math.min(canvas.width / cols, canvas.height / rows));
      const ox = Math.floor((canvas.width - TILE * cols) / 2);
      const oy = Math.floor((canvas.height - TILE * rows) / 2);

      ctx.fillStyle = "#161826";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = ox + c * TILE, y = oy + r * TILE;
          ctx.fillStyle = (r + c) % 2 === 0 ? "#389c36" : "#318e2f";
          ctx.fillRect(x, y, TILE, TILE);
          if (grid[r][c] === 1) {
            ctx.fillStyle = "#8a9cb2";
            ctx.fillRect(x, y, TILE, TILE);
            ctx.fillStyle = "#d0dceb";
            ctx.fillRect(x, y, TILE, 4);
            ctx.fillRect(x, y, 4, TILE);
            ctx.fillStyle = "#455264";
            ctx.fillRect(x, y + TILE - 4, TILE, 4);
            ctx.fillRect(x + TILE - 4, y, 4, TILE);
            ctx.fillRect(x + 8, y + 8, 5, 5);
            ctx.fillRect(x + TILE - 13, y + TILE - 13, 5, 5);
          } else if (grid[r][c] === 2) {
            ctx.fillStyle = "#e06d2b";
            ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
            ctx.fillStyle = "#ffa566";
            ctx.fillRect(x + 2, y + 2, TILE - 4, 4);
            ctx.fillStyle = "#7a2c0c";
            ctx.fillRect(x + 1, y + Math.floor(TILE * 0.34), TILE - 2, 3);
            ctx.fillRect(x + 1, y + Math.floor(TILE * 0.68), TILE - 2, 3);
            ctx.fillRect(x + Math.floor(TILE * 0.48), y + 1, 3, Math.floor(TILE * 0.34));
            ctx.fillRect(x + Math.floor(TILE * 0.24), y + Math.floor(TILE * 0.36), 3, Math.floor(TILE * 0.34));
            ctx.fillRect(x + Math.floor(TILE * 0.7), y + Math.floor(TILE * 0.7), 3, Math.floor(TILE * 0.3));
          }
        }
      }

      for (const u of powerups) {
        const x = ox + u.x * TILE + Math.floor(TILE * 0.16);
        const y = oy + u.y * TILE + Math.floor(TILE * 0.16);
        const s = Math.floor(TILE * 0.68);
        ctx.fillStyle = "#161826";
        ctx.fillRect(x - 2, y - 2, s + 4, s + 4);
        ctx.fillStyle = u.kind === "fire" ? "#ff5a1f" : u.kind === "bomb" ? "#1d8cf8" : "#ffd43b";
        ctx.fillRect(x, y, s, s);
        ctx.fillStyle = u.kind === "speed" ? "#161826" : "#fff";
        ctx.font = `800 ${Math.floor(s * 0.56)}px 'JetBrains Mono', monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(u.kind === "fire" ? "F" : u.kind === "bomb" ? "B" : "S", x + s / 2, y + s / 2 + 1);
      }

      for (const b of bombs) {
        const cx = ox + b.x * TILE + TILE / 2, cy = oy + b.y * TILE + TILE / 2 + 2;
        const urgent = (b.fuse ?? b.timer ?? 4) <= 2;
        const rad = Math.floor(TILE * (urgent ? 0.36 : 0.31));
        ctx.fillStyle = "#161826";
        ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = urgent ? "#ff4785" : "#ffd43b";
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = urgent ? "#ffd43b" : "#fff";
        ctx.font = `800 ${Math.floor(TILE * 0.28)}px 'JetBrains Mono', monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (b.fuse != null) ctx.fillText(String(b.fuse), cx, cy + 1);
        ctx.fillStyle = urgent ? "#ff5a1f" : "#ffd43b";
        ctx.fillRect(cx + 3, cy - rad - 6, 7, 7);
      }

      for (const f of flames) {
        const x = ox + f.x * TILE, y = oy + f.y * TILE;
        ctx.fillStyle = "#ff5a1f";
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        ctx.fillStyle = "#ffd43b";
        ctx.fillRect(x + Math.floor(TILE * 0.22), y + Math.floor(TILE * 0.22), Math.floor(TILE * 0.56), Math.floor(TILE * 0.56));
      }

      for (const p of players) {
        if (!p.alive) continue;
        const sp = SPRITES[p.id % SPRITES.length];
        const x = ox + p.x * TILE, y = oy + p.y * TILE;
        const s = TILE / 40;
        if (highlightHuman && p.id === 0) {
          ctx.strokeStyle = "#ffd43b";
          ctx.lineWidth = 3;
          ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE - 6);
        }
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.fillRect(x + 9 * s, y + 32 * s, 22 * s, 5 * s);
        ctx.fillStyle = sp.suit;
        ctx.fillRect(x + 11 * s, y + 21 * s, 18 * s, 12 * s);
        ctx.fillStyle = "#161826";
        ctx.fillRect(x + 7 * s, y + 5 * s, 26 * s, 19 * s);
        ctx.fillStyle = sp.body;
        ctx.fillRect(x + 9 * s, y + 7 * s, 22 * s, 15 * s);
        ctx.fillStyle = "#ffe5b4";
        ctx.fillRect(x + 12 * s, y + 11 * s, 16 * s, 9 * s);
        ctx.fillStyle = "#161826";
        ctx.fillRect(x + 15 * s, y + 13 * s, 3 * s, 5 * s);
        ctx.fillRect(x + 22 * s, y + 13 * s, 3 * s, 5 * s);
        ctx.fillStyle = sp.accent;
        ctx.fillRect(x + 17 * s, y + 1 * s, 6 * s, 5 * s);
      }
    }

    /* ---- REAL REPLAY ENGINE ---- */
    function parseJSONL(text) {
      let meta = null, result = null;
      const ticks = [];
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.type === "meta") meta = obj;
          else if (obj.type === "tick") ticks.push(obj);
          else if (obj.type === "result") result = obj;
        } catch {}
      }
      return { meta, ticks, result };
    }

    function repAgentName(idx) {
      return rep.meta?.agents?.[idx]?.display_name || rep.meta?.agents?.[idx]?.id || `P${idx + 1}`;
    }
    function repAgentID(idx) {
      return rep.meta?.agents?.[idx]?.id || `agent_${idx + 1}`;
    }

    function renderReplayFrame(playAudio) {
      if (!rep.meta) return;
      const total = rep.ticks.length;
      const tickObj = rep.idx > 0 ? rep.ticks[Math.min(rep.idx - 1, total - 1)] : null;
      const frame = tickObj || rep.meta.initial;
      const flames = (tickObj?.events || []).filter(e => e.type === "explosion").map(e => ({ x: e.x, y: e.y }));

      if (playAudio && tickObj?.events) {
        if (flames.length) playSfx("boom");
        else if (tickObj.events.some(e => e.type === "powerup_collected")) playSfx("powerup");
        else if (tickObj.events.some(e => e.type === "bomb_placed")) playSfx("bomb");
      }

      drawBombermanTileGrid(frame.grid, frame.bombs || [], flames, frame.powerups || [], frame.players || [], false);

      // Update HUD
      const cl = $("#hud-clock");
      cl.textContent = `T${rep.idx}`;
      cl.classList.toggle("sd", rep.idx >= 30);
      $("#replay-slider").max = total;
      $("#replay-slider").value = rep.idx;
      $("#replay-tick-badge").textContent = `Tick ${rep.idx} / ${total}`;

      (frame.players || []).forEach((p, i) => {
        if (i >= 4) return;
        $(`#hud-n${i}`).textContent = repAgentName(p.id);
        $(`#hud-s${i}`).textContent = p.kills ? `${p.kills}K` : (p.alive ? "OK" : "KO");
        $(`.hud-p[data-p="${i}"]`).classList.toggle("ko", !p.alive);
      });

      // Live AI Brain Feed
      const acts = tickObj?.actions || {};
      const cards = (frame.players || []).map(p => {
        const id = repAgentID(p.id);
        const name = repAgentName(p.id);
        const sp = SPRITES[p.id % SPRITES.length];
        const rec = acts[id];
        const act = rec ? rec.action : (p.alive ? "START" : "KO");
        const actCls = !p.alive ? "dead" : (act === "PLACE_BOMB" ? "bomb" : "");
        const txt = rec?.reasoning
          ? `“${rec.reasoning}”`
          : (!p.alive ? "Eliminated from the arena." : "Ready on starting corner.");
        return `<div class="brain-card ${p.alive ? "" : "ko"}" style="--c:${sp.color}">
          <div class="brain-card-top">
            <b>${esc(name)}</b>
            <span class="brain-act ${actCls}">${esc(act)}</span>
          </div>
          <p>${esc(txt)}</p>
        </div>`;
      }).join("");

      let eventLine = "";
      if (tickObj?.events?.length) {
        const deaths = tickObj.events.filter(e => e.type === "death");
        const sd = tickObj.events.filter(e => e.type === "sudden_death");
        if (deaths.length) {
          eventLine = `<div class="brain-card" style="--c:#ff5a1f"><b>💀 ELIMINATION</b><p>${deaths.map(d => `${esc(repAgentName(d.player))} (${esc(d.cause)})`).join(" · ")}</p></div>`;
        } else if (sd.length) {
          eventLine = `<div class="brain-card" style="--c:#ffd43b"><b>🧱 SUDDEN DEATH</b><p>Steel block dropped at (${sd[0].x},${sd[0].y})!</p></div>`;
        }
      }
      if (rep.idx === total && rep.result) {
        const wMeta = rep.meta.agents?.find(a => a.id === rep.result.winner);
        const wName = wMeta ? wMeta.display_name : (rep.result.winner || "Double-KO Draw");
        eventLine = `<div class="brain-card" style="--c:#19a95c"><b>🏆 MATCH COMPLETE (${total} TICKS)</b><p>Winner: <b>${esc(wName)}</b></p></div>` + eventLine;
      }
      $("#brain-cards").innerHTML = eventLine + cards;
    }

    async function loadReplay(idx) {
      if (!rep.list.length) return;
      rep.activeIdx = Math.max(0, Math.min(idx, rep.list.length - 1));
      const item = rep.list[rep.activeIdx];
      $("#replay-bar").querySelectorAll(".rtab").forEach((b, i) => b.classList.toggle("on", i === rep.activeIdx));
      $("#brain-cards").innerHTML = `<div class="brain-card"><p>Loading ${esc(item.label)}…</p></div>`;
      try {
        const r = await fetch(item.url, { cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const parsed = parseJSONL(await r.text());
        rep.meta = parsed.meta;
        rep.ticks = parsed.ticks;
        rep.result = parsed.result;
        rep.idx = 0;
        rep.pauseUntil = 0;
        renderReplayFrame(false);
      } catch (err) {
        $("#brain-cards").innerHTML = `<div class="brain-card"><p>Could not load replay: ${esc(err.message)}</p></div>`;
      }
    }

    loadRealReplayByURL = url => {
      if (mode !== "replay") toggleMode();
      const idx = rep.list.findIndex(r => r.url === url);
      if (idx >= 0) loadReplay(idx);
    };

    const bar = $("#replay-bar");
    bar.innerHTML = rep.list.map((r, i) =>
      `<button type="button" class="rtab ${i === 0 ? "on" : ""}" data-idx="${i}" title="${esc(r.sub)}">${esc(r.label)}</button>`
    ).join("");
    bar.querySelectorAll(".rtab").forEach(b => {
      b.addEventListener("click", () => { playSfx("click"); loadReplay(+b.dataset.idx); });
    });

    /* ---- PLAYABLE SANDBOX ENGINE (9x9 WASD+Space) ---- */
    const feed = $("#mcp-feed");
    function pushLog(text, color) {
      const li = document.createElement("li");
      li.style.setProperty("--c", color || "#ffd43b");
      li.innerHTML = text;
      feed.prepend(li);
      while (feed.children.length > 14) feed.lastChild.remove();
    }

    function resetSandbox() {
      const N = SB_N;
      sb.grid = Array.from({ length: N }, (_, r) =>
        Array.from({ length: N }, (_, c) => {
          if (r === 0 || r === N - 1 || c === 0 || c === N - 1) return 1;
          if (r % 2 === 0 && c % 2 === 0) return 1;
          const corner = (r <= 2 && c <= 2) || (r <= 2 && c >= N - 3) || (r >= N - 3 && c <= 2) || (r >= N - 3 && c >= N - 3);
          return corner ? 0 : (Math.random() < 0.6 ? 2 : 0);
        })
      );
      const names = ["YOU (P1)", "Grok 4.7", "DeepSeek", "GPT-6 Luna"];
      const starts = [[1,1],[N-2,1],[1,N-2],[N-2,N-2]];
      sb.players = names.map((name, i) => ({ id: i, name, x: starts[i][0], y: starts[i][1], alive: true, score: 0, range: 2, maxBombs: 1 }));
      sb.bombs = []; sb.flames = []; sb.powerups = []; sb.clock = 90; sb.tick = 0;
      feed.innerHTML = "";
      pushLog(`<b>9×9 Playable Arena</b> ready — use WASD/Arrows + Space to drop bombs!`, "#ffd43b");
      updateSandboxHud();
    }

    function updateSandboxHud() {
      const cl = $("#hud-clock");
      cl.textContent = `${sb.clock}s`;
      cl.classList.toggle("sd", sb.clock <= 20);
      sb.players.forEach((p, i) => {
        $(`#hud-n${i}`).textContent = p.name;
        $(`#hud-s${i}`).textContent = p.score;
        $(`.hud-p[data-p="${i}"]`).classList.toggle("ko", !p.alive);
      });
    }

    function sbDanger() {
      const d = new Set();
      for (const b of sb.bombs) {
        d.add(`${b.x},${b.y}`);
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          for (let k = 1; k <= b.range; k++) {
            const nx = b.x + dx * k, ny = b.y + dy * k;
            if (sb.grid[ny]?.[nx] === 1) break;
            d.add(`${nx},${ny}`);
            if (sb.grid[ny]?.[nx] === 2) break;
          }
        }
      }
      for (const f of sb.flames) d.add(`${f.x},${f.y}`);
      return d;
    }

    function sbCanWalk(x, y) {
      return sb.grid[y]?.[x] === 0 && !sb.bombs.some(b => b.x === x && b.y === y);
    }

    function sbPickup(p) {
      const idx = sb.powerups.findIndex(u => u.x === p.x && u.y === p.y);
      if (idx < 0) return;
      const pu = sb.powerups.splice(idx, 1)[0];
      p.score += 50;
      if (pu.kind === "fire") p.range = Math.min(5, p.range + 1);
      if (pu.kind === "bomb") p.maxBombs = Math.min(3, p.maxBombs + 1);
      playSfx("powerup");
      pushLog(`<b>${p.name}</b> grabbed <code>${pu.kind.toUpperCase()}-UP</code>`, "#ffd43b");
    }

    function sbDetonate(b) {
      if (b.done) return;
      b.done = true;
      playSfx("boom");
      const cells = [[b.x, b.y]];
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        for (let k = 1; k <= b.range; k++) {
          const nx = b.x + dx * k, ny = b.y + dy * k;
          if (sb.grid[ny]?.[nx] === 1) break;
          cells.push([nx, ny]);
          if (sb.grid[ny]?.[nx] === 2) {
            sb.grid[ny][nx] = 0;
            if (sb.players[b.owner]) sb.players[b.owner].score += 10;
            if (Math.random() < 0.35) sb.powerups.push({ x: nx, y: ny, kind: Math.random() < 0.5 ? "fire" : "bomb" });
            break;
          }
        }
      }
      for (const [fx, fy] of cells) {
        sb.flames.push({ x: fx, y: fy, ttl: 5, owner: b.owner });
        const hitB = sb.bombs.find(ob => !ob.done && ob.x === fx && ob.y === fy);
        if (hitB) sbDetonate(hitB);
      }
    }

    function stepSandbox() {
      sb.tick++;
      if (sb.tick % 4 === 0 && sb.clock > 0) sb.clock--;
      sb.flames.forEach(f => f.ttl--);
      sb.flames = sb.flames.filter(f => f.ttl > 0);
      for (const b of sb.bombs) { b.timer--; if (b.timer <= 0) sbDetonate(b); }
      sb.bombs = sb.bombs.filter(b => !b.done);

      for (const p of sb.players) {
        if (!p.alive) continue;
        const hit = sb.flames.find(f => f.x === p.x && f.y === p.y);
        if (hit) {
          p.alive = false;
          pushLog(hit.owner === p.id ? `<b>${p.name}</b> hit its own fuse! <code>SELF-BLAST</code>` : `<b>${p.name}</b> got blasted!`, "#ff5a1f");
        }
      }
      const alive = sb.players.filter(p => p.alive);
      if (alive.length <= 1 || sb.clock <= 0) {
        pushLog(alive.length === 1 ? `🏆 <b>${alive[0].name}</b> wins!` : `<b>Draw!</b> Resetting…`, "#19a95c");
        updateSandboxHud();
        setTimeout(() => { if (mode === "play" && running) resetSandbox(); }, 1400);
        return;
      }

      const danger = sbDanger();
      const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
      for (const p of alive) {
        if (p.id === 0) continue;
        sbPickup(p);
        const moves = dirs.filter(([dx, dy]) => sbCanWalk(p.x + dx, p.y + dy));
        const safe = moves.filter(([dx, dy]) => !danger.has(`${p.x + dx},${p.y + dy}`));
        if (danger.has(`${p.x},${p.y}`) && safe.length) {
          const [dx, dy] = safe[Math.floor(Math.random() * safe.length)];
          p.x += dx; p.y += dy; continue;
        }
        const own = sb.bombs.filter(b => b.owner === p.id).length;
        const near = dirs.some(([dx, dy]) => sb.grid[p.y + dy]?.[p.x + dx] === 2 || alive.some(o => o.id !== p.id && Math.abs(o.x - p.x) + Math.abs(o.y - p.y) <= 2));
        if (own < p.maxBombs && near && safe.length && Math.random() < 0.35) {
          sb.bombs.push({ x: p.x, y: p.y, owner: p.id, timer: 10, range: p.range, done: false });
          const [dx, dy] = safe[Math.floor(Math.random() * safe.length)];
          p.x += dx; p.y += dy; continue;
        }
        const pool = safe.length ? safe : moves;
        if (pool.length) { const [dx, dy] = pool[Math.floor(Math.random() * pool.length)]; p.x += dx; p.y += dy; }
      }
      updateSandboxHud();
      drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true);
    }

    function toggleMode() {
      mode = mode === "replay" ? "play" : "replay";
      playSfx("powerup");
      const isPlay = mode === "play";
      $("#btn-human-mode").setAttribute("aria-pressed", isPlay);
      $("#btn-human-mode").textContent = isPlay ? "🎬 Back to Real AI Replays" : "🎮 Switch to Playable Mode (WASD + Space)";
      $("#arena-kicker").textContent = isPlay ? "PLAYABLE ARCADE SANDBOX" : "REAL RECORDED MATCH REPLAYS";
      $("#replay-bar").hidden = isPlay;
      $("#replay-timeline-row").hidden = isPlay;
      $("#brain-cards").hidden = isPlay;
      $("#mcp-feed").hidden = !isPlay;
      $("#feed-heading").textContent = isPlay ? "Arcade Action Feed" : "Live AI Brain Feed";
      $("#feed-badge").textContent = isPlay ? "PLAY" : "REPLAY";
      $("#btn-chaos").hidden = !isPlay;
      $("#kb-hint").hidden = !isPlay;
      if (isPlay) {
        resetSandbox();
        drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true);
      } else {
        renderReplayFrame(false);
      }
    }

    window.addEventListener("keydown", e => {
      if (mode !== "play" || !running) return;
      const p1 = sb.players[0];
      if (!p1 || !p1.alive) return;
      const map = { ArrowUp:[0,-1], KeyW:[0,-1], ArrowDown:[0,1], KeyS:[0,1], ArrowLeft:[-1,0], KeyA:[-1,0], ArrowRight:[1,0], KeyD:[1,0] };
      if (map[e.code]) {
        e.preventDefault();
        const [dx, dy] = map[e.code];
        if (sbCanWalk(p1.x + dx, p1.y + dy)) {
          p1.x += dx; p1.y += dy; sbPickup(p1); updateSandboxHud();
          drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true);
        }
      } else if (e.code === "Space") {
        e.preventDefault();
        const own = sb.bombs.filter(b => b.owner === 0).length;
        if (own < p1.maxBombs && !sb.bombs.some(b => b.x === p1.x && b.y === p1.y)) {
          sb.bombs.push({ x: p1.x, y: p1.y, owner: 0, timer: 10, range: p1.range, done: false });
          playSfx("bomb");
          pushLog(`<b>YOU</b> → <code>place_bomb(${p1.x},${p1.y})</code>`, "#ffd43b");
          drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true);
        }
      }
    });

    $("#btn-human-mode").addEventListener("click", toggleMode);
    $("#btn-play").addEventListener("click", e => {
      running = !running;
      playSfx("click");
      e.target.textContent = running ? "Pause" : "Play";
      e.target.setAttribute("aria-pressed", running);
    });
    $("#btn-speed").addEventListener("click", e => {
      speed = speed === 1 ? 2 : (speed === 2 ? 4 : 1);
      playSfx("click");
      e.target.textContent = `Speed: ${speed}×`;
    });
    $("#btn-reset").addEventListener("click", () => {
      playSfx("click");
      if (mode === "play") { resetSandbox(); drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true); }
      else { rep.idx = 0; rep.pauseUntil = 0; renderReplayFrame(false); }
    });
    $("#btn-prev").addEventListener("click", () => {
      running = false; $("#btn-play").textContent = "Play"; $("#btn-play").setAttribute("aria-pressed", false);
      rep.idx = Math.max(0, rep.idx - 1); renderReplayFrame(false);
    });
    $("#btn-next").addEventListener("click", () => {
      running = false; $("#btn-play").textContent = "Play"; $("#btn-play").setAttribute("aria-pressed", false);
      rep.idx = Math.min(rep.ticks.length, rep.idx + 1); renderReplayFrame(false);
    });
    $("#replay-slider").addEventListener("input", e => {
      running = false; $("#btn-play").textContent = "Play"; $("#btn-play").setAttribute("aria-pressed", false);
      rep.idx = +e.target.value || 0; renderReplayFrame(false);
    });
    $("#btn-chaos").addEventListener("click", () => {
      if (mode !== "play") return;
      sb.grid[4][4] = 0;
      sb.bombs.push({ x: 4, y: 4, owner: -1, timer: 5, range: 4, done: false });
      playSfx("bomb");
      pushLog(`<b>CHAOS BOMB</b> dropped at center (4,4)!`, "#ffd43b");
      drawBombermanTileGrid(sb.grid, sb.bombs, sb.flames, sb.powerups, sb.players, true);
    });

    loadReplay(0);

    let last = 0;
    function loop(ts) {
      if (running) {
        if (mode === "replay") {
          const stepMs = speed === 4 ? 190 : (speed === 2 ? 420 : 850);
          if (rep.meta && ts >= rep.pauseUntil && ts - last >= stepMs) {
            last = ts;
            if (rep.idx >= rep.ticks.length) {
              rep.pauseUntil = ts + 2200;
              rep.idx = 0;
              renderReplayFrame(false);
            } else {
              rep.idx++;
              renderReplayFrame(true);
            }
          }
        } else {
          const stepMs = speed === 4 ? 100 : (speed === 2 ? 160 : 260);
          if (ts - last >= stepMs) { last = ts; stepSandbox(); }
        }
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  /* ---------- REVEAL & BOOT ---------- */
  function reveal() {
    for (const s of document.querySelectorAll(".reveal")) {
      if (reduced || !("IntersectionObserver" in window)) s.classList.add("in");
      else {
        const io = new IntersectionObserver(entries => {
          if (entries.some(e => e.isIntersecting)) { io.disconnect(); s.classList.add("in"); }
        }, { threshold: 0.04 });
        io.observe(s);
      }
    }
  }

  function init(json) {
    data = json;
    metrics = Object.fromEntries(data.metrics.map(m => [m.key, m]));
    metrics._columns = data.metrics.filter(m => m.column !== false);
    tabMetrics = data.metrics.filter(m => m.tab);
    company = Object.fromEntries(data.companies.map(c => [c.key, c]));
    arms = data.arms;

    const q = new URLSearchParams(location.search);
    const asked = q.get("m");
    if (asked && tabMetrics.some(m => m.key === asked)) state.metric = asked;
    const askedLab = q.get("lab");
    if (data.companies.some(c => c.key === askedLab)) state.lab = askedLab;
    state.finalist = q.get("finalist") === "1";

    renderPodium();
    renderCup();
    buildBoard();
    renderLab();
    renderAwardsAndQuotes();
    initVS();
    initArena();
  }

  reveal();
  fetch("data/leaderboard.json", { cache: "no-store" })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then(init)
    .catch(err => {
      $("#board").classList.remove("loading");
      $("#board").innerHTML = `<p class="noscript">Could not load real tournament data (${esc(err.message)}).</p>`;
    });
})();
