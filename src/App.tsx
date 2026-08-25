import { useEffect, useRef, useState, useCallback } from "react";

/* ============================================================
   SNAKE DUNGEON DELUXE — rebuild
   Змейка-рогалик: этажи, враги, босс, оружия, скины, альманах.
   Вся логика и отрисовка — на canvas. React — только оверлеи.
   ============================================================ */

// ---------- базовые помощники ----------
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const dist = (x1: number, y1: number, x2: number, y2: number) => Math.hypot(x2 - x1, y2 - y1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const angTo = (x1: number, y1: number, x2: number, y2: number) => Math.atan2(y2 - y1, x2 - x1);
const TAU = Math.PI * 2;

// ---------- псевдослучайный генератор (сид) ----------
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED_CHARS = "ABCDEFGHIJKLMNPQRSTUVWXYZ123456789";
function rndSeed(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
  return s;
}
function daySeed(): string {
  const d = new Date();
  return (
    "SNAKE-" +
    d.getFullYear() +
    String(d.getMonth() + 1).padStart(2, "0") +
    String(d.getDate()).padStart(2, "0")
  );
}

// ---------- сохранение ----------
const SAVE_KEY = "snakeDungeonDeluxe";
type Meta = {
  ach: string[];
  unlocked: string[];
  skin: string;
  wpn: string;
  ability: string;
  diff: number;
  totalKills: number;
  totalCoins: number;
  totalFruits: number;
  bestStage: number;
  bestCombo: number;
  bestLen: number;
  bosses: number;
  wins: number;
  totalDeaths: number;
  playMs: number;
  monster: Record<string, { k: number; d: number; t: number; seen: boolean }>;
};
const META_DEF: Meta = {
  ach: [],
  unlocked: ["green", "bite", "dash"],
  skin: "green",
  wpn: "bite",
  ability: "dash",
  diff: 1,
  totalKills: 0,
  totalCoins: 0,
  totalFruits: 0,
  bestStage: 0,
  bestCombo: 0,
  bestLen: 0,
  bosses: 0,
  wins: 0,
  totalDeaths: 0,
  playMs: 0,
  monster: {},
};
function loadMeta(): Meta {
  try {
    return Object.assign({}, META_DEF, JSON.parse(localStorage.getItem(SAVE_KEY) || "{}"));
  } catch {
    return { ...META_DEF };
  }
}
function saveMeta(m: Meta) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(m));
  } catch {}
}

// ---------- данные: темы этажей ----------
type Theme = {
  name: string;
  bg1: string;
  bg2: string;
  check: string;
  wall: string;
  accent: string;
};
const THEMES: Theme[] = [
  { name: "ПОДВАЛЫ", bg1: "#241812", bg2: "#120b06", check: "rgba(255,180,100,.05)", wall: "#8a6d3b", accent: "#ffb066" },
  { name: "ПЕЩЕРЫ", bg1: "#0d2136", bg2: "#071120", check: "rgba(120,180,255,.05)", wall: "#4da6e0", accent: "#7dc4ff" },
  { name: "ГЛУБИНЫ", bg1: "#1c1c2a", bg2: "#0d0d15", check: "rgba(255,255,255,.04)", wall: "#8d9ab0", accent: "#aab8cc" },
  { name: "ЯМА", bg1: "#2a1140", bg2: "#150722", check: "rgba(200,120,255,.06)", wall: "#b48aff", accent: "#c9a2ff" },
  { name: "ЛОГОВО КОРОЛЯ", bg1: "#6e1e30", bg2: "#3a0f1a", check: "rgba(255,140,160,.10)", wall: "#ff6e7e", accent: "#ff8fa0" },
  { name: "ЗАТОПЛЕННЫЙ ЗАЛ", bg1: "#0a3038", bg2: "#04181d", check: "rgba(80,255,220,.05)", wall: "#3ce0c0", accent: "#7df3dd" },
  { name: "ОГНЕННЫЕ ЗАЛЫ", bg1: "#3d1a08", bg2: "#1e0c03", check: "rgba(255,150,60,.06)", wall: "#ff9d3c", accent: "#ffb56b" },
  { name: "НЕКРОПОЛЬ", bg1: "#12301a", bg2: "#07160c", check: "rgba(120,255,140,.05)", wall: "#57c95f", accent: "#7fe08a" },
  { name: "ПРЕДДВЕРИЕ", bg1: "#38320a", bg2: "#1b1804", check: "rgba(255,230,120,.06)", wall: "#ffd700", accent: "#ffe14d" },
  { name: "ЛОГОВО УРОБОРОСА", bg1: "#101018", bg2: "#060609", check: "rgba(255,215,0,.05)", wall: "#ffd700", accent: "#ffd700" },
];

// ---------- данные: сложность ----------
const DIFFS = [
  { name: "ЛЕГКО", icon: "😊", hp: 0.7, dmg: 0.8, spawn: 0.75, coins: 1.25 },
  { name: "НОРМА", icon: "😐", hp: 1, dmg: 1, spawn: 1, coins: 1 },
  { name: "СЛОЖНО", icon: "😈", hp: 1.35, dmg: 1.3, spawn: 1.45, coins: 1.4 },
  { name: "КОШМАР", icon: "💀", hp: 1.9, dmg: 1.6, spawn: 1.9, coins: 1.9 },
];

// ---------- данные: враги ----------
type EnemyDef = { icon: string; name: string; hp: number; dmg: number; spd: number; r: number; coins: number; ai: string };
const EDEF: Record<string, EnemyDef> = {
  slime: { icon: "🟥", name: "Слизень", hp: 3, dmg: 12, spd: 0.055, r: 14, coins: 3, ai: "stalk" },
  bat: { icon: "🦇", name: "Мышь", hp: 2, dmg: 9, spd: 0.11, r: 11, coins: 3, ai: "fly" },
  spitter: { icon: "🟣", name: "Плевун", hp: 3, dmg: 10, spd: 0.05, r: 14, coins: 4, ai: "spit" },
  imp: { icon: "🔺", name: "Имп", hp: 2, dmg: 14, spd: 0.07, r: 12, coins: 4, ai: "dash" },
  ghost: { icon: "👻", name: "Призрак", hp: 4, dmg: 12, spd: 0.042, r: 14, coins: 5, ai: "phase" },
  sniper: { icon: "🎯", name: "Снайпер", hp: 4, dmg: 12, spd: 0.02, r: 13, coins: 7, ai: "snipe" },
  boar: { icon: "🐗", name: "Кабан", hp: 6, dmg: 16, spd: 0.05, r: 16, coins: 6, ai: "charge" },
};
const STAGE_POOL: Record<number, string[]> = {
  1: ["slime", "bat"],
  2: ["slime", "bat", "spitter"],
  3: ["spitter", "imp", "ghost"],
  4: ["imp", "ghost", "boar"],
  5: ["slime"],
  6: ["ghost", "sniper", "spitter"],
  7: ["imp", "sniper", "boar"],
  8: ["boar", "sniper", "ghost"],
  9: ["sniper", "boar", "imp"],
  10: ["slime"],
};

// ---------- данные: фрукты ----------
type FruitDef = { id: string; icon: string; name: string; glow: string; w: (s: number) => number };
const FRUITS: FruitDef[] = [
  { id: "apple", icon: "🍎", name: "Яблоко", glow: "#ff5e3c", w: () => 100 },
  { id: "plum", icon: "🍇", name: "Слива", glow: "#b48aff", w: (s) => s * 6 },
  { id: "gold", icon: "✨", name: "Золотое", glow: "#ffd700", w: () => 8 },
  { id: "cherry", icon: "🍒", name: "Вишня", glow: "#ff2d78", w: () => 12 },
  { id: "pepper", icon: "🌶️", name: "Перец", glow: "#ff7a3c", w: (s) => 4 + s },
  { id: "banana", icon: "🍌", name: "Банан", glow: "#ffe14d", w: (s) => 5 + s },
  { id: "star", icon: "⭐", name: "Звезда", glow: "#ffe14d", w: (s) => (s >= 3 ? 5 : 0) },
];

// ---------- данные: оружия ----------
type WeaponDef = { id: string; icon: string; name: string; dmg: number; cd: number; range: number; kind: string; color: string; desc: string };
const WEAPONS: WeaponDef[] = [
  { id: "bite", icon: "🦷", name: "Укус", dmg: 1, cd: 300, range: 1.9, kind: "melee", color: "#e8e4d8", desc: "базовая дуга перед головой" },
  { id: "sword", icon: "🗡️", name: "Меч", dmg: 2, cd: 380, range: 2.4, kind: "melee", color: "#bfe3ff", desc: "широкая дуга, сбивает снаряды" },
  { id: "blaster", icon: "🔫", name: "Бластер", dmg: 1, cd: 210, range: 0, kind: "shot", color: "#ff4df0", desc: "быстрые пули" },
  { id: "katana", icon: "⚔️", name: "Катана", dmg: 3, cd: 520, range: 3.0, kind: "melee", color: "#ff6b6b", desc: "огромный слэш" },
];

// ---------- данные: способности (с КД) ----------
type AbilityDef = { id: string; icon: string; name: string; cd: number; key: string; desc: string };
const ABILITIES: AbilityDef[] = [
  { id: "dash", icon: "💨", name: "Рывок", cd: 2200, key: "SHIFT", desc: "рывок сквозь врагов, неуязвимость" },
  { id: "nova", icon: "💫", name: "Нова", cd: 6000, key: "Q", desc: "взрыв вокруг, отбрасывает врагов" },
  { id: "dome", icon: "🔵", name: "Купол", cd: 9000, key: "Q", desc: "щит 2с, сбивает снаряды" },
];

// ---------- данные: скины ----------
type SkinDef = { id: string; icon: string; name: string; cols: [string, string, string]; eye: string; desc: string };
const SKINS: SkinDef[] = [
  { id: "green", icon: "🟢", name: "Классика", cols: ["#57c95f", "#3a9c44", "#22702c"], eye: "#0a2e0e", desc: "+10% монет" },
  { id: "neon", icon: "🔷", name: "Неон", cols: ["#4de3ff", "#2e8ab0", "#1c5a70"], eye: "#04181f", desc: "шаг ×0.88" },
  { id: "gold", icon: "🟡", name: "Золотой", cols: ["#ffd700", "#d8a800", "#b8860b"], eye: "#4d3d00", desc: "×1.5 монет" },
  { id: "lava", icon: "🔴", name: "Лава", cols: ["#ff5e3c", "#c03a1c", "#802010"], eye: "#2e0a04", desc: "3 урона контактом" },
];

// ---------- аудио ----------
let AC: AudioContext | null = null;
function ac(): AudioContext | null {
  if (!AC) {
    try {
      AC = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch {}
  }
  if (AC && AC.state === "suspended") AC.resume();
  return AC;
}
function tone(f: number, d: number, type: OscillatorType = "square", v = 0.12, slide = 0, when = 0) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d / 1000);
  g.gain.setValueAtTime(v, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d / 1000);
  o.connect(g);
  g.connect(c.destination);
  o.start(t);
  o.stop(t + d / 1000 + 0.02);
}
const SFX = {
  eat: () => { tone(520, 80); tone(780, 100, "square", 0.12, 0, 0.05); },
  gold: () => [660, 880, 1320].forEach((f, i) => tone(f, 90, "triangle", 0.12, 0, i * 0.07)),
  hit: () => tone(230, 60, "sawtooth", 0.1),
  kill: () => { tone(330, 150, "sawtooth", 0.13, -260); tone(120, 160, "square", 0.1, 0, 0.03); },
  hurt: () => tone(140, 250, "sawtooth", 0.16, -70),
  dash: () => tone(300, 120, "sine", 0.12, 900),
  shoot: () => tone(950, 90, "square", 0.09, -650),
  slash: () => tone(1250, 60, "sawtooth", 0.09, -450),
  level: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 140, "triangle", 0.13, 0, i * 0.08)),
  over: () => [300, 220, 140].forEach((f, i) => tone(f, 220, "sawtooth", 0.14, 0, i * 0.19)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 200, "triangle", 0.13, 0, i * 0.12)),
  wave: () => tone(200, 300, "sawtooth", 0.13, 300),
  nova: () => { tone(200, 400, "sawtooth", 0.16, -120); tone(90, 500, "square", 0.14, -40, 0.05); },
  dome: () => tone(600, 300, "sine", 0.12, 500),
};

// ---------- типы игрового состояния ----------
type Seg = { x: number; y: number; px: number; py: number };
type Enemy = {
  type: string;
  x: number; y: number;
  hp: number; maxHp: number;
  dmg: number; spd: number; r: number; coins: number;
  ai: string;
  t: number; seed: number;
  state: string; timer: number;
  flash: number;
  shootT: number;
  aimT: number; laserA: number; locked: boolean; fired: boolean;
  dashVx: number; dashVy: number;
  intang: boolean;
  dead: boolean;
  elite: boolean;
};
type Shot = { x: number; y: number; a: number; spd: number; life: number; dmg: number; color: string; r: number; t: number; foe: boolean };
type Drop = { kind: string; fruit?: FruitDef; x: number; y: number; vx: number; vy: number; seed: number; t: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number };
type Swing = { x: number; y: number; a: number; range: number; arc: number; life: number; maxLife: number; color: string };

type GameState = {
  seed: string;
  rng: () => number;
  stage: number;
  mode: string; // floor | boss
  theme: Theme;
  themeIdx: number;
  W: number; H: number; COLS: number; ROWS: number; OX: number; OY: number;
  snake: Seg[];
  len: number; grow: number;
  dir: { x: number; y: number };
  dirQ: { x: number; y: number }[];
  acc: number; ang: number;
  hp: number; maxHp: number;
  coins: number; kills: number; combo: number; comboT: number; score: number;
  eaten: number; goal: number;
  fruitsRun: number;
  enemies: Enemy[];
  shots: Shot[];
  pshots: Shot[];
  drops: Drop[];
  parts: Particle[];
  swings: Swing[];
  portal: { x: number; y: number } | null;
  portalOpen: boolean;
  boss: any;
  // кулдауны (КД) — ключевая система
  atkCd: number;
  dashCd: number; dashT: number; dashStep: number;
  abCd: number;
  domeT: number;
  inv: number;
  fireT: number; banT: number; starT: number;
  buffs: { dmg: number; aspd: number; spd: number; coins: number };
  lastBuffTier: number;
  spawnT: number; waveT: number; rageT: number;
  shakeT: number; shakePow: number;
  runStart: number;
  paused: boolean; over: boolean; won: boolean;
  mouseX: number; mouseY: number; mouseT: number;
  wpn: WeaponDef;
  skin: SkinDef;
  ability: AbilityDef;
};

let G: GameState | null = null;

function tickMs(): number {
  if (!G) return 100;
  let t = Math.max(56, 112 - G.stage * 2 - G.buffs.spd * 5);
  if (G.skin.id === "neon") t *= 0.88;
  if (G.banT > 0) t *= 0.7;
  return t;
}
function coinMult(): number {
  if (!G) return 1;
  let m = DIFFS[G.skin.id === "gold" ? 1 : 1].coins; // базово 1, ниже множители
  m = 1;
  if (G.skin.id === "green") m *= 1.1;
  if (G.skin.id === "gold") m *= 1.5;
  m *= 1 + G.buffs.coins * 0.1;
  return m;
}
function attackDmg(base: number): number {
  if (!G) return base;
  return Math.max(1, Math.round(base + G.buffs.dmg));
}
function critChance(): number {
  return 0.05;
}
function atkCdOf(w: WeaponDef): number {
  if (!G) return w.cd;
  return Math.max(60, w.cd * (1 - G.buffs.aspd * 0.06));
}

// ---------- создание забега ----------
function createState(seed: string, diff: number, W: number, H: number): GameState {
  const skin = SKINS.find((s) => s.id === (loadMeta().skin || "green")) || SKINS[0];
  const wpn = WEAPONS.find((w) => w.id === (loadMeta().wpn || "bite")) || WEAPONS[0];
  const ability = ABILITIES.find((a) => a.id === (loadMeta().ability || "dash")) || ABILITIES[0];
  const T = 34;
  const COLS = Math.floor(W / T);
  const ROWS = Math.floor(H / T);
  const OX = (W - COLS * T) / 2;
  const OY = (H - ROWS * T) / 2;
  const hx = Math.floor(COLS / 2);
  const hy = Math.floor(ROWS / 2);
  const snake: Seg[] = [];
  for (let i = 0; i < 4; i++) snake.push({ x: hx - i, y: hy, px: hx - i, py: hy });
  return {
    seed,
    rng: mulberry32(hashStr(seed)),
    stage: 1,
    mode: "floor",
    theme: THEMES[0],
    themeIdx: 0,
    W, H, COLS, ROWS, OX, OY,
    snake,
    len: 4,
    grow: 0,
    dir: { x: 1, y: 0 },
    dirQ: [],
    acc: 0,
    ang: 0,
    hp: 100,
    maxHp: 100,
    coins: 0,
    kills: 0,
    combo: 0,
    comboT: 0,
    score: 0,
    eaten: 0,
    goal: 8,
    fruitsRun: 0,
    enemies: [],
    shots: [],
    pshots: [],
    drops: [],
    parts: [],
    swings: [],
    portal: null,
    portalOpen: false,
    boss: null,
    atkCd: 0,
    dashCd: 0,
    dashT: 0,
    dashStep: 0,
    abCd: 0,
    domeT: 0,
    inv: 0,
    fireT: 0,
    banT: 0,
    starT: 0,
    buffs: { dmg: 0, aspd: 0, spd: 0, coins: 0 },
    lastBuffTier: 0,
    spawnT: 2500,
    waveT: 25000,
    rageT: 0,
    shakeT: 0,
    shakePow: 0,
    runStart: performance.now(),
    paused: false,
    over: false,
    won: false,
    mouseX: -999,
    mouseY: -999,
    mouseT: -9999,
    wpn,
    skin,
    ability,
  };
}

const cx = (g: GameState, x: number) => g.OX + x * 34 + 17;
const cy = (g: GameState, y: number) => g.OY + y * 34 + 17;
const headPx = (g: GameState) => cx(g, g.snake[0].x);
const headPy = (g: GameState) => cy(g, g.snake[0].y);

function emptyCell(g: GameState): { x: number; y: number } {
  for (let i = 0; i < 200; i++) {
    const x = 1 + Math.floor(g.rng() * (g.COLS - 2));
    const y = 1 + Math.floor(g.rng() * (g.ROWS - 2));
    const h = g.snake[0];
    if (h && Math.abs(x - h.x) + Math.abs(y - h.y) < 3) continue;
    if (g.snake.some((s) => s.x === x && s.y === y)) continue;
    if (g.enemies.some((e) => Math.abs(Math.round((e.x - g.OX) / 34 - 0.5) - x) < 1 && Math.abs(Math.round((e.y - g.OY) / 34 - 0.5) - y) < 1)) continue;
    return { x, y };
  }
  return { x: 1 + Math.floor(g.rng() * (g.COLS - 2)), y: 1 + Math.floor(g.rng() * (g.ROWS - 2)) };
}

function pickFruit(g: GameState): FruitDef {
  const s = g.stage;
  let tot = 0;
  const ws = FRUITS.map((f) => {
    const w = f.w(s);
    tot += w;
    return w;
  });
  let r = g.rng() * tot;
  for (let i = 0; i < FRUITS.length; i++) {
    r -= ws[i];
    if (r <= 0) return FRUITS[i];
  }
  return FRUITS[0];
}

function spawnFruit(g: GameState) {
  const f = pickFruit(g);
  const c = emptyCell(g);
  g.drops.push({ kind: "fruit", fruit: f, x: c.x, y: c.y, vx: 0, vy: 0, seed: g.rng() * 1000, t: 0 });
}
function spawnCoin(g: GameState, x: number, y: number, n: number) {
  for (let i = 0; i < n; i++)
    g.drops.push({ kind: "coin", x, y, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3 - 0.1, seed: Math.random() * 1000, t: 0 });
}

function startFloor(g: GameState, n: number) {
  g.stage = n;
  const isBoss = n === 5 || n === 10;
  g.themeIdx = isBoss ? (n === 5 ? 4 : 9) : (n - 1) % 8 === 4 ? (n - 1) : Math.min(n - 1, 9);
  g.theme = THEMES[g.themeIdx];
  g.mode = isBoss ? "boss" : "floor";
  g.enemies = [];
  g.shots = [];
  g.drops = g.drops.filter((d) => d.kind !== "fruit");
  g.portal = null;
  g.portalOpen = false;
  g.eaten = 0;
  g.goal = isBoss ? 0 : 6 + n * 2;
  g.spawnT = 2500;
  g.waveT = Math.max(18000, 25000 - n * 700);
  g.rageT = 0;
  g.boss = null;
  // сброс длины на каждом этаже (баффы остаются)
  g.len = 4;
  g.grow = 0;
  const hx = Math.floor(g.COLS / 2);
  const hy = Math.floor(g.ROWS / 2);
  g.snake = [];
  for (let i = 0; i < 4; i++) g.snake.push({ x: hx - i, y: hy, px: hx - i, py: hy });
  g.dir = { x: 1, y: 0 };
  g.dirQ = [];
  g.acc = 0;
  if (isBoss) {
    spawnBoss(g, n === 5 ? "king" : "ouro");
  } else {
    for (let i = 0; i < 5; i++) spawnFruit(g);
  }
  SFX.level();
}

function spawnBoss(g: GameState, type: string) {
  const king = type === "king";
  const base = king ? [230, 20, 38] : [440, 18, 30];
  const d = DIFFS[loadMeta().diff] || DIFFS[1];
  g.boss = {
    isBoss: true,
    type,
    x: g.W / 2,
    y: g.OY + g.ROWS * 34 * 0.3,
    r: base[2],
    dead: false,
    hp: base[0] * d.hp,
    maxHp: base[0] * d.hp,
    dmg: base[1] * d.dmg,
    phase: 1,
    t: 0,
    seed: Math.random() * 9,
    flash: 0,
    atkCd: 2500,
    spA: 0,
    ang: Math.random() * TAU,
  };
  const meta = loadMeta();
  const m = (meta.monster[type] = meta.monster[type] || { k: 0, d: 0, t: 0, seen: false });
  m.seen = true;
  saveMeta(meta);
  SFX.wave();
}

function spawnEnemy(g: GameState, type: string, elite = false) {
  const d = EDEF[type];
  if (!d) return;
  const c = emptyCell(g);
  const diff = DIFFS[loadMeta().diff] || DIFFS[1];
  const hp = d.hp * (1 + (g.stage - 1) * 0.3) * diff.hp * (elite ? 2.5 : 1);
  g.enemies.push({
    type,
    x: cx(g, c.x),
    y: cy(g, c.y),
    hp,
    maxHp: hp,
    dmg: d.dmg * diff.dmg,
    spd: d.spd,
    r: d.r * (elite ? 1.2 : 1),
    coins: d.coins * (elite ? 3 : 1),
    ai: d.ai,
    t: 0,
    seed: Math.random() * 1000,
    state: "stalk",
    timer: 0,
    flash: 0,
    shootT: 1200 + Math.random() * 1200,
    aimT: 0,
    laserA: 0,
    locked: false,
    fired: false,
    dashVx: 0,
    dashVy: 0,
    intang: false,
    dead: false,
    elite,
  });
  const meta = loadMeta();
  const m = (meta.monster[type] = meta.monster[type] || { k: 0, d: 0, t: 0, seen: false });
  m.seen = true;
  saveMeta(meta);
}

function spawnWave(g: GameState, n: number) {
  const pool = STAGE_POOL[clamp(g.stage, 1, 10)] || ["slime"];
  for (let i = 0; i < n; i++) {
    const type = pool[Math.floor(g.rng() * pool.length)];
    const elite = g.rng() < 0.06 + g.stage * 0.02;
    spawnEnemy(g, type, elite);
  }
}

function burst(g: GameState, x: number, y: number, color: string, n: number, pow: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const sp = 0.5 + Math.random() * pow;
    g.parts.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 400 + Math.random() * 300,
      maxLife: 700,
      color,
      size: 2 + Math.random() * 4,
    });
  }
}

function addDmgNum(g: GameState, x: number, y: number, txt: string, color: string) {
  g.parts.push({ x, y: y - 14, vx: (Math.random() - 0.5) * 0.4, vy: -0.9, life: 700, maxLife: 700, color, size: 0 });
  (g.parts[g.parts.length - 1] as any).txt = txt;
}

function shake(g: GameState, pow: number, t: number) {
  g.shakePow = pow;
  g.shakeT = t;
}

// ---------- урон ----------
function hitEnemy(g: GameState, e: Enemy, dmg: number) {
  if (e.dead) return;
  const meta = loadMeta();
  const m = (meta.monster[e.type] = meta.monster[e.type] || { k: 0, d: 0, t: 0, seen: true });
  m.d += dmg;
  saveMeta(meta);
  let final = dmg;
  if (Math.random() < critChance()) {
    final = dmg * 2;
    addDmgNum(g, e.x, e.y, "КРИТ " + final, "#ffd700");
  }
  e.hp -= final;
  e.flash = 140;
  SFX.hit();
  if (e.hp <= 0) killEnemy(g, e);
}

function killEnemy(g: GameState, e: Enemy) {
  if (e.dead) return;
  e.dead = true;
  const meta = loadMeta();
  const m = (meta.monster[e.type] = meta.monster[e.type] || { k: 0, d: 0, t: 0, seen: true });
  m.k += 1;
  meta.totalKills++;
  saveMeta(meta);
  g.kills++;
  g.combo++;
  g.comboT = 2500;
  const col =
    { slime: "#ff5e6b", bat: "#8a5cf5", spitter: "#c86bff", imp: "#ff5e3c", ghost: "#bfe8ff", sniper: "#8fa3c8", boar: "#a0673c" }[e.type] || "#ff5e6b";
  burst(g, e.x, e.y, col, 18, 2.6);
  const cv2 = Math.round(e.coins * coinMult());
  spawnCoin(g, e.x, e.y, Math.max(1, Math.round(cv2 / 2)));
  g.score += 10 * (1 + g.combo * 0.1);
  SFX.kill();
}

function hurtPlayer(g: GameState, dmg: number) {
  if (g.inv > 0 || g.over) return;
  if (g.starT > 0 || g.domeT > 0) return;
  const meta = loadMeta();
  meta.playMs += 0;
  g.hp -= dmg;
  g.inv = 800;
  g.combo = 0;
  shake(g, 6, 220);
  burst(g, headPx(g), headPy(g), "#ff2d55", 12, 2.2);
  SFX.hurt();
  if (g.hp <= 0) die(g);
}

function die(g: GameState) {
  if (g.over) return;
  g.over = true;
  const meta = loadMeta();
  meta.totalDeaths++;
  meta.playMs += performance.now() - g.runStart;
  saveMeta(meta);
  burst(g, headPx(g), headPy(g), g.skin.cols[0], 40, 3.5);
  shake(g, 12, 500);
  SFX.over();
}

// ---------- атака игрока ----------
function attack(g: GameState) {
  if (g.atkCd > 0 || g.over || g.paused) return;
  const w = g.wpn;
  g.atkCd = atkCdOf(w);
  const a = aimAngle(g);
  if (w.kind === "melee") {
    g.swings.push({
      x: headPx(g),
      y: headPy(g),
      a,
      range: w.range * 34,
      arc: 1.9,
      life: 170,
      maxLife: 170,
      color: w.color,
    });
    SFX.slash();
    for (const e of g.enemies) {
      if (e.dead || e.intang) continue;
      const d = dist(headPx(g), headPy(g), e.x, e.y);
      if (d < w.range * 34 + e.r) {
        const ea = angTo(headPx(g), headPy(g), e.x, e.y);
        let da = Math.abs(((ea - a + Math.PI * 3) % TAU) - Math.PI);
        if (da < 1.15) hitEnemy(g, e, attackDmg(w.dmg));
      }
    }
    if (g.boss && !g.boss.dead) {
      const d = dist(headPx(g), headPy(g), g.boss.x, g.boss.y);
      if (d < w.range * 34 + g.boss.r) hurtBoss(g, g.boss, Math.min(attackDmg(w.dmg), 7));
    }
  } else {
    g.pshots.push({
      x: headPx(g),
      y: headPy(g),
      a,
      spd: 0.55,
      life: 900,
      dmg: attackDmg(w.dmg),
      color: w.color,
      r: 5,
      t: 0,
      foe: false,
    });
    SFX.shoot();
  }
}

function aimAngle(g: GameState): number {
  if (performance.now() - g.mouseT < 2500) {
    const d = dist(headPx(g), headPy(g), g.mouseX, g.mouseY);
    if (d > 20) return angTo(headPx(g), headPy(g), g.mouseX, g.mouseY);
  }
  return g.ang;
}

function hurtBoss(g: GameState, b: any, dmg: number) {
  if (b.dead) return;
  b.hp -= dmg;
  b.flash = 140;
  SFX.hit();
  const meta = loadMeta();
  const m = (meta.monster[b.type] = meta.monster[b.type] || { k: 0, d: 0, t: 0, seen: true });
  m.d += dmg;
  saveMeta(meta);
  if (b.hp <= 0) bossDead(g, b);
}

function bossDead(g: GameState, b: any) {
  b.dead = true;
  const meta = loadMeta();
  meta.bosses++;
  meta.totalCoins += 50;
  const m = (meta.monster[b.type] = meta.monster[b.type] || { k: 0, d: 0, t: 0, seen: true });
  m.k += 1;
  saveMeta(meta);
  g.coins += 50;
  g.score += b.type === "king" ? 1500 : 3000;
  burst(g, b.x, b.y, "#ffd700", 50, 4);
  shake(g, 16, 700);
  SFX.win();
  g.boss = null;
  const c = emptyCell(g);
  g.portal = { x: c.x, y: c.y };
  g.portalOpen = true;
}

// ---------- способности (КД) ----------
function useDash(g: GameState) {
  if (g.dashCd > 0 || g.over || g.paused) return;
  g.dashT = 150;
  g.dashStep = 0;
  g.dashCd = g.ability.id === "dash" ? g.ability.cd : 2200;
  g.inv = Math.max(g.inv, 350);
  SFX.dash();
}
function useAbility(g: GameState) {
  if (g.abCd > 0 || g.over || g.paused) return;
  const ab = g.ability;
  if (ab.id === "dash") {
    useDash(g);
    return;
  }
  g.abCd = ab.cd;
  if (ab.id === "nova") {
    const R = 2.5 * 34;
    burst(g, headPx(g), headPy(g), "#ffd700", 26, 3);
    shake(g, 8, 200);
    SFX.nova();
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (dist(headPx(g), headPy(g), e.x, e.y) < R + e.r) {
        const ka = angTo(headPx(g), headPy(g), e.x, e.y);
        e.x += Math.cos(ka) * 30;
        e.y += Math.sin(ka) * 30;
        hitEnemy(g, e, 3);
      }
    }
    if (g.boss && !g.boss.dead && dist(headPx(g), headPy(g), g.boss.x, g.boss.y) < R + g.boss.r)
      hurtBoss(g, g.boss, 3);
    g.shots = [];
  } else if (ab.id === "dome") {
    g.domeT = 2000;
    SFX.dome();
  }
}

// ---------- движение змейки ----------
function queueDir(g: GameState, x: number, y: number) {
  const last = g.dirQ.length ? g.dirQ[g.dirQ.length - 1] : g.dir;
  if (x === -last.x && y === -last.y) return;
  if (x === last.x && y === last.y) return;
  if (g.dirQ.length < 3) g.dirQ.push({ x, y });
}

function step(g: GameState) {
  while (g.dirQ.length) {
    const d = g.dirQ.shift()!;
    if (!(d.x === -g.dir.x && d.y === -g.dir.y)) {
      g.dir = d;
      break;
    }
  }
  const h = g.snake[0];
  const nx = h.x + g.dir.x;
  const ny = h.y + g.dir.y;
  if (nx < 0 || ny < 0 || nx >= g.COLS || ny >= g.ROWS) {
    hurtPlayer(g, 9999);
    return;
  }
  for (let i = 0; i < g.snake.length - 1; i++) {
    if (g.snake[i].x === nx && g.snake[i].y === ny) {
      hurtPlayer(g, 9999);
      return;
    }
  }
  for (const s of g.snake) {
    s.px = s.x;
    s.py = s.y;
  }
  g.snake.unshift({ x: nx, y: ny, px: h.x, py: h.y });
  const willGrow = g.grow > 0;
  if (willGrow) {
    g.grow--;
    onGrow(g);
  } else g.snake.pop();
  g.len = g.snake.length;
  g.ang = Math.atan2(g.dir.y, g.dir.x);
}

function onGrow(g: GameState) {
  const tier = Math.floor((g.len - 4) / 5);
  if (tier > g.lastBuffTier) {
    g.lastBuffTier = tier;
    const keys = ["dmg", "aspd", "spd", "coins"] as const;
    const k = keys[Math.floor(g.rng() * keys.length)];
    g.buffs[k]++;
    g.hp = Math.min(g.maxHp, g.hp + 4);
    addDmgNum(g, headPx(g), headPy(g), "+1 " + k.toUpperCase() + " · +4❤", "#7bff7f");
    SFX.gold();
  }
  const meta = loadMeta();
  if (g.len > meta.bestLen) {
    meta.bestLen = g.len;
    saveMeta(meta);
  }
}

function dashStepOnce(g: GameState) {
  const h = g.snake[0];
  const nx = h.x + g.dir.x;
  const ny = h.y + g.dir.y;
  if (nx < 0 || ny < 0 || nx >= g.COLS || ny >= g.ROWS) return;
  for (const s of g.snake) {
    s.px = s.x;
    s.py = s.y;
  }
  g.snake.unshift({ x: nx, y: ny, px: h.x, py: h.y });
  g.snake.pop();
  burst(g, cx(g, nx), cy(g, ny), "#4de3ff", 4, 1.4);
}

// ---------- поедание ----------
function eatFruit(g: GameState, d: Drop) {
  const f = d.fruit!;
  g.fruitsRun++;
  g.eaten++;
  const meta = loadMeta();
  meta.totalFruits++;
  saveMeta(meta);
  if (f.id === "apple") { g.grow += 1; }
  else if (f.id === "plum") { g.grow += 1; g.eaten++; }
  else if (f.id === "gold") { g.grow += 2; g.hp = Math.min(g.maxHp, g.hp + 10); }
  else if (f.id === "cherry") { const cv = Math.round(6 * coinMult()); g.coins += cv; meta.totalCoins += cv; spawnCoin(g, headPx(g), headPy(g), 3); }
  else if (f.id === "pepper") { g.fireT = 10000; }
  else if (f.id === "banana") { g.banT = 10000; }
  else if (f.id === "star") { g.starT = 3000; }
  SFX.eat();
  addDmgNum(g, headPx(g), headPy(g), f.name, f.glow);
  if (g.eaten >= g.goal && !g.portal && g.mode === "floor") {
    const c = emptyCell(g);
    g.portal = { x: c.x, y: c.y };
    g.portalOpen = true;
    SFX.wave();
  }
}

// ---------- главный апдейт ----------
function update(g: GameState, dt: number) {
  if (g.paused || g.over) return;
  // кулдауны
  g.atkCd = Math.max(0, g.atkCd - dt);
  g.dashCd = Math.max(0, g.dashCd - dt);
  g.abCd = Math.max(0, g.abCd - dt);
  g.inv = Math.max(0, g.inv - dt);
  g.domeT = Math.max(0, g.domeT - dt);
  g.fireT = Math.max(0, g.fireT - dt);
  g.banT = Math.max(0, g.banT - dt);
  g.starT = Math.max(0, g.starT - dt);
  g.comboT = Math.max(0, g.comboT - dt);
  if (g.comboT <= 0) g.combo = 0;
  g.shakeT = Math.max(0, g.shakeT - dt);
  g.rageT += dt;

  // движение змейки
  g.acc += dt;
  const tm = tickMs();
  let guard = 0;
  while (g.acc >= tm && guard++ < 6) {
    g.acc -= tm;
    step(g);
    if (g.over) return;
  }
  if (g.dashT > 0) {
    g.dashT -= dt;
    g.dashStep -= dt;
    let g2 = 0;
    while (g.dashStep <= 0 && g2++ < 4) {
      dashStepOnce(g);
      g.dashStep += 48;
    }
  }

  // спавн врагов
  if (g.mode === "floor") {
    g.spawnT -= dt;
    const d = DIFFS[loadMeta().diff] || DIFFS[1];
    const maxE = clamp(Math.round((4 + Math.ceil(g.stage * 0.8)) * d.spawn), 3, 16);
    if (g.spawnT <= 0 && g.enemies.filter((e) => !e.dead).length < maxE) {
      g.spawnT = Math.max(1300, 4200 - g.stage * 280) / d.spawn;
      const pool = STAGE_POOL[clamp(g.stage, 1, 10)] || ["slime"];
      spawnEnemy(g, pool[Math.floor(g.rng() * pool.length)], g.rng() < 0.06 + g.stage * 0.02);
    }
    g.waveT -= dt;
    if (g.waveT <= 0) {
      g.waveT = Math.max(18000, 25000 - g.stage * 700);
      spawnWave(g, 2 + Math.floor(g.stage / 2));
      SFX.wave();
    }
    // докидываем фрукты, если мало
    if (g.drops.filter((dr) => dr.kind === "fruit").length < 3 && Math.random() < 0.02) spawnFruit(g);
  }

  // враги
  for (const e of g.enemies) if (!e.dead) updEnemy(g, e, dt);
  g.enemies = g.enemies.filter((e) => !e.dead);

  // босс
  if (g.boss && !g.boss.dead) updBoss(g, g.boss, dt);

  // вражеские снаряды
  for (let i = g.shots.length - 1; i >= 0; i--) {
    const s = g.shots[i];
    s.x += Math.cos(s.a) * s.spd * dt;
    s.y += Math.sin(s.a) * s.spd * dt;
    s.life -= dt;
    s.t += dt;
    if (s.life <= 0 || s.x < g.OX - 30 || s.y < g.OY - 30 || s.x > g.OX + g.COLS * 34 + 30 || s.y > g.OY + g.ROWS * 34 + 30) {
      g.shots.splice(i, 1);
      continue;
    }
    if (g.domeT > 0 && dist(s.x, s.y, headPx(g), headPy(g)) < 95) {
      burst(g, s.x, s.y, "#7df3ff", 5, 1.2);
      g.shots.splice(i, 1);
      continue;
    }
    if (dist(s.x, s.y, headPx(g), headPy(g)) < 14 + s.r) {
      g.shots.splice(i, 1);
      hurtPlayer(g, s.dmg);
    }
  }

  // пули игрока
  for (let i = g.pshots.length - 1; i >= 0; i--) {
    const p = g.pshots[i];
    p.x += Math.cos(p.a) * p.spd * dt;
    p.y += Math.sin(p.a) * p.spd * dt;
    p.life -= dt;
    p.t += dt;
    if (p.life <= 0 || p.x < g.OX - 30 || p.y < g.OY - 30 || p.x > g.OX + g.COLS * 34 + 30 || p.y > g.OY + g.ROWS * 34 + 30) {
      g.pshots.splice(i, 1);
      continue;
    }
    let hit = false;
    for (const e of g.enemies) {
      if (e.dead || e.intang) continue;
      if (dist(p.x, p.y, e.x, e.y) < e.r + p.r) {
        hitEnemy(g, e, p.dmg);
        hit = true;
        break;
      }
    }
    if (!hit && g.boss && !g.boss.dead && dist(p.x, p.y, g.boss.x, g.boss.y) < g.boss.r + p.r) {
      hurtBoss(g, g.boss, Math.min(p.dmg, 7));
      hit = true;
    }
    if (hit) {
      burst(g, p.x, p.y, p.color, 6, 1.6);
      g.pshots.splice(i, 1);
    }
  }

  // дропы (магнит монет)
  for (let i = g.drops.length - 1; i >= 0; i--) {
    const d = g.drops[i];
    d.t += dt;
    const px = cx(g, d.x);
    const py = cy(g, d.y);
    if (d.kind === "coin") {
      d.x += d.vx * dt * 0.02;
      d.y += d.vy * dt * 0.02;
      const dpx = d.x;
      const dpy = d.y;
      const dd = dist(headPx(g), headPy(g), dpx, dpy);
      if (dd < 90) {
        d.x += ((headPx(g) - dpx) / dd) * 0.25 * dt * 0.06;
        d.y += ((headPy(g) - dpy) / dd) * 0.25 * dt * 0.06;
      }
      if (dd < 22) {
        g.coins += 1;
        g.score += 2;
        SFX.gold();
        g.drops.splice(i, 1);
        continue;
      }
    } else if (d.kind === "fruit") {
      if (g.snake[0].x === d.x && g.snake[0].y === d.y) {
        eatFruit(g, d);
        g.drops.splice(i, 1);
        continue;
      }
    }
  }

  // частицы
  for (let i = g.parts.length - 1; i >= 0; i--) {
    const p = g.parts[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.0006 * dt;
    p.life -= dt;
    if (p.life <= 0) g.parts.splice(i, 1);
  }

  // слэши
  for (let i = g.swings.length - 1; i >= 0; i--) {
    g.swings[i].life -= dt;
    if (g.swings[i].life <= 0) g.swings.splice(i, 1);
  }

  // портал
  if (g.portal && g.portalOpen && g.snake[0].x === g.portal.x && g.snake[0].y === g.portal.y) {
    floorCleared(g);
  }
}

function floorCleared(g: GameState) {
  if (g.stage >= 10) {
    winGame(g);
    return;
  }
  g.hp = Math.min(g.maxHp, g.hp + Math.round(g.maxHp * 0.25));
  startFloor(g, g.stage + 1);
}

function winGame(g: GameState) {
  if (g.over) return;
  g.over = true;
  g.won = true;
  const meta = loadMeta();
  meta.wins++;
  meta.playMs += performance.now() - g.runStart;
  if (g.stage > meta.bestStage) meta.bestStage = g.stage;
  saveMeta(meta);
  SFX.win();
}

// ---------- ИИ врагов ----------
function updEnemy(g: GameState, e: Enemy, dt: number) {
  e.t += dt;
  e.flash = Math.max(0, e.flash - dt);
  const rage = g.rageT > 60000 ? 1.15 : 1;
  const hx = headPx(g);
  const hy = headPy(g);
  const d = dist(e.x, e.y, hx, hy);
  const a = angTo(e.x, e.y, hx, hy);
  const mv = (ang: number, mult: number) => {
    e.x += Math.cos(ang) * e.spd * mult * rage * dt;
    e.y += Math.sin(ang) * e.spd * mult * rage * dt;
  };

  switch (e.ai) {
    case "stalk":
      mv(a, 1);
      break;
    case "fly": {
      const wob = Math.sin(e.t / 150 + e.seed) * 0.8;
      mv(a + wob, 1);
      break;
    }
    case "spit": {
      if (d > 290) mv(a, 1);
      else if (d < 180) mv(a + Math.PI, 1);
      else mv(a + Math.PI / 2, 0.6);
      e.shootT -= dt * rage;
      if (e.shootT <= 0 && d < 420) {
        e.shootT = 2400;
        g.shots.push({ x: e.x, y: e.y, a, spd: 0.22, life: 3500, dmg: 8, color: "#c86bff", r: 6, t: 0, foe: true });
      }
      break;
    }
    case "dash": {
      e.timer -= dt * rage;
      if (e.state === "stalk") {
        mv(a, 0.7);
        if (e.timer <= 0) { e.state = "wind"; e.timer = 450; }
      } else if (e.state === "wind") {
        if (e.timer <= 0) {
          e.state = "dash";
          e.timer = 320;
          e.dashVx = Math.cos(a) * 0.62;
          e.dashVy = Math.sin(a) * 0.62;
        }
      } else if (e.state === "dash") {
        e.x += e.dashVx * rage * dt;
        e.y += e.dashVy * rage * dt;
        if (e.timer <= 0) { e.state = "rest"; e.timer = 600; }
      } else if (e.state === "rest") {
        if (e.timer <= 0) { e.state = "stalk"; e.timer = 700 + Math.random() * 500; }
      }
      break;
    }
    case "phase": {
      const cyc = e.t % 3000;
      e.intang = cyc > 1800;
      if (!e.intang) mv(a, 1);
      break;
    }
    case "snipe": {
      if (d > 320) mv(a, 1);
      else if (d < 200) mv(a + Math.PI, 1);
      e.aimT += dt * rage;
      if (!e.locked && e.aimT > 1500) {
        e.locked = true;
        e.aimT = 0;
        e.fired = false;
        e.laserA = a;
      }
      if (e.locked) {
        if (e.aimT >= 1000 && !e.fired) {
          e.fired = true;
          g.shots.push({ x: e.x, y: e.y, a: e.laserA, spd: 0.5, life: 2500, dmg: 12, color: "#ff2d55", r: 5, t: 0, foe: true });
          SFX.shoot();
        }
        if (e.aimT > 2300) {
          e.locked = false;
          e.aimT = 0;
        }
      }
      break;
    }
    case "charge": {
      e.timer -= dt * rage;
      if (e.state === "stalk") {
        mv(a, 1);
        const aligned = Math.abs(e.x - hx) < 40 || Math.abs(e.y - hy) < 40;
        if (e.timer <= 0 && d < 320 && aligned) { e.state = "wind"; e.timer = 1000; }
      } else if (e.state === "wind") {
        e.x += Math.sin(e.t / 30) * 0.5;
        if (e.timer <= 0) {
          e.state = "dash";
          e.timer = 500;
          e.dashVx = Math.cos(a) * 0.5;
          e.dashVy = Math.sin(a) * 0.5;
        }
      } else if (e.state === "dash") {
        e.x += e.dashVx * rage * dt * 1.4;
        e.y += e.dashVy * rage * dt * 1.4;
        if (e.timer <= 0) { e.state = "rest"; e.timer = 800; }
      } else if (e.state === "rest") {
        if (e.timer <= 0) { e.state = "stalk"; e.timer = 1200; }
      }
      break;
    }
  }

  e.x = clamp(e.x, g.OX + 8, g.OX + g.COLS * 34 - 8);
  e.y = clamp(e.y, g.OY + 8, g.OY + g.ROWS * 34 - 8);

  // контакт
  if (!e.intang && d < e.r + 13) {
    hurtPlayer(g, e.dmg);
    const meta = loadMeta();
    const m = (meta.monster[e.type] = meta.monster[e.type] || { k: 0, d: 0, t: 0, seen: true });
    m.t += e.dmg;
    saveMeta(meta);
    if (g.skin.id === "lava" && e.flash <= 0) hitEnemy(g, e, 3);
  }
}

// ---------- босс ----------
function updBoss(g: GameState, b: any, dt: number) {
  b.t += dt;
  b.flash = Math.max(0, b.flash - dt);
  const frac = b.hp / b.maxHp;
  const np = b.type === "king" ? (frac > 0.5 ? 1 : frac > 0.25 ? 2 : 3) : frac > 0.66 ? 1 : frac > 0.33 ? 2 : 3;
  if (np > b.phase) {
    b.phase = np;
    SFX.wave();
  }
  const hx = headPx(g);
  const hy = headPy(g);
  const d = dist(b.x, b.y, hx, hy);
  const a = angTo(b.x, b.y, hx, hy);
  const king = b.type === "king";

  if (king) {
    // Король: медленный, кольцевые залпы
    if (d > 150) {
      b.x += Math.cos(a) * 0.03 * (1 + 0.2 * (b.phase - 1)) * dt;
      b.y += Math.sin(a) * 0.03 * (1 + 0.2 * (b.phase - 1)) * dt;
    }
    b.atkCd -= dt;
    if (b.atkCd <= 0) {
      b.atkCd = Math.max(1400, 2600 - b.phase * 400);
      const n = 8 + b.phase * 4;
      for (let i = 0; i < n; i++) {
        g.shots.push({
          x: b.x, y: b.y,
          a: (i / n) * TAU + b.spA,
          spd: 0.2, life: 4000, dmg: Math.round(b.dmg * 0.6), color: "#ff2d78", r: 6, t: 0, foe: true,
        });
      }
      b.spA += 0.3;
      SFX.shoot();
    }
  } else {
    // Уроборос: движется по эллипсу
    const asp = [0.00075, 0.001, 0.0016][b.phase - 1];
    b.ang += asp * dt;
    const R = Math.min(g.W, g.H) * 0.3;
    if (b.phase < 3) {
      b.x = g.W / 2 + Math.cos(b.ang) * R;
      b.y = g.H / 2 + Math.sin(b.ang) * R * 0.8;
    } else {
      b.x = g.W / 2 + Math.cos(b.ang) * R;
      b.y = g.H / 2 + Math.sin(b.ang * 2) * R * 0.85;
    }
    b.atkCd -= dt;
    if (b.atkCd <= 0) {
      b.atkCd = Math.max(900, 1800 - b.phase * 300);
      const n = 3;
      for (let i = 0; i < n; i++) {
        g.shots.push({
          x: b.x, y: b.y,
          a: a + (i - (n - 1) / 2) * 0.25,
          spd: 0.26, life: 3000, dmg: Math.round(b.dmg * 0.5), color: "#ffb03c", r: 6, t: 0, foe: true,
        });
      }
      SFX.shoot();
    }
  }

  b.x = clamp(b.x, g.OX + b.r, g.OX + g.COLS * 34 - b.r);
  b.y = clamp(b.y, g.OY + b.r, g.OY + g.ROWS * 34 - b.r);
  if (d < b.r + 13) hurtPlayer(g, b.dmg);
}

// ---------- отрисовка ----------
function segPos(g: GameState, s: Seg, alpha: number) {
  return { x: lerp(s.px, s.x, alpha) * 34 + g.OX + 17, y: lerp(s.py, s.y, alpha) * 34 + g.OY + 17 };
}

function render(ctx: CanvasRenderingContext2D, g: GameState, now: number) {
  const { W, H } = g;
  const th = g.theme;
  ctx.save();
  if (g.shakeT > 0) {
    ctx.translate((Math.random() - 0.5) * g.shakePow, (Math.random() - 0.5) * g.shakePow);
  }
  // фон
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, th.bg1);
  bg.addColorStop(1, th.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(-20, -20, W + 40, H + 40);
  // шахматка
  ctx.fillStyle = th.check;
  for (let x = 0; x < g.COLS; x++)
    for (let y = 0; y < g.ROWS; y++)
      if ((x + y) % 2 === 0) ctx.fillRect(g.OX + x * 34, g.OY + y * 34, 34, 34);
  // стены
  ctx.strokeStyle = th.wall + "8c";
  ctx.lineWidth = 4;
  ctx.strokeRect(g.OX, g.OY, g.COLS * 34, g.ROWS * 34);
  ctx.strokeStyle = th.wall + "26";
  ctx.lineWidth = 10;
  ctx.strokeRect(g.OX - 5, g.OY - 5, g.COLS * 34 + 10, g.ROWS * 34 + 10);

  const alpha = clamp(g.acc / tickMs(), 0, 1);

  // дропы
  for (const d of g.drops) {
    if (d.kind === "fruit" && d.fruit) {
      const x = cx(g, d.x);
      const y = cy(g, d.y) + Math.sin(now / 300 + d.seed) * 3;
      const pu = 0.16 + 0.07 * (1 + Math.sin(now / 260 + d.seed));
      ctx.fillStyle = d.fruit.glow + "2e";
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(5,12,24,0.85)";
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = d.fruit.glow + "d9";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, TAU);
      ctx.stroke();
      ctx.font = "17px serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(d.fruit.icon, x, y + 1);
    } else if (d.kind === "coin") {
      const y = d.y + Math.sin(now / 250 + d.seed) * 3;
      ctx.fillStyle = "#ffd700";
      ctx.strokeStyle = "#a06e00";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(d.x, y, 7, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }

  // портал
  if (g.portal && g.portalOpen) {
    const x = cx(g, g.portal.x);
    const y = cy(g, g.portal.y);
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = "#4de3ff";
    ctx.shadowBlur = 25;
    ctx.strokeStyle = "#4de3ff";
    ctx.lineWidth = 3;
    ctx.rotate(now / 300);
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, TAU);
    ctx.stroke();
    ctx.rotate(-now / 150);
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // враги
  for (const e of g.enemies) if (!e.dead) drawEnemy(ctx, g, e, now);
  // босс
  if (g.boss && !g.boss.dead) drawBoss(ctx, g, g.boss, now);

  // змейка
  drawSnake(ctx, g, now, alpha);

  // пули
  for (const s of g.shots) {
    ctx.shadowColor = s.color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * 0.4, 0, TAU);
    ctx.fill();
  }
  for (const p of g.pshots) {
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - Math.cos(p.a) * 24, p.y - Math.sin(p.a) * 24);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // слэши
  for (const sw of g.swings) {
    const e = 1 - sw.life / sw.maxLife;
    const ease = 1 - Math.pow(1 - e, 3);
    ctx.strokeStyle = sw.color;
    ctx.lineWidth = 8 - 6 * ease;
    ctx.globalAlpha = 1 - ease;
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.range * (0.45 + 0.55 * ease), sw.a - sw.arc / 2, sw.a + sw.arc / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // купол
  if (g.domeT > 0) {
    ctx.strokeStyle = "rgba(125,243,255," + (0.5 + 0.2 * Math.sin(now / 120)) + ")";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(headPx(g), headPy(g), 95, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = "rgba(125,243,255,0.06)";
    ctx.beginPath();
    ctx.arc(headPx(g), headPy(g), 95, 0, TAU);
    ctx.fill();
  }

  // частицы
  for (const p of g.parts) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    if ((p as any).txt) {
      ctx.font = "700 14px 'Rubik',sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = p.color;
      ctx.fillText((p as any).txt, p.x, p.y);
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // виньетка
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = vg;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  ctx.restore();

  drawHUD(ctx, g, now);
}

function drawEnemy(ctx: CanvasRenderingContext2D, g: GameState, e: Enemy, now: number) {
  const t = e.t;
  ctx.save();
  if (e.ai === "phase" && e.intang) ctx.globalAlpha = 0.3;
  // тень
  ctx.fillStyle = "rgba(0,0,0,.3)";
  ctx.beginPath();
  ctx.ellipse(e.x, e.y + e.r * 0.85, e.r * 0.95, e.r * 0.3, 0, 0, TAU);
  ctx.fill();
  const cols: Record<string, string> = {
    slime: "#ff5e6b", bat: "#8a5cf5", spitter: "#8a5cf5", imp: "#ff5e3c",
    ghost: "#bfe8ff", sniper: "#33415c", boar: "#a0673c",
  };
  const col = cols[e.type] || "#ff5e6b";
  const sy = 1 + 0.14 * Math.sin(t / 140 + e.seed);
  ctx.translate(e.x, e.y);
  ctx.scale(1 / sy, sy);
  if (e.flash > 0) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(0, 0, e.r, 0, TAU);
    ctx.fill();
  } else {
    ctx.fillStyle = col;
    ctx.strokeStyle = "rgba(0,0,0,.45)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, e.r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // блик
    ctx.fillStyle = "rgba(255,255,255,.3)";
    ctx.beginPath();
    ctx.ellipse(-e.r * 0.3, -e.r * 0.35, e.r * 0.32, e.r * 0.18, -0.5, 0, TAU);
    ctx.fill();
    // глаза
    const hx = headPx(g), hy = headPy(g);
    const la = angTo(0, 0, hx - e.x, hy - e.y);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(Math.cos(la + 2.4) * e.r * 0.4, Math.sin(la + 2.4) * e.r * 0.4 - 2, e.r * 0.24, 0, TAU);
    ctx.arc(Math.cos(la - 2.4) * e.r * 0.4, Math.sin(la - 2.4) * e.r * 0.4 - 2, e.r * 0.24, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#17121f";
    ctx.beginPath();
    ctx.arc(Math.cos(la + 2.4) * e.r * 0.4 + Math.cos(la) * 2, Math.sin(la + 2.4) * e.r * 0.4 - 2 + Math.sin(la) * 2, e.r * 0.12, 0, TAU);
    ctx.arc(Math.cos(la - 2.4) * e.r * 0.4 + Math.cos(la) * 2, Math.sin(la - 2.4) * e.r * 0.4 - 2 + Math.sin(la) * 2, e.r * 0.12, 0, TAU);
    ctx.fill();
  }
  // лазер снайпера
  if (e.type === "sniper" && e.locked && e.aimT < 1000) {
    ctx.strokeStyle = "rgba(255,45,85,0.5)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(e.laserA) * 700, Math.sin(e.laserA) * 700);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  // HP-бар
  if (e.hp < e.maxHp) {
    const w = e.r * 2;
    ctx.fillStyle = "rgba(0,0,0,.6)";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w, 5);
    ctx.fillStyle = e.elite ? "#ffd700" : "#3cc95f";
    ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w * clamp(e.hp / e.maxHp, 0, 1), 5);
  }
  if (e.elite) {
    ctx.strokeStyle = "#ffd700";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.rotate(now / 400);
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r + 6, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(-now / 400);
  }
}

function drawBoss(ctx: CanvasRenderingContext2D, g: GameState, b: any, now: number) {
  const king = b.type === "king";
  const col = king ? "#ff2d78" : b.phase === 3 ? "#ff5e3c" : "#ffd700";
  ctx.save();
  ctx.translate(b.x, b.y);
  const sy = 1 + 0.1 * Math.sin(b.t / 200);
  ctx.scale(1 / sy, sy);
  ctx.shadowColor = col;
  ctx.shadowBlur = 30;
  ctx.fillStyle = col;
  ctx.strokeStyle = "rgba(0,0,0,.5)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, b.r, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,.25)";
  ctx.beginPath();
  ctx.ellipse(-b.r * 0.3, -b.r * 0.35, b.r * 0.4, b.r * 0.2, -0.5, 0, TAU);
  ctx.fill();
  if (king) {
    // корона
    ctx.fillStyle = "#ffd700";
    ctx.strokeStyle = "#8a6a10";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-b.r * 0.6, -b.r * 0.75);
    for (let i = 0; i < 7; i++) {
      ctx.lineTo(-b.r * 0.6 + (i + 0.5) * (b.r * 1.2 / 7), -b.r * 1.25);
      ctx.lineTo(-b.r * 0.6 + (i + 1) * (b.r * 1.2 / 7), -b.r * 0.75);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // глаза Уробороса
    ctx.fillStyle = "#4d3d00";
    ctx.beginPath();
    ctx.arc(-b.r * 0.3, -b.r * 0.15, 5, 0, TAU);
    ctx.arc(b.r * 0.3, -b.r * 0.15, 5, 0, TAU);
    ctx.fill();
  }
  if (b.flash > 0) {
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawSnake(ctx: CanvasRenderingContext2D, g: GameState, now: number, alpha: number) {
  const sk = g.skin;
  ctx.save();
  if (g.inv > 0 && Math.floor(now / 100) % 2 === 0) ctx.globalAlpha = 0.35;
  if (g.starT > 0) {
    ctx.shadowColor = "#ffd700";
    ctx.shadowBlur = 16;
  } else if (g.banT > 0) {
    ctx.shadowColor = "#4de3ff";
    ctx.shadowBlur = 14;
  }
  const n = g.snake.length;
  const pts = g.snake.map((s) => segPos(g, s, alpha));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // контур
  ctx.strokeStyle = "rgba(6,4,12,.55)";
  for (let i = n - 1; i > 0; i--) {
    ctx.lineWidth = 34 * 0.82 * (1 - i / (n * 4)) + 5;
    ctx.beginPath();
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i - 1].x, pts[i - 1].y);
    ctx.stroke();
  }
  // тело
  for (let i = n - 1; i > 0; i--) {
    ctx.strokeStyle = sk.cols[Math.floor(i / 3) % 3];
    ctx.lineWidth = 34 * 0.8 * (1 - i / (n * 4));
    ctx.beginPath();
    ctx.moveTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i - 1].x, pts[i - 1].y);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  // блики
  for (let i = n - 1; i > 0; i--) {
    if (i % 3 === 1) {
      ctx.fillStyle = "rgba(255,255,255,.22)";
      ctx.beginPath();
      ctx.arc(pts[i].x - 4, pts[i].y - 5, 3.4, 0, TAU);
      ctx.fill();
    }
  }
  // голова
  const hp0 = pts[0];
  const a = g.ang;
  ctx.save();
  ctx.translate(hp0.x, hp0.y);
  ctx.rotate(a);
  const hg = ctx.createLinearGradient(0, -17, 0, 17);
  hg.addColorStop(0, sk.cols[0]);
  hg.addColorStop(1, sk.cols[1]);
  ctx.fillStyle = sk.cols[1];
  ctx.strokeStyle = "rgba(6,4,12,.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(7, 0, 10, 10, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.ellipse(-2, 0, 14, 13, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = sk.cols[2];
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 5 - 2, -11);
    ctx.lineTo(i * 5, -17 + Math.abs(i) * 2);
    ctx.lineTo(i * 5 + 2, -11);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,.3)";
  ctx.beginPath();
  ctx.ellipse(-4, -6, 6, 3, -0.4, 0, TAU);
  ctx.fill();
  ctx.restore();
  // глаза
  const eo = 6;
  const perp = a + Math.PI / 2;
  for (const sd of [-1, 1]) {
    const ex = hp0.x + Math.cos(a) * eo * 0.95 + Math.cos(perp) * eo * sd;
    const ey = hp0.y + Math.sin(a) * eo * 0.95 + Math.sin(perp) * eo * sd;
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "rgba(6,4,12,.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 5, 4.4, a, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = sk.eye;
    ctx.beginPath();
    ctx.arc(ex + Math.cos(a) * 2, ey + Math.sin(a) * 2, 2.4, 0, TAU);
    ctx.fill();
  }
  // язык
  if (now % 700 < 210) {
    ctx.strokeStyle = g.fireT > 0 ? "#ff7a3c" : "#ff2d78";
    ctx.lineWidth = g.fireT > 0 ? 4 : 2.4;
    ctx.lineCap = "round";
    const tx = hp0.x + Math.cos(a) * 18;
    const ty = hp0.y + Math.sin(a) * 18;
    const tx2 = hp0.x + Math.cos(a) * 27;
    const ty2 = hp0.y + Math.sin(a) * 27;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx2, ty2);
    ctx.moveTo(tx2, ty2);
    ctx.lineTo(tx2 + Math.cos(a + 0.5) * 6, ty2 + Math.sin(a + 0.5) * 6);
    ctx.moveTo(tx2, ty2);
    ctx.lineTo(tx2 + Math.cos(a - 0.5) * 6, ty2 + Math.sin(a - 0.5) * 6);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- HUD (включая КД-индикаторы) ----------
function drawHUD(ctx: CanvasRenderingContext2D, g: GameState, now: number) {
  const W = g.W;
  ctx.save();
  // HP-бар
  const hpw = 268;
  ctx.fillStyle = "#140a0e";
  ctx.strokeStyle = "#5c1626";
  ctx.lineWidth = 2;
  ctx.fillRect(14, 14, hpw, 25);
  ctx.strokeRect(14, 14, hpw, 25);
  const frac = clamp(g.hp / g.maxHp, 0, 1);
  const hpg = ctx.createLinearGradient(14, 0, 14 + hpw, 0);
  hpg.addColorStop(0, "#a00f2a");
  hpg.addColorStop(0.55, "#ff2d55");
  hpg.addColorStop(1, "#ff7a3c");
  ctx.fillStyle = hpg;
  ctx.fillRect(16, 16, (hpw - 4) * frac, 21);
  ctx.fillStyle = "#fff";
  ctx.font = "700 12px 'Russo One',sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("❤ " + Math.ceil(g.hp) + " / " + g.maxHp, 14 + hpw / 2, 27);

  // баффы
  let bx = 14;
  const bicons: [string, number][] = [
    ["⚔", g.buffs.dmg],
    ["⏩", g.buffs.aspd],
    ["💨", g.buffs.spd],
    ["🪙", g.buffs.coins],
  ];
  ctx.font = "700 12px 'Rubik',sans-serif";
  ctx.textAlign = "left";
  let by = 48;
  for (const [ic, v] of bicons) {
    if (v > 0) {
      ctx.fillStyle = "rgba(8,10,20,.82)";
      ctx.strokeStyle = "#3a3f55";
      ctx.fillRect(bx, by, 44, 24);
      ctx.strokeRect(bx, by, 44, 24);
      ctx.fillStyle = "#ffe9a8";
      ctx.fillText(ic + "×" + v, bx + 6, by + 12);
      bx += 50;
      if (bx > 300) { bx = 14; by += 30; }
    }
  }

  // справа: этаж, монеты, убийства
  ctx.textAlign = "right";
  ctx.font = "700 18px 'Russo One',sans-serif";
  ctx.fillStyle = "#ffd700";
  const stg = g.mode === "boss" ? "БОСС · " + (g.stage === 5 ? "5" : "10") : "ЭТАЖ " + g.stage + "/10";
  ctx.fillText(stg, W - 14, 26);
  ctx.font = "700 14px 'Rubik',sans-serif";
  ctx.fillStyle = "#f4e9c8";
  ctx.fillText("🪙 " + g.coins, W - 14, 50);
  ctx.fillStyle = "#ff9db0";
  ctx.fillText("☠ " + g.kills, W - 14, 70);
  if (g.combo >= 2) {
    ctx.fillStyle = "#ff2d55";
    ctx.font = "700 16px 'Russo One',sans-serif";
    ctx.fillText("×" + g.combo, W - 14, 92);
  }

  // низ-центр: прогресс
  const pw = Math.min(640, W * 0.7);
  const px = (W - pw) / 2;
  const py = g.H - 34;
  ctx.fillStyle = "#0a100c";
  ctx.strokeStyle = g.boss ? "#6d1620" : "#2c4d2c";
  ctx.lineWidth = 2;
  ctx.fillRect(px, py, pw, 20);
  ctx.strokeRect(px, py, pw, 20);
  if (g.boss && !g.boss.dead) {
    const bf = clamp(g.boss.hp / g.boss.maxHp, 0, 1);
    const bg2 = ctx.createLinearGradient(px, 0, px + pw, 0);
    bg2.addColorStop(0, "#6d0a1c");
    bg2.addColorStop(0.55, "#a00f2a");
    bg2.addColorStop(1, "#ff2d55");
    ctx.fillStyle = bg2;
    ctx.fillRect(px + 2, py + 2, (pw - 4) * bf, 16);
    ctx.fillStyle = "#fff";
    ctx.font = "700 11px 'Russo One',sans-serif";
    ctx.textAlign = "center";
    ctx.fillText((g.boss.type === "king" ? "КОРОЛЬ СЛИЗНЕЙ" : "УРОБОРОС") + " · ФАЗА " + g.boss.phase, W / 2, py + 10);
  } else {
    const pf = clamp(g.eaten / Math.max(1, g.goal), 0, 1);
    const fg = ctx.createLinearGradient(px, 0, px + pw, 0);
    fg.addColorStop(0, "#1c7a35");
    fg.addColorStop(0.6, "#3cc95f");
    fg.addColorStop(1, "#a8ff7f");
    ctx.fillStyle = fg;
    ctx.fillRect(px + 2, py + 2, (pw - 4) * pf, 16);
    ctx.fillStyle = "#fff";
    ctx.font = "700 11px 'Russo One',sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(g.portalOpen ? "ПОРТАЛ ОТКРЫТ" : "ФРУКТЫ " + Math.min(g.eaten, g.goal) + " / " + g.goal, W / 2, py + 10);
  }

  // ===== КД-ИНДИКАТОРЫ (круговые) =====
  drawCdRing(ctx, 40, g.H - 90, 26, g.ability.icon, g.ability.cd === 0 ? 0 : g.abCd / g.ability.cd, g.abCd, g.ability.key, "#7a5cff");
  drawCdRing(ctx, 104, g.H - 90, 22, "⚔", g.atkCd / atkCdOf(g.wpn), g.atkCd, "SPACE", "#5f5196");
  drawCdRing(ctx, 160, g.H - 90, 20, "💨", g.dashCd / 2200, g.dashCd, "SHIFT", "#4de3ff");

  // название оружия
  ctx.textAlign = "left";
  ctx.font = "700 11px 'Rubik',sans-serif";
  ctx.fillStyle = "#cbb8ff";
  ctx.fillText(g.wpn.icon + " " + g.wpn.name, 14, g.H - 52);

  ctx.restore();
}

function drawCdRing(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, r: number,
  icon: string,
  frac: number,
  cdLeft: number,
  key: string,
  ringColor: string
) {
  frac = clamp(frac, 0, 1);
  const ready = frac <= 0;
  // подложка
  ctx.fillStyle = "rgba(10,8,24,.85)";
  ctx.strokeStyle = ready ? ringColor : "#3a3550";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.stroke();
  // тёмная доля (оставшийся КД) — рисуется扇тором поверх иконки
  if (!ready) {
    ctx.fillStyle = "rgba(0,0,0,.72)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r - 1, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
    ctx.closePath();
    ctx.fill();
  }
  // дуга готовности
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, r - 3, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - frac));
  ctx.stroke();
  // иконка
  ctx.font = Math.round(r * 0.72) + "px serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.globalAlpha = ready ? 1 : 0.55;
  ctx.fillText(icon, x, y + 1);
  ctx.globalAlpha = 1;
  // подпись: клавиша + секунды
  ctx.font = "700 10px 'Russo One',sans-serif";
  ctx.fillStyle = ready ? "#7dff9e" : "#8f86a8";
  ctx.fillText(ready ? key : (cdLeft / 1000).toFixed(1), x, y + r + 12);
  // вспышка готовности
  if (ready) {
    ctx.strokeStyle = ringColor + "55";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 4 + Math.sin(performance.now() / 200) * 2, 0, TAU);
    ctx.stroke();
  }
}

// ============================================================
//  React-обёртка: канвас + оверлеи меню/паузы/смерти
// ============================================================
type Screen = "menu" | "play" | "pause" | "over" | "win" | "coll" | "alm" | "stats" | "log";

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [screen, setScreen] = useState<Screen>("menu");
  const [, force] = useState(0);
  const [seed, setSeed] = useState(rndSeed());
  const [diff, setDiff] = useState(() => loadMeta().diff);
  const [meta, setMeta] = useState<Meta>(() => loadMeta());
  const [collTab, setCollTab] = useState<"skins" | "wpn" | "ab">("skins");
  const screenRef = useRef<Screen>("menu");
  screenRef.current = screen;

  const rerender = useCallback(() => force((x) => x + 1), []);

  const startRun = useCallback(
    (s: string) => {
      const cv = canvasRef.current;
      if (!cv) return;
      const m = loadMeta();
      m.diff = diff;
      saveMeta(m);
      G = createState(s.length >= 4 ? s : rndSeed(), diff, window.innerWidth, window.innerHeight);
      startFloor(G, 1);
      setScreen("play");
      rerender();
    },
    [diff, rerender]
  );

  // главный цикл
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let lastT = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(50, now - lastT);
      lastT = now;
      cv.width = window.innerWidth;
      cv.height = window.innerHeight;
      if (G) {
        if (G.W !== cv.width || G.H !== cv.height) {
          // ресайз — пересчитываем сетку
          G.W = cv.width;
          G.H = cv.height;
          G.COLS = Math.floor(cv.width / 34);
          G.ROWS = Math.floor(cv.height / 34);
          G.OX = (cv.width - G.COLS * 34) / 2;
          G.OY = (cv.height - G.ROWS * 34) / 2;
        }
        const sc = screenRef.current;
        G.paused = sc !== "play";
        if (sc === "play") update(G, dt);
        render(ctx, G, now);
        if (G.over && sc === "play") {
          setScreen(G.won ? "win" : "over");
          setMeta(loadMeta());
        }
      } else {
        // фоновая сцена меню
        drawMenuBg(ctx, cv.width, cv.height, now);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ввод
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      const c = e.code;
      if (screenRef.current === "menu" && (c === "Enter" || c === "NumpadEnter")) {
        startRun(seed);
        return;
      }
      if (!G) return;
      if (c === "KeyP" || c === "Escape") {
        if (screenRef.current === "play") setScreen("pause");
        else if (screenRef.current === "pause") setScreen("play");
        return;
      }
      if (screenRef.current !== "play") return;
      if (c === "ArrowUp" || c === "KeyW") queueDir(G, 0, -1);
      else if (c === "ArrowDown" || c === "KeyS") queueDir(G, 0, 1);
      else if (c === "ArrowLeft" || c === "KeyA") queueDir(G, -1, 0);
      else if (c === "ArrowRight" || c === "KeyD") queueDir(G, 1, 0);
      else if (c === "Space") { e.preventDefault(); attack(G); }
      else if (c === "ShiftLeft" || c === "ShiftRight" || c === "KeyK") useDash(G);
      else if (c === "KeyQ") useAbility(G);
    };
    const mm = (e: MouseEvent) => {
      if (G) {
        G.mouseX = e.clientX;
        G.mouseY = e.clientY;
        G.mouseT = performance.now();
      }
    };
    const md = (e: MouseEvent) => {
      if (G && screenRef.current === "play" && e.button === 0) attack(G);
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("mousemove", mm);
    window.addEventListener("mousedown", md);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("mousemove", mm);
      window.removeEventListener("mousedown", md);
    };
  }, [seed, startRun]);

  const m = meta;

  return (
    <div style={{ position: "fixed", inset: 0, background: "#060609", overflow: "hidden" }}>
      <canvas ref={canvasRef} style={{ position: "fixed", inset: 0, display: "block", cursor: "crosshair" }} />

      {screen === "menu" && (
        <Overlay>
          <div style={{ textAlign: "center", maxWidth: 760 }}>
            <div style={{ fontFamily: "'Russo One'", fontSize: "clamp(34px,6vw,62px)", color: "#f4e9c8", letterSpacing: 2, textShadow: "0 0 34px rgba(255,170,40,.4),4px 4px 0 #241206" }}>
              SNAKE <span style={{ color: "#ffd700" }}>DUNGEON</span>
              <br />
              <span style={{ color: "#ff2d55" }}>DELUXE</span>
            </div>
            <div style={{ color: "#8f86a8", letterSpacing: 3, textTransform: "uppercase", marginTop: 8, fontSize: 13 }}>
              рогалик-змейка · 10 этажей · 2 босса
            </div>
            <div style={{ margin: "26px 0 10px", display: "flex", gap: 10, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
              <input
                value={seed}
                onChange={(e) => setSeed(e.target.value.toUpperCase().replace(/[^A-Z1-9]/g, "").slice(0, 8))}
                style={{ fontFamily: "'Russo One'", letterSpacing: 3, fontSize: 17, color: "#ffd700", background: "#0b0916", border: "2px solid #57498a", padding: "12px 16px", width: 200, textAlign: "center", textTransform: "uppercase" }}
                placeholder="СИД"
              />
              <Btn onClick={() => setSeed(daySeed())}>СИД ДНЯ</Btn>
              <Btn onClick={() => setSeed(rndSeed())}>СЛУЧАЙНЫЙ</Btn>
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 12, flexWrap: "wrap" }}>
              {DIFFS.map((d, i) => (
                <button
                  key={d.name}
                  onClick={() => { setDiff(i); const mm2 = loadMeta(); mm2.diff = i; saveMeta(mm2); }}
                  style={{
                    fontFamily: "'Russo One'", fontSize: 13, color: diff === i ? "#ffe9a8" : "#c9c2de",
                    background: diff === i ? "linear-gradient(180deg,#5c4810,#2b2008)" : "linear-gradient(180deg,#37305a,#1e1834)",
                    border: "2px solid " + (diff === i ? "#ffd700" : "#5f5196"),
                    padding: "12px 20px", cursor: "pointer", minWidth: 110,
                  }}
                >
                  <span style={{ fontSize: 22 }}>{d.icon}</span>
                  <br />
                  {d.name}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 26 }}>
              <GoldBtn onClick={() => startRun(seed)}>НАЧАТЬ ЗАБЕГ ▶</GoldBtn>
            </div>
            <div style={{ marginTop: 20, display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <Btn onClick={() => setScreen("coll")}>КОЛЛЕКЦИЯ</Btn>
              <Btn onClick={() => setScreen("alm")}>📖 АЛЬМАНАХ</Btn>
              <Btn onClick={() => setScreen("stats")}>СТАТЫ</Btn>
              <Btn onClick={() => setScreen("log")}>ЛОГ</Btn>
            </div>
            <div style={{ marginTop: 22, display: "flex", gap: 22, justifyContent: "center", color: "#8f86a8", fontSize: 13, flexWrap: "wrap" }}>
              <span>забегов: <b style={{ color: "#ffd700" }}>{m.wins + m.totalDeaths}</b></span>
              <span>побед: <b style={{ color: "#ffd700" }}>{m.wins}</b></span>
              <span>убийств: <b style={{ color: "#ffd700" }}>{m.totalKills}</b></span>
              <span>рекорд: <b style={{ color: "#ffd700" }}>{m.bestStage} этаж</b></span>
            </div>
            <div style={{ marginTop: 14, color: "#5c5470", fontSize: 11.5 }}>
              WASD — движение · SPACE — атака · SHIFT — рывок · Q — способность · P — пауза
            </div>
          </div>
        </Overlay>
      )}

      {screen === "pause" && (
        <Overlay>
          <Panel>
            <h2 style={panelTitle}>ПАУЗА</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
              <GoldBtn onClick={() => setScreen("play")}>ПРОДОЛЖИТЬ ▶</GoldBtn>
              <Btn onClick={() => { G = null; setScreen("menu"); setMeta(loadMeta()); }}>В МЕНЮ</Btn>
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "over" && (
        <Overlay>
          <Panel>
            <h2 style={{ ...panelTitle, color: "#ff2d55" }}>ТЫ ПОГИБ</h2>
            <RunStats />
            <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 18, flexWrap: "wrap" }}>
              <GoldBtn onClick={() => startRun(seed)}>ЕЩЁ РАЗ</GoldBtn>
              <Btn onClick={() => { G = null; setScreen("menu"); setMeta(loadMeta()); }}>В МЕНЮ</Btn>
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "win" && (
        <Overlay>
          <Panel>
            <h2 style={{ ...panelTitle, color: "#ffd700" }}>УРОБОРОС ПОВЕРЖЕН</h2>
            <RunStats />
            <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 18, flexWrap: "wrap" }}>
              <GoldBtn onClick={() => startRun(seed)}>ЕЩЁ РАЗ</GoldBtn>
              <Btn onClick={() => { G = null; setScreen("menu"); setMeta(loadMeta()); }}>В МЕНЮ</Btn>
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "coll" && (
        <Overlay>
          <Panel wide>
            <CloseX onClick={() => setScreen("menu")} />
            <h2 style={panelTitle}>КОЛЛЕКЦИЯ</h2>
            <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
              {([["skins", "СКИНЫ"], ["wpn", "ОРУЖИЕ"], ["ab", "СПОСОБНОСТИ"]] as const).map(([id, nm]) => (
                <button
                  key={id}
                  onClick={() => setCollTab(id)}
                  style={{ fontFamily: "'Russo One'", fontSize: 13, padding: "10px 22px", cursor: "pointer", border: "2px solid " + (collTab === id ? "#ffd700" : "#3a2f52"), background: collTab === id ? "linear-gradient(180deg,#4d3c10,#2b2008)" : "#171226", color: collTab === id ? "#ffe9a8" : "#8f86a8" }}
                >
                  {nm}
                </button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 12, maxHeight: "52vh", overflowY: "auto" }}>
              {collTab === "skins" &&
                SKINS.map((s) => {
                  const un = m.unlocked.includes(s.id);
                  const sel = m.skin === s.id;
                  return (
                    <Card key={s.id} locked={!un} sel={sel}
                      onClick={() => { if (un) { const mm2 = loadMeta(); mm2.skin = s.id; saveMeta(mm2); setMeta(mm2); if (G) G.skin = s; } }}>
                      <div style={{ fontSize: 26 }}>{s.icon}</div>
                      <div style={cardName}>{s.name}</div>
                      <div style={cardDesc}>{s.desc}</div>
                      {un ? (sel ? <div style={{ color: "#3cc95f", fontSize: 11, marginTop: 4 }}>ВЫБРАН</div> : <div style={{ color: "#8f86a8", fontSize: 11, marginTop: 4 }}>выбрать</div>) : <div style={cardLock}>за ачивки</div>}
                    </Card>
                  );
                })}
              {collTab === "wpn" &&
                WEAPONS.map((w) => {
                  const un = m.unlocked.includes(w.id);
                  const sel = m.wpn === w.id;
                  return (
                    <Card key={w.id} locked={!un} sel={sel}
                      onClick={() => { if (un) { const mm2 = loadMeta(); mm2.wpn = w.id; saveMeta(mm2); setMeta(mm2); if (G) G.wpn = w; } }}>
                      <div style={{ fontSize: 26 }}>{w.icon}</div>
                      <div style={cardName}>{w.name}</div>
                      <div style={cardDesc}>{w.desc}</div>
                      {un ? (sel ? <div style={{ color: "#3cc95f", fontSize: 11, marginTop: 4 }}>ВЫБРАНО</div> : <div style={{ color: "#8f86a8", fontSize: 11, marginTop: 4 }}>выбрать</div>) : <div style={cardLock}>за ачивки</div>}
                    </Card>
                  );
                })}
              {collTab === "ab" &&
                ABILITIES.map((a) => {
                  const un = m.unlocked.includes(a.id);
                  const sel = m.ability === a.id;
                  return (
                    <Card key={a.id} locked={!un} sel={sel}
                      onClick={() => { if (un) { const mm2 = loadMeta(); mm2.ability = a.id; saveMeta(mm2); setMeta(mm2); if (G) G.ability = a; } }}>
                      <div style={{ fontSize: 26 }}>{a.icon}</div>
                      <div style={cardName}>{a.name}</div>
                      <div style={cardDesc}>{a.desc}</div>
                      <div style={{ color: "#8f86a8", fontSize: 11, marginTop: 3 }}>КД {(a.cd / 1000).toFixed(1)}с · {a.key}</div>
                      {un ? (sel ? <div style={{ color: "#3cc95f", fontSize: 11, marginTop: 4 }}>ВЫБРАНА</div> : <div style={{ color: "#8f86a8", fontSize: 11, marginTop: 4 }}>выбрать</div>) : <div style={cardLock}>за ачивки</div>}
                    </Card>
                  );
                })}
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "alm" && (
        <Overlay>
          <Panel wide>
            <CloseX onClick={() => setScreen("menu")} />
            <h2 style={panelTitle}>📖 АЛЬМАНАХ МОНСТРОВ</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 12, maxHeight: "56vh", overflowY: "auto" }}>
              {Object.entries(EDEF).map(([id, d]) => {
                const p = m.monster[id];
                const seen = p && p.seen;
                return (
                  <div key={id} style={{ background: "linear-gradient(180deg,rgba(30,22,48,.96),rgba(14,10,24,.96))", border: "2px solid " + (seen ? "#3a2f52" : "#241d3a"), padding: 14, opacity: seen ? 1 : 0.5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                      <span style={{ fontSize: 26 }}>{seen ? d.icon : "❓"}</span>
                      <span style={{ fontFamily: "'Russo One'", color: "#f4e9c8", fontSize: 13 }}>{seen ? d.name : "???"}</span>
                    </div>
                    {seen && p ? (
                      <>
                        <div style={{ fontSize: 11, color: "#8f86a8", marginBottom: 6 }}>
                          HP {d.hp} · УРН {d.dmg} · 🪙 {d.coins}
                        </div>
                        <AlmBar label="☠ убийств" v={p.k} color="#ffd700" />
                        <AlmBar label="⚔ урона ему" v={Math.round(p.d)} color="#7bff7f" />
                        <AlmBar label="🩸 урона от него" v={Math.round(p.t)} color="#ff5e6b" />
                      </>
                    ) : (
                      <div style={{ fontSize: 11, color: "#5c5470" }}>ещё не встречен</div>
                    )}
                  </div>
                );
              })}
              {(["king", "ouro"] as const).map((id) => {
                const p = m.monster[id];
                const seen = p && p.seen;
                return (
                  <div key={id} style={{ background: "linear-gradient(180deg,rgba(60,16,32,.5),rgba(14,10,24,.96))", border: "2px solid #6d1620", padding: 14, opacity: seen ? 1 : 0.5 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                      <span style={{ fontSize: 26 }}>{seen ? (id === "king" ? "👑" : "🐍") : "❓"}</span>
                      <span style={{ fontFamily: "'Russo One'", color: "#ff9db0", fontSize: 13 }}>{seen ? (id === "king" ? "КОРОЛЬ СЛИЗНЕЙ" : "УРОБОРОС") : "???"} · БОСС</span>
                    </div>
                    {seen && p ? (
                      <>
                        <AlmBar label="☠ побед" v={p.k} color="#ffd700" />
                        <AlmBar label="⚔ урона ему" v={Math.round(p.d)} color="#7bff7f" />
                      </>
                    ) : (
                      <div style={{ fontSize: 11, color: "#5c5470" }}>ещё не встречен</div>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "stats" && (
        <Overlay>
          <Panel>
            <CloseX onClick={() => setScreen("menu")} />
            <h2 style={panelTitle}>СТАТИСТИКА</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 28px", fontSize: 14, minWidth: 420 }}>
              {[
                ["убийств всего", m.totalKills],
                ["монет собрано", m.totalCoins],
                ["фруктов съедено", m.totalFruits],
                ["смертей", m.totalDeaths],
                ["побед", m.wins],
                ["боссов убито", m.bosses],
                ["лучший этаж", m.bestStage + "/10"],
                ["макс длина", m.bestLen],
                ["наиграно, мин", Math.round(m.playMs / 60000)],
              ].map(([k, v]) => (
                <div key={String(k)} style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#8f86a8" }}>{k}</span>
                  <span style={{ color: "#ffe9a8", fontFamily: "'Russo One'" }}>{v}</span>
                </div>
              ))}
            </div>
          </Panel>
        </Overlay>
      )}

      {screen === "log" && (
        <Overlay>
          <Panel wide>
            <CloseX onClick={() => setScreen("menu")} />
            <h2 style={panelTitle}>ЛОГ ОБНОВЛЕНИЙ</h2>
            <div style={{ maxHeight: "56vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 14 }}>
              {CHANGELOG.map((c) => (
                <div key={c.v} style={{ borderLeft: "3px solid #ffd700", paddingLeft: 14 }}>
                  <div style={{ fontFamily: "'Russo One'", color: "#ffd700", fontSize: 15 }}>
                    v{c.v} <span style={{ color: "#8f86a8", fontSize: 11 }}>· {c.tag}</span>
                  </div>
                  <ul style={{ margin: "6px 0 0 18px", color: "#c9c2de", fontSize: 13, lineHeight: 1.6 }}>
                    {c.items.map((it, i) => (
                      <li key={i}>{it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Panel>
        </Overlay>
      )}
    </div>
  );
}

function RunStats() {
  if (!G) return null;
  const s = Math.floor((performance.now() - G.runStart) / 1000);
  const rows: [string, string | number][] = [
    ["время", Math.floor(s / 60) + "м " + (s % 60) + "с"],
    ["этаж", G.stage + "/10"],
    ["очки", G.score],
    ["убийств", G.kills],
    ["монет", G.coins],
    ["фруктов", G.fruitsRun],
    ["длина", G.len],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "7px 26px", fontSize: 14, margin: "16px auto 0", maxWidth: 380 }}>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#8f86a8" }}>{k}</span>
          <span style={{ color: "#ffe9a8", fontFamily: "'Russo One'" }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function AlmBar({ label, v, color }: { label: string; v: number; color: string }) {
  return (
    <div style={{ margin: "5px 0" }}>
      <div style={{ fontSize: 10, color: "#8f86a8", display: "flex", justifyContent: "space-between" }}>
        <span>{label}</span>
        <span style={{ color }}>{v}</span>
      </div>
      <div style={{ height: 5, background: "#0b0916", border: "1px solid #2b2440", marginTop: 2 }}>
        <div style={{ height: "100%", width: clamp((v / 50) * 100, 3, 100) + "%", background: color }} />
      </div>
    </div>
  );
}

const panelTitle: React.CSSProperties = {
  fontFamily: "'Russo One'",
  fontSize: 26,
  color: "#f4e9c8",
  letterSpacing: 2,
  textAlign: "center",
  marginBottom: 18,
  textShadow: "0 0 20px rgba(255,215,0,.35)",
};
const cardName: React.CSSProperties = { fontFamily: "'Russo One'", fontSize: 12.5, color: "#f4e9c8", marginTop: 6 };
const cardDesc: React.CSSProperties = { fontSize: 11.5, color: "#9a92b5", marginTop: 4, lineHeight: 1.4 };
const cardLock: React.CSSProperties = { color: "#ff9db0", fontSize: 10.5, marginTop: 5 };

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 20, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(3,3,8,.86)", backdropFilter: "blur(4px)", overflowY: "auto" }}>
      {children}
    </div>
  );
}
function Panel({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div style={{ background: "linear-gradient(180deg,#1a1426,#0e0b17)", border: "2px solid #57498a", boxShadow: "0 24px 80px rgba(0,0,0,.85),0 0 90px rgba(255,170,40,.09)", padding: "34px 40px", maxWidth: wide ? 900 : 560, width: "94vw", position: "relative", margin: "24px 0" }}>
      {children}
    </div>
  );
}
function CloseX({ onClick }: { onClick: () => void }) {
  return (
    <span onClick={onClick} style={{ position: "absolute", top: 12, right: 16, fontSize: 22, color: "#8f86a8", cursor: "pointer", fontFamily: "'Russo One'" }}>
      ✖
    </span>
  );
}
function Btn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{ fontFamily: "'Russo One'", fontSize: 14, color: "#e8e4d8", background: "linear-gradient(180deg,#37305a,#1e1834)", border: "2px solid #5f5196", padding: "12px 22px", cursor: "pointer", textShadow: "0 2px 2px #000" }}
      onMouseEnter={(e) => ((e.target as HTMLElement).style.borderColor = "#ffd700")}
      onMouseLeave={(e) => ((e.target as HTMLElement).style.borderColor = "#5f5196")}
    >
      {children}
    </button>
  );
}
function GoldBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{ fontFamily: "'Russo One'", fontSize: 20, color: "#fff6d0", background: "linear-gradient(180deg,#d3a526,#8a6a10 55%,#5c450a)", border: "2px solid #ffe9a8", padding: "16px 44px", cursor: "pointer", textShadow: "0 2px 2px #000", boxShadow: "0 0 34px rgba(255,215,0,.4)" }}
    >
      {children}
    </button>
  );
}
function Card({ children, locked, sel, onClick }: { children: React.ReactNode; locked?: boolean; sel?: boolean; onClick: () => void }) {
  return (
    <div
      onClick={onClick}
      style={{ background: "linear-gradient(180deg,rgba(28,22,46,.94),rgba(14,11,24,.94))", border: "2px solid " + (sel ? "#3cc95f" : "#3a2f52"), padding: "16px 14px", cursor: locked ? "default" : "pointer", opacity: locked ? 0.5 : 1, textAlign: "center", transition: "transform .1s" }}
      onMouseEnter={(e) => { if (!locked) (e.currentTarget as HTMLElement).style.transform = "translateY(-4px)"; }}
      onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.transform = "none")}
    >
      {children}
    </div>
  );
}

function drawMenuBg(ctx: CanvasRenderingContext2D, W: number, H: number, now: number) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#161022");
  g.addColorStop(1, "#08060e");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // дрейфующие искры
  for (let i = 0; i < 40; i++) {
    const x = ((i * 137 + now * 0.01) % (W + 40)) - 20;
    const y = ((i * 251 + now * 0.006) % (H + 40)) - 20;
    ctx.fillStyle = "rgba(255,215,0," + (0.04 + 0.05 * ((i % 5) / 5)) + ")";
    ctx.beginPath();
    ctx.arc(x, y, 1.5 + (i % 3), 0, TAU);
    ctx.fill();
  }
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

const CHANGELOG = [
  {
    v: "3.0.0",
    tag: "ПЕРЕСБОРКА",
    items: [
      "Игра пересобрана с нуля после сброса среды — всё в одном компоненте",
      "Вернулись круговые КД-индикаторы: способность (Q), атака (SPACE), рывок (SHIFT) — с секундами и подсветкой готовности",
      "10 этажей с темами, 7 типов врагов с разным ИИ, 2 босса с 3 фазами",
      "Система сидов, 4 уровня сложности, альманах монстров, коллекция, статистика, лог",
    ],
  },
];
