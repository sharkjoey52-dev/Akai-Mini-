// Drum set sound for the pads, and drum lessons.
(() => {
  // Pad order on the Akai: 1-4 bottom row, 5-8 top row
  const NAMES = ["Kick", "Snare", "Closed hat", "Open hat", "Crash", "Low tom", "High tom", "Ride"];
  const COLOURS = ["#ff5d73", "#ffd166", "#4cc9f0", "#90e0ef", "#f78c6b", "#7c5cff", "#c77dff", "#3ddc97"];

  // ---------- The drum set ----------
  let noise = null;
  function kit(n, velocity, when, out) {
    if (!noise) {
      noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const v = .3 + velocity * .7;
    const play = (source, level, seconds, filter) => {
      const g = audio.createGain();
      g.gain.setValueAtTime(level * v, when);
      g.gain.exponentialRampToValueAtTime(.001, when + seconds);
      let node = source;
      if (filter) {
        const f = audio.createBiquadFilter();
        [f.type, f.frequency.value] = filter;
        source.connect(f); node = f;
      }
      node.connect(g); g.connect(out); source.start(when); source.stop(when + seconds);
    };
    const hiss = (level, seconds, type, hz) => {
      const s = audio.createBufferSource(); s.buffer = noise; play(s, level, seconds, [type, hz]);
    };
    const skin = (from, to, level, seconds, type = "sine") => {
      const o = audio.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(from, when); o.frequency.exponentialRampToValueAtTime(to, when + seconds * .6);
      play(o, level, seconds);
    };
    const metal = (level, seconds, hz) => [205, 304, 370, 523, 540, 800].forEach(f => {
      const o = audio.createOscillator(); o.type = "square"; o.frequency.value = f * 1.6;
      play(o, level, seconds, ["highpass", hz]);
    });
    [
      () => { skin(160, 45, .9, .45); hiss(.2, .02, "lowpass", 3000); },
      () => { skin(230, 170, .4, .15, "triangle"); hiss(.5, .22, "highpass", 1800); },
      () => { metal(.05, .06, 7000); hiss(.18, .05, "highpass", 9000); },
      () => { metal(.05, .4, 7000); hiss(.15, .35, "highpass", 8000); },
      () => { metal(.05, 1.4, 4000); hiss(.35, 1.6, "highpass", 4500); },
      () => { skin(140, 80, .7, .45); hiss(.08, .08, "lowpass", 1500); },
      () => { skin(240, 140, .6, .35); hiss(.08, .08, "lowpass", 2500); },
      () => { metal(.035, .9, 5000); skin(3200, 3200, .04, .5, "triangle"); },
    ][n]();
  }

  // ---------- Lessons: one string per drum, one bar = 8 half-beats, x = hit ----------
  const lesson = (id, name, tip, bpm, ...bars) => ({ id, name, tip, bpm, bars });
  const rock = { 0: "x...x...", 1: "..x...x.", 2: "xxxxxxxx" };
  const LESSONS = [
    lesson("d1", "1. The kick", "Pad 1, on the beat", 70, ...Array(4).fill({ 0: "x.x.x.x." })),
    lesson("d2", "2. Kick and snare", "Take turns", 70, ...Array(4).fill({ 0: "x...x...", 1: "..x...x." })),
    lesson("d3", "3. Hi-hat", "Keep it steady", 70, ...Array(4).fill({ 2: "xxxxxxxx" })),
    lesson("d4", "4. Your first rock beat", "Kick, snare and hat together", 70, ...Array(4).fill(rock)),
    lesson("d5", "5. Busier kick", "Extra kick before the snare", 80, ...Array(4).fill({ 0: "x...xx..", 1: "..x...x.", 2: "xxxxxxxx" })),
    lesson("d6", "6. Open hat", "Lift on the last one", 80, ...Array(4).fill({ 0: "x...x...", 1: "..x...x.", 2: "xxxxxxx.", 3: ".......x" })),
    lesson("d7", "7. Tom fill", "Three bars, then a fill", 80, rock, rock, rock, { 6: "xxxx....", 5: "....xxxx" }),
    lesson("d8", "8. Crash!", "Fill, then hit the crash", 90, rock, rock, { 1: "xxxx....", 6: "....xx..", 5: "......xx" }, { 4: "x.......", 0: "x......." }),
    lesson("d9", "9. Dance beat", "Kick on every beat", 110, ...Array(4).fill({ 0: "x.x.x.x.", 1: "..x...x.", 3: ".x.x.x.x" })),
    lesson("d10", "10. Ride groove", "Move to the ride", 90, ...Array(4).fill({ 0: "x..x.x..", 1: "..x...x.", 7: "xxxxxxxx" })),
  ];
  function stepsOf(l) {
    const steps = [];
    l.bars.forEach((bar, b) => {
      for (let i = 0; i < 8; i++) {
        const pads = Object.keys(bar).filter(k => bar[k][i] === "x").map(Number);
        if (pads.length) steps.push({ beat: b * 4 + i / 2, pads, hit: new Set(), state: "" });
      }
    });
    return steps;
  }

  // ---------- Screen ----------
  const css = document.createElement("style");
  css.textContent = `
    #drums { display: none; max-width: 900px; margin: 0 auto; padding: 12px; }
    #drums .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
    #drumCanvas { position: static; width: 100%; height: 280px; background: #1c1938; border-radius: 10px; display: block; }
    #drumPads { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; touch-action: none; }
    #drumPads div { background: #2c2852; border: 4px solid #2c2852; border-radius: 12px; padding: 18px 4px; text-align: center; user-select: none; cursor: pointer; }
    #drumPads div.next { border-color: #fff; }
    #drumMsg { min-height: 22px; color: #ffd166; font-weight: 700; }`;
  document.head.append(css);
  const box = document.createElement("div");
  box.id = "drums";
  box.innerHTML = `
    <div class="row"><button id="drumBack">← Songs</button><select id="drumPick" style="margin-right:auto">${LESSONS.map(l => `<option value="${l.id}">${l.name}</option>`).join("")}</select>
      <button id="drumFollow">Follow</button><button id="drumPlay">Play</button><button id="drumListen">Listen</button><button id="drumRestart">Restart</button></div>
    <div class="row"><button id="drumSlower">−</button><span id="drumTempo"></span><button id="drumFaster">+</button><span id="drumTip" style="color:#b7b1e8"></span></div>
    <div id="drumMsg"></div>
    <canvas id="drumCanvas"></canvas>
    <div id="drumPads">${[4, 5, 6, 7, 0, 1, 2, 3].map(n => `<div data-pad="${n}"><b>${NAMES[n]}</b><br><small>pad ${n + 1}</small></div>`).join("")}</div>`;
  document.body.append(box);

  let open = false, current = LESSONS[0], steps = [], mode = "follow", listening = false;
  let bpm = 70, beat = 0, index = 0, wrong = 0, last = 0, done = false, clicked = -5;
  const lastHit = [];
  const say = t => $("drumMsg").textContent = t;
  const lit = n => box.querySelector(`[data-pad="${n}"]`);
  function flash(n) {
    lit(n).style.background = COLOURS[n];
    setTimeout(() => lit(n).style.background = "", 120);
  }
  function restart(listen = false) {
    steps = stepsOf(current); index = 0; wrong = 0; done = false; listening = listen; clicked = -5;
    beat = listen ? -1 : mode === "play" ? -4 : 0;
    say(mode === "play" && !listen ? "Start after the 4 clicks" : "");
    $("drumFollow").className = mode === "follow" ? "on" : "";
    $("drumPlay").className = mode === "play" ? "on" : "";
    $("drumListen").className = listen ? "on" : "";
    $("drumTempo").textContent = bpm + " BPM";
    $("drumTip").textContent = current.tip;
  }
  function pick(id) {
    current = LESSONS.find(l => l.id === id); bpm = current.bpm; $("drumPick").value = id; restart();
  }
  function finish() {
    done = true;
    const good = steps.filter(s => s.state === "good").length;
    const score = mode === "follow" ? good / (good + wrong) : Math.max(0, good - wrong * .25) / steps.length;
    say(`${"★".repeat(score >= .9 ? 3 : score >= .7 ? 2 : score >= .4 ? 1 : 0) || "☆"} ${Math.round(score * 100)}% · ${wrong} wrong hits. ` +
      (mode === "follow" ? "Now try Play." : "Tap Restart to go again."));
  }
  function hit(n, velocity) {
    const now = performance.now();
    if (now - (lastHit[n] ?? -1000) < 60) return; // one tap counts once
    lastHit[n] = now;
    wake(); kit(n, velocity, audio.currentTime, audio.destination); flash(n);
    if (done || listening) return;
    let step;
    if (mode === "follow") step = steps[index]?.pads.includes(n) ? steps[index] : null;
    else step = steps.find(s => !s.state && s.pads.includes(n) && !s.hit.has(n) && Math.abs(s.beat - beat) * 60 / bpm < .18);
    if (!step) {
      if (mode === "play" && beat < -.4) return;
      wrong++; say("That was the " + NAMES[n].toLowerCase()); return;
    }
    step.hit.add(n); say("");
    if (step.pads.every(p => step.hit.has(p))) {
      step.state = "good";
      if (mode === "follow" && ++index >= steps.length) finish();
    }
  }

  function frame(now) {
    if (!open) return;
    const dt = Math.min((now - last) / 1000, .1); last = now;
    const end = current.bars.length * 4;
    if (!done) {
      if (mode === "follow" && !listening) beat += ((steps[index]?.beat ?? end) - beat) * Math.min(1, dt * 12);
      else {
        const before = beat; beat += dt * bpm / 60;
        if (listening) steps.filter(s => s.beat >= before && s.beat < beat).forEach(s => s.pads.forEach(n => { kit(n, .7, audio.currentTime, audio.destination); flash(n); }));
        else {
          const whole = Math.floor(beat);
          if (whole > clicked) { clicked = whole; click(whole < 0); }
          steps.forEach(s => { if (!s.state && (beat - s.beat) * 60 / bpm > .18) s.state = "bad"; });
        }
        if (beat > end + .5) listening ? restart() : finish();
      }
    }
    draw(); requestAnimationFrame(frame);
  }
  function draw() {
    const c = $("drumCanvas"), d = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
    const g = c.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const rows = [...new Set(steps.flatMap(s => s.pads))].sort((a, b) => b - a);
    const rowH = H / rows.length, playX = 130, px = (W - playX) / 6;
    g.font = "700 13px system-ui, sans-serif"; g.textBaseline = "middle";
    for (let b = 0; b <= current.bars.length * 4; b++) {
      const x = playX + (b - beat) * px;
      if (x > 100) { g.fillStyle = b % 4 ? "#2c2852" : "#5a548f"; g.fillRect(x, 0, 2, H); }
    }
    rows.forEach((n, r) => {
      const y = r * rowH + rowH / 2;
      g.fillStyle = "#2c2852"; g.fillRect(0, r * rowH, W, 1);
      for (const s of steps) {
        const x = playX + (s.beat - beat) * px;
        if (!s.pads.includes(n) || x < 105 || x > W + 20) continue;
        g.fillStyle = s.state === "good" || s.hit.has(n) ? "#3ddc97" : s.state === "bad" ? "#666" : COLOURS[n];
        g.beginPath(); g.arc(x, y, Math.min(13, rowH * .3), 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = COLOURS[n]; g.fillText(NAMES[n], 10, y);
    });
    g.fillStyle = "#fff"; g.fillRect(playX - 1, 0, 2, H);
    if (mode === "play" && !listening && beat < 0 && !done) { g.font = "700 60px system-ui"; g.fillText(Math.ceil(-beat), W / 2, H / 2); }
    box.querySelectorAll("#drumPads div").forEach(el => el.classList.toggle("next",
      mode === "follow" && !listening && !done && !!steps[index]?.pads.includes(Number(el.dataset.pad))));
  }

  // ---------- Buttons ----------
  $("drumPick").onchange = e => { e.target.blur(); pick(e.target.value); };
  $("drumFollow").onclick = () => { mode = "follow"; restart(); };
  $("drumPlay").onclick = () => { mode = "play"; restart(); };
  $("drumListen").onclick = () => restart(!listening);
  $("drumRestart").onclick = () => restart();
  $("drumSlower").onclick = () => { bpm = Math.max(40, bpm - 5); $("drumTempo").textContent = bpm + " BPM"; };
  $("drumFaster").onclick = () => { bpm = Math.min(200, bpm + 5); $("drumTempo").textContent = bpm + " BPM"; };
  $("drumPads").addEventListener("pointerdown", e => {
    const pad = e.target.closest("[data-pad]"); if (!pad) return;
    e.preventDefault(); hit(Number(pad.dataset.pad), .8);
  });
  window.addEventListener("keydown", e => { if (open && !e.repeat && e.key >= "1" && e.key <= "8") hit(Number(e.key) - 1, .8); });
  box.addEventListener("click", e => e.target.closest("button")?.blur());

  const openButton = document.createElement("button");
  openButton.id = "openDrums"; openButton.textContent = "🥁 Drum lessons";
  $("connect").before(openButton, " ");
  openButton.onclick = () => {
    wake(); open = true; $("home").style.display = "none"; box.style.display = "block";
    pick(current.id); last = performance.now(); requestAnimationFrame(frame);
  };
  $("drumBack").onclick = () => { open = false; box.style.display = "none"; $("home").style.display = "block"; };

  window.drumKit = kit;
  window.drums = {
    get open() { return open; },
    midi(status, note, velocity) {
      if ((status & 0xf0) !== 0x90 || !velocity) return;
      if ((status & 0x0f) !== 9) return say("Use the drum pads, not the keys");
      hit(((note - 36) % 8 + 8) % 8, velocity / 127);
    },
  };
})();
