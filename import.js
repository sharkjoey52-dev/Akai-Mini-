// Upload sheet music: MusicXML (.musicxml .xml .mxl) and MIDI (.mid .midi).
// Both are turned into "lines" (a hand or an instrument), each a list of { beat, dur, midi }.

const STORE = "akai-uploads";
let uploads = [];
try { uploads = JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) {}
ALL.push(...uploads);

// ---------- MusicXML ----------
function decodeText(bytes) {
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
            : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(enc).decode(bytes);
}

// .mxl is a zip file with the MusicXML inside
async function unzipScore(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That .mxl file is damaged.");
  const files = {};
  let p = v.getUint32(end + 16, true);
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files[name] = { method, data: bytes.subarray(start, start + size) };
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const name = Object.keys(files).find(n => !n.startsWith("META-INF") && /\.(xml|musicxml)$/i.test(n));
  if (!name) throw new Error("No score found inside that .mxl file.");
  const f = files[name];
  if (f.method === 0) return f.data;
  const stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function parseMusicXML(xml) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (!doc.querySelector("score-partwise")) throw new Error("That doesn't look like a MusicXML score.");
  const get = (el, sel) => el.querySelector(sel)?.textContent.trim();
  const num = (el, sel) => Number(get(el, sel) || 0);
  const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let bpm = 0, fifths = null;

  const parts = [...doc.querySelectorAll("score-partwise > part")].map(part => {
    let divisions = 1, shift = 0;
    const measures = [...part.querySelectorAll(":scope > measure")].map(measure => {
      let at = 0, length = 0, chordStart = 0;
      const notes = [];
      for (const el of measure.children) {
        if (el.tagName === "attributes") {
          divisions = num(el, "divisions") || divisions;
          if (fifths === null && get(el, "key fifths") !== undefined) fifths = num(el, "key fifths");
          if (el.querySelector("transpose")) shift = num(el, "transpose chromatic") + 12 * num(el, "transpose octave-change");
        }
        const tempo = el.tagName === "sound" ? el : el.querySelector("sound[tempo]");
        if (!bpm && tempo?.getAttribute("tempo")) bpm = Number(tempo.getAttribute("tempo"));
        const dur = num(el, ":scope > duration") / divisions;
        if (el.tagName === "backup") at -= dur;
        if (el.tagName === "forward") at += dur;
        if (el.tagName === "note" && !el.querySelector("grace") && !el.querySelector("cue")) {
          const isChord = !!el.querySelector("chord");
          const start = isChord ? chordStart : at;
          if (!isChord) { chordStart = at; at += dur; }
          const pitch = el.querySelector("pitch");
          if (pitch) notes.push({
            beat: start, dur, staff: num(el, "staff") || 1,
            tied: !!el.querySelector('tie[type="stop"]'),
            midi: (num(pitch, "octave") + 1) * 12 + STEP[get(pitch, "step")] + Math.round(num(pitch, "alter")) + shift,
          });
        }
        length = Math.max(length, at);
      }
      return { el: measure, notes, length };
    });
    const name = doc.querySelector(`score-part[id="${part.getAttribute("id")}"] part-name`)?.textContent.trim();
    return { name: name || "Part", measures };
  });
  if (!parts.length) throw new Error("That score has no parts.");

  // Play order, following repeat signs and 1st / 2nd time endings
  const first = parts[0].measures, order = [], done = new Set();
  let i = 0, repeatFrom = 0, pass = 1, ending = null;
  while (i < first.length && order.length < 2000) {
    const el = first[i].el;
    const start = el.querySelector('ending[type="start"]');
    if (start) ending = start.getAttribute("number").split(",").map(Number);
    const skip = ending && !ending.includes(pass);
    if (el.querySelector('ending[type="stop"], ending[type="discontinue"]')) ending = null;
    if (el.querySelector('repeat[direction="forward"]') && repeatFrom !== i) { repeatFrom = i; pass = 1; }
    if (!skip) {
      order.push(i);
      if (el.querySelector('repeat[direction="backward"]') && !done.has(i)) {
        done.add(i); pass = 2; ending = null; i = repeatFrom; continue;
      }
    }
    i++;
  }

  const lines = new Map(), bars = [], open = new Map();
  let time = 0;
  for (const m of order) {
    bars.push(time);
    parts.forEach((part, p) => {
      for (const n of part.measures[m]?.notes || []) {
        const key = p + ":" + n.staff, beat = time + n.beat;
        if (!lines.has(key)) lines.set(key, { part: p, staff: n.staff, notes: [] });
        const before = open.get(key + ":" + n.midi);
        if (n.tied && before && Math.abs(before.beat + before.dur - beat) < 0.01) { before.dur += n.dur; continue; }
        const note = { beat, dur: n.dur, midi: n.midi };
        lines.get(key).notes.push(note);
        open.set(key + ":" + n.midi, note);
      }
    });
    time += Math.max(0, ...parts.map(p => p.measures[m]?.length || 0));
  }

  const list = [...lines.values()].sort((a, b) => a.part - b.part || a.staff - b.staff);
  list.forEach(l => {
    const twoStaves = list.filter(o => o.part === l.part).length > 1;
    const hand = l.staff === 1 ? "right hand" : "left hand";
    l.name = parts[l.part].name + (twoStaves ? " (" + hand + ")" : "");
  });
  const title = doc.querySelector("work > work-title, movement-title")?.textContent.trim();
  return { title, bpm, flats: fifths < 0, bars, lines: list };
}

// ---------- MIDI files ----------
function parseMidiFile(bytes) {
  let p = 0;
  const u8 = () => bytes[p++];
  const u16 = () => (u8() << 8) | u8();
  const u32 = () => u16() * 65536 + u16();
  const str = n => String.fromCharCode(...bytes.subarray(p, (p += n)));
  const varLen = () => { let v = 0, b; do { b = u8(); v = v * 128 + (b & 0x7f); } while (b & 0x80); return v; };

  if (str(4) !== "MThd") throw new Error("That isn't a MIDI file.");
  const headerLen = u32(); u16();
  const tracks = u16(), ppq = u16();
  if (ppq & 0x8000) throw new Error("This kind of MIDI timing isn't supported.");
  p = 8 + headerLen;

  const lines = [];
  let bpm = 0, sharps = 0, barLength = 4;
  for (let t = 0; t < tracks && p < bytes.length; t++) {
    const type = str(4), size = u32(), end = p + size;
    if (type !== "MTrk") { p = end; continue; }
    let tick = 0, status = 0, name = "";
    const byChannel = new Map(), on = new Map();
    while (p < end) {
      tick += varLen();
      if (bytes[p] & 0x80) status = u8(); // otherwise reuse the last status byte
      if (status === 0xff) {
        const meta = u8(), len = varLen(), next = p + len;
        if (meta === 0x03) name = new TextDecoder().decode(bytes.subarray(p, next)).replace(/\0/g, "").trim();
        if (meta === 0x51 && !bpm) bpm = 60000000 / ((u8() << 16) | (u8() << 8) | u8());
        if (meta === 0x58 && tick === 0) barLength = u8() * 4 / Math.pow(2, u8());
        if (meta === 0x59 && tick === 0) sharps = (u8() << 24) >> 24;
        p = next;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = varLen(); p += len;
      } else {
        const kind = status & 0xf0, channel = status & 0x0f;
        const a = u8(), b = kind === 0xc0 || kind === 0xd0 ? 0 : u8();
        if (channel === 9) continue; // drums
        const key = channel + ":" + a;
        if ((kind === 0x90 && b === 0) || kind === 0x80) {
          const note = on.get(key);
          if (note) { note.dur = tick / ppq - note.beat; on.delete(key); }
        } else if (kind === 0x90) {
          const note = { beat: tick / ppq, dur: 1, midi: a };
          if (!byChannel.has(channel)) byChannel.set(channel, []);
          byChannel.get(channel).push(note); on.set(key, note);
        }
      }
    }
    p = end;
    for (const notes of byChannel.values()) lines.push({ name, notes });
  }

  // A piano piece saved as one track: split it into hands at middle C
  if (lines.length === 1) {
    const all = lines[0].notes;
    const high = all.filter(n => n.midi >= 60), low = all.filter(n => n.midi < 60);
    if (high.length && low.length) lines.splice(0, 1, { name: "Right hand", notes: high }, { name: "Left hand", notes: low });
  }
  lines.forEach((l, i) => l.name = l.name ? `${l.name} (${i + 1})` : "Line " + (i + 1));
  const last = Math.max(0, ...lines.flatMap(l => l.notes.map(n => n.beat)));
  const bars = [];
  for (let b = 0; b <= last && barLength > 0; b += barLength) bars.push(b);
  return { bpm, flats: sharps < 0, bars, lines };
}

// ---------- Turn the chosen lines into a playable song ----------
function buildSong(score, chosen, name) {
  const notes = chosen.flatMap(i => score.lines[i].notes).sort((a, b) => a.beat - b.beat);
  if (!notes.length) throw new Error("Pick at least one line with notes.");

  // Move everything by whole octaves so as much as possible fits on the 25 keys
  const inRange = k => notes.filter(n => n.midi + k * 12 >= LOW && n.midi + k * 12 <= HIGH).length;
  let shift = 0;
  for (const k of [-1, 1, -2, 2, -3, 3, -4, 4]) if (inRange(k) > inRange(shift)) shift = k;
  let folded = 0;
  const fit = midi => {
    let m = midi + shift * 12;
    if (m < LOW || m > HIGH) folded++;
    while (m < LOW) m += 12;
    while (m > HIGH) m -= 12;
    return m;
  };

  const start = notes[0].beat, steps = [];
  for (const n of notes) {
    const beat = n.beat - start, m = fit(n.midi), dur = Math.max(0.25, n.dur);
    const step = steps[steps.length - 1];
    if (step && beat - step.beat < 0.1) {
      if (!step.notes.includes(m)) step.notes.push(m);
      step.dur = Math.min(step.dur, dur);
    } else steps.push({ beat, dur, notes: [m], state: "" });
  }
  const song = {
    id: "u" + Date.now(), name, steps, flats: score.flats,
    bpm: Math.round(Math.min(220, Math.max(30, score.bpm || 90))),
    length: Math.max(...steps.map(s => s.beat + s.dur)),
    bars: score.bars.map(b => b - start).filter(b => b > 0),
    tip: steps.length + " notes",
  };
  return { song, shift, folded };
}

function saveUploads() {
  try { localStorage.setItem(STORE, JSON.stringify(uploads)); return true; } catch (e) { return false; }
}
function removeUpload(id) {
  uploads = uploads.filter(s => s.id !== id);
  const i = ALL.findIndex(s => s.id === id);
  if (i >= 0) ALL.splice(i, 1);
  saveUploads(); drawMenu();
}

// ---------- The upload window ----------
let pending = null;
async function openFile(file) {
  if (!file) return;
  $("uploadError").textContent = "";
  $("scanSetup").hidden = true;
  $("scanStatus").hidden = true;
  scanJob++; // forget any picture we were still waiting for
  pending = null;
  try {
    const ext = file.name.split(".").pop().toLowerCase();
    if (["pdf", "png", "jpg", "jpeg", "heic"].includes(ext)) return sendScan(file, ext);
    if (ext === "mscz") throw new Error("In MuseScore, use File → Export → MusicXML, then upload that.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (ext === "mid" || ext === "midi") pending = parseMidiFile(bytes);
    else if (ext === "mxl") pending = parseMusicXML(decodeText(await unzipScore(bytes)));
    else if (ext === "xml" || ext === "musicxml") pending = parseMusicXML(decodeText(bytes));
    else throw new Error("Use a MusicXML (.mxl, .musicxml) or MIDI (.mid) file.");
    if (!pending.lines.some(l => l.notes.length)) throw new Error("No notes found in that file.");
  } catch (e) {
    pending = null;
    $("uploadError").textContent = e.message;
    $("uploadForm").hidden = true;
    $("uploadSave").hidden = true;
    return $("uploadBox").open || $("uploadBox").showModal();
  }
  $("uploadForm").hidden = false;
  $("uploadSave").hidden = false;
  $("uploadName").value = pending.title || file.name.replace(/\.[^.]+$/, "");
  $("uploadLines").replaceChildren(...pending.lines.map((l, i) => {
    const label = document.createElement("label"), box = document.createElement("input");
    box.type = "checkbox"; box.value = i; box.checked = i < 2;
    label.append(box, ` ${l.name}: ${l.notes.length} notes`);
    return label;
  }));
  if (!$("uploadBox").open) $("uploadBox").showModal();
}

$("upload").onclick = () => $("file").click();
$("file").onchange = e => { openFile(e.target.files[0]); e.target.value = ""; };
$("uploadCancel").onclick = () => $("uploadBox").close();
$("uploadSave").onclick = () => {
  try {
    const chosen = [...$("uploadLines").querySelectorAll("input:checked")].map(b => Number(b.value));
    const { song: made, shift, folded } = buildSong(pending, chosen, $("uploadName").value.trim() || "My song");
    const same = uploads.find(s => s.name === made.name);
    if (same) {
      made.id = same.id;
      uploads[uploads.indexOf(same)] = made; ALL[ALL.indexOf(same)] = made;
    } else { uploads.push(made); ALL.push(made); }
    const saved = saveUploads();
    $("uploadBox").close(); wake(); loadSong(made);
    const notes = [];
    if (shift) notes.push(`moved ${Math.abs(shift)} octave${Math.abs(shift) > 1 ? "s" : ""} ${shift > 0 ? "up" : "down"}`);
    if (folded) notes.push(`${folded} notes folded to fit 25 keys`);
    if (!saved) notes.push("too big to save for next time");
    if (notes.length) { say(notes.join(" · ")); messageUntil += 4000; }
  } catch (e) { $("uploadError").textContent = e.message; }
};
// ---------- Send a picture to GitHub and wait for the song ----------
const API = "https://api.github.com/repos/sharkjoey52-dev/Akai-Mini-/contents/";
let scanJob = 0, waitingFile = null;
const getToken = () => { try { return localStorage.getItem("gh-token") || ""; } catch (e) { return ""; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function github(path, options = {}, raw = false) {
  return fetch(API + path, { cache: "no-store", ...options, headers: {
    Authorization: "Bearer " + getToken(),
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
  } });
}
const toBase64 = file => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result.split(",")[1]);
  reader.onerror = () => fail(new Error("Couldn't open that file."));
  reader.readAsDataURL(file);
});
function showBox() {
  $("uploadForm").hidden = true;
  $("uploadSave").hidden = true;
  if (!$("uploadBox").open) $("uploadBox").showModal();
}
function askToken(message) {
  showBox();
  $("uploadError").textContent = message || "";
  $("scanStatus").hidden = true;
  $("scanSetup").hidden = false;
}
async function sendScan(file, ext) {
  waitingFile = file;
  if (!getToken()) return askToken();
  const job = ++scanJob;
  const status = text => { $("scanStatus").hidden = false; $("scanStatus").textContent = text; };
  showBox();
  $("uploadError").textContent = "";
  try {
    if (file.size > 20e6) throw new Error("That file is too big. Keep it under 20 MB.");
    const title = file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N} _-]+/gu, " ").trim() || "Song";
    const name = `${title} ${Date.now().toString(36).slice(-4)}.${ext}`;
    status("Sending your picture…");
    const sent = await github("scans/" + encodeURIComponent(name), {
      method: "PUT", body: JSON.stringify({ message: "Add " + name, content: await toBase64(file) }),
    });
    if ([401, 403, 404].includes(sent.status)) {
      try { localStorage.removeItem("gh-token"); } catch (e) {}
      return askToken("GitHub refused that token. Check it has Contents: Read and write on Akai-Mini-.");
    }
    if (!sent.ok) throw new Error("GitHub error " + sent.status + ". Try again in a minute.");

    const began = Date.now();
    while (Date.now() - began < 10 * 60000) {
      status(`Reading the music… ${Math.round((Date.now() - began) / 1000)}s. This takes a few minutes, keep this open.`);
      await sleep(8000);
      if (job !== scanJob || !$("uploadBox").open) return;
      const res = await github("songs/index.json", {}, true).catch(() => null);
      if (!res?.ok) continue;
      const found = (await res.json()).find(s => s.source === name);
      if (!found) continue;
      if (!found.file) throw new Error("Couldn't read the notes. Try a flatter, brighter, closer picture.");
      const song = await github("songs/" + encodeURIComponent(found.file), {}, true);
      if (!song.ok) continue;
      await openFile(new File([await song.arrayBuffer()], "scan.mxl"));
      if (pending) $("uploadName").value = title;
      return;
    }
    throw new Error("It's taking too long. Look under From PDFs and photos later.");
  } catch (e) {
    if (job !== scanJob) return;
    $("scanStatus").hidden = true;
    $("uploadError").textContent = e.message;
  }
}
$("tokenSave").onclick = () => {
  const value = $("token").value.trim();
  if (!value) return;
  try { localStorage.setItem("gh-token", value); } catch (e) { return askToken("This browser won't save it. Turn off Incognito."); }
  $("token").value = "";
  $("scanSetup").hidden = true;
  sendScan(waitingFile, waitingFile.name.split(".").pop().toLowerCase());
};

// Songs that GitHub read from PDFs and photos (see tools/read_scans.py)
let scans = [];
async function loadScans() {
  try {
    const res = await fetch("songs/index.json", { cache: "no-store" });
    if (res.ok) { scans = await res.json(); drawMenu(); }
  } catch (e) {} // opened as a local file: there is nothing to fetch
}
async function openScan(file, name) {
  const res = await fetch("songs/" + encodeURIComponent(file));
  if (!res.ok) return alert("That song isn't there yet. Refresh in a minute.");
  await openFile(new File([await res.arrayBuffer()], "scan.mxl"));
  if (pending) $("uploadName").value = name;
}
loadScans();

window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", e => { e.preventDefault(); toMenu(); openFile(e.dataTransfer.files[0]); });

drawMenu();
