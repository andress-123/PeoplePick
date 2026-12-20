// Imagen vertical (1080×1920) para compartir un voto. Sin palabras: flecha verde (arriba) o roja (abajo).
// Se dibuja en el navegador con <canvas>; no pasa por ningún servidor.
import { catLabel, fineCat, countryName } from "./ranking.js";

const W = 1080, H = 1920;
const INK = "#09090b", MUTED = "#64748b", BLUE = "#2563eb";
const TONE = {
  up:   { fg: "#16a34a", soft: "#f0fdf4" },
  down: { fg: "#dc2626", soft: "#fef2f2" },
};

// Flecha tipo chevron, centrada en (x, y)
function arrow(ctx, x, y, size, up, color, width) {
  const h = size * 0.5, d = up ? -1 : 1;
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - size / 2, y - (d * h) / 2);
  ctx.lineTo(x, y + (d * h) / 2);
  ctx.lineTo(x + size / 2, y - (d * h) / 2);
  ctx.stroke(); ctx.restore();
}

function loadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
const circle = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath(); };
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fitFont(ctx, text, maxW, size, weight, min = 48) {
  let s = size;
  for (; s > min; s -= 4) { ctx.font = `${weight} ${s}px Inter, system-ui, sans-serif`; if (ctx.measureText(text).width <= maxW) break; }
  return s;
}
function wrap(ctx, text, maxW) {
  const lines = []; let row = "";
  for (const w of text.split(" ")) {
    if (row && ctx.measureText(row + " " + w).width > maxW) { lines.push(row); row = w; } else row = row ? row + " " + w : w;
  }
  if (row) lines.push(row);
  return lines;
}

/**
 * person · dir: "up" | "down" · rank: { pos, total } en su categoría (o null)
 * photoUrl: URL o null · credit: { text } o null · host: dirección que se imprime
 * Devuelve un Blob PNG.
 */
export async function makeVoteImage({ person, dir, rank, photoUrl, credit, host }) {
  if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
  const t = TONE[dir] || TONE.up;
  const photo = await loadImage(photoUrl);
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Fondo con un toque del color del voto
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, 900);
  g.addColorStop(0, t.soft); g.addColorStop(1, "#ffffff");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 900);

  // Marca
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillStyle = BLUE; circle(ctx, 110, 150, 16); ctx.fill();
  ctx.fillStyle = INK; ctx.font = "700 44px Inter, system-ui, sans-serif"; ctx.fillText("PeoplePick", 142, 152);

  ctx.textAlign = "center";

  // Foto
  const cx = W / 2, cy = 600, r = 270;
  ctx.save(); circle(ctx, cx, cy, r); ctx.clip();
  if (photo) {
    const s = Math.max((2 * r) / photo.width, (2 * r) / photo.height);
    ctx.drawImage(photo, cx - (photo.width * s) / 2, cy - (photo.height * s) / 2.6, photo.width * s, photo.height * s);
  } else {
    ctx.fillStyle = "#dbeafe"; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    ctx.fillStyle = "#1d4ed8"; ctx.font = "800 170px Inter, system-ui, sans-serif";
    ctx.fillText(person.name.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase(), cx, cy + 8);
  }
  ctx.restore();
  ctx.strokeStyle = t.fg; ctx.lineWidth = 14; circle(ctx, cx, cy, r + 10); ctx.stroke();

  // Sello del voto: círculo del color con la flecha
  const br = 78, bx = cx + r * 0.72, byc = cy + r * 0.72;
  ctx.fillStyle = "#ffffff"; circle(ctx, bx, byc, br + 10); ctx.fill();
  ctx.fillStyle = t.fg; circle(ctx, bx, byc, br); ctx.fill();
  arrow(ctx, bx, byc + (dir === "up" ? -4 : 4), 70, dir === "up", "#ffffff", 16);

  // Nombre
  ctx.fillStyle = INK;
  const size = fitFont(ctx, person.name, W - 160, 104, 900, 64);
  ctx.font = `900 ${size}px Inter, system-ui, sans-serif`;
  const nameLines = wrap(ctx, person.name, W - 160).slice(0, 2);
  let y = 1060;
  for (const line of nameLines) { ctx.fillText(line, W / 2, y); y += size * 1.08; }

  // Categoría · país
  ctx.fillStyle = MUTED; ctx.font = "500 42px Inter, system-ui, sans-serif";
  ctx.fillText(`${catLabel(fineCat(person))} · ${countryName(person.country)}`, W / 2, y + 16);

  // Puesto en su categoría
  if (rank?.pos) {
    const py = y + 150;
    ctx.fillStyle = "#f8fafc"; roundRect(ctx, 140, py - 70, W - 280, 140, 34); ctx.fill();
    ctx.fillStyle = INK; ctx.font = "800 48px Inter, system-ui, sans-serif";
    ctx.fillText(`Puesto ${rank.pos} de ${rank.total} en ${catLabel(fineCat(person))}`, W / 2, py + 2);
  }

  // Pie
  ctx.fillStyle = INK; ctx.font = "800 56px Inter, system-ui, sans-serif"; ctx.fillText("¿Y tú?", W / 2, H - 250);
  ctx.fillStyle = BLUE; ctx.font = "700 42px Inter, system-ui, sans-serif"; ctx.fillText(host, W / 2, H - 180);
  if (photo && credit?.text) {
    ctx.fillStyle = "#94a3b8"; ctx.font = "400 24px Inter, system-ui, sans-serif";
    const lines = wrap(ctx, `Foto: ${credit.text} (Wikimedia Commons)`, W - 160).slice(0, 2);
    lines.forEach((l, i) => ctx.fillText(l, W / 2, H - 100 + i * 32));
  }
  return new Promise((resolve, reject) => {
    try { canvas.toBlob(resolve, "image/png"); } catch (e) { reject(e); }
  });
}
