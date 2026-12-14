'use strict';
/* Ashen Banner — an original turn-based tactics game.
   One river, one bridge, four banner-bearers against the Ash Company.
   Grid movement with terrain costs, attack ranges, a visible turn order,
   enemy AI, healing, a fort to hold, and a map that ends. No libraries,
   no network: plain canvas, keyboard and mouse. */
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const W = 1280, H = 720, COLS = 12, ROWS = 9, T = 64, BX = 32, BY = 104;
const MAP = [
  '..F....~~.F.',
  '.F..H..~~...',
  '....F..==.H.',
  '..H....~~F..',
  '.F...F.~~.B.',
  '....H..~~...',
  '..F....==.F.',
  '.H..F..~~...',
  '...F...~~.F.',
];
const TERRAIN = {
  '.': { name: 'Plain', cost: 1, def: 0, col: '#7d9b57', col2: '#74914f' },
  F: { name: 'Forest', cost: 2, def: 2, col: '#4d7345', col2: '#466a3f' },
  H: { name: 'Hill', cost: 2, def: 1, col: '#a08b5a', col2: '#978354' },
  '~': { name: 'River', cost: 99, def: 0, col: '#3f6f8f', col2: '#396582' },
  '=': { name: 'Bridge', cost: 1, def: 0, col: '#9a7448', col2: '#8f6b42' },
  B: { name: 'Banner Fort', cost: 1, def: 3, col: '#8a7a63', col2: '#7f7059' },
};
let units, turn, phase, sel, reachable, targets, cursor, log, over, shake, flash, muted, help, anim;
function mk(id, name, cls, side, x, y, hp, atk, def, move, rmin, rmax, col, glyph, heal) {
  return { id, name, cls, side, x, y, hp, maxhp: hp, atk, def, move, rmin, rmax, col, glyph, heal: heal || 0, acted: false, moved: false, alive: true };
}
function reset() {
  units = [
    mk(0, 'Mira', 'Knight', 'P', 1, 4, 26, 10, 4, 4, 1, 1, '#3d6fb4', 'M'),
    mk(1, 'Rowan', 'Archer', 'P', 0, 2, 18, 8, 2, 4, 2, 3, '#4d9b6a', 'R'),
    mk(2, 'Sable', 'Mage', 'P', 0, 6, 16, 11, 1, 3, 1, 2, '#7a4fa3', 'S'),
    mk(3, 'Wren', 'Cleric', 'P', 1, 7, 18, 5, 2, 4, 1, 2, '#d9c25a', 'W', 9),
    mk(4, 'Voss', 'Captain', 'E', 10, 4, 32, 11, 4, 3, 1, 1, '#8c2f2f', 'V'),
    mk(5, 'Ash Spear', 'Spearman', 'E', 8, 2, 20, 8, 3, 4, 1, 1, '#a34a3a', 'A'),
    mk(6, 'Ash Spear', 'Spearman', 'E', 8, 6, 20, 8, 3, 4, 1, 1, '#a34a3a', 'A'),
    mk(7, 'Ash Bow', 'Archer', 'E', 11, 1, 16, 7, 2, 4, 2, 3, '#b06a3a', 'B'),
    mk(8, 'Ash Blade', 'Brigand', 'E', 9, 7, 18, 9, 2, 5, 1, 1, '#96423c', 'D'),
    mk(9, 'Ash Hex', 'Hexer', 'E', 11, 7, 15, 10, 1, 3, 1, 2, '#6e3a5e', 'X'),
  ];
  turn = 1; phase = 'player'; sel = null; reachable = new Map(); targets = [];
  cursor = { x: 1, y: 4 }; over = null; shake = 0; flash = null; help = false; anim = null;
  log = ['Turn 1 — cross the bridges, break the Ash Company,', 'and take the Banner Fort. Mira must survive.'];
}
const tile = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? null : MAP[y][x];
const terr = (x, y) => TERRAIN[tile(x, y)] || TERRAIN['.'];
const at = (x, y) => units.find(u => u.alive && u.x === x && u.y === y);
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const say = s => { log.push(s); if (log.length > 7) log.shift(); };
/* ---------- movement: Dijkstra over terrain costs ---------- */
function reach(u) {
  const best = new Map(), key = (x, y) => x + ',' + y;
  const q = [{ x: u.x, y: u.y, c: 0 }]; best.set(key(u.x, u.y), 0);
  while (q.length) {
    q.sort((a, b) => a.c - b.c); const n = q.shift();
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x = n.x + dx, y = n.y + dy; if (!tile(x, y)) continue;
      const occ = at(x, y); if (occ && occ.side !== u.side) continue;
      const c = n.c + terr(x, y).cost; if (c > u.move) continue;
      if (best.has(key(x, y)) && best.get(key(x, y)) <= c) continue;
      best.set(key(x, y), c); q.push({ x, y, c });
    }
  }
  for (const k of [...best.keys()]) { const [x, y] = k.split(',').map(Number); if (at(x, y) && at(x, y) !== u) best.delete(k); }
  return best;
}
function foesInRange(u) {
  return units.filter(v => v.alive && v.side !== u.side && dist(u, v) >= u.rmin && dist(u, v) <= u.rmax);
}
function alliesInRange(u) {
  return u.heal ? units.filter(v => v.alive && v.side === u.side && v.hp < v.maxhp && dist(u, v) <= u.rmax) : [];
}
function damage(a, d) { return Math.max(1, a.atk - d.def - terr(d.x, d.y).def); }
function strike(a, d) {
  const dmg = damage(a, d); d.hp -= dmg; shake = 6; flash = { x: d.x, y: d.y, t: 18, txt: '-' + dmg };
  tone(a.cls === 'Mage' || a.cls === 'Hexer' ? 220 : 140, 0.12, 'sawtooth');
  say(a.name + ' hits ' + d.name + ' for ' + dmg + (d.hp <= 0 ? ' — down!' : ' (' + d.hp + ' HP left).'));
  if (d.hp <= 0) { d.alive = false; d.hp = 0; }
  else if (dist(d, a) >= d.rmin && dist(d, a) <= d.rmax && !d.heal) {
    const back = Math.max(1, Math.ceil(damage(d, a) / 2)); a.hp -= back;
    say(d.name + ' counters for ' + back + '.');
    if (a.hp <= 0) { a.alive = false; a.hp = 0; say(a.name + ' has fallen!'); }
  }
  checkEnd();
}
function checkEnd() {
  if (over) return;
  if (!units.some(u => u.alive && u.side === 'E')) { over = 'win'; say('The Ash Company breaks. The banner is yours!'); tone(523, .2, 'triangle'); setTimeout(() => tone(784, .3, 'triangle'), 160); }
  else if (!units[0].alive || !units.some(u => u.alive && u.side === 'P')) { over = 'lose'; say('The banner falls... press R to try again.'); }
}
function select(u) {
  sel = u; cursor = { x: u.x, y: u.y };
  reachable = u.moved ? new Map([[u.x + ',' + u.y, 0]]) : reach(u);
  targets = [...foesInRange(u), ...alliesInRange(u)];
  tone(660, 0.05, 'sine');
}
function deselect() { sel = null; reachable = new Map(); targets = []; }
function finishUnit(u) { u.acted = true; deselect(); if (units.filter(v => v.side === 'P' && v.alive).every(v => v.acted)) endTurn(); }
function clickTile(x, y) {
  if (over || phase !== 'player' || anim) return;
  cursor = { x, y }; const occ = at(x, y);
  if (sel && targets.includes(occ)) {
    if (occ.side === sel.side) { const h = Math.min(sel.heal, occ.maxhp - occ.hp); occ.hp += h; flash = { x: occ.x, y: occ.y, t: 18, txt: '+' + h }; say(sel.name + ' mends ' + occ.name + ' for ' + h + '.'); tone(880, .15, 'sine'); }
    else strike(sel, occ);
    if (!over) finishUnit(sel); return;
  }
  if (occ && occ.side === 'P' && !occ.acted) { select(occ); return; }
  if (sel && reachable.has(x + ',' + y)) {
    sel.x = x; sel.y = y; sel.moved = true; reachable = new Map([[x + ',' + y, 0]]);
    targets = [...foesInRange(sel), ...alliesInRange(sel)]; tone(440, 0.06, 'sine');
    say(sel.name + ' moves to ' + terr(x, y).name + (terr(x, y).def ? ' (+' + terr(x, y).def + ' def).' : '.'));
    if (!targets.length) finishUnit(sel);
    return;
  }
  deselect();
}
/* ---------- enemy phase: simple, readable AI ---------- */
function endTurn() {
  if (over) return; deselect(); phase = 'enemy'; say('— Enemy phase —');
  const queue = units.filter(u => u.side === 'E' && u.alive);
  let i = 0;
  const step = () => {
    if (over) return;
    if (i >= queue.length) {
      turn++; phase = 'player';
      units.forEach(u => { u.acted = false; u.moved = false; if (u.alive && tile(u.x, u.y) === 'B') u.hp = Math.min(u.maxhp, u.hp + 3); });
      say('— Turn ' + turn + ': your move —'); return;
    }
    const e = queue[i++]; if (!e.alive) return step();
    const prey = units.filter(u => u.side === 'P' && u.alive).sort((a, b) => dist(e, a) - dist(e, b))[0];
    if (!prey) return checkEnd();
    if (!(dist(e, prey) >= e.rmin && dist(e, prey) <= e.rmax)) {
      const r = reach(e); let bestT = null, bestScore = 1e9;
      for (const k of r.keys()) {
        const [x, y] = k.split(',').map(Number); const d = Math.abs(x - prey.x) + Math.abs(y - prey.y);
        const inRange = d >= e.rmin && d <= e.rmax ? 0 : 100;
        const score = inRange + d * 2 - terr(x, y).def;
        if (score < bestScore) { bestScore = score; bestT = { x, y }; }
      }
      if (bestT) { e.x = bestT.x; e.y = bestT.y; }
    }
    const inRange = foesInRange(e).sort((a, b) => a.hp - b.hp);
    anim = { u: e, t: 10 };
    setTimeout(() => { anim = null; if (inRange.length && e.alive) strike(e, inRange[0]); setTimeout(step, 260); }, 300);
  };
  setTimeout(step, 350);
}
/* ---------- sound ---------- */
let AC = null;
function tone(f, dur, type) {
  if (muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.08, AC.currentTime); g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* silent */ }
}
/* ---------- drawing ---------- */
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function drawUnit(u) {
  const cx = BX + u.x * T + T / 2, cy = BY + u.y * T + T / 2;
  ctx.save(); if (u.acted && u.side === 'P') ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(cx, cy + 22, 20, 7, 0, 0, 7); ctx.fill();
  ctx.fillStyle = u.col; ctx.strokeStyle = u.side === 'P' ? '#e8f2ff' : '#ffd9c9'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy - 4, 21, 0, 7); ctx.fill(); ctx.stroke();
  // simple class marks: helm plume, bow, staff orb, cross, horns
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath();
  if (u.cls === 'Knight' || u.cls === 'Captain') { ctx.moveTo(cx - 12, cy - 20); ctx.quadraticCurveTo(cx, cy - 34, cx + 14, cy - 18); }
  else if (u.cls === 'Archer') { ctx.arc(cx + 14, cy - 4, 13, -1.2, 1.2); }
  else if (u.cls === 'Mage' || u.cls === 'Hexer') { ctx.moveTo(cx + 16, cy + 12); ctx.lineTo(cx + 16, cy - 18); }
  else if (u.cls === 'Cleric') { ctx.moveTo(cx, cy - 16); ctx.lineTo(cx, cy + 4); ctx.moveTo(cx - 7, cy - 9); ctx.lineTo(cx + 7, cy - 9); }
  else { ctx.moveTo(cx - 14, cy - 16); ctx.lineTo(cx - 20, cy - 26); ctx.moveTo(cx + 14, cy - 16); ctx.lineTo(cx + 20, cy - 26); }
  ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px Georgia'; ctx.textAlign = 'center'; ctx.fillText(u.glyph, cx, cy + 3);
  // HP bar
  ctx.fillStyle = '#201a14'; ctx.fillRect(cx - 22, cy + 20, 44, 7);
  ctx.fillStyle = u.hp / u.maxhp > 0.4 ? '#69c24a' : '#e05252';
  ctx.fillRect(cx - 21, cy + 21, 42 * Math.max(0, u.hp / u.maxhp), 5);
  ctx.restore();
}
function draw() {
  ctx.save();
  if (shake > 0) { ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake); shake--; }
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2a2118'); g.addColorStop(1, '#171208');
  ctx.fillStyle = g; ctx.fillRect(-10, -10, W + 20, H + 20);
  ctx.fillStyle = '#f3e5c3'; ctx.font = 'bold 34px Georgia'; ctx.textAlign = 'left';
  ctx.fillText('ASHEN BANNER', 32, 48);
  ctx.font = '16px Georgia'; ctx.fillStyle = '#cbb98f';
  ctx.fillText('Cross the river. Break the Ash Company. Take the fort.', 32, 74);
  ctx.textAlign = 'right'; ctx.fillStyle = phase === 'player' ? '#9fd67a' : '#ff9d7a'; ctx.font = 'bold 20px Georgia';
  ctx.fillText(over ? (over === 'win' ? 'VICTORY' : 'DEFEAT') : 'Turn ' + turn + ' — ' + (phase === 'player' ? 'Your phase' : 'Enemy phase'), 800, 48);
  // board
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const t = terr(x, y), px = BX + x * T, py = BY + y * T;
    ctx.fillStyle = (x + y) % 2 ? t.col : t.col2; ctx.fillRect(px, py, T, T);
    ctx.strokeStyle = 'rgba(20,14,8,.35)'; ctx.strokeRect(px + .5, py + .5, T - 1, T - 1);
    if (tile(x, y) === 'F') { ctx.fillStyle = '#2f5230'; for (const [ox, oy] of [[18,26],[34,16],[46,32]]) { ctx.beginPath(); ctx.moveTo(px+ox, py+oy-16); ctx.lineTo(px+ox-11, py+oy+12); ctx.lineTo(px+ox+11, py+oy+12); ctx.fill(); } }
    if (tile(x, y) === 'H') { ctx.strokeStyle = '#6e5a36'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px+10, py+46); ctx.lineTo(px+32, py+18); ctx.lineTo(px+54, py+46); ctx.stroke(); }
    if (tile(x, y) === '~') { ctx.strokeStyle = 'rgba(200,230,255,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px+8, py+22); ctx.quadraticCurveTo(px+24, py+14, px+40, py+22); ctx.quadraticCurveTo(px+50, py+28, px+58, py+22); ctx.stroke(); }
    if (tile(x, y) === '=') { ctx.fillStyle = '#6e4f2c'; for (let i = 0; i < 4; i++) ctx.fillRect(px+4, py+8+i*15, T-8, 7); }
    if (tile(x, y) === 'B') { ctx.fillStyle = '#5d4f3a'; ctx.fillRect(px+12, py+30, 40, 26); ctx.fillRect(px+16, py+18, 9, 16); ctx.fillRect(px+39, py+18, 9, 16); ctx.fillStyle = '#c33'; ctx.beginPath(); ctx.moveTo(px+32, py+4); ctx.lineTo(px+50, py+10); ctx.lineTo(px+32, py+17); ctx.fill(); ctx.strokeStyle = '#3a2f20'; ctx.beginPath(); ctx.moveTo(px+32, py+4); ctx.lineTo(px+32, py+34); ctx.stroke(); }
  }
  // reachable + targets + cursor
  for (const k of reachable.keys()) { const [x, y] = k.split(',').map(Number); ctx.fillStyle = 'rgba(90,160,255,.42)'; ctx.fillRect(BX+x*T+3, BY+y*T+3, T-6, T-6); }
  for (const v of targets) { ctx.strokeStyle = v.side === 'E' ? '#ff4747' : '#69ff8a'; ctx.lineWidth = 4; ctx.strokeRect(BX+v.x*T+4, BY+v.y*T+4, T-8, T-8); }
  if (sel) { ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 4; ctx.strokeRect(BX+sel.x*T+2, BY+sel.y*T+2, T-4, T-4); }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(BX+cursor.x*T+7, BY+cursor.y*T+7, T-14, T-14);
  units.filter(u => u.alive).forEach(drawUnit);
  if (flash && flash.t-- > 0) { ctx.fillStyle = '#fff'; ctx.font = 'bold 24px Georgia'; ctx.textAlign = 'center'; ctx.fillText(flash.txt, BX+flash.x*T+32, BY+flash.y*T+8); }
  // side panel
  const PX = 832; ctx.fillStyle = 'rgba(38,29,20,.96)'; rr(PX, 88, 416, 592, 14); ctx.fill(); ctx.strokeStyle = '#8a6f45'; ctx.stroke();
  ctx.fillStyle = '#f3e5c3'; ctx.font = 'bold 19px Georgia'; ctx.textAlign = 'left'; ctx.fillText('Turn order', PX + 20, 120);
  let ly = 146;
  const order = [...units.filter(u => u.side === 'P'), ...units.filter(u => u.side === 'E')];
  for (const u of order) {
    ctx.globalAlpha = u.alive ? (u.acted && u.side === 'P' ? .45 : 1) : .3;
    ctx.fillStyle = u.col; ctx.beginPath(); ctx.arc(PX + 34, ly - 5, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center'; ctx.fillText(u.glyph, PX + 34, ly - 1);
    ctx.textAlign = 'left'; ctx.fillStyle = '#eadfc4'; ctx.font = '15px Georgia';
    ctx.fillText(u.name + ' · ' + u.cls, PX + 54, ly);
    ctx.textAlign = 'right'; ctx.fillText(u.alive ? u.hp + '/' + u.maxhp + ' HP' : 'down', PX + 396, ly); ctx.textAlign = 'left';
    ly += 25;
  }
  ctx.globalAlpha = 1; ly += 8;
  const focus = sel || at(cursor.x, cursor.y);
  ctx.fillStyle = '#f3e5c3'; ctx.font = 'bold 18px Georgia';
  ctx.fillText(focus ? focus.name + ' — ' + focus.cls : terr(cursor.x, cursor.y).name, PX + 20, ly); ly += 24;
  ctx.font = '15px Georgia'; ctx.fillStyle = '#d8c9a3';
  if (focus) {
    ctx.fillText('HP ' + focus.hp + '/' + focus.maxhp + '   ATK ' + focus.atk + '   DEF ' + focus.def + '   Move ' + focus.move, PX + 20, ly); ly += 21;
    ctx.fillText('Range ' + focus.rmin + '–' + focus.rmax + (focus.heal ? '   Heal ' + focus.heal : '') + '   Terrain: ' + terr(focus.x, focus.y).name + ' (+' + terr(focus.x, focus.y).def + ' def)', PX + 20, ly); ly += 21;
    const t = targets.find(v => v.side === 'E');
    if (sel && t) { ctx.fillStyle = '#ffb3a0'; ctx.fillText('Forecast vs ' + t.name + ': deal ' + damage(sel, t) + (dist(t, sel) >= t.rmin && dist(t, sel) <= t.rmax ? ', counter ' + Math.max(1, Math.ceil(damage(t, sel) / 2)) : ', no counter'), PX + 20, ly); ly += 21; }
  } else { ctx.fillText('Move cost ' + (terr(cursor.x, cursor.y).cost > 9 ? 'impassable' : terr(cursor.x, cursor.y).cost) + '   Defense +' + terr(cursor.x, cursor.y).def, PX + 20, ly); ly += 21; }
  ly += 6; ctx.fillStyle = '#b7a67f'; ctx.font = '14px Georgia';
  for (const s of log) { ctx.fillText(s, PX + 20, ly); ly += 19; }
  // buttons / help line
  ctx.fillStyle = phase === 'player' && !over ? '#7a4a21' : '#4a3a28'; rr(PX + 20, 618, 170, 42, 9); ctx.fill();
  ctx.fillStyle = '#ffe9bd'; ctx.font = 'bold 17px Georgia'; ctx.textAlign = 'center'; ctx.fillText('End Turn  [E]', PX + 105, 645);
  ctx.fillStyle = '#4a3a28'; rr(PX + 206, 618, 170, 42, 9); ctx.fill(); ctx.fillStyle = '#e8dcc0'; ctx.fillText('Wait  [Space]', PX + 291, 645);
  ctx.textAlign = 'left'; ctx.fillStyle = '#a8946c'; ctx.font = '14px Georgia';
  ctx.fillText('Click a blue unit → blue tiles move → red tiles attack.  Arrows/WASD + Enter work too.  H help · M mute · R restart', 32, 700);
  if (help) {
    ctx.fillStyle = 'rgba(12,9,6,.88)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f3e5c3'; ctx.font = 'bold 30px Georgia'; ctx.fillText('How to play', 440, 170);
    ctx.font = '19px Georgia'; const lines = ['Each turn, move every blue unit once, then attack or wait.', 'Forest costs 2 move and gives +2 defense; hills +1; the fort +3 and heals.', 'Archers strike at range 2–3 and cannot counter up close.', 'Wren heals allies instead of fighting. Enemies counter at half strength.', 'Defeat all six of the Ash Company. If Mira falls, the banner falls.', '', 'Mouse or arrows/WASD + Enter · E end turn · Space wait · Esc cancel'];
    lines.forEach((s, i) => ctx.fillText(s, 300, 220 + i * 34));
  }
  if (over) {
    ctx.fillStyle = 'rgba(12,9,6,.72)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.fillStyle = over === 'win' ? '#ffe27a' : '#ff9d7a'; ctx.font = 'bold 64px Georgia';
    ctx.fillText(over === 'win' ? 'THE BANNER IS YOURS' : 'THE BANNER FALLS', W / 2, 320);
    ctx.fillStyle = '#f3e5c3'; ctx.font = '22px Georgia';
    ctx.fillText((over === 'win' ? 'Won in ' + turn + ' turns with ' + units.filter(u => u.side === 'P' && u.alive).length + ' of 4 standing.' : 'The Ash Company holds the river.') + '   Press R to play again.', W / 2, 368);
  }
  ctx.restore();
  requestAnimationFrame(draw);
}
/* ---------- input ---------- */
cv.addEventListener('click', e => {
  const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
  if (mx >= 852 && mx <= 1022 && my >= 618 && my <= 660 && phase === 'player' && !over) return endTurn();
  if (mx >= 1038 && mx <= 1208 && my >= 618 && my <= 660 && sel) return finishUnit(sel);
  const x = Math.floor((mx - BX) / T), y = Math.floor((my - BY) / T);
  if (tile(x, y)) clickTile(x, y);
});
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'r') { reset(); return; }
  if (k === 'm') { muted = !muted; return; }
  if (k === 'h') { help = !help; return; }
  if (help) { help = false; return; }
  if (k === 'escape') return deselect();
  if (k === 'e' && phase === 'player' && !over) return endTurn();
  if (k === ' ' && sel) { e.preventDefault(); return finishUnit(sel); }
  const d = { arrowleft: [-1,0], a: [-1,0], arrowright: [1,0], d: [1,0], arrowup: [0,-1], w: [0,-1], arrowdown: [0,1], s: [0,1] }[k];
  if (d) { cursor.x = Math.max(0, Math.min(COLS - 1, cursor.x + d[0])); cursor.y = Math.max(0, Math.min(ROWS - 1, cursor.y + d[1])); e.preventDefault(); }
  if (k === 'enter') clickTile(cursor.x, cursor.y);
});
/* deterministic screenshot scenes: ?shot=cover|move|battle|victory */
reset();
const shot = new URLSearchParams(location.search).get('shot');
if (shot === 'move' || shot === 'cover') { select(units[0]); }
if (shot === 'battle') {
  units[0].x = 7; units[0].y = 2; units[1].x = 5; units[1].y = 2; units[2].x = 6; units[2].y = 6;
  units[5].hp = 13; units[4].hp = 24; turn = 3; select(units[0]);
  log = ['Turn 3 — Mira holds the bridgehead.', 'Rowan wounds the Ash Spear for 7.', 'Sable is in range of the Captain.'];
}
if (shot === 'victory') { units.forEach(u => { if (u.side === 'E') { u.alive = false; u.hp = 0; } }); units[0].x = 10; units[0].y = 4; turn = 6; over = 'win'; }
muted = !!shot;
draw();
