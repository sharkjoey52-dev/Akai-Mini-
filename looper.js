// Looper: free play over tracks that repeat. Keys play the chosen track's sound, pads play drums.
(() => {
  const SOUNDS = { piano: "Piano", bass: "Bass", lead: "Synth lead", pad: "Soft pad", organ: "Organ" };
  const DRUMS = ["Kick", "Snare", "Closed hat", "Open hat", "Clap", "Low tom", "High tom", "Rim"];
  const COLOURS = ["#7c5cff", "#3ddc97", "#ffd166", "#ff5d73", "#4cc9f0", "#f78c6b", "#c77dff", "#90be6d"];
  const newTrack = i => ({ sound: ["piano", "bass", "lead", "pad"][i % 4], mute: false, events: [] });

  let state = { bpm: 90, bars: 2, quantize: true, click: true, tracks: [0, 1, 2, 3].map(newTrack) };
  try { state = { ...state, ...JSON.parse(localStorage.getItem("looper")) }; } catch (e) {}
  const save = () => { try {
    localStorage.setItem("looper", JSON.stringify(state, (k, v) => k === "from" ? undefined : v));
  } catch (e) {} };

  let open = false, playing = false, recording = false, selected = 0, take = 0;
  let t0 = 0, scheduled = 0, clicked = 0, master = null, outs = [], noise = null, timer = 0;
  const live = new Map(), released = new Map();

  const length = () => state.bars * 4;
  const spb = () => 60 / state.bpm;
  const position = () => (audio.currentTime - t0) / spb(); // beats since the loop started
  const mod = (a, n) => ((a % n) + n) % n;

  // ---------- Sound ----------
  function output(i) {
    if (!master) { master = audio.createGain(); master.connect(audio.destination); outs = []; }
    if (!outs[i]) { outs[i] = audio.createGain(); outs[i].connect(master); }
    outs[i].gain.value = state.tracks[i]?.mute ? 0 : 1;
    return outs[i];
  }
  // Starts a note; returns a function that ends it at a given time
  function synth(sound, midi, velocity, when, out) {
    const [type, attack, level, sustain, fade, octave] = {
      piano: ["triangle", .01, .25, .02, 1.2, 0], bass: ["sawtooth", .01, .2, .12, .5, -1],
      lead: ["square", .01, .09, .07, .3, 0], pad: ["sine", .25, .2, .18, 1, 0], organ: ["sine", .02, .14, .14, .2, 0],
    }[sound];
    const freq = 440 * Math.pow(2, (midi + octave * 12 - 69) / 12), v = .4 + velocity * .6;
    const gain = audio.createGain(), filter = audio.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.value = sound === "bass" ? 700 : 5000;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level * v, when + attack);
    gain.gain.setTargetAtTime(sustain * v, when + attack, fade / 2);
    filter.connect(gain); gain.connect(out);
    const oscs = (sound === "organ" ? [1, 2, 3] : [1]).map(mult => {
      const o = audio.createOscillator();
      o.type = type; o.frequency.value = freq * mult; o.connect(filter); o.start(when);
      return o;
    });
    return end => {
      const at = Math.max(end, when + attack);
      gain.gain.setTargetAtTime(0, at, .06);
      oscs.forEach(o => o.stop(at + .5));
    };
  }
  function drum(n, velocity, when, out) {
    if (!noise) {
      noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const v = .3 + velocity * .7;
    const hit = (source, seconds, level) => {
      const g = audio.createGain();
      g.gain.setValueAtTime(level * v, when);
      g.gain.exponentialRampToValueAtTime(.001, when + seconds);
      source.connect(g); g.connect(out); source.start(when); source.stop(when + seconds);
    };
    const tone = (from, to, seconds, level) => {
      const o = audio.createOscillator();
      o.frequency.setValueAtTime(from, when); o.frequency.exponentialRampToValueAtTime(to, when + seconds);
      hit(o, seconds, level);
    };
    const hiss = (cutoff, seconds, level) => {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter();
      s.buffer = noise; f.type = "highpass"; f.frequency.value = cutoff; s.connect(f);
      const g = audio.createGain();
      g.gain.setValueAtTime(level * v, when);
      g.gain.exponentialRampToValueAtTime(.001, when + seconds);
      f.connect(g); g.connect(out); s.start(when); s.stop(when + seconds);
    };
    [() => tone(150, 40, .35, .8), () => { hiss(1500, .18, .35); tone(220, 120, .12, .3); },
     () => hiss(8000, .05, .25), () => hiss(7000, .3, .2), () => hiss(1000, .12, .45),
     () => tone(130, 70, .3, .5), () => tone(240, 130, .25, .45), () => tone(800, 500, .05, .3)][n]();
  }
  function tick(when, strong) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = strong ? 1600 : 1000;
    g.gain.setValueAtTime(.1, when); g.gain.exponentialRampToValueAtTime(.001, when + .05);
    o.connect(g); g.connect(output(8)); o.start(when); o.stop(when + .06);
  }

  // ---------- Transport: queue everything due in the next fraction of a second ----------
  function schedule() {
    if (!playing) return;
    const now = position(), horizon = now + .15 / spb(), len = length();
    for (; clicked < horizon; clicked++)
      if (state.click || clicked < 0) tick(t0 + clicked * spb(), mod(clicked, 4) === 0);
    const from = Math.max(scheduled, 0);
    state.tracks.forEach((track, i) => {
      for (const e of track.events) {
        if (e.b >= len) continue;
        for (let at = Math.floor((from - e.b) / len) * len + e.b; at < horizon; at += len) {
          if (at < from || at < (e.from ?? -1)) continue;
          const when = t0 + at * spb();
          if (e.drum) drum(e.n, e.v, when, output(i));
          else synth(track.sound, e.n, e.v, when, output(i))(when + e.d * spb());
        }
      }
    });
    scheduled = horizon;
  }
  function start(countIn) {
    wake(); silence();
    playing = true;
    t0 = audio.currentTime + .08 + (countIn ? 4 * spb() : 0);
    clicked = countIn ? -4 : 0; scheduled = 0;
    state.tracks.forEach(t => t.events.forEach(e => delete e.from));
  }
  function silence() {
    if (master) master.disconnect();
    master = null; outs = [];
    live.forEach(n => n.stop?.(audio.currentTime)); live.clear();
  }
  function stop() {
    live.forEach((n, key) => up(key));
    playing = false; recording = false; silence(); save();
  }

  // ---------- Playing and recording ----------
  function record(event, at, releasedAt) {
    let b = state.quantize ? Math.round(at * 4) / 4 : at;
    state.tracks[selected].events.push({ ...event, b: mod(b, length()), take, from: releasedAt + .5 });
  }
  function down(key, velocity) {
    const now = performance.now();
    if (live.has(key) || now - (released.get(key) ?? -1000) < 60) return; // one press counts once
    wake();
    const isDrum = key[0] === "d", n = Number(key.slice(1)), pos = playing ? position() : 0;
    const note = { at: pos, v: velocity, track: selected, rec: recording && playing && pos > -.25 };
    if (isDrum) {
      drum(n, velocity, audio.currentTime, output(selected));
      if (note.rec) record({ n, v: velocity, drum: true }, Math.max(0, pos), pos);
    } else note.stop = synth(state.tracks[selected].sound, n, velocity, audio.currentTime, output(selected));
    live.set(key, note); light(key, true);
  }
  function up(key) {
    const note = live.get(key); if (!note) return;
    live.delete(key); released.set(key, performance.now()); light(key, false);
    note.stop?.(audio.currentTime);
    if (note.rec && key[0] === "k" && playing) {
      const end = position(), at = Math.max(0, note.at);
      record({ n: Number(key.slice(1)), v: note.v, d: Math.min(length(), Math.max(.15, end - at)) }, at, end);
      save(); render();
    }
  }
  function toggleRecord() {
    if (recording) {
      live.forEach((n, key) => up(key));
      recording = false;
    } else {
      take = Math.max(0, ...state.tracks[selected].events.map(e => e.take || 0)) + 1;
      recording = true;
      if (!playing) start(true);
    }
    save(); render();
  }

  // ---------- Screen ----------
  const css = document.createElement("style");
  css.textContent = `
    #looper { display: none; max-width: 1000px; margin: 0 auto; padding: 12px; }
    #looper .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
    #looper .track { background: #221f42; border-radius: 12px; padding: 8px; margin-bottom: 8px; border: 2px solid transparent; cursor: pointer; }
    #looper .track.sel { border-color: #7c5cff; }
    #looper .track .row { margin-bottom: 6px; }
    #looper .roll { position: relative; height: 38px; background: #15132b; border-radius: 6px; overflow: hidden; }
    #looper .roll i { position: absolute; height: 4px; min-width: 4px; border-radius: 2px; }
    #looper .head { position: absolute; top: 0; bottom: 0; width: 2px; background: #fff; }
    #looper .rec { background: #c9304f; }
    #loopKeys { position: relative; display: flex; height: 120px; margin-top: 10px; touch-action: none; }
    #loopKeys div { flex: 1; background: #fff; border: 1px solid #15132b; border-radius: 0 0 6px 6px; }
    #loopKeys div.black { position: absolute; top: 0; width: 4%; height: 62%; background: #222; z-index: 1; }
    #loopKeys div.on, #loopPads div.on { background: #9d85ff; }
    #loopPads { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; margin-top: 10px; touch-action: none; }
    #loopPads div { background: #2c2852; border-radius: 8px; padding: 12px 2px; text-align: center; font-size: 12px; cursor: pointer; user-select: none; }`;
  document.head.append(css);

  const box = document.createElement("div");
  box.id = "looper";
  box.innerHTML = `
    <div class="row"><button id="loopBack">← Songs</button><b style="margin-right:auto">🔁 Looper and free play</b><span id="loopStatus"></span></div>
    <div class="row">
      <button id="loopPlay"></button><button id="loopRec"></button><button id="loopUndo">Undo take</button>
      <label>BPM <input type="number" id="loopBpm" min="40" max="200" style="width:64px;font:inherit"></label>
      <label>Length <select id="loopBars">${[1, 2, 4, 8].map(n => `<option value="${n}">${n} bar${n > 1 ? "s" : ""}</option>`).join("")}</select></label>
      <button id="loopQuant">Snap to beat</button><button id="loopClick">Metronome</button>
    </div>
    <p class="row" style="font-size:13px;color:#b7b1e8">Just play for free play. To loop: tap a track, press Record, play after the 4 clicks. Akai pads are drums.</p>
    <div id="loopTracks"></div>
    <button id="loopAdd">+ Track</button>
    <div id="loopKeys"></div><div id="loopPads"></div>`;
  document.body.append(box);

  function render() {
    $("loopPlay").textContent = playing ? "■ Stop" : "▶ Play";
    $("loopRec").textContent = recording ? "● Stop recording" : "● Record";
    $("loopRec").className = recording ? "rec" : "";
    $("loopBpm").value = state.bpm; $("loopBars").value = state.bars;
    $("loopQuant").className = state.quantize ? "on" : "";
    $("loopClick").className = state.click ? "on" : "";
    $("loopAdd").hidden = state.tracks.length >= 8;
    $("loopTracks").innerHTML = state.tracks.map((t, i) => {
      const dots = t.events.filter(e => e.b < length()).map(e => {
        const y = e.drum ? 88 - e.n * 11 : Math.max(2, Math.min(90, 100 - (e.n - 44) * 3));
        return `<i style="left:${e.b / length() * 100}%;top:${y}%;width:${e.drum ? 0 : e.d / length() * 100}%;background:${COLOURS[i]}"></i>`;
      }).join("");
      return `<div class="track ${i === selected ? "sel" : ""}" data-i="${i}">
        <div class="row"><b style="margin-right:auto">Track ${i + 1}</b>
          <select data-act="sound">${Object.entries(SOUNDS).map(([k, v]) => `<option value="${k}" ${k === t.sound ? "selected" : ""}>${v}</option>`).join("")}</select>
          <button data-act="mute" class="${t.mute ? "on" : ""}">Mute</button><button data-act="clear">Clear</button></div>
        <div class="roll">${dots}<div class="head"></div></div></div>`;
    }).join("");
  }

  const keys = [], whites = () => keys.filter(k => !isBlack(k)).length;
  for (let m = 48; m <= 72; m++) {
    const key = document.createElement("div");
    key.dataset.key = "k" + m;
    if (isBlack(m)) { key.className = "black"; key.style.left = (whites() / 15 * 100 - 2) + "%"; }
    keys.push(m); $("loopKeys").append(key);
  }
  $("loopPads").innerHTML = DRUMS.map((d, i) => `<div data-key="d${i}">${d}</div>`).join("");
  function light(key, on) { box.querySelector(`[data-key="${key}"]`)?.classList.toggle("on", on); }
  const pointers = new Map();
  for (const area of [$("loopKeys"), $("loopPads")]) area.addEventListener("pointerdown", e => {
    const key = e.target.dataset.key; if (!key) return;
    e.preventDefault(); pointers.set(e.pointerId, key); down(key, .7);
  });
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, e => {
    if (pointers.has(e.pointerId)) { up(pointers.get(e.pointerId)); pointers.delete(e.pointerId); }
  });

  $("loopPlay").onclick = () => { playing ? stop() : start(false); render(); };
  $("loopRec").onclick = toggleRecord;
  $("loopUndo").onclick = () => {
    const t = state.tracks[selected], lastTake = Math.max(0, ...t.events.map(e => e.take || 0));
    t.events = t.events.filter(e => e.take !== lastTake);
    save(); render();
  };
  $("loopBpm").onchange = e => {
    const bpm = Math.min(200, Math.max(40, Number(e.target.value) || 90));
    const pos = playing ? position() : 0;
    state.bpm = bpm;
    if (playing) t0 = audio.currentTime - pos * spb(); // keep our place in the loop
    e.target.blur(); save(); render();
  };
  $("loopBars").onchange = e => { state.bars = Number(e.target.value); e.target.blur(); save(); render(); };
  $("loopQuant").onclick = () => { state.quantize = !state.quantize; save(); render(); };
  $("loopClick").onclick = () => { state.click = !state.click; save(); render(); };
  $("loopAdd").onclick = () => {
    state.tracks.push(newTrack(state.tracks.length)); selected = state.tracks.length - 1;
    save(); render();
  };
  $("loopTracks").addEventListener("click", e => {
    const row = e.target.closest(".track"); if (!row) return;
    const i = Number(row.dataset.i), act = e.target.dataset.act;
    if (act === "sound") return; // handled by "change", redrawing now would close the list
    if (act === "mute") { state.tracks[i].mute = !state.tracks[i].mute; if (outs[i]) output(i); }
    else if (act === "clear") {
      if (!state.tracks[i].events.length || !confirm("Clear this track?")) return;
      state.tracks[i].events = [];
    } else if (i !== selected) {
      live.forEach((n, key) => up(key));
      selected = i; take = Math.max(0, ...state.tracks[i].events.map(x => x.take || 0)) + 1;
    }
    save(); render();
  });
  $("loopTracks").addEventListener("change", e => {
    const i = Number(e.target.closest(".track").dataset.i);
    state.tracks[i].sound = e.target.value; e.target.blur(); save(); render();
  });

  function frame() {
    if (!open) return;
    const pos = playing ? position() : 0;
    box.querySelectorAll(".head").forEach(h => h.style.left = (pos > 0 ? mod(pos, length()) / length() * 100 : 0) + "%");
    $("loopStatus").textContent = !playing ? "Stopped" : pos < 0 ? "Get ready: " + Math.ceil(-pos) : "Bar " + (Math.floor(mod(pos, length()) / 4) + 1) + " of " + state.bars;
    requestAnimationFrame(frame);
  }

  const openButton = document.createElement("button");
  openButton.id = "openLooper"; openButton.textContent = "🔁 Looper";
  $("connect").before(openButton, " ");
  openButton.onclick = () => {
    wake(); open = true;
    $("home").style.display = "none"; box.style.display = "block";
    timer = setInterval(schedule, 25);
    render(); frame();
  };
  $("loopBack").onclick = () => {
    stop(); open = false; clearInterval(timer);
    box.style.display = "none"; $("home").style.display = "block";
  };
  box.addEventListener("click", e => e.target.closest("button")?.blur());

  // What the rest of the app calls while the looper is open
  window.looper = {
    get open() { return open; },
    down: (midi, velocity) => down("k" + midi, velocity),
    up: midi => up("k" + midi),
    midi(status, note, velocity) {
      const type = status & 0xf0, pad = (status & 0x0f) === 9;
      const key = pad ? "d" + mod(note - 36, 8) : "k" + note;
      if (type === 0x90 && velocity > 0) down(key, velocity / 127);
      else if (type === 0x80 || type === 0x90) up(key);
    },
  };
})();
