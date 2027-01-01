(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayText = document.getElementById("overlay-text");
  const startBtn = document.getElementById("startBtn");
  const nextBtn = document.getElementById("nextBtn");
  const menuBtn = document.getElementById("menuBtn");
  const muteBtn = document.getElementById("muteBtn");
  const retryBtn = document.getElementById("retryBtn");
  const levelBtns = Array.from(document.querySelectorAll(".level-btn"));
  const pointerReadout = document.getElementById("pointer-readout");

  const hudChamber = document.getElementById("hud-chamber");
  const hudPhase = document.getElementById("hud-phase");
  const hudTrace = document.getElementById("hud-trace");
  const hudTime = document.getElementById("hud-time");
  const hudIntegrity = document.getElementById("hud-integrity");
  const hudScore = document.getElementById("hud-score");

  const W = canvas.width;
  const H = canvas.height;
  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let pointer = { x: null, y: null, inside: false, down: false };
  let audioCtx = null;
  let isMuted = false;

  function ensureAudio() {
    if (isMuted) return null;
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(type) {
    if (isMuted) return;
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const notes =
      type === "clear"
        ? [523.25, 659.25, 783.99]
        : type === "warn"
        ? [185, 130.81]
        : [523.25, 783.99];

    notes.forEach((freq, i) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type === "warn" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.0001, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(type === "warn" ? 0.06 : 0.08, now + i * 0.06 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.06 + 0.16);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.18);
    });
  }

  function toLogicalPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return { x: 0, y: 0 };
    }
    const x = ((clientX - rect.left) / rect.width) * W;
    const y = ((clientY - rect.top) / rect.height) * H;
    return {
      x: Math.max(0, Math.min(W, x)),
      y: Math.max(0, Math.min(H, y)),
    };
  }

  function updatePointerReadout() {
    if (!pointerReadout) return;
    if (!pointer.inside || pointer.x === null || pointer.y === null) {
      pointerReadout.textContent = "Pointer: — , —";
      return;
    }
    pointerReadout.textContent = `Pointer: ${Math.round(pointer.x)}, ${Math.round(pointer.y)}`;
  }

  function moveStylusTo(nextNx, nextNy) {
    const cx = Math.max(0.04, Math.min(0.96, nextNx));
    const cy = Math.max(0.04, Math.min(0.96, nextNy));
    if (!isWallBlocked(cx, cy)) {
      state.nx = cx;
      state.ny = cy;
      return true;
    }
    if (state.blockedFlash <= 0) playTone("warn");
    state.blockedFlash = 0.25;
    return false;
  }

  function applyPointerToStylus(lx, ly) {
    if (state.mode !== "playing") return;
    if (lx < PAD.x - 16 || lx > PAD.x + PAD.w + 16 || ly < PAD.y - 16 || ly > PAD.y + PAD.h + 16) {
      return;
    }
    moveStylusTo((lx - PAD.x) / PAD.w, (ly - PAD.y) / PAD.h);
  }

  function clearHeldInput() {
    keys.clear();
    pointer.down = false;
    pointer.inside = false;
    updatePointerReadout();
  }

  function isWallBlocked(nx, ny) {
    const activePhaseKey = PHASES[state.phaseIndex].key;
    const tryWx = WALL.x + nx * WALL.w;
    const tryWy = WALL.y + ny * WALL.h;
    for (const b of state.barriers) {
      if (b.phaseKey === activePhaseKey) continue;
      const bx = WALL.x + b.x * WALL.w;
      const by = WALL.y + b.y * WALL.h;
      const bw = b.w * WALL.w;
      const bh = b.h * WALL.h;
      if (rectContains(bx, by, bw, bh, tryWx, tryWy, 9)) {
        return true;
      }
    }
    return false;
  }

  const PHASES = [
    { key: "red", label: "RED", color: "#ff4d6d", glow: "rgba(255, 77, 109, 0.35)" },
    { key: "amber", label: "AMBER", color: "#ffb703", glow: "rgba(255, 183, 3, 0.35)" },
    { key: "cyan", label: "CYAN", color: "#2de2e6", glow: "rgba(45, 226, 230, 0.35)" },
  ];

  // Miniature blueprint pad (left) and giant geode wall (right)
  const PAD = { x: 74, y: 158, w: 184, h: 184 };
  const WALL = { x: 400, y: 66, w: 486, h: 386 };
  const ANCHOR = { x: 32, y: 458 };
  const SCALE_X = WALL.w / PAD.w;
  const SCALE_Y = WALL.h / PAD.h;

  const MAX_CHAMBERS = 3;
  const WALL_STYLUS_RADIUS = 10;
  const PHASE_DURATION = 4.2;

  function getChamberConstraints(chamberNum) {
    if (chamberNum <= 1) {
      return {
        label: "Easy",
        barriersEnabled: false,
        shardsEnabled: false,
        phaseDuration: PHASE_DURATION,
        shardCount: 0,
        shardSpeed: 0,
        recoveryWindow: 1.0,
      };
    }
    if (chamberNum === 2) {
      return {
        label: "Medium",
        barriersEnabled: true,
        shardsEnabled: true,
        phaseDuration: 4.0,
        shardCount: 3,
        shardSpeed: 74,
        recoveryWindow: 1.3,
      };
    }
    return {
      label: "Hard",
      barriersEnabled: true,
      shardsEnabled: true,
      phaseDuration: 2.5,
      shardCount: 6,
      shardSpeed: 108,
      recoveryWindow: 1.0,
    };
  }

  const keys = new Set();

  // Decorative background quartz facets
  const facets = Array.from({ length: 18 }, (_, i) => ({
    x: (i * 137) % W,
    y: (i * 89) % H,
    r: 36 + ((i * 29) % 72),
    rot: (i * 0.7) % Math.PI,
    alpha: 0.03 + (i % 4) * 0.015,
  }));

  let state = {
    mode: "title", // title | playing | chamber_clear | gameover
    chamber: 1,
    unlockedChamber: 1,
    score: 0,
    integrity: 3,
    phaseIndex: 0,
    phaseTimer: 0,
    invulnTimer: 0,
    hitFlash: 0,
    blockedFlash: 0,
    clearTimer: 0,
    elapsed: 0,
    runTime: 0,
    // Player stylus in normalized [0..1] blueprint space
    nx: 0.18,
    ny: 0.5,
    nodes: [],
    barriers: [],
    shards: [],
    particles: [],
  };

  function makeChamber(chamberNum) {
    const patternIndex = (chamberNum - 1) % 3;
    let pts;
    if (chamberNum === 1) {
      // Introductory two-node pantograph layout with no active shards or blocking barriers
      pts = [
        [0.32, 0.5],
        [0.72, 0.5],
      ];
    } else if (patternIndex === 1) {
      pts = [
        [0.2, 0.22],
        [0.8, 0.22],
        [0.8, 0.78],
        [0.2, 0.78],
        [0.5, 0.5],
      ];
    } else if (patternIndex === 2) {
      pts = [
        [0.16, 0.5],
        [0.38, 0.18],
        [0.65, 0.28],
        [0.84, 0.5],
        [0.62, 0.8],
        [0.34, 0.74],
      ];
    } else {
      pts = [
        [0.2, 0.75],
        [0.5, 0.2],
        [0.8, 0.75],
        [0.5, 0.52],
      ];
    }

    state.nodes = pts.map(([u, v], i) => {
      const reset = { u, v, state: "idle", traced: false };
      return {
        id: `node-${chamberNum}-${i + 1}`,
        u,
        v,
        shape: "circle",
        radius: 12,
        state: i === 0 ? "selected" : "idle",
        traced: false,
        phaseKey: PHASES[i % PHASES.length].key,
        reset,
      };
    });

    // Keep later hazards (barriers & resonant shards) governed by chamber constraints
    const constraints = getChamberConstraints(chamberNum);
    state.constraints = constraints;
    if (!constraints.barriersEnabled) {
      state.barriers = [];
    } else if (chamberNum === 2) {
      state.barriers = [
        { x: 0.34, y: 0.08, w: 0.035, h: 0.84, phaseKey: "red" },
        { x: 0.64, y: 0.08, w: 0.035, h: 0.84, phaseKey: "amber" },
        { x: 0.12, y: 0.48, w: 0.76, h: 0.04, phaseKey: "cyan" },
      ];
    } else {
      // Level 3 (Hard): extra cycling barrier + faster phase swaps
      state.barriers = [
        { x: 0.28, y: 0.06, w: 0.035, h: 0.88, phaseKey: "red" },
        { x: 0.50, y: 0.06, w: 0.035, h: 0.88, phaseKey: "amber" },
        { x: 0.72, y: 0.06, w: 0.035, h: 0.88, phaseKey: "cyan" },
        { x: 0.08, y: 0.48, w: 0.84, h: 0.04, phaseKey: "red" },
      ];
    }

    if (!constraints.shardsEnabled) {
      state.shards = [];
    } else {
      state.shards = Array.from({ length: constraints.shardCount }, (_, i) => ({
        x: WALL.x + 80 + ((i * 117) % (WALL.w - 160)),
        y: WALL.y + 60 + ((i * 93) % (WALL.h - 120)),
        vx: (i % 2 === 0 ? 1 : -1) * constraints.shardSpeed,
        vy: (i % 3 === 0 ? 1 : -1) * Math.round(constraints.shardSpeed * 0.8),
        r: 12,
        spin: i * 1.1,
      }));
    }

    state.nx = 0.15;
    state.ny = 0.5;
    state.phaseIndex = 0;
    state.phaseTimer = 0;
    state.invulnTimer = 1.0;
    state.particles = [];
    state.trail = [];
    state.lastDeviation = null;
    state.firstHintDone = false;
  }

  function openMenu() {
    clearHeldInput();
    state.mode = "menu";
    overlayTitle.textContent = "Levels Menu";
    overlayText.textContent = `Chamber ${state.chamber} active · Finish each chamber to unlock the next level.`;
    startBtn.textContent = "Start Expedition";
    if (nextBtn) nextBtn.classList.add("hidden");
    syncLevelButtons();
    overlay.classList.add("visible");
  }

  function startGame() {
    state.mode = "playing";
    state.chamber = 1;
    state.score = 0;
    state.integrity = 3;
    state.hitFlash = 0;
    state.clearTimer = 0;
    state.runTime = 0;
    clearHeldInput();
    makeChamber(1);
    if (nextBtn) nextBtn.classList.add("hidden");
    startBtn.textContent = "Start Expedition";
    overlay.classList.remove("visible");
    syncHud();
  }

  function retryCurrentChamber() {
    clearHeldInput();
    state.mode = "playing";
    state.integrity = 3;
    state.hitFlash = 0;
    state.blockedFlash = 0;
    state.clearTimer = 0;
    makeChamber(state.chamber);
    if (nextBtn) nextBtn.classList.add("hidden");
    overlay.classList.remove("visible");
    syncHud();
  }

  function advanceChamber() {
    clearHeldInput();
    state.chamber += 1;
    state.mode = "playing";
    state.hitFlash = 0;
    state.clearTimer = 0;
    makeChamber(state.chamber);
    if (nextBtn) nextBtn.classList.add("hidden");
    overlay.classList.remove("visible");
    syncHud();
  }

  function syncLevelButtons() {
    levelBtns.forEach((btn) => {
      const lvl = Number(btn.dataset.level);
      const label = getChamberConstraints(lvl).label;
      const unlocked = lvl <= state.unlockedChamber;
      btn.disabled = !unlocked;
      btn.textContent = unlocked ? `L${lvl} ${label}` : `🔒 L${lvl} ${label}`;
      btn.classList.toggle("active", unlocked && lvl === state.chamber);
    });
  }

  function startChamber(lvl) {
    if (lvl > state.unlockedChamber) return;
    ensureAudio();
    clearHeldInput();
    state.mode = "playing";
    state.chamber = lvl;
    state.integrity = 3;
    state.hitFlash = 0;
    state.blockedFlash = 0;
    state.clearTimer = 0;
    makeChamber(lvl);
    if (nextBtn) nextBtn.classList.add("hidden");
    overlay.classList.remove("visible");
    syncHud();
    syncLevelButtons();
  }

  function syncHud() {
    const phase = PHASES[state.phaseIndex];
    const tracedCount = state.nodes.filter((n) => n.traced).length;
    const total = state.nodes.length;

    hudChamber.textContent = String(state.chamber);
    hudPhase.textContent = phase.label;
    hudPhase.className = `value phase-pill phase-${phase.key}`;
    hudTrace.textContent = `${tracedCount}/${total}`;
    if (hudTime) hudTime.textContent = `${state.runTime.toFixed(1)}s`;
    hudIntegrity.textContent = String(state.integrity);
    hudScore.textContent = String(state.score);
  }

  function spawnBurst(x, y, color, count = 12) {
    if (prefersReducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 45 + Math.random() * 120;
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color,
      });
    }
  }

  function getStylusPositions() {
    const px = PAD.x + state.nx * PAD.w;
    const py = PAD.y + state.ny * PAD.h;
    const wx = WALL.x + state.nx * WALL.w;
    const wy = WALL.y + state.ny * WALL.h;
    return { px, py, wx, wy };
  }

  function rectContains(rx, ry, rw, rh, cx, cy, cr = 0) {
    return cx + cr > rx && cx - cr < rx + rw && cy + cr > ry && cy - cr < ry + rh;
  }

  function update(dt) {
    state.elapsed += dt;

    if (state.mode !== "playing") {
      updateParticles(dt);
      return;
    }

    // Phase cycle & frozen-on-completion elapsed run timer
    state.runTime += dt;
    if (hudTime) hudTime.textContent = `${state.runTime.toFixed(1)}s`;

    const activePhaseDuration = state.constraints ? state.constraints.phaseDuration : PHASE_DURATION;
    state.phaseTimer += dt;
    if (state.phaseTimer >= activePhaseDuration) {
      state.phaseTimer -= activePhaseDuration;
      state.phaseIndex = (state.phaseIndex + 1) % PHASES.length;
      syncHud();
    }

    if (state.invulnTimer > 0) state.invulnTimer -= dt;
    if (state.hitFlash > 0) state.hitFlash -= dt;
    if (state.blockedFlash > 0) state.blockedFlash -= dt;

    // Input movement in miniature blueprint space
    let dx = 0;
    let dy = 0;
    if (keys.has("ArrowLeft") || keys.has("KeyA")) dx -= 1;
    if (keys.has("ArrowRight") || keys.has("KeyD")) dx += 1;
    if (keys.has("ArrowUp") || keys.has("KeyW")) dy -= 1;
    if (keys.has("ArrowDown") || keys.has("KeyS")) dy += 1;

    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      const speed = 0.56;
      moveStylusTo(
        state.nx + (dx / len) * speed * dt,
        state.ny + (dy / len) * speed * dt
      );
    }

    const { wx, wy } = getStylusPositions();

    // Record scaled pantograph trail
    if (state.trail) {
      const last = state.trail[state.trail.length - 1];
      if (!last || Math.hypot(wx - last.wx, wy - last.wy) > 6) {
        state.trail.push({ nx: state.nx, ny: state.ny, wx, wy });
        if (state.trail.length > 90) state.trail.shift();
      }
    }

    // Check node selection & tracing (sprite-bound contact + no double credit)
    const nextTarget = state.nodes.find((n) => !n.traced && n.state !== "completed") || null;
    for (const node of state.nodes) {
      if (node.traced || node.state === "completed") {
        node.state = "completed";
        continue;
      }
      const tx = WALL.x + node.u * WALL.w;
      const ty = WALL.y + node.v * WALL.h;
      const dist = Math.hypot(wx - tx, wy - ty);
      const contactRadius = node.radius + WALL_STYLUS_RADIUS;
      node.state = node === nextTarget || dist < 48 ? "selected" : "idle";

      if (dist <= contactRadius && !node.traced) {
        node.traced = true;
        node.state = "completed";
        node.deviation = Math.round(dist);
        state.lastDeviation = node.deviation;
        state.firstHintDone = true;
        state.score += 100 + Math.max(0, Math.round(contactRadius) - node.deviation) * 2;
        spawnBurst(tx, ty, "#2de2e6", 14);
        playTone("trace");
        syncHud();
      }
    }

    // Chamber cleared? Require every node completed and guard single result
    const allNodesCompleted =
      state.nodes.length > 0 &&
      state.nodes.every((n) => n.traced === true && n.state === "completed");
    if (state.mode === "playing" && allNodesCompleted) {
      state.score += 250 * state.chamber;
      state.mode = "chamber_clear";
      clearHeldInput();
      spawnBurst(wx, wy, "#ffb703", 24);
      playTone("clear");
      if (state.chamber >= MAX_CHAMBERS) {
        overlayTitle.textContent = "All 3 Chambers Cleared!";
        overlayText.textContent = `Victory! Easy, Medium & Hard complete · Time: ${state.runTime.toFixed(1)}s · Final Score: ${state.score}.`;
        startBtn.textContent = "Play Again";
        if (nextBtn) nextBtn.classList.add("hidden");
      } else {
        state.unlockedChamber = Math.max(state.unlockedChamber, state.chamber + 1);
        const nextDiff = getChamberConstraints(state.chamber + 1).label;
        overlayTitle.textContent = `Chamber ${state.chamber} Traced!`;
        overlayText.textContent = `Time: ${state.runTime.toFixed(1)}s · Score: ${state.score}. Level ${state.chamber + 1} (${nextDiff}) unlocked!`;
        startBtn.textContent = "Replay Chamber 1";
        if (nextBtn) nextBtn.classList.remove("hidden");
      }
      syncLevelButtons();
      overlay.classList.add("visible");
      syncHud();
      return;
    }

    // Update resonant crystal shards
    for (const s of state.shards) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.spin += 2.2 * dt;

      if (s.x - s.r < WALL.x || s.x + s.r > WALL.x + WALL.w) s.vx *= -1;
      if (s.y - s.r < WALL.y || s.y + s.r > WALL.y + WALL.h) s.vy *= -1;

      if (state.invulnTimer <= 0 && Math.hypot(wx - s.x, wy - s.y) < s.r + WALL_STYLUS_RADIUS) {
        state.integrity -= 1;
        state.invulnTimer = state.constraints ? state.constraints.recoveryWindow : 1.3;
        state.hitFlash = 0.35;
        spawnBurst(wx, wy, "#ff4d6d", 16);
        syncHud();

        if (state.integrity <= 0 && state.mode === "playing") {
          state.mode = "gameover";
          clearHeldInput();
          overlayTitle.textContent = "Resonance Shattered";
          overlayText.textContent = `Integrity depleted by a resonant crystal shard in Chamber ${state.chamber} · Final Score: ${state.score}.`;
          startBtn.textContent = "Restart Expedition";
          if (nextBtn) nextBtn.classList.add("hidden");
          overlay.classList.add("visible");
          break;
        }
      }
    }

    updateParticles(dt);
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }
  }

  function drawBackground() {
    ctx.clearRect(0, 0, W, H);

    const grad = ctx.createRadialGradient(W * 0.62, H * 0.45, 40, W * 0.5, H * 0.5, W * 0.72);
    grad.addColorStop(0, "#191130");
    grad.addColorStop(0.55, "#0f0a20");
    grad.addColorStop(1, "#07050f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle concentric geode strata bands (low contrast background)
    ctx.save();
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(116, 92, 180, ${0.045 - i * 0.008})`;
      ctx.lineWidth = 18 - i * 3;
      ctx.beginPath();
      ctx.ellipse(W * 0.52, H * 0.5, 430 + i * 52, 235 + i * 30, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Quartz facets
    for (const f of facets) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot + state.elapsed * 0.015);
      ctx.fillStyle = `rgba(142, 114, 255, ${f.alpha})`;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        const rx = Math.cos(a) * f.r;
        const ry = Math.sin(a) * f.r * 0.72;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (state.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 77, 109, ${state.hitFlash * 0.45})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawPadAndWall() {
    // Miniature blueprint pad
    ctx.save();
    ctx.fillStyle = "rgba(18, 13, 36, 0.9)";
    ctx.strokeStyle = "rgba(224, 179, 107, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(PAD.x, PAD.y, PAD.w, PAD.h, 10);
    ctx.fill();
    ctx.stroke();

    // Subtle grid inside pad
    ctx.strokeStyle = "rgba(157, 163, 199, 0.12)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const gx = PAD.x + (PAD.w * i) / 4;
      const gy = PAD.y + (PAD.h * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, PAD.y);
      ctx.lineTo(gx, PAD.y + PAD.h);
      ctx.moveTo(PAD.x, gy);
      ctx.lineTo(PAD.x + PAD.w, gy);
      ctx.stroke();
    }

    ctx.fillStyle = "#e0b36b";
    ctx.font = "600 11px Segoe UI, sans-serif";
    ctx.fillText("MINIATURE BLUEPRINT", PAD.x, PAD.y - 10);

    // Giant geode wall
    ctx.fillStyle = "rgba(16, 11, 32, 0.9)";
    ctx.strokeStyle = "rgba(120, 104, 196, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(WALL.x, WALL.y, WALL.w, WALL.h, 12);
    ctx.fill();
    ctx.stroke();

    // Grid on wall
    ctx.strokeStyle = "rgba(157, 163, 199, 0.08)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const gx = WALL.x + (WALL.w * i) / 6;
      ctx.beginPath();
      ctx.moveTo(gx, WALL.y);
      ctx.lineTo(gx, WALL.y + WALL.h);
      ctx.stroke();
    }
    for (let i = 1; i < 5; i++) {
      const gy = WALL.y + (WALL.h * i) / 5;
      ctx.beginPath();
      ctx.moveTo(WALL.x, gy);
      ctx.lineTo(WALL.x + WALL.w, gy);
      ctx.stroke();
    }

    ctx.fillStyle = "#9da3c7";
    ctx.font = "600 11px Segoe UI, sans-serif";
    ctx.fillText(`GIANT GEODE WALL  (SCALE ${SCALE_X.toFixed(1)}× / ${SCALE_Y.toFixed(1)}×)`, WALL.x, WALL.y - 10);
    ctx.restore();
  }

  function drawPhaseBar() {
    const phase = PHASES[state.phaseIndex];
    const nextPhase = PHASES[(state.phaseIndex + 1) % PHASES.length];
    const duration = state.constraints ? state.constraints.phaseDuration : PHASE_DURATION;
    const progress = 1 - Math.min(1, state.phaseTimer / duration);
    const isWarning = progress < 0.25;
    const x = WALL.x;
    const y = WALL.y + WALL.h + 16;
    const w = WALL.w;
    const h = 10;

    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 5);
    ctx.fill();

    ctx.save();
    if (isWarning && Math.floor(state.elapsed * 12) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }
    ctx.fillStyle = phase.color;
    ctx.beginPath();
    ctx.roundRect(x, y, w * progress, h, 5);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = isWarning ? nextPhase.color : "#9da3c7";
    ctx.font = "600 11px Segoe UI, sans-serif";
    const statusText = isWarning
      ? `WARNING: switching to ${nextPhase.label}`
      : `ACTIVE PHASE: ${phase.label} — matching barriers open`;
    ctx.fillText(statusText, x, y + 26);
  }

  function drawBlueprintNodes() {
    // Connecting path lines on both pad and wall
    if (state.nodes.length > 1) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(224, 179, 107, 0.35)";
      ctx.lineWidth = 2;

      ctx.beginPath();
      state.nodes.forEach((n, i) => {
        const x = PAD.x + n.u * PAD.w;
        const y = PAD.y + n.v * PAD.h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      ctx.beginPath();
      state.nodes.forEach((n, i) => {
        const x = WALL.x + n.u * WALL.w;
        const y = WALL.y + n.v * WALL.h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    for (const n of state.nodes) {
      const px = PAD.x + n.u * PAD.w;
      const py = PAD.y + n.v * PAD.h;
      const wx = WALL.x + n.u * WALL.w;
      const wy = WALL.y + n.v * WALL.h;

      // Miniature blueprint node (distinct idle / selected / completed)
      if (n.state === "completed") {
        ctx.fillStyle = "#2de2e6";
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (n.state === "selected") {
        ctx.strokeStyle = "#f3ce85";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#eef1ff";
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "rgba(224, 179, 107, 0.55)";
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Giant wall node (distinct idle / selected / completed)
      ctx.save();
      if (n.state === "completed") {
        ctx.fillStyle = "#2de2e6";
        ctx.shadowColor = "rgba(45, 226, 230, 0.7)";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(wx, wy - 12);
        ctx.lineTo(wx + 12, wy);
        ctx.lineTo(wx, wy + 12);
        ctx.lineTo(wx - 12, wy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#082024";
        ctx.beginPath();
        ctx.arc(wx, wy, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (n.state === "selected") {
        const pulse = 1 + Math.sin(state.elapsed * 6) * 0.16;
        ctx.strokeStyle = "#f3ce85";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(wx, wy, 20 * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = "#f3ce85";
        ctx.beginPath();
        ctx.arc(wx, wy, n.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#eef1ff";
        ctx.beginPath();
        ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = "rgba(224, 179, 107, 0.5)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, wy, 15, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = "rgba(224, 179, 107, 0.55)";
        ctx.beginPath();
        ctx.arc(wx, wy, 8.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawBarriers() {
    const activePhaseKey = PHASES[state.phaseIndex].key;

    for (const b of state.barriers) {
      const phase = PHASES.find((p) => p.key === b.phaseKey);
      const isOpen = b.phaseKey === activePhaseKey;
      const bx = WALL.x + b.x * WALL.w;
      const by = WALL.y + b.y * WALL.h;
      const bw = b.w * WALL.w;
      const bh = b.h * WALL.h;

      ctx.save();
      if (isOpen) {
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = phase.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(bx, by, bw, bh);
      } else {
        ctx.fillStyle = phase.color;
        ctx.globalAlpha = 0.72;
        ctx.shadowColor = phase.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 6);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawShards() {
    for (const s of state.shards) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.spin);
      ctx.fillStyle = "#ff4d6d";
      ctx.shadowColor = "rgba(255, 77, 109, 0.75)";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(0, -s.r);
      ctx.lineTo(s.r * 0.75, 0);
      ctx.lineTo(0, s.r);
      ctx.lineTo(-s.r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPantograph() {
    const { px, py, wx, wy } = getStylusPositions();
    const midX = (ANCHOR.x + wx) * 0.42;
    const midY = (ANCHOR.y + py) * 0.56;
    const kneeX = (px + wx) * 0.5;
    const kneeY = Math.min(py, wy) - 56;

    ctx.save();
    // Brass pantograph linkage arms
    ctx.strokeStyle = "#d9a959";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(ANCHOR.x, ANCHOR.y);
    ctx.lineTo(midX, midY);
    ctx.lineTo(px, py);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(wx, wy);
    ctx.stroke();

    ctx.strokeStyle = "rgba(243, 206, 133, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(midX, midY);
    ctx.lineTo(wx, wy);
    ctx.stroke();

    // Pivot joints
    for (const [jx, jy] of [
      [ANCHOR.x, ANCHOR.y],
      [midX, midY],
      [kneeX, kneeY],
    ]) {
      ctx.fillStyle = "#151026";
      ctx.strokeStyle = "#f3ce85";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(jx, jy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Miniature stylus
    ctx.fillStyle = "#eef1ff";
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();

    // Giant wall stylus (distinct invalid-action cue when blocked by barrier)
    const activePhase = PHASES[state.phaseIndex];
    const blink =
      !prefersReducedMotion &&
      state.invulnTimer > 0 &&
      Math.floor(state.elapsed * 16) % 2 === 0;
    if (!blink) {
      const isBlocked = state.blockedFlash > 0;
      const ringColor = isBlocked ? "#ff4d6d" : activePhase.color;
      ctx.fillStyle = isBlocked ? "#ffd6de" : "#eef1ff";
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = isBlocked ? 4 : 3;
      ctx.shadowColor = ringColor;
      ctx.shadowBlur = isBlocked ? 18 : 12;
      ctx.beginPath();
      ctx.arc(wx, wy, WALL_STYLUS_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawChamberClearBanner() {
    if (state.mode !== "chamber_clear") return;
    ctx.save();
    ctx.fillStyle = "rgba(12, 9, 22, 0.72)";
    ctx.fillRect(WALL.x, WALL.y + WALL.h * 0.36, WALL.w, 84);
    ctx.fillStyle = "#f3ce85";
    ctx.font = "700 28px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`Chamber ${state.chamber} Traced!`, WALL.x + WALL.w / 2, WALL.y + WALL.h * 0.36 + 52);
    ctx.restore();
  }

  function drawFirstHint() {
    if (state.mode !== "playing" || state.chamber !== 1 || state.firstHintDone) return;
    const first = state.nodes.find((n) => !n.traced);
    if (!first) return;

    const tx = WALL.x + first.u * WALL.w;
    const ty = WALL.y + first.v * WALL.h;
    const label = "Move stylus to trace first node";

    ctx.save();
    ctx.font = "600 12px Segoe UI, sans-serif";
    const textW = ctx.measureText(label).width;
    const boxW = textW + 22;
    const boxH = 28;
    const bx = Math.max(WALL.x + 12, Math.min(WALL.x + WALL.w - boxW - 12, tx - boxW / 2));
    const by = ty - 48;

    ctx.fillStyle = "rgba(18, 13, 36, 0.92)";
    ctx.strokeStyle = "#f3ce85";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f3ce85";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx + boxW / 2, by + boxH / 2);
    ctx.restore();
  }

  function drawTrail() {
    if (!state.trail || state.trail.length < 2) return;
    ctx.save();
    ctx.strokeStyle = "rgba(45, 226, 230, 0.45)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Miniature pad trail
    ctx.beginPath();
    state.trail.forEach((p, i) => {
      const x = PAD.x + p.nx * PAD.w;
      const y = PAD.y + p.ny * PAD.h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Scaled giant wall trail
    ctx.lineWidth = 3;
    ctx.beginPath();
    state.trail.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.wx, p.wy);
      else ctx.lineTo(p.wx, p.wy);
    });
    ctx.stroke();
    ctx.restore();

    if (state.lastDeviation !== null) {
      ctx.save();
      ctx.fillStyle = "#2de2e6";
      ctx.font = "600 11px Segoe UI, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(`LAST CHECKPOINT Δ ${state.lastDeviation}px`, WALL.x + WALL.w, WALL.y - 10);
      ctx.restore();
    }
  }

  function render() {
    drawBackground();
    drawPadAndWall();
    drawBarriers();
    drawTrail();
    drawBlueprintNodes();
    drawShards();
    drawPantograph();
    drawParticles();
    drawFirstHint();
    drawPhaseBar();
    drawChamberClearBanner();
  }

  let lastTime = 0;
  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if (e.code === "KeyR") {
      retryCurrentChamber();
      return;
    }
    if ((e.code === "Enter" || e.code === "Space") && state.mode !== "playing" && state.mode !== "chamber_clear") {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  window.addEventListener("blur", clearHeldInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeldInput();
  });

  startBtn.addEventListener("click", () => {
    ensureAudio();
    startGame();
  });
  if (menuBtn) {
    menuBtn.addEventListener("click", openMenu);
  }
  if (muteBtn) {
    muteBtn.addEventListener("click", () => {
      isMuted = !isMuted;
      muteBtn.textContent = isMuted ? "Audio: Off" : "Audio: On";
      muteBtn.setAttribute("aria-pressed", String(isMuted));
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      ensureAudio();
      advanceChamber();
    });
  }
  if (retryBtn) {
    retryBtn.addEventListener("click", retryCurrentChamber);
  }
  levelBtns.forEach((btn) => {
    btn.addEventListener("click", () => startChamber(Number(btn.dataset.level)));
  });

  canvas.addEventListener("pointerdown", (e) => {
    const pt = toLogicalPoint(e.clientX, e.clientY);
    pointer = { x: pt.x, y: pt.y, inside: true, down: true };
    updatePointerReadout();
    applyPointerToStylus(pt.x, pt.y);
  });

  canvas.addEventListener("pointermove", (e) => {
    const pt = toLogicalPoint(e.clientX, e.clientY);
    pointer = { ...pointer, x: pt.x, y: pt.y, inside: true };
    updatePointerReadout();
    if (pointer.down) {
      applyPointerToStylus(pt.x, pt.y);
    }
  });

  canvas.addEventListener("pointerup", () => {
    pointer.down = false;
  });

  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
    pointer.down = false;
    updatePointerReadout();
  });

  makeChamber(1);
  syncLevelButtons();
  syncHud();
  requestAnimationFrame(loop);
})();
