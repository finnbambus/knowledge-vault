// Coasters — the Dailies hub draws each game as a used bar coaster: a pixel-crest print in the game's own ink,
// a beer-glass ring, pulp grain and grime, and the stats scribbled on in the accent like a bar tab.
// Loaded by _meta/dashboard/view.js: new Function("ctx", source)({ app }) → { ready, draw }.
const { app } = ctx;
const S = 222; // drawn at this size; the page scales the coaster to its grid cell
const PEN = "var(--kv-pen)";
const INK = { linkle: "#1f5f5a", magnitidal: "#1f4f8a", catfishing: "#9c3b26", driftle: "#5b5a1f", speedrun: "#a3561c" };
const SUB = { linkle: "chain lager", magnitidal: "tidal pale ale", catfishing: "bottom-feeder stout", driftle: "sonar sour", speedrun: "shortcut session IPA" };

// fonts for the print and the pen, from _meta/kv-tools/fonts (loaded once per session)
async function ready() {
  if (window.__kvCoasterFonts) return window.__kvCoasterFonts;
  window.__kvCoasterFonts = (async () => {
    const load = async (family, file, desc = {}) => {
      try { const buf = await app.vault.adapter.readBinary(`_meta/kv-tools/fonts/${file}`); const f = new FontFace(family, buf, desc); await f.load(); document.fonts.add(f); } catch (e) {}
    };
    await Promise.all([load("KvtSilk", "Silkscreen-400.woff2"), load("KvtSilkBold", "Silkscreen-700.woff2"), load("KvtMarker", "PermanentMarker-400.woff2")]);
  })();
  return window.__kvCoasterFonts;
}

// the crest motif: darkness 0..1 at (x, y) in -1..1
function field(id, x, y) {
  const r = Math.hypot(x, y);
  if (id === "linkle") { const a = Math.abs(Math.hypot(x + 0.27, y) - 0.4), b = Math.abs(Math.hypot(x - 0.27, y) - 0.4); return Math.min(1, Math.max(0, 1 - Math.min(a, b) / 0.11) * 1.2) * (0.55 + 0.45 * (1 - r)); }
  if (id === "magnitidal") { let v = 0; for (let k = 0; k < 4; k++) { const yy = -0.35 + k * 0.24 + 0.09 * Math.sin(x * 4.2 + k * 1.3); if (y > yy) v = 0.3 + k * 0.22; } return Math.min(1, v) * Math.max(0, 1 - Math.pow(r, 4)); }
  if (id === "catfishing") {
    const body = (x / 0.62) ** 2 + (y / 0.36) ** 2 < 1, tail = x > 0.48 && x < 0.9 && Math.abs(y) < (x - 0.48) * 1.25, eye = Math.hypot(x + 0.33, y + 0.08) < 0.09;
    const fin = y < -0.25 && y > -0.52 && x > -0.15 && x < 0.25; if (eye) return 0; return body || tail || fin ? 0.55 + 0.45 * Math.max(0, -y * 1.4 + 0.3) : 0;
  }
  if (id === "driftle") { if (r < 0.17) return 1; return Math.abs(r - 0.5) < 0.1 || Math.abs(r - 0.9) < 0.09 ? 0.95 : 0; }
  if (id === "speedrun") { const t = (x + 0.9) % 0.6; const chev = Math.abs(t - 0.3 - Math.abs(y) * 0.5) < 0.12 && Math.abs(y) < 0.55; return chev ? 0.95 - (x + 1) * 0.2 : 0; }
  return 0;
}
const rnd = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const hash = (str) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const wob = (r, a) => (r() - 0.5) * a;
const NS = "http://www.w3.org/2000/svg";
function node(s, tag, a) { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); s.appendChild(n); return n; }
function svg(board) { const s = document.createElementNS(NS, "svg"); s.setAttribute("class", "kv-co-ink"); s.setAttribute("viewBox", `0 0 ${S} ${S}`); board.appendChild(s); return s; }
function text(s, x, y, str, { size = 14, font = "KvtMarker", color = PEN, rot = 0, anchor = "start", op = 0.95 } = {}) {
  const t = node(s, "text", { x, y, "font-family": font, "font-size": size, fill: color, "text-anchor": anchor, transform: `rotate(${rot} ${x} ${y})`, opacity: op });
  t.textContent = str; return t;
}
function penRing(s, cx, cy, rx, ry, seed) {
  const r = rnd(seed); let d = "";
  for (let i = 0; i <= 26; i++) { const a = -0.4 + (i / 24) * Math.PI * 2.1, k = 1 + wob(r, 0.12); d += (i ? "L" : "M") + (cx + Math.cos(a) * rx * k).toFixed(1) + " " + (cy + Math.sin(a) * ry * k).toFixed(1); }
  node(s, "path", { d, stroke: PEN, "stroke-width": 1.5, fill: "none", opacity: 0.85 });
}
function underline(s, x1, x2, y, seed) {
  const r = rnd(seed);
  node(s, "path", { d: `M${x1} ${y + wob(r, 2)} Q${(x1 + x2) / 2} ${y + 3 + wob(r, 2)} ${x2} ${y + wob(r, 2)}`, stroke: PEN, "stroke-width": 1.6, fill: "none", "stroke-linecap": "round", opacity: 0.85 });
  node(s, "path", { d: `M${x1 + 4} ${y + 5 + wob(r, 2)} Q${(x1 + x2) / 2} ${y + 7 + wob(r, 2)} ${x2 - 3} ${y + 4 + wob(r, 2)}`, stroke: PEN, "stroke-width": 1.2, fill: "none", "stroke-linecap": "round", opacity: 0.7 });
}
function star(s, cx, cy, R) {
  let d = ""; for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + i * (Math.PI * 4 / 5); d += (i ? "L" : "M") + (cx + Math.cos(a) * R).toFixed(1) + " " + (cy + Math.sin(a) * R).toFixed(1); }
  node(s, "path", { d, stroke: PEN, "stroke-width": 1.4, fill: "none", "stroke-linejoin": "round", opacity: 0.9 });
}

// a beer-glass ring: an uneven brown edge, darker where the glass sat longest, a faint wash inside; sometimes two, sometimes a drip
function glassRing(c, seed) {
  const r = rnd(seed), rings = 1 + (r() < 0.45 ? 1 : 0);
  for (let k = 0; k < rings; k++) {
    const R = 46 + r() * 26, cx = S * (0.2 + r() * 0.6), cy = S * (0.15 + r() * 0.7);
    const start = r() * 6.28, cover = 4.2 + r() * 2.2; // a gap where the glass was lifted at an angle
    c.save(); c.globalCompositeOperation = "multiply";
    const gr = c.createRadialGradient(cx, cy, R * 0.2, cx, cy, R); gr.addColorStop(0, "rgba(190,150,80,0)"); gr.addColorStop(0.85, "rgba(190,150,80,.07)"); gr.addColorStop(1, "rgba(160,115,50,0)");
    c.fillStyle = gr; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    const phase = r() * 10;
    for (let a = start; a < start + cover; a += 0.02) {
      const t = (a - start) / cover, fade = Math.min(1, t * 6, (1 - t) * 6);
      c.strokeStyle = `rgba(${140 + r() * 20},${95 + r() * 15},${40 + r() * 10},${(0.22 + 0.18 * r()) * fade})`;
      c.lineWidth = (1.4 + 1.6 * (0.5 + 0.5 * Math.sin(a * 3 + phase))) * fade;
      c.beginPath(); c.arc(cx, cy, R + Math.sin(a * 5 + phase) * 1.2 + wob(r, 0.8), a, a + 0.03); c.stroke();
    }
    if (r() < 0.6) { c.fillStyle = "rgba(150,105,45,.18)"; const da = start + cover + 0.3, dr = R + 6 + r() * 8; c.beginPath(); c.arc(cx + Math.cos(da) * dr, cy + Math.sin(da) * dr, 2 + r() * 3, 0, 7); c.fill(); }
    c.restore();
  }
}
// a used coaster: pulp grain, worn print, rubbed edges, smudges and specks (over the print, under the pen)
function grime(board, seed) {
  const cv = document.createElement("canvas"); cv.className = "kv-co-art"; cv.width = S * 2; cv.height = S * 2; board.appendChild(cv);
  const c = cv.getContext("2d"), r = rnd(seed * 13 + 1), W = S * 2;
  const im = c.createImageData(W, W), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = r(); if (n < 0.5) { d[i] = 70; d[i + 1] = 55; d[i + 2] = 35; d[i + 3] = (0.5 - n) * 40; } else { d[i] = 255; d[i + 1] = 250; d[i + 2] = 238; d[i + 3] = (n - 0.5) * 32; } }
  c.putImageData(im, 0, 0);
  c.scale(2, 2);
  for (let i = 0; i < 100; i++) { c.fillStyle = `rgba(239,231,214,${0.3 + r() * 0.45})`; c.beginPath(); c.ellipse(r() * S, r() * S, 0.6 + r() * 1.4, 0.4 + r() * 0.8, r() * 3, 0, 7); c.fill(); }
  for (const [ax, ay, bx, by] of [[0, 0, 12, 0], [S, 0, S - 12, 0], [0, 0, 0, 12], [0, S, 0, S - 12]]) {
    const g = c.createLinearGradient(ax, ay, bx, by); g.addColorStop(0, "rgba(110,85,50,.2)"); g.addColorStop(1, "rgba(110,85,50,0)"); c.fillStyle = g; c.fillRect(0, 0, S, S);
  }
  c.filter = "blur(6px)";
  for (let i = 0; i < 2; i++) { c.fillStyle = `rgba(120,90,50,${0.035 + r() * 0.05})`; c.beginPath(); c.ellipse(r() * S, r() * S, 14 + r() * 24, 8 + r() * 14, r() * 3, 0, 7); c.fill(); }
  c.filter = "none";
  const tx = r() < 0.5 ? 26 + r() * 20 : S - 46 - r() * 20, ty = r() < 0.5 ? 30 + r() * 20 : S - 46 - r() * 20;
  c.strokeStyle = "rgba(100,75,45,.07)"; c.lineWidth = 0.8;
  for (let k = 0; k < 8; k++) { c.beginPath(); c.ellipse(tx, ty, 3 + k * 1.6, 2 + k * 1.15, 0.6, 0, 7); c.stroke(); }
  for (let i = 0; i < 24; i++) { c.fillStyle = `rgba(60,45,30,${0.12 + r() * 0.28})`; c.beginPath(); c.arc(r() * S, r() * S, 0.3 + r() * 0.8, 0, 7); c.fill(); }
}

// one coaster. g: { id, name, played, key, keyL, holo (null: no holo cards), streak, today (short result or null) }
function draw(board, g) {
  const ink = INK[g.id] || "#444", seed = hash(g.id);
  const cv = document.createElement("canvas"); cv.className = "kv-co-art"; cv.width = S * 2; cv.height = S * 2; board.appendChild(cv);
  const c = cv.getContext("2d"); c.scale(2, 2);
  c.fillStyle = "#efe7d6"; c.fillRect(0, 0, S, S);
  const r = rnd(seed); for (let i = 0; i < 800; i++) { c.fillStyle = "rgba(120,100,70,.08)"; c.fillRect(r() * S, r() * S, 1 + r() * 1.5, 0.6 + r() * 0.8); }
  c.strokeStyle = ink; c.lineWidth = 2; c.strokeRect(9, 9, S - 18, S - 18);
  const N = 13, px = 6, ox = S / 2 - (N * px) / 2, oy = 18;
  c.fillStyle = ink;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const v = field(g.id, ((i - 6) / 6) * 1.05, ((j - 6) / 6) * 1.05);
    if (v > 0.62 || (v > 0.25 && (i + j) % 2 === 0)) c.fillRect(ox + i * px, oy + j * px, px - 0.6, px - 0.6);
  }
  glassRing(c, seed * 7 + 3);
  const print = svg(board), name = g.name.toUpperCase();
  text(print, S / 2, 113, name, { size: name.length > 8 ? 16 : 19, font: "KvtSilkBold", color: ink, anchor: "middle", op: 1 });
  text(print, S / 2, 124, SUB[g.id] || "", { size: 7.5, font: "KvtSilk", color: ink, anchor: "middle", op: 0.8 });
  node(print, "line", { x1: 22, y1: 131, x2: S - 22, y2: 131, stroke: ink, "stroke-width": 1, "stroke-dasharray": "3 3", opacity: 0.7 });
  grime(board, seed);
  // the tab: played, the key number circled; the streak underlined, holo cards as a star, today's result ticked
  const s = svg(board), L = 28, Rt = S - 28, y = 152, y2 = y + 28, w = (t) => t.getComputedTextLength() || t.textContent.length * 7;
  const p1 = text(s, L, y, "played", { size: 9.5, rot: -3 }); text(s, L + w(p1) + 10, y + 1, String(g.played), { size: 16, rot: -4 });
  const kv = text(s, Rt - 6, y + 1, g.key, { size: 16, rot: -5, anchor: "end" }); const kw = w(kv);
  penRing(s, Rt - 6 - kw / 2, y - 5, kw / 2 + 8, 11, seed + 2);
  text(s, Rt - kw - 20, y, g.keyL, { size: 9.5, rot: -2, anchor: "end" });
  const st = text(s, L, y2, "streak " + g.streak, { size: 12.5, rot: -2 }); underline(s, L, L + w(st), y2 + 4, seed + 3);
  if (g.holo != null) { star(s, S / 2 + 2, y2 - 5, 5.5); text(s, S / 2 + 10, y2, "×" + g.holo, { size: 12.5, rot: 4 }); }
  if (g.today) text(s, Rt, y2 + 1, g.today + " ✓", { size: 12.5, rot: -7, anchor: "end" });
}
return { ready, draw, size: S };
