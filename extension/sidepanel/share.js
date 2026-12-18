// Renders a quote as a styled PNG "share card" and downloads it.

const ACCENTS = ['#ff9f43', '#ff9f43', '#ff4d6d'];
const LABELS = ['Mild', 'Spicy', 'Savage'];

function wrap(ctx, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function drawMascot(ctx, x, y, r, accent) {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.2, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.15, accent);
  g.addColorStop(1, '#2a1a3a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // eyes
  ctx.fillStyle = '#fff';
  [-1, 1].forEach((s) => {
    ctx.beginPath();
    ctx.ellipse(x + s * r * 0.35, y - r * 0.1, r * 0.2, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = '#111';
  [-1, 1].forEach((s) => {
    ctx.beginPath();
    ctx.arc(x + s * r * 0.35 + r * 0.05, y - r * 0.06, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  });
  // brows
  ctx.strokeStyle = '#111';
  ctx.lineWidth = r * 0.09;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.55, y - r * 0.45);
  ctx.lineTo(x - r * 0.18, y - r * 0.35);
  ctx.moveTo(x + r * 0.18, y - r * 0.5);
  ctx.lineTo(x + r * 0.55, y - r * 0.42);
  ctx.stroke();
  // smirk
  ctx.beginPath();
  ctx.moveTo(x - r * 0.3, y + r * 0.35);
  ctx.quadraticCurveTo(x + r * 0.05, y + r * 0.55, x + r * 0.4, y + r * 0.25);
  ctx.stroke();
}

export function downloadShareCard({ quote, mode, spice }) {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const accent = ACCENTS[spice] || ACCENTS[1];

  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#120f1c');
  bg.addColorStop(1, '#251433');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // glow blobs
  [[W * 0.85, H * 0.15, 320], [W * 0.1, H * 0.95, 280]].forEach(([x, y, r]) => {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, accent + '55');
    glow.addColorStop(1, accent + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  });

  // big quote mark
  ctx.fillStyle = accent;
  ctx.font = 'bold 220px Georgia, serif';
  ctx.globalAlpha = 0.25;
  ctx.fillText('\u201C', 60, 230);
  ctx.globalAlpha = 1;

  // quote text, shrink to fit
  let size = 58;
  let lines;
  do {
    ctx.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
    lines = wrap(ctx, quote, W - 260);
    size -= 4;
  } while (lines.length * size * 1.3 > H - 260 && size > 26);
  size += 4;
  const lh = size * 1.3;
  const blockH = lines.length * lh;
  let y = (H - 90 - blockH) / 2 + size;
  ctx.fillStyle = '#ffffff';
  for (const l of lines) {
    ctx.fillText(l, 130, y);
    y += lh;
  }

  // footer
  drawMascot(ctx, 130, H - 70, 36, accent);
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('Sassy Sidekick', 185, H - 78);
  ctx.font = '500 22px system-ui, sans-serif';
  ctx.fillStyle = '#b9b3c9';
  ctx.fillText(`${mode} mode`, 185, H - 46);

  // spice badge
  const badge = `${LABELS[spice]} ${['🌶️', '🌶️🌶️', '🔥'][spice]}`;
  ctx.font = '700 24px system-ui, sans-serif';
  const bw = ctx.measureText(badge).width + 40;
  ctx.fillStyle = accent;
  roundRect(ctx, W - bw - 60, H - 100, bw, 50, 25);
  ctx.fill();
  ctx.fillStyle = '#120f1c';
  ctx.fillText(badge, W - bw - 40, H - 66);

  const a = document.createElement('a');
  a.download = `sassy-sidekick-${mode.toLowerCase()}-${Date.now()}.png`;
  a.href = canvas.toDataURL('image/png');
  a.click();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
