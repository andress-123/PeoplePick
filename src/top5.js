// Imagen vertical "Mi top 5" (1080×1920) para compartir en stories, TikTok y Reels.
// Se dibuja en el navegador con <canvas>; no pasa por ningún servidor.
import { catLabel, fineCat } from "./ranking.js";

const W = 1080, H = 1920;
const BLUE = "#2563eb", INK = "#09090b", MUTED = "#64748b", LINE = "#e2e8f0";
const MEDAL = ["#f59e0b", "#94a3b8", "#c2763b"];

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

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.closePath(); }

function fitText(ctx, text, maxW, size, weight) {
  let s = size;
  do { ctx.font = `${weight} ${s}px Inter, system-ui, sans-serif`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 28);
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text; while (t.length > 1 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t + "…";
}

/**
 * list: personas ya ordenadas (máx. 5) · getPhoto(p) → URL o null · host: dirección que se imprime
 * Devuelve un Blob PNG.
 */
export async function makeTop5Image(list, getPhoto, host, getCredit = async () => null) {
  if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
  const photos = await Promise.all(list.map(async p => loadImage(await getPhoto(p).catch(() => null))));
  const credits = await Promise.all(list.map((p, i) => photos[i] ? getCredit(p).catch(() => null) : null));
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Fondo
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, 520);
  g.addColorStop(0, "#eff6ff"); g.addColorStop(1, "#ffffff");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 520);

  // Marca
  ctx.fillStyle = BLUE; circle(ctx, 110, 150, 16); ctx.fill();
  ctx.fillStyle = INK; ctx.font = "700 44px Inter, system-ui, sans-serif"; ctx.textBaseline = "middle";
  ctx.fillText("PeoplePick", 142, 152);

  // Título
  ctx.font = "900 128px Inter, system-ui, sans-serif"; ctx.fillStyle = INK; ctx.textBaseline = "alphabetic";
  ctx.fillText("Mi top 5", 90, 360);
  ctx.font = "500 40px Inter, system-ui, sans-serif"; ctx.fillStyle = MUTED;
  ctx.fillText("Las personas que más me gustan", 94, 430);

  // Filas
  const top = 510, rowH = 205;
  list.forEach((p, i) => {
    const y = top + i * rowH, cy = y + rowH / 2;
    if (i > 0) { ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(90, y); ctx.lineTo(W - 90, y); ctx.stroke(); }
    // Puesto
    ctx.font = "800 64px Inter, system-ui, sans-serif"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
    ctx.fillStyle = MEDAL[i] || "#cbd5e1"; ctx.fillText(String(i + 1), 140, cy + 2);
    // Foto
    const cx = 290, r = 72;
    ctx.save(); circle(ctx, cx, cy, r); ctx.clip();
    if (photos[i]) {
      const img = photos[i], s = Math.max((2 * r) / img.width, (2 * r) / img.height);
      ctx.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
    } else {
      ctx.fillStyle = "#dbeafe"; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      ctx.fillStyle = "#1d4ed8"; ctx.font = "800 56px Inter, system-ui, sans-serif";
      ctx.fillText(p.name.split(" ").slice(0, 2).map(w => w[0]).join("").toUpperCase(), cx, cy + 2);
    }
    ctx.restore();
    // Nombre y categoría
    ctx.textAlign = "left"; ctx.fillStyle = INK;
    ctx.fillText(fitText(ctx, p.name, W - 420 - 90, 56, 800), 410, cy - 26);
    ctx.font = "500 36px Inter, system-ui, sans-serif"; ctx.fillStyle = MUTED;
    ctx.fillText(catLabel(fineCat(p)), 410, cy + 36);
  });

  // Pie
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK; ctx.font = "800 52px Inter, system-ui, sans-serif";
  ctx.fillText("¿Y el tuyo?", W / 2, H - 230);
  ctx.fillStyle = BLUE; ctx.font = "700 44px Inter, system-ui, sans-serif";
  ctx.fillText(host, W / 2, H - 160);

  // Créditos de las fotos (lo exigen sus licencias)
  const cr = list.map((p, i) => credits[i] ? `${p.name.split(" ").slice(-1)[0]}: ${credits[i].text}` : null).filter(Boolean);
  if (cr.length) {
    ctx.fillStyle = "#94a3b8"; ctx.font = "400 20px Inter, system-ui, sans-serif";
    const line = "Fotos vía Wikimedia Commons · " + cr.join(" · ");
    const words = line.split(" "); let row = "", y = H - 96;
    for (const w of words) {
      if (ctx.measureText(row + w).width > W - 160) { ctx.fillText(row.trim(), W / 2, y); row = ""; y += 28; if (y > H - 20) break; }
      row += w + " ";
    }
    if (row && y <= H - 20) ctx.fillText(row.trim(), W / 2, y);
  }

  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
