// Rendering: a broadcast-style top-down sheet under an aurora sky. The camera
// follows the delivered stone; a full-sheet strip across the top always
// shows the whole sheet, the house and every stone, and a house inset
// appears while a stone is in scoring range. All art is drawn in code.
import { SHEET, RINGS } from './physics.js';

export const VIEW = { w: 940, h: 720, scale: 84, cy: 372 };
export const TEAM_COLORS = ['#ff5a4e', '#25c2e8'];
export const TEAM_DARK = ['#b92c22', '#0e7ea6'];

export function worldToScreen(state, x, y) {
  return {
    x: VIEW.w / 2 + (x - state.camX) * VIEW.scale,
    y: VIEW.cy + y * VIEW.scale,
  };
}
export function screenToWorld(state, px, py) {
  return {
    x: state.camX + (px - VIEW.w / 2) / VIEW.scale,
    y: (py - VIEW.cy) / VIEW.scale,
  };
}

// Deterministic speckle so granite and pebble look the same every frame.
function hash(n) { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }
const SPECKLES = Array.from({ length: 46 }, (_, i) => ({
  a: hash(i + 1) * Math.PI * 2, r: Math.sqrt(hash(i + 51)) * 0.82, s: 0.6 + hash(i + 99) * 1.5,
}));

export function drawScene(ctx, state, t) {
  drawSky(ctx, t);
  drawSheet(ctx, state);
  drawHouse(ctx, state);
  drawMarkings(ctx, state);
  drawTrail(ctx, state);
  drawPrediction(ctx, state, t);
  for (const s of state.stones) if (!s.out) drawStone(ctx, state, s, t);
  // The next stone waits in the hack while its thrower aims.
  if (state.phase === 'aim' && state.readyTeam !== undefined) {
    drawStone(ctx, state, { x: SHEET.hackX, y: 0, team: state.readyTeam, angle: 0.7, id: -1 }, t);
  }
  drawSweepers(ctx, state, t);
  drawParticles(ctx, state);
  drawMinimap(ctx, state);
  drawHouseInset(ctx, state, t);
  if (state.banner) drawBanner(ctx, state, t);
}

function drawSky(ctx, t) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW.h);
  g.addColorStop(0, '#071426'); g.addColorStop(0.45, '#0b2138'); g.addColorStop(1, '#081a2c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, VIEW.w, VIEW.h);
  // Stars
  ctx.fillStyle = 'rgba(220,240,255,0.8)';
  for (let i = 0; i < 90; i++) {
    const x = hash(i * 3 + 7) * VIEW.w, y = hash(i * 5 + 11) * 150;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.7 + i));
    ctx.globalAlpha = 0.25 + 0.55 * tw;
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
  // Aurora ribbons
  for (let band = 0; band < 3; band++) {
    ctx.beginPath();
    for (let x = -20; x <= VIEW.w + 20; x += 14) {
      const y = 34 + band * 26 + Math.sin(x * 0.008 + t * 0.35 + band * 1.7) * 17
        + Math.sin(x * 0.021 - t * 0.22) * 7;
      if (x === -20) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    const grad = ctx.createLinearGradient(0, 0, VIEW.w, 0);
    grad.addColorStop(0, 'rgba(64,255,190,0)');
    grad.addColorStop(0.35, band === 1 ? 'rgba(120,140,255,0.30)' : 'rgba(64,255,190,0.34)');
    grad.addColorStop(0.7, 'rgba(255,110,220,0.16)');
    grad.addColorStop(1, 'rgba(64,255,190,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 15 - band * 3.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // Pine silhouettes along the bottom bank
  ctx.fillStyle = '#04101e';
  for (let i = 0; i < 26; i++) {
    const x = i * 38 + hash(i + 300) * 16;
    const hgt = 34 + hash(i + 400) * 42;
    pine(ctx, x, VIEW.h + 4, hgt);
  }
}

function pine(ctx, x, baseY, h) {
  ctx.beginPath();
  ctx.moveTo(x, baseY - h);
  ctx.lineTo(x + h * 0.24, baseY - h * 0.42);
  ctx.lineTo(x + h * 0.13, baseY - h * 0.42);
  ctx.lineTo(x + h * 0.3, baseY);
  ctx.lineTo(x - h * 0.3, baseY);
  ctx.lineTo(x - h * 0.13, baseY - h * 0.42);
  ctx.lineTo(x - h * 0.24, baseY - h * 0.42);
  ctx.closePath(); ctx.fill();
}

function sheetRect(state) {
  const left = worldToScreen(state, state.camX - 8, -SHEET.halfWidth);
  return { x: -40, y: left.y, w: VIEW.w + 80, h: SHEET.halfWidth * 2 * VIEW.scale };
}

function drawSheet(ctx, state) {
  const r = sheetRect(state);
  // Snow banks and wooden side boards
  ctx.fillStyle = '#dfeaf2';
  ctx.fillRect(0, r.y - 26, VIEW.w, 26);
  ctx.fillRect(0, r.y + r.h, VIEW.w, 26);
  ctx.fillStyle = '#5a3d24';
  ctx.fillRect(0, r.y - 9, VIEW.w, 9);
  ctx.fillRect(0, r.y + r.h, VIEW.w, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  for (let x = 0; x < VIEW.w; x += 64) { ctx.fillRect(x, r.y - 9, 2, 9); ctx.fillRect(x, r.y + r.h, 2, 9); }
  // Ice
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, '#cfe6f2'); g.addColorStop(0.5, '#eef7fc'); g.addColorStop(1, '#c9dfef');
  ctx.fillStyle = g; ctx.fillRect(0, r.y, VIEW.w, r.h);
  // Pebble texture, fixed in world space so it slides past the camera
  ctx.fillStyle = 'rgba(120,165,195,0.35)';
  const x0 = Math.floor(state.camX - 7), x1 = Math.ceil(state.camX + 7);
  for (let wx = x0; wx <= x1; wx++) {
    for (let i = 0; i < 26; i++) {
      const px = worldToScreen(state, wx + hash(wx * 31 + i) , 0).x;
      const py = r.y + hash(wx * 57 + i * 3) * r.h;
      ctx.fillRect(px, py, 1.7, 1.7);
    }
  }
  // Faint skate scratches
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const wx = x0 + hash(i * 13 + Math.floor(state.camX)) * 13;
    const p = worldToScreen(state, wx, -2 + hash(i * 7) * 4);
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 40 + hash(i) * 70, p.y + (hash(i + 9) - 0.5) * 14); ctx.stroke();
  }
  // Board lettering
  ctx.fillStyle = 'rgba(20,50,80,0.55)';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const boards = ['MOONLIT GRANITE CLUB', 'AURORA WORKS', 'NIGHT FERRY LINE', 'HARBOUR LIGHTS'];
  boards.forEach((label, i) => {
    const wx = 4 + i * 9.5;
    const p = worldToScreen(state, wx, 0);
    if (p.x > -140 && p.x < VIEW.w + 140) ctx.fillText(label, p.x, r.y + r.h + 20);
  });
}

function lineX(ctx, state, wx, color, width, dash = []) {
  const p = worldToScreen(state, wx, 0);
  if (p.x < -30 || p.x > VIEW.w + 30) return;
  const top = VIEW.cy - SHEET.halfWidth * VIEW.scale;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(p.x, top); ctx.lineTo(p.x, top + SHEET.halfWidth * 2 * VIEW.scale); ctx.stroke();
  ctx.setLineDash([]);
}

function drawHouse(ctx, state) {
  const c = worldToScreen(state, SHEET.teeX, 0);
  if (c.x < -220 || c.x > VIEW.w + 220) return;
  const colors = ['#2e6fd8', '#f4f8fb', '#d63a34', '#f4f8fb'];
  RINGS.forEach((ring, i) => {
    ctx.beginPath();
    ctx.arc(c.x, c.y, ring.r * VIEW.scale, 0, Math.PI * 2);
    ctx.fillStyle = colors[i]; ctx.fill();
    ctx.strokeStyle = 'rgba(15,40,70,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  });
  // Button
  ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#12263f'; ctx.fill();
}

function drawMarkings(ctx, state) {
  const top = VIEW.cy - SHEET.halfWidth * VIEW.scale;
  const h = SHEET.halfWidth * 2 * VIEW.scale;
  // Free-guard zone shading
  const fg1 = worldToScreen(state, SHEET.hogFarX, 0).x;
  const fg2 = worldToScreen(state, SHEET.teeX, 0).x;
  ctx.fillStyle = 'rgba(255,190,60,0.10)';
  ctx.fillRect(Math.max(0, fg1), top, Math.min(VIEW.w, fg2) - Math.max(0, fg1), h);
  // Centre line
  ctx.strokeStyle = 'rgba(30,80,140,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(0, VIEW.cy); ctx.lineTo(VIEW.w, VIEW.cy); ctx.stroke();
  ctx.setLineDash([]);
  lineX(ctx, state, SHEET.hogNearX, '#d63a34', 5);
  lineX(ctx, state, SHEET.hogFarX, '#d63a34', 5);
  lineX(ctx, state, SHEET.teeX, 'rgba(20,50,90,0.65)', 2.5);
  lineX(ctx, state, SHEET.backX, 'rgba(20,50,90,0.65)', 3);
  // Labels
  ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  const labels = [
    [SHEET.hogNearX, 'HOG LINE'], [SHEET.hogFarX, 'HOG LINE'],
    [SHEET.teeX, 'TEE'], [SHEET.backX, 'BACK LINE'],
    [(SHEET.hogFarX + SHEET.teeX) / 2, 'FREE-GUARD ZONE'],
  ];
  for (const [wx, text] of labels) {
    const p = worldToScreen(state, wx, 0);
    if (p.x > 30 && p.x < VIEW.w - 30) {
      ctx.fillStyle = 'rgba(18,45,75,0.75)';
      ctx.fillText(text, p.x, top + 16);
    }
  }
  // Hack
  const hack = worldToScreen(state, SHEET.hackX, 0);
  if (hack.x > -60 && hack.x < VIEW.w + 60) {
    ctx.fillStyle = '#22384f';
    ctx.fillRect(hack.x - 16, VIEW.cy - 26, 7, 52);
    ctx.fillRect(hack.x - 16, VIEW.cy - 26, 26, 6);
    ctx.fillRect(hack.x - 16, VIEW.cy + 20, 26, 6);
    ctx.fillStyle = 'rgba(18,45,75,0.8)';
    ctx.fillText('HACK', hack.x, top + 16);
  }
}

function drawTrail(ctx, state) {
  // The brush trail: a polished, glowing ribbon where the sweepers worked,
  // plus the stone's own faint track.
  for (const seg of state.trail) {
    const a = worldToScreen(state, seg.x1, seg.y1);
    const b = worldToScreen(state, seg.x2, seg.y2);
    ctx.strokeStyle = `rgba(90,200,255,${0.30 * seg.life})`;
    ctx.lineWidth = 17 * seg.life + 3;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${0.55 * seg.life})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
}

function drawPrediction(ctx, state, t) {
  if (!state.predictPath || state.predictPath.length < 2) return;
  ctx.fillStyle = 'rgba(18,45,75,0.75)';
  state.predictPath.forEach((p, i) => {
    const s = worldToScreen(state, p.x, p.y);
    if (s.x < 0 || s.x > VIEW.w) return;
    const pulse = 2.6 + Math.sin(t * 5 - i * 0.55) * 0.9;
    ctx.beginPath(); ctx.arc(s.x, s.y, pulse, 0, Math.PI * 2); ctx.fill();
  });
  const end = state.predictPath[state.predictPath.length - 1];
  const e = worldToScreen(state, end.x, end.y);
  ctx.strokeStyle = 'rgba(18,45,75,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(e.x, e.y, SHEET.stoneR * VIEW.scale, 0, Math.PI * 2); ctx.stroke();
}

export function drawStone(ctx, state, s, t) {
  const p = worldToScreen(state, s.x, s.y);
  if (p.x < -40 || p.x > VIEW.w + 40) return;
  const r = SHEET.stoneR * VIEW.scale;
  // Shadow
  ctx.beginPath(); ctx.ellipse(p.x + 3, p.y + 5, r, r * 0.92, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,35,60,0.30)'; ctx.fill();
  // Counting stones glow gold
  if (state.counting && state.counting.includes(s.id)) {
    ctx.beginPath(); ctx.arc(p.x, p.y, r + 5 + Math.sin(t * 4) * 1.6, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,190,40,0.95)'; ctx.lineWidth = 3; ctx.stroke();
  }
  // Granite body
  const g = ctx.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.15, p.x, p.y, r);
  g.addColorStop(0, '#9fb2c0'); g.addColorStop(0.55, '#6d8091'); g.addColorStop(1, '#43566a');
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(10,25,45,0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
  // Speckles rotate with the stone
  ctx.fillStyle = 'rgba(230,240,248,0.5)';
  for (const sp of SPECKLES) {
    const a = sp.a + s.angle;
    ctx.fillRect(p.x + Math.cos(a) * sp.r * r, p.y + Math.sin(a) * sp.r * r, sp.s, sp.s);
  }
  // Running band
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.78, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(20,40,65,0.35)'; ctx.lineWidth = 2.5; ctx.stroke();
  // Handle: team-coloured arc and grip, pointing with the rotation
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(s.angle);
  ctx.beginPath(); ctx.arc(0, 0, r * 0.52, -0.4, Math.PI + 0.4);
  ctx.strokeStyle = TEAM_COLORS[s.team]; ctx.lineWidth = r * 0.34; ctx.lineCap = 'round'; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.52, -0.4, Math.PI + 0.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = r * 0.12; ctx.stroke();
  ctx.fillStyle = TEAM_DARK[s.team];
  ctx.fillRect(-r * 0.52, -r * 0.16, r * 1.04, r * 0.32);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Highlight
  ctx.beginPath(); ctx.ellipse(p.x - r * 0.38, p.y - r * 0.45, r * 0.3, r * 0.16, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill();
}

function drawSweepers(ctx, state, t) {
  if (!state.sweepers || !state.sweepers.length) return;
  for (const sw of state.sweepers) {
    const p = worldToScreen(state, sw.x, sw.y);
    if (p.x < -60 || p.x > VIEW.w + 60) continue;
    const bob = Math.sin(t * 9 + sw.phase) * 2.2;
    const lean = sw.side * 0.5;
    // Skis / boots shadow
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 16, 15, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,35,60,0.28)'; ctx.fill();
    // Legs in stride
    ctx.strokeStyle = '#1c2f47'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    const stride = Math.sin(t * 9 + sw.phase) * 9;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 2); ctx.lineTo(p.x + stride, p.y + 15); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 2); ctx.lineTo(p.x - stride, p.y + 15); ctx.stroke();
    // Torso in team jacket
    ctx.strokeStyle = TEAM_COLORS[sw.team]; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(p.x, p.y + 3); ctx.lineTo(p.x + 7, p.y - 13 + bob * 0.4); ctx.stroke();
    // Head with hat
    ctx.beginPath(); ctx.arc(p.x + 9, p.y - 19 + bob * 0.4, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#f2c9a4'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x + 9, p.y - 21 + bob * 0.4, 6.8, Math.PI, Math.PI * 2);
    ctx.fillStyle = TEAM_DARK[sw.team]; ctx.fill();
    // Arms + broom sweeping across the stone's path
    const sweepSwing = Math.sin(t * (sw.active ? 16 : 6) + sw.phase) * (sw.active ? 15 : 5);
    const brushX = p.x + 26, brushY = p.y + lean * 22 + sweepSwing;
    ctx.strokeStyle = TEAM_DARK[sw.team]; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(p.x + 7, p.y - 11 + bob * 0.4); ctx.lineTo(brushX - 8, brushY - 8); ctx.stroke();
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(brushX - 14, brushY - 16); ctx.lineTo(brushX, brushY); ctx.stroke();
    // Brush head
    ctx.save(); ctx.translate(brushX, brushY); ctx.rotate(0.5 + sweepSwing * 0.02);
    ctx.fillStyle = sw.active ? '#ffd34d' : '#c9a227';
    ctx.fillRect(-11, -3.5, 22, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    for (let i = -9; i <= 9; i += 3) ctx.fillRect(i, 3.5, 1.4, 4);
    ctx.restore();
  }
}

function drawParticles(ctx, state) {
  for (const pt of state.particles) {
    const p = worldToScreen(state, pt.x, pt.y);
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawMinimap(ctx, state) {
  const x0 = 34, x1 = VIEW.w - 34, y0 = 96, hgt = 40;
  const mx = (wx) => x0 + ((wx + 2) / 41) * (x1 - x0);
  ctx.fillStyle = 'rgba(6,20,38,0.72)';
  roundRect(ctx, x0 - 12, y0 - 24, (x1 - x0) + 24, hgt + 38, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#bfe0f5'; ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('FULL SHEET — HACK TO HOUSE', x0, y0 - 10);
  // Ice strip
  ctx.fillStyle = '#dceef8'; ctx.fillRect(x0, y0, x1 - x0, hgt);
  // House
  const hc = mx(SHEET.teeX);
  const ringColors = ['#2e6fd8', '#ffffff', '#d63a34', '#ffffff'];
  RINGS.forEach((ring, i) => {
    ctx.beginPath();
    ctx.ellipse(hc, y0 + hgt / 2, (ring.r / 41) * (x1 - x0), (ring.r / (SHEET.halfWidth * 2)) * hgt, 0, 0, Math.PI * 2);
    ctx.fillStyle = ringColors[i]; ctx.fill();
  });
  ctx.strokeStyle = '#d63a34'; ctx.lineWidth = 2;
  for (const wx of [SHEET.hogNearX, SHEET.hogFarX]) {
    ctx.beginPath(); ctx.moveTo(mx(wx), y0); ctx.lineTo(mx(wx), y0 + hgt); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(20,50,90,0.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x0, y0 + hgt / 2); ctx.lineTo(x1, y0 + hgt / 2); ctx.stroke();
  // Camera window
  const camHalf = (VIEW.w / 2) / VIEW.scale;
  ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
  ctx.strokeRect(mx(state.camX - camHalf), y0 - 3, mx(state.camX + camHalf) - mx(state.camX - camHalf), hgt + 6);
  // Stones
  for (const s of state.stones) {
    if (s.out) continue;
    ctx.beginPath();
    ctx.arc(mx(s.x), y0 + hgt / 2 + (s.y / (SHEET.halfWidth * 2)) * hgt, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = TEAM_COLORS[s.team]; ctx.fill();
    ctx.strokeStyle = '#10263f'; ctx.lineWidth = 1; ctx.stroke();
  }
}

function drawHouseInset(ctx, state, t) {
  const near = state.stones.some((s) => !s.out && s.x > SHEET.hogFarX - 2);
  if (!near || state.camX > 29.5) return;
  const cx = VIEW.w - 118, cy = 262, scale = 52;
  ctx.fillStyle = 'rgba(6,20,38,0.78)';
  roundRect(ctx, cx - 104, cy - 118, 208, 236, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,255,0.4)'; ctx.stroke();
  ctx.fillStyle = '#bfe0f5'; ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('HOUSE CAM', cx, cy - 100);
  const colors = ['#2e6fd8', '#f4f8fb', '#d63a34', '#f4f8fb'];
  RINGS.forEach((ring, i) => {
    ctx.beginPath(); ctx.arc(cx, cy, ring.r * scale, 0, Math.PI * 2);
    ctx.fillStyle = colors[i]; ctx.fill();
  });
  ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fillStyle = '#12263f'; ctx.fill();
  for (const s of state.stones) {
    if (s.out || s.x < SHEET.teeX - 3.4) continue;
    const px = cx + (s.x - SHEET.teeX) * scale, py = cy + s.y * scale;
    if (state.counting && state.counting.includes(s.id)) {
      ctx.beginPath(); ctx.arc(px, py, 11 + Math.sin(t * 4) * 1.4, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffbe28'; ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(px, py, SHEET.stoneR * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#71879a'; ctx.fill();
    ctx.strokeStyle = TEAM_COLORS[s.team]; ctx.lineWidth = 3.4; ctx.stroke();
  }
}

function drawBanner(ctx, state, t) {
  const age = t - state.banner.since;
  const alpha = Math.min(1, age * 4) * (age > 2.6 ? Math.max(0, 1 - (age - 2.6)) : 1);
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(6,20,38,0.82)';
  roundRect(ctx, VIEW.w / 2 - 270, 168, 540, 74, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,211,77,0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd34d'; ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillText(state.banner.title, VIEW.w / 2, 202);
  if (state.banner.sub) {
    ctx.fillStyle = '#dceef8'; ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(state.banner.sub, VIEW.w / 2, 226);
  }
  ctx.globalAlpha = 1;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
