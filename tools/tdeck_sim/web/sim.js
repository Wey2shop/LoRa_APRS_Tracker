// T-Deck Plus UI simulator: plays the hardware around the real UI core (tdeck_ui.wasm).
"use strict";
(async function () {
  const $ = (id) => document.getElementById(id);
  const t0 = performance.now();
  const enc = new TextEncoder(), dec = new TextDecoder();
  const LS = "tdeck_sim_";

  // ------------------------------------------------------------------ log
  function log(kind, text) {
    const el = $("log");
    const d = new Date();
    const line = document.createElement("div");
    line.className = kind;
    line.textContent = `${d.toTimeString().slice(0, 8)}  ${text}`;
    el.appendChild(line);
    while (el.children.length > 300) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
  }

  // ------------------------------------------------------------------ audio (the T-Deck's I2S speaker)
  let actx = null;
  function audio() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    $("btnSound").textContent = "Sound: on";
    return actx;
  }
  // voice: 0 bell, 1 sine, 2 marimba, 3 pulse, 4 square (same shapes as the firmware's synth)
  function tone(hz, ms, vol, voice) {
    if (!actx || actx.state !== "running") return;
    const t = actx.currentTime, d = ms / 1000;
    const peak = Math.max(0, Math.min(10, vol)) / 10 * (voice >= 3 ? 0.10 : 0.22);
    const out = actx.createGain();
    out.connect(actx.destination);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(peak, t + (voice === 1 ? 0.008 : 0.003));
    if (voice === 0 || voice === 2) out.gain.setTargetAtTime(0, t + 0.004, d / (voice === 0 ? 3 : 5));
    else { out.gain.setValueAtTime(peak, t + Math.max(0.004, d * 0.75)); out.gain.linearRampToValueAtTime(0, t + d); }
    const osc = (f, type, gain) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = f; g.gain.value = gain;
      o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.05);
    };
    if (voice === 0) { osc(hz, "sine", 1); osc(hz * 2, "sine", 0.3); }
    else if (voice === 1) osc(hz, "sine", 1);
    else if (voice === 2) osc(hz, "triangle", 1);
    else if (voice === 3) {
      const real = new Float32Array(16), imag = new Float32Array(16);
      for (let k = 1; k < 16; k++) imag[k] = 2 * Math.sin(Math.PI * k * 0.25) / (Math.PI * k);   // 25 % pulse
      const o = actx.createOscillator(); o.setPeriodicWave(actx.createPeriodicWave(real, imag));
      o.frequency.value = hz; o.connect(out); o.start(t); o.stop(t + d + 0.05);
    }
    else osc(hz, "square", 1);
  }
  document.addEventListener("pointerdown", () => audio(), { once: true });
  document.addEventListener("keydown", () => audio(), { once: true });
  $("btnSound").onclick = () => audio();

  // ------------------------------------------------------------------ wasm
  let W = null, mem = null;
  const cstr = (p) => { const b = new Uint8Array(mem.buffer, p); let n = 0; while (b[n]) n++; return dec.decode(b.subarray(0, n)); };
  function putStr(ptr, s, cap = 255) {
    const bytes = enc.encode(s).slice(0, cap);
    const b = new Uint8Array(mem.buffer, ptr, cap + 1);
    b.set(bytes); b[bytes.length] = 0;
  }
  const setA = (s) => putStr(W.sim_strA(), s);
  const setB = (s) => putStr(W.sim_strB(), s);

  const SETTING_NAMES = ["brightness", "screenTimeout", "turn180", "units", "kbLight", "kbLevel", "kbFlashOnMsg",
    "volume", "soundMsg", "soundTx", "soundStation", "soundLowBatt", "bluetooth", "profile", "theme", "timeZone", "lockView", "altFeet", "tempF", "digipeater", "soundStyle", "styleStation", "styleTx", "styleLowBatt", "styleUi", "msgPopup", "lockMsg"];

  const imports = { env: {
    js_millis: () => (performance.now() - t0) >>> 0,
    js_tone: (hz, ms, vol, voice) => { tone(hz, ms, vol, voice); },
    js_kb: (level) => setKbLight(level),
    js_screen: (level) => setScreen(level),
    js_log: (p) => log("ui", cstr(p)),
    js_setting: (id, v) => {
      localStorage.setItem(LS + "set_" + id, String(v));
      log("ui", `setting ${SETTING_NAMES[id] || id} = ${v}  (saved)`);
    },
    js_beacon: () => txBeacon(),
    js_send: (toP, textP) => { txMessage(cstr(toP), cstr(textP)); return 1; },
    js_radio: (hz, sf, cr, bw) => {
      $("rfFreq").value = hz; $("rfSf").value = sf; $("rfCr").value = cr; $("rfBw").value = bw;
      localStorage.setItem(LS + "radio", JSON.stringify([hz, sf, cr, bw]));
      log("tx", `RADIO CHANGED (after double confirm): ${(hz / 1e6).toFixed(4)} MHz SF${sf} CR4/${cr} BW ${bw / 1000} kHz  -> device would save it and re-init the SX1262`);
    },
    js_shortcuts: (n) => {
      const list = [];
      for (let i = 0; i < n; i++) {
        W.sim_get_shortcut(i);
        const [to, ...rest] = cstr(W.sim_strB()).split("|");
        list.push({ label: cstr(W.sim_strA()), to, text: rest.join("|") });
      }
      localStorage.setItem(LS + "shortcuts", JSON.stringify(list));
      log("ui", `quick messages saved (${n}): ` + list.map((s) => s.label).join(", "));
    },
    js_websetup: () => {
      log("tx", "WEB SETUP: device would set wifiAP.active = true, save, restart, then serve LoRaTracker-AP / 192.168.4.1 (upstream behaviour)");
      setTimeout(() => location.reload(), 2500);
    },
    js_aprs: () => {
      W.sim_get_aprs();
      const a = cstr(W.sim_strA()), b = cstr(W.sim_strB());
      localStorage.setItem(LS + "aprs", JSON.stringify([a, b]));
      W.sim_get_email();
      const email = cstr(W.sim_strA());
      $("idEmail").value = email;
      localStorage.setItem(LS + "email", email);
      log("info", "APRS config saved (device: Config fields + Config.writeFile)  path " + a.split("|")[0] + "  " + b);
    },
    js_theme: () => {
      W.sim_get_theme();
      const v = cstr(W.sim_strA());
      localStorage.setItem(LS + "theme", v);
      log("ui", "custom theme saved: " + v.split(",").slice(1, 8).map((n) => "#" + (+n).toString(16).padStart(6, "0")).join(" "));
    },
    js_profile: (i) => {
      const p = readProfile(i);
      const all = loadProfiles() || [];
      all[i] = p;
      localStorage.setItem(LS + "profiles", JSON.stringify(all));
      const calls = $("idCalls").value.split(",").map((s) => s.trim().toUpperCase());
      calls[i] = p.callsign;
      $("idCalls").value = calls.join(", ");
      localStorage.setItem(LS + "calls", calls.join(","));
      log("ui", `profile ${i + 1} saved: ${p.callsign} ${p.overlay}${p.symbol} smart=${p.smart ? ["Runner", "Bike", "Car"][p.setting] : "off"} eco=${p.eco}  -> device writes Config.beacons[${i}]`);
    },
  } };
  function readProfile(i) {
    const flags = W.sim_get_profile(i);
    const [callsign, label, symbol, overlay, micE, comment, status] = cstr(W.sim_strA()).split("|");
    return { callsign, label, symbol, overlay, micE, comment, status, smart: flags & 1, setting: (flags >> 1) & 3, eco: (flags >> 3) & 1 };
  }
  function loadProfiles() { try { return JSON.parse(localStorage.getItem(LS + "profiles")); } catch (e) { return null; } }
  function pushProfile(i, p) {
    setA([p.callsign, p.label, p.symbol, p.overlay, p.micE, p.comment, p.status].map((s) => (s || "").replace(/\|/g, "")).join("|"));
    W.sim_set_profile(i, p.smart ? 1 : 0, p.setting || 0, p.eco ? 1 : 0);
  }

  try {
    let bytes;
    if (window.TDUI_WASM_B64) bytes = Uint8Array.from(atob(window.TDUI_WASM_B64), (c) => c.charCodeAt(0));
    else bytes = new Uint8Array(await (await fetch("tdeck_ui.wasm")).arrayBuffer());
    const { instance } = await WebAssembly.instantiate(bytes, imports);
    W = instance.exports; mem = W.memory;
  } catch (e) {
    log("tx", "Failed to load tdeck_ui.wasm: " + e + "  (run tools/tdeck_sim/build.ps1)");
    return;
  }

  // ------------------------------------------------------------------ screen
  const canvas = $("screen"), ctx = canvas.getContext("2d");
  const img = ctx.createImageData(320, 240);
  const lut5 = new Uint8Array(32).map((_, i) => (i * 527 + 23) >> 6);
  const lut6 = new Uint8Array(64).map((_, i) => (i * 259 + 33) >> 6);
  function blit() {
    const fb = new Uint16Array(mem.buffer, W.sim_fb(), 320 * 240);
    const d = img.data;
    for (let i = 0, j = 0; i < fb.length; i++, j += 4) {
      const c = fb[i];
      d[j] = lut5[c >> 11]; d[j + 1] = lut6[(c >> 5) & 63]; d[j + 2] = lut5[c & 31]; d[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  let screenLevel = 200;
  function setScreen(level) {
    screenLevel = level;
    $("screenOff").classList.toggle("on", level === 0);
    canvas.style.filter = level ? `brightness(${(0.35 + 0.65 * level / 255).toFixed(2)})` : "";
    log("hw", level ? `screen backlight ${level}` : "screen off (timeout)");
  }

  // ------------------------------------------------------------------ keyboard backlight (I2C 0x55 cmd 0x01)
  let kbLevel = 0;
  function setKbLight(level) {
    kbLevel = level;
    const kb = $("keyboard");
    kb.classList.toggle("lit", level > 0);
    kb.style.setProperty("--kb", (level / 255).toFixed(2));
  }

  // ------------------------------------------------------------------ T-Deck keyboard
  const ROWS = [
    [["q", "#"], ["w", "1"], ["e", "2"], ["r", "3"], ["t", "("], ["y", ")"], ["u", "_"], ["i", "-"], ["o", "+"], ["p", "@"]],
    [["a", "*"], ["s", "4"], ["d", "5"], ["f", "6"], ["g", "/"], ["h", ":"], ["j", ";"], ["k", "'"], ["l", "\""], ["BKSP", "", "\u232b"]],
    [["ALT", "", "alt"], ["z", "7"], ["x", "8"], ["c", "9"], ["v", "?"], ["b", "!"], ["n", ","], ["m", "."], ["$", ""], ["ENTER", "", "\u21b5"]],
    [["SHIFT", "", "aA", "wide"], ["0", "", "0"], [" ", "", "space", "space"], ["SYM", "", "sym"], ["SHIFT", "", "aA", "wide"]],
  ];
  let altLatch = false, shiftLatch = false;
  const kbEl = $("keyboard");
  ROWS.forEach((row) => {
    const r = document.createElement("div");
    r.className = "krow";
    row.forEach(([k, alt, label, cls]) => {
      const b = document.createElement("div");
      b.className = "key" + (cls ? " " + cls : "");
      b.dataset.k = k;
      b.innerHTML = (alt ? `<span class="alt">${alt === "\"" ? "&quot;" : alt}</span>` : "") + (label || k.toUpperCase());
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); pressKey(k, alt); });
      r.appendChild(b);
    });
    kbEl.appendChild(r);
  });
  function latchUI() {
    kbEl.querySelectorAll('.key[data-k="ALT"]').forEach((e) => e.classList.toggle("latched", altLatch));
    kbEl.querySelectorAll('.key[data-k="SHIFT"]').forEach((e) => e.classList.toggle("latched", shiftLatch));
  }
  let kbUserLight = false;
  function pressKey(k, alt) {
    if (k === "ALT") { altLatch = !altLatch; latchUI(); return; }
    if (k === "SHIFT") { shiftLatch = !shiftLatch; latchUI(); return; }
    if (k === "SYM") { log("hw", "sym: symbol layer (not modelled)"); return; }
    if (altLatch && k === "b") {    // handled by the keyboard's own ESP32-C3, never reaches the tracker
      kbUserLight = !kbUserLight; setKbLight(kbUserLight ? 127 : 0);
      log("hw", "alt+B: keyboard firmware toggles its backlight");
      altLatch = false; latchUI(); return;
    }
    let ch;
    if (k === "BKSP") ch = 8;
    else if (k === "ENTER") ch = 13;
    else if (altLatch && alt) ch = alt.charCodeAt(0);
    else ch = (shiftLatch ? k.toUpperCase() : k).charCodeAt(0);
    altLatch = false; shiftLatch = false; latchUI();
    W.sim_key(ch);
    pump();
  }

  // PC keyboard
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    const dirs = { ArrowUp: 0, ArrowDown: 1, ArrowLeft: 2, ArrowRight: 3 };
    if (e.key in dirs) { W.sim_ball(dirs[e.key]); flashBall(); }
    else if (e.key === "Tab") { if (!e.repeat) { W.sim_btn(1); tb.classList.add("pressed"); } }
    else if (e.key === "Enter") W.sim_key(13);
    else if (e.key === "Backspace") W.sim_key(8);
    else if (e.key === "Escape") W.sim_key(27);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      W.sim_key(e.key.charCodeAt(0));
      const el = kbEl.querySelector(`.key[data-k="${CSS.escape(e.key.toLowerCase())}"]`);
      if (el) { el.classList.add("down"); setTimeout(() => el.classList.remove("down"), 120); }
    } else return;
    e.preventDefault();
    pump();
  });

  document.addEventListener("keyup", (e) => {
    if (e.key === "Tab") { e.preventDefault(); W.sim_btn(0); tb.classList.remove("pressed"); pump(); }
  });

  // ------------------------------------------------------------------ trackball
  const tb = $("trackball");
  function flashBall() { tb.classList.add("pressed"); setTimeout(() => tb.classList.remove("pressed"), 90); }
  tb.querySelectorAll(".tb-arrow").forEach((a) => a.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); e.preventDefault(); W.sim_ball(+a.dataset.dir); flashBall(); pump();
  }));
  let tbDrag = null;
  // Button: a press that does not roll within 150 ms is held down (so a hold = long press / unlock).
  tb.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    tbDrag = { x: e.clientX, y: e.clientY, moved: false, down: false };
    tb.setPointerCapture(e.pointerId);
    tbDrag.timer = setTimeout(() => { if (tbDrag && !tbDrag.moved) { tbDrag.down = true; W.sim_btn(1); tb.classList.add("pressed"); pump(); } }, 150);
  });
  tb.addEventListener("pointermove", (e) => {
    if (!tbDrag) return;
    const dx = e.clientX - tbDrag.x, dy = e.clientY - tbDrag.y;
    if (!tbDrag.down && (Math.abs(dx) > 14 || Math.abs(dy) > 14)) {
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 2) : (dy > 0 ? 1 : 0);
      W.sim_ball(dir); pump();
      tbDrag.x = e.clientX; tbDrag.y = e.clientY; tbDrag.moved = true;
    }
  });
  tb.addEventListener("pointerup", () => {
    if (tbDrag) {
      clearTimeout(tbDrag.timer);
      if (tbDrag.down) W.sim_btn(0);
      else if (!tbDrag.moved) { W.sim_btn(1); W.sim_btn(0); }
      tb.classList.remove("pressed");
      pump();
    }
    tbDrag = null;
  });
  $("device").addEventListener("wheel", (e) => {
    e.preventDefault();
    W.sim_ball(e.deltaY > 0 ? 1 : 0); pump();
  }, { passive: false });

  // ------------------------------------------------------------------ touch (GT911)
  let touching = false;
  function touchXY(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.max(0, Math.min(319, Math.floor((e.clientX - r.left) * 320 / r.width))),
            Math.max(0, Math.min(239, Math.floor((e.clientY - r.top) * 240 / r.height)))];
  }
  canvas.addEventListener("pointerdown", (e) => { e.preventDefault(); touching = true; canvas.setPointerCapture(e.pointerId); W.sim_touch(0, ...touchXY(e)); pump(); });
  canvas.addEventListener("pointermove", (e) => { if (touching) { W.sim_touch(1, ...touchXY(e)); pump(); } });
  canvas.addEventListener("pointerup", (e) => { if (touching) { touching = false; W.sim_touch(2, ...touchXY(e)); pump(); } });

  // ------------------------------------------------------------------ radio side (what the device would transmit)
  let lastBeaconMs = 0;
  function aprsPos(lat, lon) {
    const f = (v, deg, h1, h2) => {
      const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
      return String(d).padStart(deg, "0") + m.toFixed(2).padStart(5, "0") + (v >= 0 ? h1 : h2);
    };
    return f(lat, 2, "N", "S") + "/" + f(lon, 3, "E", "W");
  }
  function myCall() { return readProfile(W.sim_get_setting(13)).callsign || "N0CALL"; }
  function txBeacon() {
    if (!$("gpsFix").checked) { log("tx", "Beacon held: no GPS fix (upstream behaviour)"); return; }
    const p = readProfile(W.sim_get_setting(13));
    const pkt = `${p.callsign}>APLRT1,WIDE1-1:!${aprsPos(gps.lat, gps.lon).replace("/", p.overlay || "/")}${p.symbol || "["}${p.comment ? " " + p.comment : ""}`;
    log("tx", "LoRa TX  " + pkt);
    // On air for about 1.2 s (SF12 is slow): the TX light shows meanwhile
    setTimeout(() => { W.sim_ev_tx(1); pump(); }, 300);
    setTimeout(() => { W.sim_ev_tx(0); W.sim_ev_beacon_sent(); lastBeaconMs = performance.now(); pump(); }, 1500);
  }
  let msgSeq = 1;
  function txMessage(to, text) {
    const pad = (to + "         ").slice(0, 9);
    const id = msgSeq++;
    log("tx", `LoRa TX  ${myCall()}>APLRT1,WIDE1-1::${pad}:${text}{${id}`);
    // upstream waits a few seconds for a quiet channel, then the packet is on air for ~1.5 s
    setTimeout(() => { W.sim_ev_tx(1); pump(); }, 3000);
    setTimeout(() => { W.sim_ev_tx(0); setA(to); setB(text); W.sim_ev_msg_tx(id); pump(); }, 4500);
    if ($("autoReply").checked) {
      setTimeout(() => { setA(to); W.sim_ev_ack(id); log("ev", `RX ack${id} from ${to}`); pump(); }, 7000);
      setTimeout(() => {
        const replies = ["QSL, thanks!", "Roger that, 73", "Copy. Signal good here.", "Yes, see you at the summit", "Received 5/9 via digi"];
        receiveMessage(to, replies[Math.floor(Math.random() * replies.length)]);
      }, 9500);
    }
  }
  function receiveMessage(from, text) {
    setA(from); setB(text.slice(0, 67));
    W.sim_ev_message();
    log("ev", `RX msg from ${from}: ${text}`);
    pump();
  }
  // A stable symbol per callsign, so a station keeps its icon (the device passes the real one from the packet).
  const SIM_SYMBOLS = ["/>", "/[", "/k", "/-", "/#", "/r", "/v", "/b", "/j", "/<", "/_", "\\n", "/u", "/s", "\\>", "/y"];
  function symbolFor(call) {
    let h = 0;
    for (const ch of call) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return SIM_SYMBOLS[h % SIM_SYMBOLS.length];
  }
  function stationHeard(call, km, brg, rssi, comment) {
    setA(call); setB(comment || "");
    const sym = symbolFor(call);
    W.sim_ev_station(Math.round(km * 1000), brg, rssi, Math.round((rssi + 120) / 3), sym.charCodeAt(0), sym.charCodeAt(1));
    log("ev", `RX ${call}  ${km} km  ${brg}\u00b0  RSSI ${rssi}`);
    pump();
  }

  // fictional callsigns only (all contain SIM)
  const SIM_CALLS = ["M0SIM-7", "2E0SIM-9", "G4SIM", "MW0SIM-5", "GM7SIM-9", "M7SIM-10", "G0SIM-11", "2E1SIM-7", "MI0SIM-9", "M0SIMX-12"];
  const COMMENTS = ["LoRa APRS iGate", "Mobile, A38 northbound", "Hilltop digi", "T-Beam tracker", "Walking the dog 73", "Club station", "Heltec V3 test", ""];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function randomStation() {
    stationHeard(pick(SIM_CALLS), +(Math.random() * 30 + 0.3).toFixed(1), Math.floor(Math.random() * 360), -125 + Math.floor(Math.random() * 40), pick(COMMENTS));
  }
  function randomMessage() {
    const texts = ["Are you QRV on 70cm?", "Nice signal from you here", "Meet at the cafe 12:30?", "APRSThursday: hello from the sim", "Testing 1 2 3", "WX here is grim, take a coat"];
    receiveMessage(pick(SIM_CALLS), pick(texts));
  }

  // ------------------------------------------------------------------ simulated world
  const gps = { lat: 52.4862, lon: -1.8904 };
  function readGps() {
    gps.lat = +$("gpsLat").value; gps.lon = +$("gpsLon").value;
  }
  function pushGps() {
    W.sim_set_gps($("gpsFix").checked ? 1 : 0, +$("gpsSats").value, gps.lat, gps.lon, +$("gpsAlt").value, +$("gpsSpeed").value, +$("gpsCourse").value);
  }
  function pushPower() {
    const pct = +$("batPct").value;
    $("batVal").textContent = pct + "%";
    W.sim_set_power(pct, 3.3 + pct / 100 * 0.9, $("batChg").checked ? 1 : 0, $("btConn").checked ? 1 : 0);
  }
  // Profiles come from saved edits; the callsign list only seeds profiles that were never edited.
  function applyIdentity() {
    const calls = $("idCalls").value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 3);
    const saved = loadProfiles() || [];
    calls.forEach((c, i) => {
      const p = saved[i] || { label: ["Walking", "Cycling", "Car"][i], symbol: ["[", "b", ">"][i], overlay: "/", micE: "", comment: "LoRa APRS", status: "", smart: 1, setting: i, eco: 0 };
      if (!saved[i] || calls.join() !== (localStorage.getItem(LS + "calls") || "").toUpperCase().replace(/\s+/g, "")) p.callsign = c;
      pushProfile(i, p);
    });
    setA($("idEmail").value); W.sim_set_email();
    W.sim_set_radio(+$("rfFreq").value >>> 0, +$("rfSf").value, +$("rfCr").value, +$("rfBw").value >>> 0, 20);
    localStorage.setItem(LS + "calls", calls.join(","));
    localStorage.setItem(LS + "email", $("idEmail").value);
    localStorage.setItem(LS + "radio", JSON.stringify([+$("rfFreq").value, +$("rfSf").value, +$("rfCr").value, +$("rfBw").value]));
    pump();
  }
  function pushWx() {
    W.sim_set_wx($("wxOn").checked ? 1 : 0, +$("wxT").value, +$("wxH").value, +$("wxP").value);
  }
  ["wxOn", "wxT", "wxH", "wxP"].forEach((id) => $(id).addEventListener("input", () => { pushWx(); pump(); }));

  ["gpsSats", "gpsAlt", "gpsSpeed", "gpsCourse"].forEach((id) => $(id).addEventListener("input", () => { pushGps(); pump(); }));
  ["gpsLat", "gpsLon"].forEach((id) => $(id).addEventListener("input", () => { readGps(); pushGps(); pump(); }));
  $("gpsFix").addEventListener("change", () => { pushGps(); W.sim_ev_gps_fix($("gpsFix").checked ? 1 : 0); pump(); });
  $("batPct").addEventListener("input", () => { pushPower(); pump(); });
  $("batChg").addEventListener("change", () => { pushPower(); pump(); });
  $("btConn").addEventListener("change", () => { pushPower(); W.sim_ev_bluetooth($("btConn").checked ? 1 : 0); pump(); });
  $("btnLowBat").onclick = () => { $("batPct").value = 12; pushPower(); W.sim_ev_low_battery(); pump(); };
  $("btnDrive").onclick = () => { $("gpsSpeed").value = $("gpsSpeed").value > 0 ? 0 : 50; $("btnDrive").textContent = $("gpsSpeed").value > 0 ? "Stop" : "Drive 50 km/h"; pushGps(); pump(); };
  $("btnIdentity").onclick = applyIdentity;
  $("btnReboot").onclick = () => location.reload();
  $("btnMsg").onclick = () => receiveMessage($("msgFrom").value.trim().toUpperCase(), $("msgText").value);
  $("btnRandMsg").onclick = randomMessage;
  $("btnStation").onclick = () => stationHeard($("stCall").value.trim().toUpperCase(), +$("stDist").value, +$("stBrg").value, +$("stRssi").value, $("stCmt").value);
  $("btnRandSt").onclick = randomStation;
  $("btnClearLog").onclick = (e) => { e.preventDefault(); $("log").innerHTML = ""; };
  $("btnResetSettings").onclick = () => {
    Object.keys(localStorage).filter((k) => k.startsWith(LS)).forEach((k) => localStorage.removeItem(k));
    location.reload();
  };
  $("scale").onchange = () => { document.documentElement.style.setProperty("--scale", $("scale").value); localStorage.setItem(LS + "scale", $("scale").value); };

  // ------------------------------------------------------------------ start
  W.sim_init();
  for (let id = 0; id < SETTING_NAMES.length; id++) {
    if (SETTING_NAMES[id] === "digipeater") continue;   // upstream: digipeater is off after every restart
    const v = localStorage.getItem(LS + "set_" + id);
    if (v !== null) W.sim_set_setting(id, +v);
  }
  if (localStorage.getItem(LS + "calls")) $("idCalls").value = localStorage.getItem(LS + "calls");
  if (localStorage.getItem(LS + "email")) $("idEmail").value = localStorage.getItem(LS + "email");
  try { const r = JSON.parse(localStorage.getItem(LS + "radio")); if (r) { $("rfFreq").value = r[0]; $("rfSf").value = r[1]; $("rfCr").value = r[2]; if (r[3]) $("rfBw").value = r[3]; } } catch (e) { /* ignore */ }
  try {
    const list = JSON.parse(localStorage.getItem(LS + "shortcuts"));
    if (Array.isArray(list)) {   // otherwise the UI's built-in defaults stay
      W.sim_clear_shortcuts();
      list.forEach((sc) => { setA(sc.label); setB(sc.to + "|" + sc.text); W.sim_add_shortcut(); });
    }
  } catch (e) { /* ignore */ }
  if (localStorage.getItem(LS + "theme")) { setA(localStorage.getItem(LS + "theme")); W.sim_set_theme(); }
  try { const ap = JSON.parse(localStorage.getItem(LS + "aprs")); if (ap) { setA(ap[0]); setB(ap[1]); W.sim_set_aprs(); } } catch (e) { /* ignore */ }
  Object.keys(localStorage).filter((k) => /^tdeck_sim_sc_\d$/.test(k)).forEach((k) => localStorage.removeItem(k));   // round-3 format
  if (localStorage.getItem(LS + "scale")) { $("scale").value = localStorage.getItem(LS + "scale"); $("scale").onchange(); }
  else if (innerWidth < 1180) { $("scale").value = "1.5"; document.documentElement.style.setProperty("--scale", "1.5"); }
  applyIdentity();
  readGps(); pushGps(); pushPower(); pushWx();
  setScreen(W.sim_get_setting(0));
  log("ui", "UI core loaded. Click the page once to enable sound.");

  function pump() { if (W.sim_tick()) blit(); }

  let nextTraffic = 0, nextMsgTraffic = 0, lastWorld = 0;
  const BEACON_EVERY = 120;   // s, the simulated beacon interval
  function frame(now) {
    if (now - lastWorld > 1000) {
      const dt = lastWorld ? (now - lastWorld) / 1000 : 0;
      lastWorld = now;
      const sp = +$("gpsSpeed").value;
      if (sp > 0 && $("gpsFix").checked) {     // move along the course
        const dist = sp / 3.6 * dt, c = +$("gpsCourse").value * Math.PI / 180;
        gps.lat += dist * Math.cos(c) / 111320;
        gps.lon += dist * Math.sin(c) / (111320 * Math.cos(gps.lat * Math.PI / 180));
        $("gpsLat").value = gps.lat.toFixed(5); $("gpsLon").value = gps.lon.toFixed(5);
      }
      pushGps();
      const d = new Date();
      W.sim_set_time($("gpsFix").checked ? 1 : 0, d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
      let next = BEACON_EVERY - Math.floor((now - lastBeaconMs) / 1000);
      if (!lastBeaconMs) next = BEACON_EVERY - Math.floor((now - t0) / 1000) % BEACON_EVERY;
      if (next <= 0 && $("gpsFix").checked) { txBeacon(); next = BEACON_EVERY; }
      W.sim_set_beacon($("gpsFix").checked ? Math.max(0, next) : -1, readProfile(W.sim_get_setting(13)).smart ? 1 : 0, BEACON_EVERY);
      if ($("autoTraffic").checked) {
        if (now > nextTraffic) { if (nextTraffic) randomStation(); nextTraffic = now + 12000 + Math.random() * 16000; }
        if (now > nextMsgTraffic) { if (nextMsgTraffic) randomMessage(); nextMsgTraffic = now + 50000 + Math.random() * 50000; }
      }
    }
    pump();
    requestAnimationFrame(frame);
  }
  // boot: the device bridge will report upstream's setup steps the same way
  const BOOT = [[250, "Display & keyboard", 15], [600, "Reading config", 35], [1000, "LoRa SX1262 radio", 60], [1500, "GPS", 75], [1900, "Bluetooth", 90], [2400, "Ready", 100]];
  BOOT.forEach(([ms, text, pct]) => setTimeout(() => { setA(text); W.sim_boot_status(pct); pump(); }, ms));
  setTimeout(() => { W.sim_boot_done(); log("ui", "boot done"); pump(); }, 2800);
  W.sim_redraw(); blit();
  requestAnimationFrame(frame);
})();
