let ACCENT = '#00D2D3';
let PU_COLOR = '#00D2D3';

const colorPalette = {
  ArcticPowder: "#F1F6F4",
  MysticMint: "#D9E8E3",
  Forsythia: ACCENT,
  DeepSaffron: "#9B3068",
  NocturnalExpedition: "#114C5A",
  OceanicNoir: "#172B36",
};

const DAY_COLOR = colorPalette.MysticMint;
const DAY_BALL_COLOR = colorPalette.NocturnalExpedition;
const NIGHT_COLOR = colorPalette.NocturnalExpedition;
const NIGHT_BALL_COLOR = colorPalette.MysticMint;

const SQUARE_SIZE = 25;
const CANVAS_SIZE = 800;
const NUM_SQUARES = CANVAS_SIZE / SQUARE_SIZE;
const TOTAL_SQUARES = NUM_SQUARES * NUM_SQUARES;

const BASE_BALL_SPEED = 7;
const MIN_SPEED = 5;
const MAX_SPEED = 14;
const BASE_BALL_RADIUS = SQUARE_SIZE / 2;

const BASE_PLAYER_SPEED = 12;
const BASE_PLAYER_WIDTH = SQUARE_SIZE;
const BASE_PLAYER_HEIGHT = SQUARE_SIZE * 6; // 6 squares tall (20% longer than 5)

const DOMINATION_THRESHOLD = 0.8;
const BIGGER_BALL_MULT = 1.0;
const BIGGER_RACKET_MULT = 2;
const FASTER_BALL_MULT = 0.5;
const PIERCE_BALL_DURATION = 6;

const POWERUP_VISUAL_RADIUS = SQUARE_SIZE;
const POWERUP_RESPAWN_QUICK = 10; // seconds after collection

const TICK_RATE = 60;
const TICK_MS = 1000 / TICK_RATE;
const SNAP_THRESHOLD = 3;

// ==================== TOUCH / MOBILE DETECTION ====================
const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
// Pointer-only heuristic: a device with a fine pointer (mouse/trackpad) is likely a laptop/desktop
const hasFinePointer = window.matchMedia('(pointer: fine)').matches;
// Default: touch mode ON for phones/tablets (no fine pointer), OFF for laptops with touchscreens
let touchMode = hasTouch && !hasFinePointer;
const isSmallScreen = hasTouch && !hasFinePointer; // actual phone/tablet (no mouse)
function applyTouchMode() {
  document.body.classList.toggle('is-mobile', touchMode);
  document.body.classList.toggle('is-small-screen', isSmallScreen);
  document.body.classList.toggle('has-fine-pointer', hasFinePointer);
  const row = document.getElementById('touch-mode-row');
  if (row) row.classList.toggle('hidden', !hasTouch);
}
applyTouchMode();

// ==================== DOM REFS ====================
const canvas = document.getElementById("pongCanvas");
// Every frame paints an opaque board. Avoid allocating/compositing an alpha
// surface at TV resolutions; vector edges still retain their antialiasing.
const ctx = canvas.getContext("2d", { alpha: false });
let canvasResolutionDirty = true;
let canvasPixelRatio = 0;
// The board is square. style.css says so with aspect-ratio where only one side is given (the height, in landscape
// on a touch screen); a browser without aspect-ratio (Chrome before 88, Safari before 15: the WebView of an Android
// that is never updated, an old iPad) sizes a canvas by its bitmap's proportions instead, which are the box's own
// (below): whatever the box was first, it stays, a board stretched across the controls. There the bitmap is kept
// square, which gives the same box as aspect-ratio: 1 / 1.
const SQUARE_BY_BITMAP = !(window.CSS && typeof window.CSS.supports === 'function' && window.CSS.supports('aspect-ratio', '1 / 1'));

// Keep physics in the original 800-unit world, but draw at the display's
// physical pixel density. Only layout changes may resize the backing bitmap.
function syncCanvasResolution() {
  const ratio = window.devicePixelRatio;
  const pixelRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  if (!canvasResolutionDirty && canvasPixelRatio === pixelRatio) return;
  // Flex centering and vh/calc() can place an otherwise full-resolution canvas
  // halfway between TV pixels. Measure the layout box without our correction.
  canvas.style.transform = 'none';
  if (SQUARE_BY_BITMAP && canvas.width !== canvas.height) canvas.width = canvas.height = Math.max(canvas.width, canvas.height);
  const { width, height, left, top } = canvas.getBoundingClientRect();
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  const side = SQUARE_BY_BITMAP ? Math.max(1, Math.ceil(Math.max(width, height) * pixelRatio)) : 0;
  const pixelWidth = side || Math.max(1, Math.ceil(width * pixelRatio));
  const pixelHeight = side || Math.max(1, Math.ceil(height * pixelRatio));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  // Preserve layout while mapping each bitmap pixel to exactly one display
  // pixel. Corrections are less than one physical pixel and run only on resize;
  // image-rendering remains smooth for the canvas's own vector antialiasing.
  // (none where the layout is turned on the screen: its own axes are not the screen's)
  const turned = document.body.classList.contains('turned');
  const offsetX = !turned && Number.isFinite(left) ? Math.round(left * pixelRatio) / pixelRatio - left : 0;
  const offsetY = !turned && Number.isFinite(top) ? Math.round(top * pixelRatio) / pixelRatio - top : 0;
  canvas.style.transformOrigin = '0 0';
  canvas.style.transform = `matrix(${pixelWidth / (width * pixelRatio)}, 0, 0, ${pixelHeight / (height * pixelRatio)}, ${offsetX}, ${offsetY})`;
  canvasPixelRatio = pixelRatio;
  canvasResolutionDirty = false;
}

function markCanvasResolutionDirty() { canvasResolutionDirty = true; }
window.addEventListener('resize', markCanvasResolutionDirty);
window.addEventListener('load', markCanvasResolutionDirty);
['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange']
  .forEach(event => document.addEventListener(event, markCanvasResolutionDirty));
if (window.ResizeObserver) {
  const canvasResizeObserver = new window.ResizeObserver(markCanvasResolutionDirty);
  canvasResizeObserver.observe(canvas);
  // A HUD/progression-bar change can recenter the board without resizing it.
  if (canvas.parentElement) canvasResizeObserver.observe(canvas.parentElement);
}
const dayScoreEl = document.getElementById("day-score");
const nightScoreEl = document.getElementById("night-score");
const timerEl = document.getElementById("timer-display");
const dayPowerupsEl = document.getElementById("day-powerups");
const nightPowerupsEl = document.getElementById("night-powerups");

// ==================== SETTINGS ====================
const DEFAULT_BINDINGS = {
  p1: { up: 'e', down: 'd', left: 's', right: 'f', rotL: 'a', rotR: 'q' },
  p2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', rotL: ',', rotR: '.' },
};

const DEFAULT_ADV = {
  effectsEnabled: true,
  screenShake: true,
  racketOutline: true,
  gridEffect: false,
  particles: true,
  soundEnabled: true,
  menuMusicEnabled: true,
  hapticsEnabled: true,
  soundVolume: 70,
  powerupFrequency: 15,
  powerupDuration: 40,
  progressionBar: true,
  freeMovement: false,
  mirroredPowerups: true,
  touchControls: null, // null = auto-detect, true/false = manual override
  touchMovement: null, // null = auto (touchMovement()), 'stick', 'drag' or 'keys' = manual override
  theme: 'cyber',
  ai1Difficulty: 'medium', // Day AI
};

let keyBindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));

const settings = {
  mode: '2p',
  humanSide: 'day', // against the computer: the player's side, 'day' (left, player 1) or 'night' (right, player 2)
  aiDifficulty: 'medium',
  winCondition: 'combined',
  duration: 180,
  ...JSON.parse(JSON.stringify(DEFAULT_ADV)),
};

let settingsReturnTo = 'menu'; // 'menu' | 'pause' | 'playing'

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('pongWarsSettings'));
    if (!saved) return;
    for (const k of Object.keys(DEFAULT_ADV)) {
      if (saved[k] !== undefined) settings[k] = saved[k];
    }
    if (saved.keyBindings) {
      if (saved.keyBindings.p1) Object.assign(keyBindings.p1, saved.keyBindings.p1);
      if (saved.keyBindings.p2) Object.assign(keyBindings.p2, saved.keyBindings.p2);
    }
    // Apply saved touch mode preference
    if (hasTouch && saved.touchControls !== undefined && saved.touchControls !== null) {
      touchMode = saved.touchControls;
      applyTouchMode();
    }
  } catch (e) { }
  applyTheme(settings.theme || 'cyber');
}

function applyTheme(themeName) {
  document.body.className = document.body.className.replace(/\btheme-\S+/g, '').trim();
  if (themeName !== 'cyber') {
    document.body.classList.add('theme-' + themeName);
  }
  syncThemeColors();
}

function syncThemeColors() {
  // Reflow to ensure CSS variables are applied
  void document.body.offsetHeight;

  const rootStyles = getComputedStyle(document.body);
  const cssAccent = rootStyles.getPropertyValue('--ui-accent').trim();
  const cssPuColor = rootStyles.getPropertyValue('--powerup-color').trim();

  // Update variables (use Cyber cyan as fallback if CSS hasn't loaded yet)
  ACCENT = cssAccent || '#00D2D3';
  PU_COLOR = cssPuColor || '#00D2D3';
  colorPalette.Forsythia = ACCENT;
}

function saveSettings() {
  try {
    const obj = { keyBindings };
    for (const k of Object.keys(DEFAULT_ADV)) obj[k] = settings[k];
    localStorage.setItem('pongWarsSettings', JSON.stringify(obj));
  } catch (e) { }
  syncFeedbackSettings();
  syncWebMenuMusic();
}

// ==================== AUDIO SYSTEM ====================
function nativeAudioReady() {
  try { return !!(window.AndroidHost && AndroidHost.isNativeAudioReady && AndroidHost.isNativeAudioReady()); }
  catch (_) { return false; }
}
function playNativeSound(cue, volume) {
  try { return !!(window.AndroidHost && AndroidHost.playSound && AndroidHost.playSound(cue, volume)); }
  catch (_) { return false; }
}
function stopNativeSounds() {
  try { if (window.AndroidHost && AndroidHost.stopSounds) AndroidHost.stopSounds(); } catch (_) { }
}
const audio = {
  ctx: null,
  masterGain: null,
  init(webFallback = false) {
    if (this.ctx || (!webFallback && nativeAudioReady()) || !settings.soundEnabled || settings.soundVolume <= 0) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
      this.applySettings();
    } catch (e) { }
  },
  resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      try { const pending = this.ctx.resume(); if (pending && pending.catch) pending.catch(() => {}); } catch (_) { }
    }
  },
  applySettings() {
    if (this.masterGain) this.masterGain.gain.value = settings.soundEnabled && feedbackActive ? settings.soundVolume / 100 : 0;
  },
  setVolume(v) {
    settings.soundVolume = v;
    this.applySettings();
  },
  _play(fn, cue) {
    if (!settings.soundEnabled || settings.soundVolume <= 0 || !feedbackActive || document.hidden) return;
    if (playNativeSound(cue, settings.soundVolume / 100)) return;
    this.init(true);
    if (!this.ctx) return;
    this.resume();
    try { fn(this.ctx, this.masterGain); } catch (e) { }
  },
  _lastBounce: 0,
  playBounce(team) {
    const now = performance.now();
    if (now - this._lastBounce < 60) return;
    this._lastBounce = now;
    this._play((ac, dest) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.connect(g); g.connect(dest);
      o.frequency.value = team === 'day' ? 440 : 330;
      g.gain.setValueAtTime(0.1, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.07);
      o.start(); o.stop(ac.currentTime + 0.07);
    }, team === 'day' ? 'bounceDay' : 'bounceNight');
  },
  playRacketHit() {
    this._play((ac, dest) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.connect(g); g.connect(dest);
      o.type = 'triangle'; o.frequency.value = 280;
      g.gain.setValueAtTime(0.18, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.1);
      o.start(); o.stop(ac.currentTime + 0.1);
    }, 'racket');
  },
  playPowerup() {
    this._play((ac, dest) => {
      [500, 650, 800].forEach((freq, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.connect(g); g.connect(dest);
        o.type = 'triangle'; o.frequency.value = freq;
        const t = ac.currentTime + i * 0.07;
        g.gain.setValueAtTime(0.13, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.start(t); o.stop(t + 0.12);
      });
    }, 'powerup');
  },
  playWin() {
    this._play((ac, dest) => {
      [261.63, 329.63, 392.00, 523.25].forEach((freq, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.connect(g); g.connect(dest);
        o.frequency.value = freq;
        const t = ac.currentTime + i * 0.15;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.22, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
        o.start(t); o.stop(t + 1.0);
      });
    }, 'win');
  },
};

// UI cues use native effects on Android or the shared effects context on web.
// Music remains independently optional.
let uiFeedback = null;
let feedbackActive = true;
let feedbackSequence = 0;
let feedbackTouch = false;
let feedbackTouchAt = -Infinity;
let hapticAt = -Infinity;
let keyboardFocusAt = -Infinity;
function syncFeedbackSettings() {
  audio.applySettings();
  if (!settings.soundEnabled || settings.soundVolume <= 0) stopNativeSounds();
  if (uiFeedback) {
    uiFeedback.setEnabled(settings.soundEnabled);
    uiFeedback.setVolume(settings.soundVolume / 100);
  }
  if (!settings.hapticsEnabled) cancelHaptics();
}
function getFeedback() {
  if (!uiFeedback && window.PongFeedback) {
    uiFeedback = new window.PongFeedback({
      audioContextFactory: () => { audio.init(true); return audio.ctx; },
      nativePlay: playNativeSound, nativeReady: nativeAudioReady,
      enabled: settings.soundEnabled, volume: settings.soundVolume / 100,
    });
    if (!feedbackActive) uiFeedback.suspend();
  }
  return uiFeedback;
}
function cancelHaptics() {
  if (typeof navigator.vibrate === 'function' && hapticAt !== -Infinity) {
    try { navigator.vibrate(0); } catch (_) { }
    hapticAt = -Infinity;
  }
}
function hapticFeedback(kind) {
  const now = performance.now();
  if (externalControls || !hasTouch || !feedbackTouch || now - feedbackTouchAt > 1000 ||
      !settings.hapticsEnabled || !feedbackActive || document.hidden ||
      typeof navigator.vibrate !== 'function' || now - hapticAt < 70) return;
  const pattern = kind === 'start' ? [12, 30, 18] : kind === 'success' ? [8, 25, 8] : 8;
  try { navigator.vibrate(pattern); hapticAt = now; } catch (_) { /* Optional device support. */ }
}
function playFeedback(kind, { haptic = true } = {}) {
  if (!feedbackActive || document.hidden) return;
  feedbackSequence++;
  syncFeedbackSettings();
  const player = getFeedback();
  if (player) player.play(kind);
  if (haptic && kind !== 'navigate') hapticFeedback(kind);
}
function unlockFeedback() {
  if (!feedbackActive || document.hidden) return;
  const player = getFeedback();
  if (player) player.unlock();
}
function setFeedbackActive(active) {
  feedbackActive = active === true && !document.hidden;
  audio.applySettings();
  if (uiFeedback) { if (feedbackActive) uiFeedback.resume(); else uiFeedback.suspend(); }
  if (!feedbackActive) { stopNativeSounds(); cancelHaptics(); feedbackTouch = false; }
}

// ==================== GAME STATE ====================
// AI skill: 0 (easiest) to 1 (hardest). All behavior derives from this single value.
const AI_SKILL = { easy: 0.15, medium: 0.45, hard: 0.75, hardest: 1.0 };

let game = { state: 'menu', timeRemaining: 0, tickCount: 0, winner: null };
let gameoverTimeout = null;
let squares = [];
let balls = [];
let player1, player2;
let powerups = [];
let activeEffects = { day: {}, night: {} };
let particles = [], ballTrails = [];
let _trailPool = []; // recycled trail objects to avoid GC
const SHAKE_DURATION_TICKS = 8;
const SHAKE_COOLDOWN_TICKS = 30;
let screenShake;
function resetScreenShake() {
  screenShake = { intensity: 0, previousIntensity: 0, phase: 0, previousPhase: 0, cooldown: 0 };
}
resetScreenShake();

function triggerScreenShake(intensity) {
  if (!settings.effectsEnabled || !settings.screenShake || screenShake.cooldown > 0) return;
  if (!Number.isFinite(intensity) || intensity <= 0) return;
  screenShake.phase = screenShake.previousPhase = 0;
  screenShake.intensity = screenShake.previousIntensity = Math.min(1, intensity);
  screenShake.cooldown = SHAKE_COOLDOWN_TICKS;
}
let dayScore = 0, nightScore = 0;
let lastSpawn = { day: 0, night: 0 };
function makeAiState(x, y) {
  return { targetX: x, targetY: y, reactionCounter: 0, stayTrapping: false, isolated: false, isolationCheckAt: 0 };
}
let aiState = { p1: makeAiState(0, 0), p2: makeAiState(0, 0) };
const TELEPORT_MAX = 3;
const TELEPORT_HOLD_FRAMES = 120; // 2 seconds at 60fps
const TELEPORT_BLINK_START = 30;  // start blinking at 500ms
const TELEPORT_BLINK_SPEED = 10;  // sine cycle speed
let teleportState = {
  p1: { holdFrames: 0, remaining: TELEPORT_MAX },
  p2: { holdFrames: 0, remaining: TELEPORT_MAX },
};

const keys = {};
let joystickInput = { p1: null, p2: null };
// Drag: the point a racket follows on a touch pad, in board units (setupJoystick).
let dragTarget = { p1: null, p2: null };
let mobileRotate = { p1ccw: false, p1cw: false, p2ccw: false, p2cw: false };
// Keys (touch movement): the on-screen arrow keys each player's fingers hold (setupTouchKeys).
let touchKeys = { p1: { up: false, down: false, left: false, right: false }, p2: { up: false, down: false, left: false, right: false } };
// Optional host input, kept separate from the web keyboard/touch bindings.
let externalControls = false;
// The TV host owns its own music lifecycle. Wait until page load (or the first
// gesture), after host scripts have run, before creating the website instance.
let webMenuMusic = null;
let webMusicReady = false;
let webPageBlurred = false;
function syncWebMenuMusic() {
  if (externalControls || window.AndroidHost) {
    if (webMenuMusic) webMenuMusic.dispose();
    webMenuMusic = null;
    return;
  }
  if (!webMusicReady || !window.PongMenuMusic) return;
  if (!webMenuMusic) webMenuMusic = new window.PongMenuMusic();
  webMenuMusic.setEnabled(settings.soundEnabled && settings.menuMusicEnabled);
  webMenuMusic.setVolume(settings.soundVolume / 100);
  webMenuMusic.setActive(!document.hidden && !webPageBlurred &&
    (game.state === 'menu' || game.state === 'gameover'));
}
function unlockWebMenuMusic() {
  webMusicReady = true;
  syncWebMenuMusic();
  if (webMenuMusic) webMenuMusic.unlock();
}
function suspendWebMenuMusic() {
  if (webMenuMusic) webMenuMusic.suspend();
}
function resumeWebMenuMusic() {
  syncWebMenuMusic();
  if (webMenuMusic && !document.hidden && !webPageBlurred) webMenuMusic.resume();
}
window.addEventListener('load', () => { webMusicReady = true; syncWebMenuMusic(); });
document.addEventListener('pointerdown', unlockWebMenuMusic);
document.addEventListener('keydown', unlockWebMenuMusic);
window.addEventListener('blur', () => { webPageBlurred = true; suspendWebMenuMusic(); });
window.addEventListener('focus', () => { webPageBlurred = false; resumeWebMenuMusic(); });
window.addEventListener('pagehide', () => { webPageBlurred = true; suspendWebMenuMusic(); });
window.addEventListener('pageshow', () => { webPageBlurred = false; resumeWebMenuMusic(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendWebMenuMusic(); else resumeWebMenuMusic();
});
// Capture gestures before individual controls run, but confirm after the action
// so Sound On is audible and Sound Off is immediately silent.
document.addEventListener('pointerdown', event => {
  if (externalControls) return;
  keyboardFocusAt = -Infinity;
  feedbackTouch = event.pointerType === 'touch';
  feedbackTouchAt = performance.now();
  unlockFeedback();
}, true);
document.addEventListener('keydown', event => {
  if (externalControls || event.repeat) return;
  feedbackTouch = false;
  unlockFeedback();
  // Opening a cold audio device can take longer than the focus-intent window.
  keyboardFocusAt = event.key === 'Tab' ? performance.now() : -Infinity;
}, true);
document.addEventListener('focusin', event => {
  if (externalControls || performance.now() - keyboardFocusAt > 100) return;
  keyboardFocusAt = -Infinity;
  if (event.target?.closest?.('button, a[role="button"], input[type="range"]')) playFeedback('navigate', { haptic: false });
});
document.addEventListener('click', event => { event.pongFeedbackBefore = feedbackSequence; }, true);
document.addEventListener('click', event => {
  if (externalControls || event.pongFeedbackBefore !== feedbackSequence) return;
  const control = event.target?.closest?.('button, a[role="button"], .teleport-icon');
  if (!control || control.disabled || control.closest('.disabled') || control.classList.contains('rot-btn')) return;
  const back = ['close-settings-btn', 'close-keys-btn', 'quit-btn', 'menu-btn'].includes(control.id);
  playFeedback(back ? 'back' : 'confirm');
});
document.addEventListener('input', event => {
  if (!externalControls && event.target?.matches?.('input[type="range"]')) playFeedback('navigate', { haptic: false });
});
window.addEventListener('blur', () => setFeedbackActive(false));
window.addEventListener('pagehide', () => setFeedbackActive(false));
window.addEventListener('focus', () => setFeedbackActive(true));
window.addEventListener('pageshow', () => setFeedbackActive(true));
document.addEventListener('visibilitychange', () => setFeedbackActive(!document.hidden && !webPageBlurred));
function neutralInput() { return { x: 0, y: 0, rotateLeft: false, rotateRight: false, teleport: false }; }
let externalInput = { p1: neutralInput(), p2: neutralInput() };
const ROT_SNAP = 45 * Math.PI / 180; // 45 degrees
const ROT_HOLD_THRESHOLD = 10; // frames before switching to fine rotation
let rotHoldFrames = { p1L: 0, p1R: 0, p2L: 0, p2R: 0 };

// ==================== GEOMETRY HELPERS ====================
function getRotatedCorners(cx, cy, w, h, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const hw = w / 2, hh = h / 2;
  return [
    { x: cx - hw * c + hh * s, y: cy - hw * s - hh * c },
    { x: cx + hw * c + hh * s, y: cy + hw * s - hh * c },
    { x: cx + hw * c - hh * s, y: cy + hw * s + hh * c },
    { x: cx - hw * c - hh * s, y: cy - hw * s + hh * c },
  ];
}

function getRotatedAABB(cx, cy, w, h, angle) {
  const ca = Math.abs(Math.cos(angle)), sa = Math.abs(Math.sin(angle));
  const bw = w * ca + h * sa, bh = w * sa + h * ca;
  return { left: cx - bw / 2, top: cy - bh / 2, right: cx + bw / 2, bottom: cy + bh / 2 };
}

// Check that the rotated rectangle fits within canvas bounds
function isWithinBounds(cx, cy, w, h, angle) {
  const aabb = getRotatedAABB(cx, cy, w, h, angle);
  return aabb.left >= 0 && aabb.right <= CANVAS_SIZE && aabb.top >= 0 && aabb.bottom <= CANVAS_SIZE;
}

// Inlined perimeter validation — checks that no perimeter point sits on an enemy square
function isPerimeterValid(cx, cy, w, h, angle, step, enemyColor) {
  const EPS = 0.5;
  const c = Math.cos(angle), s = Math.sin(angle);
  const hw = w / 2 - EPS, hh = h / 2 - EPS;
  for (let t = -hw; t <= hw; t += step) {
    if (!_checkPt(cx + t * c + hh * s, cy + t * s - hh * c, enemyColor)) return false;
    if (!_checkPt(cx + t * c - hh * s, cy + t * s + hh * c, enemyColor)) return false;
  }
  for (let t = -hh + step; t < hh; t += step) {
    if (!_checkPt(cx - hw * c + t * s, cy - hw * s - t * c, enemyColor)) return false;
    if (!_checkPt(cx + hw * c + t * s, cy + hw * s - t * c, enemyColor)) return false;
  }
  return true;
}
function _checkPt(x, y, enemyColor) {
  if (x < 0 || x >= CANVAS_SIZE || y < 0 || y >= CANVAS_SIZE) return false;
  const i = Math.floor(x / SQUARE_SIZE), j = Math.floor(y / SQUARE_SIZE);
  return !(i >= 0 && i < NUM_SQUARES && j >= 0 && j < NUM_SQUARES && squares[i][j] === enemyColor);
}

function pointInRotatedRect(px, py, cx, cy, w, h, angle) {
  const c = Math.cos(-angle), s = Math.sin(-angle);
  const dx = px - cx, dy = py - cy;
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  return Math.abs(lx) <= w / 2 && Math.abs(ly) <= h / 2;
}

function rotatedRectOverlapsSquare(player, i, j) {
  const aabb = getRotatedAABB(player.cx, player.cy, player.width, player.height, player.angle);
  const sl = i * SQUARE_SIZE, st = j * SQUARE_SIZE;
  const sr = sl + SQUARE_SIZE, sb = st + SQUARE_SIZE;
  if (aabb.right < sl || aabb.left > sr || aabb.bottom < st || aabb.top > sb) return false;
  if (pointInRotatedRect(sl + SQUARE_SIZE / 2, st + SQUARE_SIZE / 2,
    player.cx, player.cy, player.width, player.height, player.angle)) return true;
  for (const [ox, oy] of [[0, 0], [SQUARE_SIZE, 0], [0, SQUARE_SIZE], [SQUARE_SIZE, SQUARE_SIZE]]) {
    if (pointInRotatedRect(sl + ox, st + oy, player.cx, player.cy, player.width, player.height, player.angle)) return true;
  }
  const corners = getRotatedCorners(player.cx, player.cy, player.width, player.height, player.angle);
  for (const p of corners) {
    if (p.x >= sl && p.x <= sr && p.y >= st && p.y <= sb) return true;
  }
  return false;
}

// ==================== PLAYER VALIDATION & MOVEMENT ====================
function isValidRotatedPos(player, cx, cy, angle) {
  if (!isWithinBounds(cx, cy, player.width, player.height, angle)) return false;
  if (settings.freeMovement) return true;
  const enemyColor = player.team === 'day' ? NIGHT_COLOR : DAY_COLOR;
  return isPerimeterValid(cx, cy, player.width, player.height, angle, 5, enemyColor);
}

function isPlayerStuck(player) {
  if (settings.freeMovement) return false;
  const spd = player.speed;
  // Can move in any cardinal direction?
  if (isValidRotatedPos(player, player.cx + spd, player.cy, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx - spd, player.cy, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx, player.cy + spd, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx, player.cy - spd, player.angle)) return false;
  // Can move even 1px?
  if (isValidRotatedPos(player, player.cx + 1, player.cy, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx - 1, player.cy, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx, player.cy + 1, player.angle)) return false;
  if (isValidRotatedPos(player, player.cx, player.cy - 1, player.angle)) return false;
  // Can rotate?
  if (isValidRotatedPos(player, player.cx, player.cy, player.angle + ROT_SNAP)) return false;
  if (isValidRotatedPos(player, player.cx, player.cy, player.angle - ROT_SNAP)) return false;
  return true;
}

function rescuePlayer(player) {
  // Clear enemy squares that touch the racket perimeter + 1 square margin
  const ownColor = player.team === 'day' ? DAY_COLOR : NIGHT_COLOR;
  const aabb = getRotatedAABB(player.cx, player.cy, player.width, player.height, player.angle);
  const margin = SQUARE_SIZE;
  const iMin = Math.max(0, Math.floor((aabb.left - margin) / SQUARE_SIZE));
  const iMax = Math.min(NUM_SQUARES - 1, Math.floor((aabb.right + margin) / SQUARE_SIZE));
  const jMin = Math.max(0, Math.floor((aabb.top - margin) / SQUARE_SIZE));
  const jMax = Math.min(NUM_SQUARES - 1, Math.floor((aabb.bottom + margin) / SQUARE_SIZE));
  for (let i = iMin; i <= iMax; i++) {
    for (let j = jMin; j <= jMax; j++) {
      if (squares[i][j] !== ownColor) {
        const old = squares[i][j];
        squares[i][j] = ownColor;
        if (old === DAY_COLOR) { dayScore--; nightScore++; }
        else { dayScore++; nightScore--; }
      }
    }
  }
}

function wouldOverlapBall(player, cx, cy) {
  const cos = Math.cos(-player.angle), sin = Math.sin(-player.angle);
  const hw = player.width / 2, hh = player.height / 2;
  for (const ball of balls) {
    const dx = ball.x - cx, dy = ball.y - cy;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    // Ball center inside racket?
    if (Math.abs(lx) < hw && Math.abs(ly) < hh) return true;
    // Ball edge overlapping racket?
    const clX = Math.max(-hw, Math.min(hw, lx));
    const clY = Math.max(-hh, Math.min(hh, ly));
    const ddx = lx - clX, ddy = ly - clY;
    if (ddx * ddx + ddy * ddy < ball.radius * ball.radius) return true;
  }
  return false;
}

function canMoveTo(player, cx, cy) {
  return isValidRotatedPos(player, cx, cy, player.angle) && !wouldOverlapBall(player, cx, cy);
}

function movePlayer(player, targetCx, targetCy) {
  // Try full distance first (fast path), fall back to per-pixel on collision
  // Preserve subpixel movement for gentle analog stick input.
  const fullDx = targetCx - player.cx;
  if (fullDx !== 0) {
    if (canMoveTo(player, player.cx + fullDx, player.cy)) {
      player.cx += fullDx;
    } else {
      const dx = Math.sign(fullDx);
      const steps = Math.min(Math.abs(fullDx), player.speed);
      for (let s = 0; s < steps; s++) {
        const step = dx * Math.min(1, steps - s);
        if (canMoveTo(player, player.cx + step, player.cy)) {
          player.cx += step;
        } else break;
      }
    }
  }
  const fullDy = targetCy - player.cy;
  if (fullDy !== 0) {
    if (canMoveTo(player, player.cx, player.cy + fullDy)) {
      player.cy += fullDy;
    } else {
      const dy = Math.sign(fullDy);
      const steps = Math.min(Math.abs(fullDy), player.speed);
      for (let s = 0; s < steps; s++) {
        const step = dy * Math.min(1, steps - s);
        if (canMoveTo(player, player.cx, player.cy + step)) {
          player.cy += step;
        } else break;
      }
    }
  }
}

function snapRotation(player, targetAngle) {
  // Only snap to exact 45-degree multiples
  if (isValidRotatedPos(player, player.cx, player.cy, targetAngle)) {
    player.angle = targetAngle;
  }
}

function resetRotation(player) {
  // Try to reset to 0
  if (isValidRotatedPos(player, player.cx, player.cy, 0)) {
    player.angle = 0;
    return;
  }
  // Can't go to 0 — try nearest 45-degree multiples
  for (let i = 1; i <= 4; i++) {
    if (isValidRotatedPos(player, player.cx, player.cy, i * ROT_SNAP)) { player.angle = i * ROT_SNAP; return; }
    if (isValidRotatedPos(player, player.cx, player.cy, -i * ROT_SNAP)) { player.angle = -i * ROT_SNAP; return; }
  }
}

function applyGridSnap(player, pKey) {
  // Snapping every tick would swallow slow analog movement near grid lines.
  if (externalControls && (externalInput[pKey].x || externalInput[pKey].y)) return;
  if (dragTarget[pKey] || joystickInput[pKey]) return;
  if (Math.abs(player.angle) > 0.01) return;
  const leftEdge = player.cx - player.width / 2;
  const mod = ((leftEdge % SQUARE_SIZE) + SQUARE_SIZE) % SQUARE_SIZE;
  if (mod > 0 && mod <= SNAP_THRESHOLD) {
    const snapped = player.cx - mod;
    if (isValidRotatedPos(player, snapped, player.cy, player.angle)) player.cx = snapped;
  } else if (mod >= SQUARE_SIZE - SNAP_THRESHOLD) {
    const snapped = player.cx + (SQUARE_SIZE - mod);
    if (isValidRotatedPos(player, snapped, player.cy, player.angle)) player.cx = snapped;
  }
  const topEdge = player.cy - player.height / 2;
  const modY = ((topEdge % SQUARE_SIZE) + SQUARE_SIZE) % SQUARE_SIZE;
  if (modY > 0 && modY <= SNAP_THRESHOLD) {
    const snapped = player.cy - modY;
    if (isValidRotatedPos(player, player.cx, snapped, player.angle)) player.cy = snapped;
  } else if (modY >= SQUARE_SIZE - SNAP_THRESHOLD) {
    const snapped = player.cy + (SQUARE_SIZE - modY);
    if (isValidRotatedPos(player, player.cx, snapped, player.angle)) player.cy = snapped;
  }
}

function updatePlayers() {
  // Record previous positions for racket velocity tracking
  player1.prevCx = player1.cx; player1.prevCy = player1.cy;
  player2.prevCx = player2.cx; player2.prevCy = player2.cy;

  if (isPlayerStuck(player1)) rescuePlayer(player1);
  if (isAIPlayer('p1')) {
    // against the computer, it plays Day with the one difficulty the menu shows
    updateAI(player1, settings.mode === 'ai' ? 'aiDifficulty' : 'ai1Difficulty');
  } else {
    updatePlayerInput(player1, 'p1', keyBindings.p1);
  }
  applyGridSnap(player1, 'p1');
  pushBallsFromRacket(player1);

  if (isPlayerStuck(player2)) rescuePlayer(player2);
  if (isAIPlayer('p2')) {
    updateAI(player2, 'aiDifficulty');
  } else {
    updatePlayerInput(player2, 'p2', keyBindings.p2);
  }
  applyGridSnap(player2, 'p2');
  pushBallsFromRacket(player2);

  // Compute racket velocity for power shot
  player1.vx = player1.cx - player1.prevCx; player1.vy = player1.cy - player1.prevCy;
  player2.vx = player2.cx - player2.prevCx; player2.vy = player2.cy - player2.prevCy;
}



function chargeTeleport(player, pKey, charging) {
  const ts = teleportState[pKey];
  if (charging && ts.remaining > 0) {
    ts.holdFrames++;
    if (ts.holdFrames >= TELEPORT_HOLD_FRAMES) {
      teleportBallToRacket(player);
      ts.remaining--;
      ts.holdFrames = 0;
    }
  } else {
    ts.holdFrames = 0;
  }
}

function updatePlayerInput(player, pKey, binds) {
  const input = externalControls ? externalInput[pKey] : null;
  const rotLeft = input ? input.rotateLeft : keys[binds.rotL] || mobileRotate[pKey + 'ccw'];
  const rotRight = input ? input.rotateRight : keys[binds.rotR] || mobileRotate[pKey + 'cw'];

  const holdKeyL = pKey + 'L', holdKeyR = pKey + 'R';
  if (rotLeft && rotRight) {
    resetRotation(player);
    rotHoldFrames[holdKeyL] = 0; rotHoldFrames[holdKeyR] = 0;
  } else if (rotLeft) {
    rotHoldFrames[holdKeyL]++;
    if (rotHoldFrames[holdKeyL] === 1 || (rotHoldFrames[holdKeyL] > ROT_HOLD_THRESHOLD && rotHoldFrames[holdKeyL] % 6 === 0)) {
      const target = Math.round((player.angle - ROT_SNAP) / ROT_SNAP) * ROT_SNAP;
      snapRotation(player, target);
    }
    rotHoldFrames[holdKeyR] = 0;
  } else if (rotRight) {
    rotHoldFrames[holdKeyR]++;
    if (rotHoldFrames[holdKeyR] === 1 || (rotHoldFrames[holdKeyR] > ROT_HOLD_THRESHOLD && rotHoldFrames[holdKeyR] % 6 === 0)) {
      const target = Math.round((player.angle + ROT_SNAP) / ROT_SNAP) * ROT_SNAP;
      snapRotation(player, target);
    }
    rotHoldFrames[holdKeyL] = 0;
  } else {
    rotHoldFrames[holdKeyL] = 0; rotHoldFrames[holdKeyR] = 0;
  }
  chargeTeleport(player, pKey, (input && input.teleport) || (rotLeft && rotRight));
  if (input) {
    const magnitude = Math.max(1, Math.hypot(input.x, input.y));
    movePlayer(player, player.cx + input.x / magnitude * player.speed, player.cy + input.y / magnitude * player.speed);
    return;
  }
  const drag = dragTarget[pKey];
  if (drag) {
    // the finger's point on the board (setupJoystick), steadied, then at most the racket's speed towards it
    let x = drag.fx.filter(drag.x, 1 / TICK_RATE), y = drag.fy.filter(drag.y, 1 / TICK_RATE);
    if (Math.abs(x - drag.x) < 0.5) x = drag.x; // the last fraction of a unit: exactly on the point
    if (Math.abs(y - drag.y) < 0.5) y = drag.y;
    const dx = x - player.cx, dy = y - player.cy, distance = Math.hypot(dx, dy);
    const fromX = player.cx, fromY = player.cy;
    if (distance > 0) {
      const step = Math.min(1, player.speed / distance);
      movePlayer(player, player.cx + dx * step, player.cy + dy * step);
    }
    // After the finger lifts, the racket finishes its way, unless something holds it back.
    if (drag.released && player.cx === fromX && player.cy === fromY) dragTarget[pKey] = null;
    return;
  }
  const ji = joystickInput[pKey];
  if (ji) {
    // analog: the speed grows with the stick's deflection (stickSpeed), up to the keyboard's
    const mag = Math.hypot(ji.dx, ji.dy), speed = stickSpeed(mag) * player.speed;
    if (speed > 0) movePlayer(player, player.cx + ji.dx / mag * speed, player.cy + ji.dy / mag * speed);
  } else {
    // the keyboard's keys and the on-screen ones (Keys) move the racket alike
    const tk = touchKeys[pKey];
    const pressL = keys[binds.left] || tk.left, pressR = keys[binds.right] || tk.right;
    const kx = (pressL ? -1 : 0) + (pressR ? 1 : 0);
    const ky = (keys[binds.up] || tk.up ? -1 : 0) + (keys[binds.down] || tk.down ? 1 : 0);
    const magnitude = Math.max(1, Math.hypot(kx, ky));
    if (kx || ky) movePlayer(player, player.cx + kx / magnitude * player.speed, player.cy + ky / magnitude * player.speed);
  }
}

// ==================== BALL-RACKET PUSH (fixes ball-through-racket) ====================
function pushBallsFromRacket(player) {
  for (const ball of balls) pushBallOutOfRacket(ball, player);
}

function clampBallToBounds(ball) {
  ball.x = Math.max(ball.radius, Math.min(CANVAS_SIZE - ball.radius, ball.x));
  ball.y = Math.max(ball.radius, Math.min(CANVAS_SIZE - ball.radius, ball.y));
}

function pushBallOutOfRacket(ball, player) {
  const dx = ball.x - player.cx, dy = ball.y - player.cy;
  const c = Math.cos(-player.angle), s = Math.sin(-player.angle);
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  const hw = player.width / 2, hh = player.height / 2;
  const c2 = Math.cos(player.angle), s2 = Math.sin(player.angle);

  let wnx, wny;

  if (Math.abs(lx) >= hw || Math.abs(ly) >= hh) {
    // Center outside — check edge overlap
    const clX = Math.max(-hw, Math.min(hw, lx));
    const clY = Math.max(-hh, Math.min(hh, ly));
    const ddx = lx - clX, ddy = ly - clY;
    const distSq = ddx * ddx + ddy * ddy;
    if (distSq >= ball.radius * ball.radius || distSq < 0.01) return;
    const dist = Math.sqrt(distSq);
    const nlx = ddx / dist, nly = ddy / dist;
    wnx = nlx * c2 - nly * s2; wny = nlx * s2 + nly * c2;
    const overlap = ball.radius - dist + 1;
    ball.x += wnx * overlap; ball.y += wny * overlap;
  } else {
    // Center inside racket — push out the nearest same-side edge
    const side = lx >= 0 ? 1 : -1;
    const edgeDist = side > 0 ? hw - lx : hw + lx;
    const pushDist = edgeDist + ball.radius + 1;
    wnx = side * c2; wny = side * s2;
    ball.x += wnx * pushDist; ball.y += wny * pushDist;
    ball.skipSquareCheck = 2;
    audio.playRacketHit();
  }

  clampBallToBounds(ball);
  const vDot = ball.dx * wnx + ball.dy * wny;
  if (vDot < 0) { ball.dx -= 2 * vDot * wnx; ball.dy -= 2 * vDot * wny; }
}

function teleportBallToRacket(player) {
  // Find nearest same-team ball
  let best = null, bestDist = Infinity;
  for (const b of balls) {
    if (b.team !== player.team) continue;
    const d = Math.hypot(b.x - player.cx, b.y - player.cy);
    if (d < bestDist) { bestDist = d; best = b; }
  }
  if (!best) return;

  // Reset ball to normal size
  best.radius = BASE_BALL_RADIUS;
  best.powerBoost = 0;
  best.powerBoostTime = 0;

  // Place ball at the front face of the racket
  const outDir = player.team === 'day' ? 1 : -1;
  const co = Math.cos(player.angle), si = Math.sin(player.angle);
  const offset = (player.width / 2 + BASE_BALL_RADIUS + 2) * outDir;
  best.x = player.cx + offset * co;
  best.y = player.cy + offset * si;

  // Clear enemy squares around the spawn point so the ball fits
  const ownColor = player.team === 'day' ? DAY_COLOR : NIGHT_COLOR;
  const clearRadius = 2; // clear a small area (2-square radius)
  const ci = Math.floor(best.x / SQUARE_SIZE), cj = Math.floor(best.y / SQUARE_SIZE);
  for (let di = -clearRadius; di <= clearRadius; di++) {
    for (let dj = -clearRadius; dj <= clearRadius; dj++) {
      const gi = ci + di, gj = cj + dj;
      if (gi >= 0 && gi < NUM_SQUARES && gj >= 0 && gj < NUM_SQUARES && squares[gi][gj] !== ownColor) {
        const old = squares[gi][gj];
        squares[gi][gj] = ownColor;
        if (old === DAY_COLOR) { dayScore--; nightScore++; }
        else { dayScore++; nightScore--; }
      }
    }
  }

  // Fire outward from the racket face
  best.dx = outDir * BASE_BALL_SPEED;
  best.dy = (Math.random() - 0.5) * BASE_BALL_SPEED * 0.5;
  best.skipSquareCheck = 8;
  audio.playRacketHit();
  if (settings.effectsEnabled && settings.particles) {
    for (let p = 0; p < 8; p++) particles.push(makeParticle(best.x, best.y, best.ballColor));
  }
}

// ==================== AI ====================

// Flood-fill reachability: is the racket connected to any own ball via own-color squares?
// Runs at most once per second per AI player.
function aiCheckIsolation(player, _playerKey, ai) {
  const now = game.tickCount;
  if (now < ai.isolationCheckAt) return;
  ai.isolationCheckAt = now + TICK_RATE; // next check in 1 second

  const ownColor = player.team === 'day' ? DAY_COLOR : NIGHT_COLOR;
  // Seed grid cells under the racket
  const aabb = getRotatedAABB(player.cx, player.cy, player.width, player.height, player.angle);
  const iMin = Math.max(0, Math.floor(aabb.left / SQUARE_SIZE));
  const iMax = Math.min(NUM_SQUARES - 1, Math.floor(aabb.right / SQUARE_SIZE));
  const jMin = Math.max(0, Math.floor(aabb.top / SQUARE_SIZE));
  const jMax = Math.min(NUM_SQUARES - 1, Math.floor(aabb.bottom / SQUARE_SIZE));

  // Ball target cells
  const ballCells = new Set();
  for (const b of balls) {
    if (b.team !== player.team) continue;
    const bi = Math.floor(b.x / SQUARE_SIZE), bj = Math.floor(b.y / SQUARE_SIZE);
    if (bi >= 0 && bi < NUM_SQUARES && bj >= 0 && bj < NUM_SQUARES) ballCells.add(bi * NUM_SQUARES + bj);
  }
  if (ballCells.size === 0) { ai.isolated = true; return; }

  // BFS on own-color grid cells (flat visited array for speed)
  const visited = new Uint8Array(NUM_SQUARES * NUM_SQUARES);
  const queue = [];
  for (let i = iMin; i <= iMax; i++) {
    for (let j = jMin; j <= jMax; j++) {
      const key = i * NUM_SQUARES + j;
      if (!visited[key]) { visited[key] = 1; queue.push(key); }
    }
  }
  let head = 0;
  while (head < queue.length) {
    const key = queue[head++];
    if (ballCells.has(key)) { ai.isolated = false; return; }
    const ci = (key / NUM_SQUARES) | 0, cj = key % NUM_SQUARES;
    const neighbors = [
      ci > 0 ? key - NUM_SQUARES : -1,
      ci < NUM_SQUARES - 1 ? key + NUM_SQUARES : -1,
      cj > 0 ? key - 1 : -1,
      cj < NUM_SQUARES - 1 ? key + 1 : -1,
    ];
    for (const nk of neighbors) {
      if (nk >= 0 && !visited[nk]) {
        const ni = (nk / NUM_SQUARES) | 0, nj = nk % NUM_SQUARES;
        if (squares[ni][nj] === ownColor) { visited[nk] = 1; queue.push(nk); }
      }
    }
  }
  ai.isolated = true;
}

// AI movement: rotate toward desired angle, then move toward target
function aiMoveToward(player, targetX, targetY, speed, desiredAngle) {
  // Step 1: rotate toward desired angle (default: vertical)
  const goalAngle = desiredAngle ?? 0;
  const angleDiff = goalAngle - player.angle;
  if (Math.abs(angleDiff) > 0.01) {
    const dir = angleDiff > 0 ? 1 : -1;
    const nextAngle = Math.round((player.angle + dir * ROT_SNAP) / ROT_SNAP) * ROT_SNAP;
    if (isValidRotatedPos(player, player.cx, player.cy, nextAngle)) {
      player.angle = nextAngle;
    }
  } else if (player.angle !== goalAngle && isValidRotatedPos(player, player.cx, player.cy, goalAngle)) {
    player.angle = goalAngle;
  }

  // Step 2: move toward target
  const dx = Math.max(-speed, Math.min(speed, targetX - player.cx));
  const dy = Math.max(-speed, Math.min(speed, targetY - player.cy));
  const prevX = player.cx, prevY = player.cy;
  movePlayer(player, player.cx + dx, player.cy + dy);

  // Step 3: if blocked and wanted to move, try one rotation to get unstuck
  const wantedToMove = Math.abs(dx) + Math.abs(dy) > 1;
  const actuallyMoved = Math.abs(player.cx - prevX) + Math.abs(player.cy - prevY) > 0.5;
  if (wantedToMove && !actuallyMoved) {
    // Only try the direction closer to our goal angle to avoid oscillation
    const tryDir = angleDiff >= 0 ? ROT_SNAP : -ROT_SNAP;
    const tryAngle = Math.round((player.angle + tryDir) / ROT_SNAP) * ROT_SNAP;
    if (isValidRotatedPos(player, player.cx, player.cy, tryAngle)) {
      player.angle = tryAngle;
      movePlayer(player, player.cx + dx, player.cy + dy);
    }
  }
}

// Compute the best angle for the racket to face the target direction
function aiBestAngle(player, targetX, targetY) {
  const dx = targetX - player.cx, dy = targetY - player.cy;
  if (Math.abs(dx) + Math.abs(dy) < 5) return 0; // too close, stay vertical
  // Racket's long axis should be perpendicular to travel direction
  // Travel angle → perpendicular angle for the racket
  const travelAngle = Math.atan2(dy, dx);
  const perpAngle = travelAngle + Math.PI / 2;
  // Snap to nearest 45-degree multiple
  return Math.round(perpAngle / ROT_SNAP) * ROT_SNAP;
}

function updateAI(player, diffKey) {
  const skill = AI_SKILL[settings[diffKey]] ?? AI_SKILL.medium;

  // Derived parameters from skill (0-1)
  const speedMult = 0.3 + skill * 0.7;             // 0.30 – 1.00
  const reactionFrames = Math.round(20 * (1 - skill)); // 20 – 0
  const jitter = 40 * (1 - skill);                  // 40 – 0
  const usePrediction = skill >= 0.4;
  const seeksPowerups = skill >= 0.3;

  const playerKey = player.team === 'day' ? 'p1' : 'p2';
  const ai = aiState[playerKey];

  // Reaction delay — keep moving toward cached target
  if (ai.reactionCounter > 0) {
    ai.reactionCounter--;
    const speed = player.speed * speedMult;
    aiMoveToward(player, ai.targetX, ai.targetY, speed);
    aiCheckIsolation(player, playerKey, ai);
    chargeTeleport(player, playerKey, ai.isolated && teleportState[playerKey].remaining > 0);
    return;
  }
  ai.reactionCounter = reactionFrames;

  const isDay = player.team === 'day';
  const enemyColor = isDay ? NIGHT_COLOR : DAY_COLOR;

  // --- Gather info ---

  // Nearest own-team ball
  let ownBall = null, ownDist = Infinity;
  for (const b of balls) {
    if (b.team !== player.team) continue;
    const d = Math.hypot(b.x - player.cx, b.y - player.cy);
    if (d < ownDist) { ownDist = d; ownBall = b; }
  }

  // Nearest collectible powerup (on own-color squares)
  let bestPU = null, bestPUDist = Infinity;
  if (seeksPowerups) {
    for (const pu of powerups) {
      if (squares[pu.gridX][pu.gridY] === enemyColor) continue;
      const px = pu.gridX * SQUARE_SIZE + SQUARE_SIZE / 2;
      const py = pu.gridY * SQUARE_SIZE + SQUARE_SIZE / 2;
      const dist = Math.hypot(px - player.cx, py - player.cy);
      if (dist < bestPUDist) { bestPUDist = dist; bestPU = pu; }
    }
  }

  // Count enemy blocks near the ball — only trap when the ball is actually near enemy territory
  let trappedEnemy = 0;
  if (ownBall) {
    const radius = 6; // check 6-square radius around ball
    const bi = Math.floor(ownBall.x / SQUARE_SIZE), bj = Math.floor(ownBall.y / SQUARE_SIZE);
    const iMin = Math.max(0, bi - radius), iMax = Math.min(NUM_SQUARES - 1, bi + radius);
    const jMin = Math.max(0, bj - radius), jMax = Math.min(NUM_SQUARES - 1, bj + radius);
    for (let i = iMin; i <= iMax; i++)
      for (let j = jMin; j <= jMax; j++)
        if (squares[i][j] === enemyColor) trappedEnemy++;
  }

  // Don't trap near any edge — ball against an edge/corner has nowhere productive to paint
  const edgeBuf = SQUARE_SIZE * 4; // 4 squares from any edge
  const ballNearEdge = ownBall && (
    ownBall.x < edgeBuf || ownBall.x > CANVAS_SIZE - edgeBuf ||
    ownBall.y < edgeBuf || ownBall.y > CANVAS_SIZE - edgeBuf);

  // Hysteresis: stay trapping if pocket has < 80 enemy blocks, leave when >= 100 or 0
  if (trappedEnemy === 0 || trappedEnemy >= 100 || ballNearEdge) ai.stayTrapping = false;
  else if (trappedEnemy > 0 && trappedEnemy < 80) ai.stayTrapping = true;

  // --- Decide target ---
  let targetX = player.cx, targetY = player.cy;
  let desiredAngle = 0; // default: vertical racket

  if (bestPU && !ai.stayTrapping) {
    // Priority 1: Collect powerups (unless trapping productively)
    targetX = bestPU.gridX * SQUARE_SIZE + SQUARE_SIZE / 2;
    targetY = bestPU.gridY * SQUARE_SIZE + SQUARE_SIZE / 2;
    desiredAngle = aiBestAngle(player, targetX, targetY);
  } else if (ownBall && trappedEnemy > 0 && !ballNearEdge && ownDist < CANVAS_SIZE * 0.4 &&
             (isDay ? ownBall.x > CANVAS_SIZE * 0.35 : ownBall.x < CANVAS_SIZE * 0.65)) {
    // Priority 2: Trap own ball — only when nearby, enemy blocks exist, ball not near any edge
    const gap = player.width / 2 + ownBall.radius + 4;
    targetX = isDay ? ownBall.x - gap : ownBall.x + gap;
    targetX = Math.max(player.width / 2 + 2, Math.min(CANVAS_SIZE - player.width / 2 - 2, targetX));
    targetY = usePrediction ? predictBallY(ownBall, targetX) : ownBall.y;
    targetY += (Math.random() - 0.5) * jitter;

    // If ball is near a side edge, rotate racket to deflect it inward
    const edgeMargin = SQUARE_SIZE * 3;
    if (ownBall.x < edgeMargin || ownBall.x > CANVAS_SIZE - edgeMargin) {
      desiredAngle = ownBall.y < CANVAS_SIZE / 2 ? ROT_SNAP : -ROT_SNAP;
    } else {
      desiredAngle = 0;
    }
  } else {
    // Priority 3: Block opponent balls (no own ball available)
    let bestBall = null, bestUrgency = -Infinity;
    for (const ball of balls) {
      if (ball.team === player.team) continue;
      const urgency = isDay
        ? (ball.dx < 0 ? 1 + (CANVAS_SIZE - ball.x) / CANVAS_SIZE : (CANVAS_SIZE - ball.x) / CANVAS_SIZE * 0.3)
        : (ball.dx > 0 ? 1 + ball.x / CANVAS_SIZE : ball.x / CANVAS_SIZE * 0.3);
      if (urgency > bestUrgency) { bestUrgency = urgency; bestBall = ball; }
    }

    if (bestBall) {
      targetY = usePrediction ? predictBallY(bestBall, player.cx) : bestBall.y;
      targetX = isDay
        ? Math.max(40, Math.min(CANVAS_SIZE * 0.5 - 20, bestBall.x - 80))
        : Math.max(CANVAS_SIZE * 0.5 + 20, Math.min(CANVAS_SIZE - 40, bestBall.x + 80));
      targetY += (Math.random() - 0.5) * jitter;
    } else {
      targetX = isDay ? CANVAS_SIZE * 0.6 : CANVAS_SIZE * 0.4;
      targetY = CANVAS_SIZE / 2 + (Math.random() - 0.5) * 100;
    }
  }

  ai.targetX = targetX;
  ai.targetY = targetY;
  const speed = player.speed * speedMult;
  aiMoveToward(player, targetX, targetY, speed, desiredAngle);

  // Teleport: use if isolated from own balls (checked via flood-fill)
  aiCheckIsolation(player, playerKey, ai);
  chargeTeleport(player, playerKey, ai.isolated && teleportState[playerKey].remaining > 0);
}

function predictBallY(ball, targetX) {
  let sx = ball.x, sy = ball.y, sdx = ball.dx, sdy = ball.dy;
  for (let step = 0; step < 300; step++) {
    sx += sdx; sy += sdy;
    if (sy < BASE_BALL_RADIUS || sy > CANVAS_SIZE - BASE_BALL_RADIUS) sdy = -sdy;
    if (sx < BASE_BALL_RADIUS || sx > CANVAS_SIZE - BASE_BALL_RADIUS) sdx = -sdx;
    if ((sdx > 0 && sx >= targetX) || (sdx < 0 && sx <= targetX)) return sy;
  }
  return ball.y;
}

// ==================== BALL PHYSICS ====================
function updateBalls() {
  const now = game.tickCount / TICK_RATE;
  const piercingTeams = {
    day: effectStacks('day', 'PIERCE_BALL', now) > 0,
    night: effectStacks('night', 'PIERCE_BALL', now) > 0,
  };
  // Remove expired extra balls in-place (avoids allocating a new array via filter)
  for (let i = balls.length - 1; i >= 0; i--) {
    if (balls[i].isExtra && now >= balls[i].expiresAt) {
      balls[i] = balls[balls.length - 1]; balls.pop();
    }
  }

  for (const ball of balls) {
    const bigStacks = effectStacks(ball.team, 'BIGGER_BALL', now);
    ball.radius = BASE_BALL_RADIUS * (1 + bigStacks * BIGGER_BALL_MULT);

    const fastStacks = effectStacks(ball.team, 'FASTER_BALL', now);
    // Piercing temporarily overrides Fast Ball, without deleting its timer or
    // changing the ball's velocity. Any surviving boost resumes on expiry.
    const speedMult = piercingTeams[ball.team] ? 0.5 : 1 + fastStacks * FASTER_BALL_MULT;

    const totalSpeed = Math.sqrt(ball.dx * ball.dx + ball.dy * ball.dy) * speedMult;
    const subSteps = Math.max(2, Math.ceil(totalSpeed / (ball.radius * 0.5))); // higher density for trails
    const subDt = speedMult / subSteps;

    ball.bounceT = -1; // Reset per tick
    for (let s = 0; s < subSteps; s++) {
      const startX = ball.x;
      const startY = ball.y;
      const moveX = ball.dx * subDt;
      const moveY = ball.dy * subDt;
      const nx = startX + moveX;
      const ny = startY + moveY;

      // X-boundary
      if (nx >= CANVAS_SIZE - ball.radius && ball.dx > 0) {
        const t = Math.max(0, (CANVAS_SIZE - ball.radius - startX) / moveX);
        ball.bounceX = CANVAS_SIZE - ball.radius;
        ball.bounceY = startY + moveY * t;
        ball.bounceT = (s + t) / subSteps;
        ball.x = ball.bounceX; ball.dx = -ball.dx;
        ball.x += ball.dx * subDt * (1 - t);
      } else if (nx <= ball.radius && ball.dx < 0) {
        const t = Math.max(0, (ball.radius - startX) / moveX);
        ball.bounceX = ball.radius;
        ball.bounceY = startY + moveY * t;
        ball.bounceT = (s + t) / subSteps;
        ball.x = ball.bounceX; ball.dx = -ball.dx;
        ball.x += ball.dx * subDt * (1 - t);
      } else {
        ball.x = nx;
      }

      // Y-boundary
      if (ny >= CANVAS_SIZE - ball.radius && ball.dy > 0) {
        const t = Math.max(0, (CANVAS_SIZE - ball.radius - startY) / moveY);
        ball.bounceY = CANVAS_SIZE - ball.radius;
        // Note: we use current updated ball.x if it just hit X, or ny if not. 
        // Actually, to be super precise for bounceT, we store the Y contact.
        if (ball.bounceT === -1 || (s + t) / subSteps < ball.bounceT) {
          ball.bounceX = startX + moveX * t;
          ball.bounceY = CANVAS_SIZE - ball.radius;
          ball.bounceT = (s + t) / subSteps;
        }
        ball.y = CANVAS_SIZE - ball.radius; ball.dy = -ball.dy;
        ball.y += ball.dy * subDt * (1 - t);
      } else if (ny <= ball.radius && ball.dy < 0) {
        const t = Math.max(0, (ball.radius - startY) / moveY);
        if (ball.bounceT === -1 || (s + t) / subSteps < ball.bounceT) {
          ball.bounceX = startX + moveX * t;
          ball.bounceY = ball.radius;
          ball.bounceT = (s + t) / subSteps;
        }
        ball.y = ball.radius; ball.dy = -ball.dy;
        ball.y += ball.dy * subDt * (1 - t);
      } else {
        ball.y = ny;
      }

      if (ball.skipSquareCheck > 0) ball.skipSquareCheck--;
      else checkSquareCollision(ball, piercingTeams[ball.team]);

      checkRacketCollision(ball, player1);
      checkRacketCollision(ball, player2);
      if (settings.effectsEnabled && settings.particles) {
        let t = _trailPool.pop();
        if (t) { t.x = ball.x; t.y = ball.y; t.color = ball.ballColor; t.life = 1.0; t.radius = ball.radius * 0.4; }
        else { t = { x: ball.x, y: ball.y, color: ball.ballColor, life: 1.0, radius: ball.radius * 0.4 }; }
        ballTrails.push(t);
      }
    }
    // Clamping still ensures no one-pixel escapes
    ball.x = Math.max(ball.radius, Math.min(CANVAS_SIZE - ball.radius, ball.x));
    ball.y = Math.max(ball.radius, Math.min(CANVAS_SIZE - ball.radius, ball.y));

    addRandomness(ball);
  }

  // Ball-ball collision (elastic, handles different radii)
  for (let i = 0; i < balls.length - 1; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j];
      // Piercing balls can only rebound off rackets and the arena walls.
      if (piercingTeams[a.team] || piercingTeams[b.team]) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const distSq = dx * dx + dy * dy;
      const minDist = a.radius + b.radius;
      if (distSq < minDist * minDist && distSq > 0.001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist, ny = dy / dist;
        // Push apart
        const overlap = minDist - dist;
        a.x -= nx * overlap * 0.5; a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5; b.y += ny * overlap * 0.5;
        // Elastic velocity exchange along collision normal
        const dvx = a.dx - b.dx, dvy = a.dy - b.dy;
        const relV = dvx * nx + dvy * ny;
        if (relV > 0) { // approaching
          a.dx -= relV * nx; a.dy -= relV * ny;
          b.dx += relV * nx; b.dy += relV * ny;
          a.skipSquareCheck = 2;
          b.skipSquareCheck = 2;
        }
      }
    }
  }
}

function checkSquareCollision(ball, piercing = effectStacks(ball.team, 'PIERCE_BALL', game.tickCount / TICK_RATE) > 0) {
  let painted = false, bouncedX = false, bouncedY = false;
  const opponent = ball.team === 'day' ? player2 : player1;
  const r = ball.radius;

  // Check ALL grid squares overlapping the ball's bounding box
  const iMin = Math.max(0, Math.floor((ball.x - r) / SQUARE_SIZE));
  const iMax = Math.min(NUM_SQUARES - 1, Math.floor((ball.x + r) / SQUARE_SIZE));
  const jMin = Math.max(0, Math.floor((ball.y - r) / SQUARE_SIZE));
  const jMax = Math.min(NUM_SQUARES - 1, Math.floor((ball.y + r) / SQUARE_SIZE));

  for (let i = iMin; i <= iMax; i++) {
    for (let j = jMin; j <= jMax; j++) {
      if (squares[i][j] === ball.paintColor) continue;

      // Circle-vs-AABB overlap test
      const sqL = i * SQUARE_SIZE, sqT = j * SQUARE_SIZE;
      const closestX = Math.max(sqL, Math.min(sqL + SQUARE_SIZE, ball.x));
      const closestY = Math.max(sqT, Math.min(sqT + SQUARE_SIZE, ball.y));
      const dx = ball.x - closestX, dy = ball.y - closestY;
      if (dx * dx + dy * dy > r * r) continue;

      // Only bounce+paint if not protected by opponent racket
      if (rotatedRectOverlapsSquare(opponent, i, j)) continue;
      const oldColor = squares[i][j];
      squares[i][j] = ball.paintColor;
      if (oldColor === DAY_COLOR) { dayScore--; nightScore++; }
      else { dayScore++; nightScore--; }
      painted = true;

      // Keep capturing territory, but carry the same trajectory through it.
      if (piercing) continue;

      // Bounce direction: use vector from ball center to square center
      const scx = sqL + SQUARE_SIZE / 2, scy = sqT + SQUARE_SIZE / 2;
      if (Math.abs(ball.x - scx) > Math.abs(ball.y - scy)) {
        if (!bouncedX) { ball.dx = -ball.dx; bouncedX = true; }
      } else {
        if (!bouncedY) { ball.dy = -ball.dy; bouncedY = true; }
      }
    }
  }
  if (painted) {
    audio.playBounce(ball.team);
  }
}

function checkRacketCollision(ball, player) {
  const dx = ball.x - player.cx, dy = ball.y - player.cy;
  const c = Math.cos(-player.angle), s = Math.sin(-player.angle);
  const lx = dx * c - dy * s, ly = dx * s + dy * c;
  const hw = player.width / 2, hh = player.height / 2;

  const closestX = Math.max(-hw, Math.min(hw, lx));
  const closestY = Math.max(-hh, Math.min(hh, ly));
  const distX = lx - closestX, distY = ly - closestY;
  const distSq = distX * distX + distY * distY;

  if (distSq < ball.radius * ball.radius) {
    const c2 = Math.cos(player.angle), s2 = Math.sin(player.angle);
    let nx, ny;
    if (distSq < 0.01) {
      // Ball center inside racket — push out the nearest same-side edge
      const side = lx >= 0 ? 1 : -1;
      const edgeDist = side > 0 ? hw - lx : hw + lx;
      const pushDist = edgeDist + ball.radius + 1;
      nx = side * c2; ny = side * s2;
      ball.x += nx * pushDist; ball.y += ny * pushDist;
      clampBallToBounds(ball);
    } else {
      const dist = Math.sqrt(distSq);
      const nlx = distX / dist, nly = distY / dist;
      nx = nlx * c2 - nly * s2;
      ny = nlx * s2 + nly * c2;
      const overlap = ball.radius - dist;
      ball.x += nx * (overlap + 2); ball.y += ny * (overlap + 2);
      clampBallToBounds(ball);
    }
    // Reflect velocity
    const dot = ball.dx * nx + ball.dy * ny;
    if (dot < 0) { ball.dx -= 2 * dot * nx; ball.dy -= 2 * dot * ny; }
    // Angle variation
    const hitPos = ly / hh;
    ball.dy += hitPos * 1.8;
    // Physics power shot: add racket velocity component along normal
    const rvx = player.vx || 0, rvy = player.vy || 0;
    const racketVNorm = rvx * nx + rvy * ny; // racket speed projected onto bounce normal
    if (racketVNorm > 0.5) {
      // Racket was moving into the ball — apply moderate momentum transfer
      // Capped at 30% of MAX_SPEED to keep it realistic
      const boostAdd = Math.min(racketVNorm * 0.35, MAX_SPEED * 0.3);
      ball.dx += nx * boostAdd; ball.dy += ny * boostAdd;
      ball.powerBoost = boostAdd;
      ball.powerBoostTime = game.tickCount / TICK_RATE;
    }
    // Clamp speed (with decaying boost allowance, hard cutoff at 5s)
    const spd = Math.sqrt(ball.dx * ball.dx + ball.dy * ball.dy);
    const boostAge = game.tickCount / TICK_RATE - (ball.powerBoostTime || 0);
    const boostExtra = boostAge < 5 ? (ball.powerBoost || 0) * (1 - boostAge / 5) : 0;
    const dynamicMax = MAX_SPEED + boostExtra;
    if (spd > dynamicMax) { ball.dx = (ball.dx / spd) * dynamicMax; ball.dy = (ball.dy / spd) * dynamicMax; }

    ball.skipSquareCheck = 2; // brief skip to avoid immediate re-bounce into squares behind racket
    audio.playRacketHit();
    if (settings.effectsEnabled) {
      triggerScreenShake(0.8);
      if (settings.particles) for (let p = 0; p < 5; p++) particles.push(makeParticle(ball.x, ball.y, ball.ballColor));
    }
  }
}

function addRandomness(ball) {
  ball.dx += Math.random() * 0.02 - 0.01;
  ball.dy += Math.random() * 0.02 - 0.01;
  const boostAge = game.tickCount / TICK_RATE - (ball.powerBoostTime || 0);
  const boostExtra = boostAge < 5 ? (ball.powerBoost || 0) * (1 - boostAge / 5) : 0;
  const cap = MAX_SPEED + boostExtra;
  ball.dx = Math.min(Math.max(ball.dx, -cap), cap);
  ball.dy = Math.min(Math.max(ball.dy, -cap), cap);
  if (Math.abs(ball.dx) < MIN_SPEED) ball.dx = ball.dx > 0 ? MIN_SPEED : -MIN_SPEED;
  if (Math.abs(ball.dy) < MIN_SPEED) ball.dy = ball.dy > 0 ? MIN_SPEED : -MIN_SPEED;
}

// ==================== POWERUPS ====================
// Count active stacks of an effect (cumulative powerups)
function effectStacks(team, type, now) {
  const arr = activeEffects[team][type];
  if (!arr) return 0;
  let count = 0;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (now < arr[i]) count++;
    else { arr.splice(i, 1); } // clean up expired
  }
  return count;
}

const POWERUP_TYPES = ['BIGGER_BALL', 'EXTRA_BALL', 'BIGGER_RACKET', 'FASTER_BALL', 'SHRINK_RACKET', 'PIERCE_BALL'];
const POWERUP_HUD = { BIGGER_BALL: '\u25C9', EXTRA_BALL: '\u271A', BIGGER_RACKET: '\u21D5', FASTER_BALL: '\u00BB', SHRINK_RACKET: '\u2913', PIERCE_BALL: '\u21E5' };
const POWERUP_NAMES = { BIGGER_BALL: 'Big Ball', EXTRA_BALL: 'Extra Ball', BIGGER_RACKET: 'Big Racket', FASTER_BALL: 'Fast Ball', SHRINK_RACKET: 'Shrink Foe', PIERCE_BALL: 'Pierce Ball' };
const MIN_RACKET_HEIGHT = SQUARE_SIZE * 3; // minimum racket height (3 blocks)
const POWERUP_LIMITS = {
  BIGGER_BALL: 5,
  EXTRA_BALL: 8,
  BIGGER_RACKET: 3,
  FASTER_BALL: 4,
  SHRINK_RACKET: 3,
  PIERCE_BALL: 1, // Team-wide on/off effect; another pickup refreshes its duration.
};

// Mirrored powerup sequence state
let mirroredSeq = [];   // shuffled sequence of POWERUP_TYPES, shared by both teams
let mirroredIdx = { day: 0, night: 0 }; // per-team index into mirroredSeq

function updatePowerups() {
  const now = game.tickCount / TICK_RATE;
  const freq = settings.powerupFrequency;

  if (now - lastSpawn.day >= freq) {
    lastSpawn.day = now;
    spawnPowerup(DAY_COLOR);
  }
  if (now - lastSpawn.night >= freq) {
    lastSpawn.night = now;
    spawnPowerup(NIGHT_COLOR);
  }

  for (let idx = powerups.length - 1; idx >= 0; idx--) {
    const pu = powerups[idx];
    // Expire after 30s uncollected
    if (now - pu.spawnTime > 30) { powerups.splice(idx, 1); continue; }
    pu.pulsePhase += 0.05;
    const squareColor = squares[pu.gridX] ? squares[pu.gridX][pu.gridY] : null;

    for (const player of [player1, player2]) {
      const playerColor = player.team === 'day' ? DAY_COLOR : NIGHT_COLOR;
      if (!settings.freeMovement && squareColor !== playerColor) continue;
      const aabb = getRotatedAABB(player.cx, player.cy, player.width, player.height, player.angle);
      const puCx = pu.gridX * SQUARE_SIZE + SQUARE_SIZE / 2;
      const puCy = pu.gridY * SQUARE_SIZE + SQUARE_SIZE / 2;
      const margin = SQUARE_SIZE / 2;
      if (puCx >= aabb.left - margin && puCx <= aabb.right + margin &&
        puCy >= aabb.top - margin && puCy <= aabb.bottom + margin) {
        collectPowerup(pu, player);
        powerups.splice(idx, 1);
        break;
      }
    }
  }

  // Racket size effects — grow to max compatible size
  for (const [pl, team] of [[player1, 'day'], [player2, 'night']]) {
    const growStacks = effectStacks(team, 'BIGGER_RACKET', now);
    const shrinkStacks = effectStacks(team, 'SHRINK_RACKET', now);
    let desiredH = BASE_PLAYER_HEIGHT + (growStacks * SQUARE_SIZE * BIGGER_RACKET_MULT) - (shrinkStacks * SQUARE_SIZE * BIGGER_RACKET_MULT);
    desiredH = Math.max(MIN_RACKET_HEIGHT, desiredH);
    const canFit = (h) => {
      if (!isWithinBounds(pl.cx, pl.cy, pl.width, h, pl.angle)) return false;
      if (settings.freeMovement) return true;
      const ec = team === 'day' ? NIGHT_COLOR : DAY_COLOR;
      return isPerimeterValid(pl.cx, pl.cy, pl.width, h, pl.angle, SQUARE_SIZE, ec);
    };
    if (desiredH <= pl.height) {
      // Shrinking always works (smaller always fits)
      pl.height = desiredH;
    } else if (canFit(desiredH)) {
      pl.height = desiredH;
    } else {
      // Binary search for max height that fits
      let lo = pl.height, hi = desiredH;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (canFit(mid)) lo = mid; else hi = mid;
      }
      pl.height = lo;
    }
    // Clamp position using rotated AABB
    const aabb = getRotatedAABB(pl.cx, pl.cy, pl.width, pl.height, pl.angle);
    const halfH = (aabb.bottom - aabb.top) / 2;
    if (pl.cy > CANVAS_SIZE - halfH) pl.cy = CANVAS_SIZE - halfH;
    if (pl.cy < halfH) pl.cy = halfH;
  }

  updatePowerupHUD();
}

function spawnPowerup(color) {
  // Reservoir sampling: pick a random matching square without building an array
  let count = 0, pi = 0, pj = 0;
  for (let i = 0; i < NUM_SQUARES; i++)
    for (let j = 0; j < NUM_SQUARES; j++)
      if (squares[i][j] === color) {
        count++;
        if (Math.random() * count < 1) { pi = i; pj = j; }
      }
  if (count < 5) return;
  const pos = { i: pi, j: pj };
  let type;
  if (settings.mirroredPowerups) {
    const team = (color === DAY_COLOR) ? 'day' : 'night';
    // If this team needs a powerup that hasn't been generated yet, 
    // append a new batch to the global sequence.
    if (mirroredIdx[team] >= mirroredSeq.length) {
      const nextBatch = [...POWERUP_TYPES].sort(() => Math.random() - 0.5);
      mirroredSeq.push(...nextBatch);
    }
    type = mirroredSeq[mirroredIdx[team]++];
  } else {
    type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
  }
  powerups.push({ type, gridX: pos.i, gridY: pos.j, pulsePhase: Math.random() * Math.PI * 2, spawnTime: game.tickCount / TICK_RATE });
}

function collectPowerup(pu, collector) {
  const team = collector.team;
  const now = game.tickCount / TICK_RATE;
  const dur = pu.type === 'PIERCE_BALL' ? PIERCE_BALL_DURATION : settings.powerupDuration;
  if (pu.type === 'EXTRA_BALL') {
    const extraCount = balls.filter(b => b.team === team && b.isExtra && now < b.expiresAt).length;
    if (extraCount >= POWERUP_LIMITS.EXTRA_BALL) {
      // Replace oldest extra ball's expiry to extend duration
      let oldest = null;
      for (const b of balls) {
        if (b.team === team && b.isExtra && (!oldest || b.expiresAt < oldest.expiresAt)) oldest = b;
      }
      if (oldest) oldest.expiresAt = now + dur;
    } else {
      const startX = team === 'day' ? CANVAS_SIZE * 0.25 : CANVAS_SIZE * 0.75;
      const extra = makeBall(startX, CANVAS_SIZE / 2,
        (team === 'day' ? 1 : -1) * BASE_BALL_SPEED,
        (Math.random() > 0.5 ? 1 : -1) * BASE_BALL_SPEED, team);
      extra.isExtra = true;
      extra.expiresAt = now + dur;
      balls.push(extra);
    }
  } else {
    // SHRINK_RACKET applies to the opponent
    const effectTeam = pu.type === 'SHRINK_RACKET' ? (team === 'day' ? 'night' : 'day') : team;
    if (!activeEffects[effectTeam][pu.type]) activeEffects[effectTeam][pu.type] = [];
    const arr = activeEffects[effectTeam][pu.type];
    const limit = POWERUP_LIMITS[pu.type] || 3;
    if (arr.length >= limit) {
      // Replace oldest (earliest expiry) to extend duration
      let minIdx = 0;
      for (let i = 1; i < arr.length; i++) { if (arr[i] < arr[minIdx]) minIdx = i; }
      arr[minIdx] = now + dur;
    } else {
      arr.push(now + dur);
    }
  }

  // Quick respawn: cap next spawn to POWERUP_RESPAWN_QUICK seconds
  const sideKey = team;
  const freq = settings.powerupFrequency;
  const nextScheduled = lastSpawn[sideKey] + freq;
  if (nextScheduled - now > POWERUP_RESPAWN_QUICK) {
    lastSpawn[sideKey] = now - freq + POWERUP_RESPAWN_QUICK;
  }

  audio.playPowerup();
  triggerScreenShake(1);
  if (settings.effectsEnabled && settings.particles) {
    const px = pu.gridX * SQUARE_SIZE + SQUARE_SIZE / 2;
    const py = pu.gridY * SQUARE_SIZE + SQUARE_SIZE / 2;
    for (let p = 0; p < 10; p++) particles.push(makeParticle(px, py, ACCENT));
  }
}

/** The power-up icons last written for each team (updatePowerupHUD writes only a change). */
const _prevPowerupHtml = { day: null, night: null };

function updatePowerupHUD() {
  const now = game.tickCount / TICK_RATE;
  for (const [team, el, pKey] of [['day', dayPowerupsEl, 'p1'], ['night', nightPowerupsEl, 'p2']]) {
    let html = '';
    for (const type of POWERUP_TYPES) {
      const stacks = effectStacks(team, type, now);
      if (stacks > 0) html += `<span class="powerup-icon" title="${POWERUP_NAMES[type]}${stacks > 1 ? ' x' + stacks : ''}">${POWERUP_HUD[type]}${stacks > 1 ? stacks : ''}</span>`;
    }
    if (balls.some(b => b.team === team && b.isExtra && now < b.expiresAt))
      html += `<span class="powerup-icon" title="Extra Ball">\u271A</span>`;
    // Teleport charges
    const ts = teleportState[pKey];
    if (ts.remaining > 0) {
      const charging = ts.holdFrames > 0;
      const pct = charging ? Math.round(ts.holdFrames / TELEPORT_HOLD_FRAMES * 100) : 0;
      const style = charging ? 'opacity:1' : 'opacity:0.45';
      html += `<span class="powerup-icon teleport-icon" title="Teleport (both rotate 2s) x${ts.remaining}${charging ? ' — ' + pct + '%' : ''}" style="${style};cursor:pointer">\u21CC${ts.remaining}</span>`;
    }
    // Only a change rebuilds the icons: rewriting them on every tick made the browser restyle, lay out and repaint
    // the HUD sixty times a second (a quarter of a TV box's frame time in a match).
    if (_prevPowerupHtml[team] === html) continue;
    _prevPowerupHtml[team] = html;
    el.innerHTML = html;
    // Mirror to side HUD
    const sideEl = document.getElementById(team === 'day' ? 'side-day-powerups' : 'side-night-powerups');
    if (sideEl) sideEl.innerHTML = html;
  }
}

// Cached DOM refs for per-tick HUD updates (avoid getElementById every frame)
const _sideTimerL = document.getElementById('side-timer-left');
const _sideTimerR = document.getElementById('side-timer-right');
const _progBar = document.getElementById('progression-bar');
const _progDay = document.getElementById('prog-day');
const _progNight = document.getElementById('prog-night');
const _sideDayScore = document.getElementById('side-day-score');
const _sideNightScore = document.getElementById('side-night-score');
const _sideBarL = document.getElementById('side-hud-bar-left');
const _sideBarR = document.getElementById('side-hud-bar-right');
const _vprogDayL = _sideBarL ? _sideBarL.querySelector('.vprog-day') : null;
const _vprogNightL = _sideBarL ? _sideBarL.querySelector('.vprog-night') : null;
const _vprogDayR = _sideBarR ? _sideBarR.querySelector('.vprog-day') : null;
const _vprogNightR = _sideBarR ? _sideBarR.querySelector('.vprog-night') : null;
// Change-detection: only write DOM when values actually change
let _prevDayScore = -1, _prevNightScore = -1, _prevDayPct = -1, _prevShowBar = null;

function updateSideTimers() {
  const txt = timerEl.textContent;
  if (_sideTimerL) _sideTimerL.textContent = txt;
  if (_sideTimerR) _sideTimerR.textContent = txt;
}

// ==================== SCORE & WIN ====================
function updateScoreHUD() {
  if (dayScore !== _prevDayScore) {
    _prevDayScore = dayScore;
    dayScoreEl.textContent = dayScore;
    if (_sideDayScore) _sideDayScore.textContent = dayScore;
  }
  if (nightScore !== _prevNightScore) {
    _prevNightScore = nightScore;
    nightScoreEl.textContent = nightScore;
    if (_sideNightScore) _sideNightScore.textContent = nightScore;
  }
  // Progression bar
  const showBar = settings.progressionBar && (settings.winCondition === 'combined' || settings.winCondition === 'domination');
  if (showBar !== _prevShowBar) {
    _prevShowBar = showBar;
    _progBar.style.display = showBar ? 'flex' : 'none';
    if (_sideBarL) _sideBarL.classList.toggle('prog-hidden', !showBar);
    if (_sideBarR) _sideBarR.classList.toggle('prog-hidden', !showBar);
  }
  if (showBar) {
    const dayRaw = dayScore / TOTAL_SQUARES;
    const range = DOMINATION_THRESHOLD - 0.5;
    const dayPct = Math.max(0, Math.min(100, 50 + (dayRaw - 0.5) / range * 50));
    if (dayPct !== _prevDayPct) {
      _prevDayPct = dayPct;
      const dayStr = dayPct + '%';
      const nightStr = (100 - dayPct) + '%';
      _progDay.style.width = dayStr;
      _progNight.style.width = nightStr;
      if (_vprogDayL) _vprogDayL.style.height = dayStr;
      if (_vprogNightL) _vprogNightL.style.height = nightStr;
      if (_vprogDayR) _vprogDayR.style.height = dayStr;
      if (_vprogNightR) _vprogNightR.style.height = nightStr;
    }
  }
}

function checkWinCondition() {
  const now = game.tickCount / TICK_RATE;
  if (settings.winCondition !== 'domination') game.timeRemaining = Math.max(0, settings.duration - now);
  // (the clock's text changes once a second: written only then, not on every tick, see updatePowerupHUD)
  const timerText = settings.winCondition !== 'domination' ? formatTime(game.timeRemaining) : '';
  if (timerEl.textContent !== timerText) {
    timerEl.textContent = timerText;
    updateSideTimers();
  }

  const dayPct = dayScore / TOTAL_SQUARES, nightPct = nightScore / TOTAL_SQUARES;
  if (settings.winCondition === 'combined' || settings.winCondition === 'domination') {
    if (dayPct >= DOMINATION_THRESHOLD) { triggerWin('day', true); return; }
    if (nightPct >= DOMINATION_THRESHOLD) { triggerWin('night', true); return; }
  }
  if (settings.winCondition !== 'domination' && game.timeRemaining <= 0) {
    triggerWin(dayScore > nightScore ? 'day' : nightScore > dayScore ? 'night' : 'draw');
  }
}

function triggerWin(winner, isDomination) {
  game.state = 'gameover';
  syncWebMenuMusic();
  syncCornerKeys();
  game.winner = winner;
  clearGameInput();
  audio.playWin();
  if (settings.effectsEnabled && settings.particles) {
    const colors = winner === 'day' ? [DAY_COLOR, ACCENT, colorPalette.ArcticPowder]
      : winner === 'night' ? [NIGHT_COLOR, '#4488aa', '#2a6070']
        : [DAY_COLOR, NIGHT_COLOR, ACCENT];
    for (let i = 0; i < 80; i++)
      particles.push(makeConfetti(CANVAS_SIZE * Math.random(), CANVAS_SIZE * 0.3 * Math.random(),
        colors[Math.floor(Math.random() * colors.length)]));
  }
  clearTimeout(gameoverTimeout);
  gameoverTimeout = setTimeout(() => {
    gameoverTimeout = null;
    if (game.state !== 'gameover') return;
    const dayPctRaw = dayScore / TOTAL_SQUARES * 100;
    const nightPctRaw = nightScore / TOTAL_SQUARES * 100;
    const dayR = Math.round(dayPctRaw), nightR = Math.round(nightPctRaw);
    const scoreEl = document.getElementById('final-score');
    const titleEl = document.getElementById('winner-text');
    titleEl.style.color = '#D9E8E3';

    if (winner === 'draw') {
      titleEl.textContent = "IT'S A DRAW!";
      scoreEl.textContent = '';
    } else if (isDomination) {
      titleEl.textContent = `${winner.toUpperCase()} DOMINATES!`;
      scoreEl.textContent = '';
    } else {
      titleEl.textContent = `${winner.toUpperCase()} WINS!`;
      const winR = winner === 'day' ? dayR : nightR;
      scoreEl.textContent = `${winR}% territory (${dayScore} – ${nightScore})`;
    }
    document.getElementById('gameover').classList.remove('hidden');
  }, 1400);
}

// ==================== EFFECTS ====================
function makeParticle(x, y, color) {
  return {
    x, y, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8,
    color, life: 1, decay: 0.03 + Math.random() * 0.03, size: 3 + Math.random() * 4
  };
}
function makeConfetti(x, y, color) {
  return {
    x, y, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 10 - 2,
    gravity: 0.15, color, life: 1, decay: 0.004 + Math.random() * 0.006,
    size: 4 + Math.random() * 8, rotation: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.15
  };
}

function updateParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx; p.y += p.vy;
    if (p.gravity) p.vy += p.gravity;
    if (p.rotation !== undefined) p.rotation += p.rotSpeed;
    p.life -= p.decay;
    if (p.life <= 0) { particles[i] = particles[particles.length - 1]; particles.pop(); }
  }
  for (let i = ballTrails.length - 1; i >= 0; i--) {
    ballTrails[i].life -= 0.12;
    if (ballTrails[i].life <= 0) {
      _trailPool.push(ballTrails[i]); // recycle to pool
      ballTrails[i] = ballTrails[ballTrails.length - 1]; ballTrails.pop();
    }
  }
  screenShake.previousIntensity = screenShake.intensity;
  screenShake.previousPhase = screenShake.phase;
  if (screenShake.cooldown > 0) screenShake.cooldown--;
  if (screenShake.intensity > 0) {
    // One gentle out-and-back nudge, never a repeating vibration. Frequent
    // hits cannot prolong it or repeatedly move the board during a rally.
    screenShake.phase = Math.min(1, screenShake.phase + 1 / SHAKE_DURATION_TICKS);
    if (screenShake.phase >= 1 - Number.EPSILON) {
      screenShake.phase = 1;
      screenShake.intensity = 0;
    }
  }
}

// ==================== RENDERING ====================
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
function hexLerp(a, b, t) {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(
    Math.round(ar + (br - ar) * t),
    Math.round(ag + (bg - ag) * t),
    Math.round(ab + (bb - ab) * t)
  );
}

function drawStar(cx, cy, outerR, innerR, points) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI / points) - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    if (i === 0) ctx.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    else ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  ctx.closePath();
}

function drawSun(cx, cy, r, rays) {
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const spread = 0.18;
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.48 * Math.cos(a - spread), cy + r * 0.48 * Math.sin(a - spread));
    ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    ctx.lineTo(cx + r * 0.48 * Math.cos(a + spread), cy + r * 0.48 * Math.sin(a + spread));
    ctx.closePath();
    ctx.fill();
  }
}

function drawPowerupIcon(cx, cy, type, size) {
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = size * 0.08;
  const s = size * 0.28;
  switch (type) {
    case 'BIGGER_BALL':
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.75, 0, Math.PI * 2); ctx.stroke();
      break;
    case 'EXTRA_BALL':
      const bw = s * 0.22, bl = s * 0.7;
      ctx.fillRect(cx - bw, cy - bl, bw * 2, bl * 2);
      ctx.fillRect(cx - bl, cy - bw, bl * 2, bw * 2);
      break;
    case 'BIGGER_RACKET':
      ctx.fillRect(cx - s * 0.12, cy - s * 0.55, s * 0.24, s * 1.1);
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.85); ctx.lineTo(cx - s * 0.3, cy - s * 0.5); ctx.lineTo(cx + s * 0.3, cy - s * 0.5);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.85); ctx.lineTo(cx - s * 0.3, cy + s * 0.5); ctx.lineTo(cx + s * 0.3, cy + s * 0.5);
      ctx.closePath(); ctx.fill();
      break;
    case 'FASTER_BALL':
      ctx.lineWidth = size * 0.1; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.45, cy - s * 0.45);
      ctx.lineTo(cx + s * 0.05, cy);
      ctx.lineTo(cx - s * 0.45, cy + s * 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.45);
      ctx.lineTo(cx + s * 0.5, cy);
      ctx.lineTo(cx, cy + s * 0.45);
      ctx.stroke();
      ctx.lineCap = 'butt';
      break;
    case 'SHRINK_RACKET':
      // Inward arrows (shrinking)
      ctx.fillRect(cx - s * 0.12, cy - s * 0.55, s * 0.24, s * 1.1);
      ctx.beginPath();
      ctx.moveTo(cx, cy + s * 0.25); ctx.lineTo(cx - s * 0.3, cy - s * 0.1); ctx.lineTo(cx + s * 0.3, cy - s * 0.1);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.25); ctx.lineTo(cx - s * 0.3, cy + s * 0.1); ctx.lineTo(cx + s * 0.3, cy + s * 0.1);
      ctx.closePath(); ctx.fill();
      break;
    case 'PIERCE_BALL':
      // Arrow passing through a broken territory edge.
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.05, cy - s * 0.8); ctx.lineTo(cx - s * 0.05, cy - s * 0.3);
      ctx.moveTo(cx - s * 0.05, cy + s * 0.3); ctx.lineTo(cx - s * 0.05, cy + s * 0.8);
      ctx.moveTo(cx - s * 0.8, cy); ctx.lineTo(cx + s * 0.7, cy);
      ctx.moveTo(cx + s * 0.3, cy - s * 0.4); ctx.lineTo(cx + s * 0.7, cy); ctx.lineTo(cx + s * 0.3, cy + s * 0.4);
      ctx.stroke();
      break;
  }
}

// Squares: fill day as background, then batch-path all night cells into a single fill.
// Two fillStyle assignments per frame + one batched path — stays on the GPU path,
// unlike putImageData which can force canvas into software mode on mobile GPUs.
function renderSquares(shakeX = 0, shakeY = 0) {
  // Draw cell boundaries in physical pixels, rather than dividing rounded
  // coordinates back into world units: GPU float transforms can soften even
  // mathematically integer edges at non-integer resolution scales.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = DAY_COLOR;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = NIGHT_COLOR;
  ctx.beginPath();
  for (let i = 0; i < NUM_SQUARES; i++) {
    const col = squares[i];
    // Neighboring territory cells share integer physical pixel boundaries,
    // including when the world-to-screen scale is not an integer.
    const left = i === 0 ? Math.min(0, -shakeX) : Math.round(i * canvas.width / NUM_SQUARES);
    const right = i === NUM_SQUARES - 1 ? Math.max(canvas.width, canvas.width - shakeX) : Math.round((i + 1) * canvas.width / NUM_SQUARES);
    for (let j = 0; j < NUM_SQUARES; j++) {
      if (col[j] === NIGHT_COLOR) {
        const top = j === 0 ? Math.min(0, -shakeY) : Math.round(j * canvas.height / NUM_SQUARES);
        const bottom = j === NUM_SQUARES - 1 ? Math.max(canvas.height, canvas.height - shakeY) : Math.round((j + 1) * canvas.height / NUM_SQUARES);
        ctx.rect(left + shakeX, top + shakeY, right - left, bottom - top);
      }
    }
  }
  ctx.fill();
}

function screenShakeOffset(alpha) {
  if (!settings.effectsEnabled || !settings.screenShake) return { x: 0, y: 0 };
  const intensity = screenShake.previousIntensity + (screenShake.intensity - screenShake.previousIntensity) * alpha;
  const phase = screenShake.previousPhase + (screenShake.phase - screenShake.previousPhase) * alpha;
  const nudge = Math.sin(Math.PI * phase) * intensity;
  // Move the whole scene together and only by whole backing pixels. This
  // avoids re-antialiasing every edge. The sub-pixel CSS amplitude stays tiny
  // on large screens instead of increasing with the board's rendered size.
  return {
    x: Math.round(nudge * 0.75 * canvasPixelRatio) || 0,
    y: Math.round(nudge * 0.3 * canvasPixelRatio) || 0,
  };
}

function render(alpha = 1) {
  syncCanvasResolution();
  const shake = screenShakeOffset(alpha);
  renderSquares(shake.x, shake.y);
  ctx.setTransform(canvas.width / CANVAS_SIZE, 0, 0, canvas.height / CANVAS_SIZE, shake.x, shake.y);

  ctx.save();

  // Grid lines (single batched path)
  if (settings.effectsEnabled && settings.gridEffect) {
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 0; i <= NUM_SQUARES; i++) {
      const pos = i * SQUARE_SIZE;
      ctx.moveTo(pos, 0); ctx.lineTo(pos, CANVAS_SIZE);
      ctx.moveTo(0, pos); ctx.lineTo(CANVAS_SIZE, pos);
    }
    ctx.stroke();
  }

  // Ball trails
  if (settings.effectsEnabled && settings.particles) {
    for (const t of ballTrails) {
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.radius * t.life, 0, Math.PI * 2);
      ctx.fillStyle = t.color; ctx.globalAlpha = t.life * 0.1;
      ctx.fill(); ctx.closePath();
    }
    ctx.globalAlpha = 1;
  }

  // Powerups (stars for night territory, suns for day territory)
  for (const pu of powerups) {
    const px = pu.gridX * SQUARE_SIZE + SQUARE_SIZE / 2;
    const py = pu.gridY * SQUARE_SIZE + SQUARE_SIZE / 2;
    const pulse = 0.7 + 0.3 * Math.sin(pu.pulsePhase);
    const onDaySide = squares[pu.gridX] && squares[pu.gridX][pu.gridY] === DAY_COLOR;

    // Glow
    if (settings.effectsEnabled && settings.particles) {
      ctx.beginPath();
      ctx.arc(px, py, POWERUP_VISUAL_RADIUS * pulse * 1.1, 0, Math.PI * 2);
      ctx.globalAlpha = 0.12 * pulse;
      ctx.fillStyle = PU_COLOR;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Shape
    ctx.fillStyle = PU_COLOR;
    if (onDaySide) {
      drawSun(px, py, POWERUP_VISUAL_RADIUS * 0.6, 10);
    } else {
      drawStar(px, py, POWERUP_VISUAL_RADIUS * 0.6, POWERUP_VISUAL_RADIUS * 0.25, 5);
      ctx.fill();
    }

    // Icon
    drawPowerupIcon(px, py, pu.type, POWERUP_VISUAL_RADIUS);
  }

  // Players — blink racket during teleport charge (after 500ms)
  let p1Color = DAY_BALL_COLOR;
  if (teleportState.p1.holdFrames > TELEPORT_BLINK_START) {
    const t = (Math.sin((teleportState.p1.holdFrames - TELEPORT_BLINK_START) * TELEPORT_BLINK_SPEED * Math.PI / TELEPORT_HOLD_FRAMES * 2) + 1) / 2;
    p1Color = hexLerp(DAY_BALL_COLOR, ACCENT, t);
  }
  let p2Color = NIGHT_BALL_COLOR;
  if (teleportState.p2.holdFrames > TELEPORT_BLINK_START) {
    const t = (Math.sin((teleportState.p2.holdFrames - TELEPORT_BLINK_START) * TELEPORT_BLINK_SPEED * Math.PI / TELEPORT_HOLD_FRAMES * 2) + 1) / 2;
    p2Color = hexLerp(NIGHT_BALL_COLOR, ACCENT, t);
  }
  drawRotatedPlayer(player1, p1Color, alpha);
  drawRotatedPlayer(player2, p2Color, alpha);

  // Balls
  const piercingTeams = {
    day: effectStacks('day', 'PIERCE_BALL', game.tickCount / TICK_RATE) > 0,
    night: effectStacks('night', 'PIERCE_BALL', game.tickCount / TICK_RATE) > 0,
  };
  for (const ball of balls) {
    const drawX = ball.oldX + (ball.x - ball.oldX) * alpha;
    const drawY = ball.oldY + (ball.y - ball.oldY) * alpha;

    ctx.beginPath();
    ctx.arc(drawX, drawY, ball.radius, 0, Math.PI * 2);
    ctx.fillStyle = ball.ballColor; ctx.fill(); ctx.closePath();
    if (ball.radius > BASE_BALL_RADIUS) {
      ctx.beginPath();
      ctx.arc(drawX, drawY, ball.radius, 0, Math.PI * 2);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 1; ctx.stroke(); ctx.closePath();
    }
    // A steady outline communicates the gameplay state even with effects off.
    if (piercingTeams[ball.team]) {
      ctx.beginPath();
      ctx.arc(drawX, drawY, ball.radius + 3, 0, Math.PI * 2);
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2; ctx.stroke(); ctx.closePath();
    }
  }

  // Particles
  if (settings.effectsEnabled && settings.particles) {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      if (p.rotation !== undefined) {
        ctx.translate(p.x, p.y); ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }
  ctx.restore();

}

function drawRotatedPlayer(player, fillColor, alpha = 1) {
  const drawX = player.oldX + (player.cx - player.oldX) * alpha;
  const drawY = player.oldY + (player.cy - player.oldY) * alpha;
  const drawAngle = player.oldAngle + (player.angle - player.oldAngle) * alpha;

  ctx.save();
  ctx.translate(drawX, drawY);
  ctx.rotate(drawAngle);
  ctx.fillStyle = fillColor;
  ctx.fillRect(-player.width / 2, -player.height / 2, player.width, player.height);
  if (settings.effectsEnabled && settings.racketOutline) {
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-player.width / 2, -player.height / 2, player.width, player.height);
  }
  ctx.restore();
}

// Sync side HUD bars to align with the canvas (desktop touch landscape)
function syncSideHudAlignment() {
  if (!touchMode || !hasFinePointer) return;
  const c = canvas;
  const leftBar = document.getElementById('side-hud-bar-left');
  const rightBar = document.getElementById('side-hud-bar-right');
  if (!c || !leftBar || !rightBar) return;
  const canvasRect = c.getBoundingClientRect();
  const wrapperRect = c.closest('#game-wrapper').getBoundingClientRect();
  const offset = canvasRect.top - wrapperRect.top;
  const h = canvasRect.height;
  leftBar.style.marginTop = offset + 'px';
  rightBar.style.marginTop = offset + 'px';
  leftBar.style.height = h + 'px';
  rightBar.style.height = h + 'px';
}

// ==================== GAME LOOP ======================================
let lastFrameTime = null, accumulator = 0;

function gameLoop(timestamp) {
  requestAnimationFrame(gameLoop);
  if (lastFrameTime === null) lastFrameTime = timestamp;
  const delta = Math.max(0, Math.min(timestamp - lastFrameTime, 100));
  lastFrameTime = timestamp;

  if (game.state === 'gameover') {
    accumulator += delta;
    while (accumulator + 1e-7 >= TICK_MS) {
      updateParticles();
      accumulator = Math.max(0, accumulator - TICK_MS);
    }
    render(1);
    return;
  }
  if (game.state !== 'playing') return;

  accumulator += delta;
  while (accumulator + 1e-7 >= TICK_MS) {
    accumulator = Math.max(0, accumulator - TICK_MS);
    // Record state for interpolation
    player1.oldX = player1.cx; player1.oldY = player1.cy; player1.oldAngle = player1.angle;
    player2.oldX = player2.cx; player2.oldY = player2.cy; player2.oldAngle = player2.angle;
    for (const b of balls) { b.oldX = b.x; b.oldY = b.y; }

    game.tickCount++;
    updatePlayers();
    updateBalls();
    updatePowerups();
    updateParticles();
    updateScoreHUD();
    checkWinCondition();
    if (game.state !== 'playing') break;
  }
  // After physics: if a ball bounced this tick, start interpolation from the
  // wall so the ball visually touches the edge before moving away.
  for (const b of balls) {
    if (b.bounceT > 0 && b.bounceT <= 1) {
      b.oldX = b.bounceX;
      b.oldY = b.bounceY;
    }
  }
  const alpha = Math.min(1, accumulator / TICK_MS);
  render(alpha);
  syncSideHudAlignment();
}

// ==================== INPUT SETUP ====================
function normalizeKey(k) { return k.length === 1 ? k.toLowerCase() : k; }

document.addEventListener('keydown', e => {
  if (externalControls) return;
  const key = normalizeKey(e.key);
  if (listeningBtn) { handleKeyBindPress(e); return; }
  const focused = e.target?.closest?.('button, a[role="button"], input, select, textarea') || document.activeElement;
  const inControl = focused && !focused.closest?.('.hidden');
  const editing = inControl && ['INPUT', 'SELECT', 'TEXTAREA'].includes(focused.tagName);
  if (e.repeat) {
    if (key === 'Escape' || (!editing && ['Enter', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key))) e.preventDefault();
    return;
  }
  if (key === 'Escape') {
    e.preventDefault();
    if (!document.getElementById('keybind-overlay').classList.contains('hidden')) { closeKeybindUI(); playFeedback('back'); }
    else if (!document.getElementById('settings-overlay').classList.contains('hidden')) {
      const before = feedbackSequence; closeSettings(); if (before === feedbackSequence) playFeedback('back');
    } else if (game.state === 'playing' || game.state === 'paused') togglePause();
    return;
  }
  if (editing) return; // Sliders and text fields keep their normal keyboard input.
  if (inControl && (focused.tagName === 'BUTTON' || focused.getAttribute?.('role') === 'button') && (key === 'Enter' || key === ' ')) {
    e.preventDefault(); if (!focused.disabled && !focused.closest?.('.disabled')) focused.click(); return;
  }
  keys[key] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) e.preventDefault();
  if (key === ' ' && game.state === 'menu' &&
      document.getElementById('settings-overlay').classList.contains('hidden') &&
      document.getElementById('keybind-overlay').classList.contains('hidden')) { startGame(); return; }
  if (key === 'Enter') {
    // Submit the primary button of the currently visible overlay/menu
    const targets = [
      ['keybind-overlay', 'close-keys-btn'],
      ['settings-overlay', 'close-settings-btn'],
      ['pause-overlay', 'resume-btn'],
      ['gameover', 'play-again-btn'],
      ['menu', 'start-btn'],
    ];
    for (const [overlayId, btnId] of targets) {
      const overlay = document.getElementById(overlayId);
      if (overlay && !overlay.classList.contains('hidden')) {
        e.preventDefault();
        document.getElementById(btnId)?.click();
        break;
      }
    }
  }
});
document.addEventListener('keyup', e => { if (!externalControls) keys[normalizeKey(e.key)] = false; });

function clearGameInput() {
  for (const key of Object.keys(keys)) delete keys[key];
  joystickInput.p1 = joystickInput.p2 = null;
  dragTarget.p1 = dragTarget.p2 = null;
  for (const pk of ['p1', 'p2']) for (const dir of Object.keys(touchKeys[pk])) touchKeys[pk][dir] = false;
  document.querySelectorAll('.tkey.pressed').forEach(k => k.classList.remove('pressed'));
  for (const key of Object.keys(mobileRotate)) mobileRotate[key] = false;
  for (const key of Object.keys(rotHoldFrames)) rotHoldFrames[key] = 0;
  for (const key of ['p1', 'p2']) {
    externalInput[key] = neutralInput();
    teleportState[key].holdFrames = 0;
  }
  document.querySelectorAll('.rot-btn.pressed').forEach(btn => btn.classList.remove('pressed'));
}

function pauseGame() {
  clearGameInput();
  if (game.state !== 'playing') return;
  game.state = 'paused';
  syncWebMenuMusic();
  accumulator = 0;
  document.getElementById('pause-overlay').classList.remove('hidden');
  syncCornerKeys();
}

function resumeGame() {
  if (game.state !== 'paused') return;
  clearGameInput();
  game.state = 'playing';
  syncWebMenuMusic();
  lastFrameTime = null;
  accumulator = 0;
  document.getElementById('pause-overlay').classList.add('hidden');
  document.getElementById('settings-overlay').classList.add('hidden');
  audio.resume();
  playFeedback('resume');
  // the browser left full screen in the match (Back on Android): back to it (Resume's tap allows it)
  if (fullscreenOnResume) { fullscreenOnResume = false; if (!fullscreenElement() && fullscreenAvailable()) enterFullscreen(); }
  syncCornerKeys();
}

window.addEventListener('blur', pauseGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

function togglePause() {
  if (game.state === 'playing') { pauseGame(); playFeedback('pause'); }
  else if (game.state === 'paused') resumeGame();
}

// Touch movement. Stick is an analog joystick, Drag a touch pad that stands for the board,
// both never faster than the keys. Drag suits a tablet's or a car's larger screen; a phone
// keeps the joystick its small panels were laid out for. Keys are on-screen arrow keys,
// held like the keyboard's. Settings > Touch Movement overrides the choice.
const LARGE_TOUCH_SCREEN = 560; // CSS pixels, shorter side

// Stick: read like a console's analog stick. Its centre is where the finger lands in its area
// (a floating origin), and a finger that goes further than the stick's radius drags the centre
// along behind it, so turning back takes effect at once. The speed grows with the distance d
// from the centre, a fraction of the radius, the same in every direction (a radial dead zone:
// diagonals are as easy as straight lines): nothing up to STICK_DEAD_ZONE, full speed (the keys')
// from STICK_SATURATION out, and between them ((d - dead zone) / (saturation - dead zone)) ^
// STICK_CURVE, which leaves room for slow, precise moves (a third of full speed at half the
// radius). No smoothing: the racket answers the finger in the next tick.
// Sources: J. Sutphin, "Doing Thumbstick Dead Zones Right" (Game Developer, 2013): a radial dead
// zone, rescaled so that the speed starts from 0 at its edge; R. Juckett, "Interpreting Analog
// Sticks in INVERSUS" (Game Developer, 2018): an inner and an outer dead zone, then a curve on the
// magnitude; the Unity Input System's stick defaults (InputSettings: dead zone 0.125, full from
// 0.925) and its on-screen stick's dynamic origin. A finger has neither the wear nor the drift of
// a stick, so the inner dead zone is smaller than a gamepad's (0.08: 3 CSS px on the car's stick,
// a finger's tremor at rest), and as it cannot feel the rim, full speed comes a little sooner.
const STICK_DEAD_ZONE = 0.08, STICK_SATURATION = 0.88, STICK_CURVE = 1.8;
function stickSpeed(d) { // d: the finger's distance from the stick's centre, in radii; returns 0..1
  if (!(d > STICK_DEAD_ZONE)) return 0;
  if (d >= STICK_SATURATION) return 1;
  return Math.pow((d - STICK_DEAD_ZONE) / (STICK_SATURATION - STICK_DEAD_ZONE), STICK_CURVE);
}

// Drag: the pad stands for the board (absolute mapping, as on a pen tablet): a finger at a point
// of the pad sends the racket towards the same point of the board, at most at its own speed, so
// that from the pad's middle one stroke reaches any wall or corner, without lifting the finger.
// The pad's middle is the board's; its outer PAD_EDGE on each side stands for the wall itself,
// where the racket touches it, so that walls and corners are easy to hit. A pad laid over the
// board itself (an edition may add one) is the board: the racket goes to the point under
// the finger. Why not a relative pad (the racket follows the finger's movement), even with a
// trackpad's pointer acceleration: on a pad much smaller than the board it needs the finger lifted
// and put back, or a fast flick to go far, which the racket's speed limit could not follow anyway
// (the movement is then lost or stored up, and the finger no longer says where the racket goes).
// The finger's position goes through a One Euro filter (G. Casiez, N. Roussel, D. Vogel, "1€
// Filter: a simple speed-based low-pass filter for noisy input in interactive systems", CHI 2012):
// still when the finger rests, without lag when it moves fast. Tuned as the paper says, in board
// units per second: the cutoff 1 Hz it suggests to start from holds a resting finger still (on a
// small pad, 1 CSS px is about 10 board units); beta 0.007 raises the cutoff to 15 Hz for a stroke
// across the board in 0.4 s; the speed's own cutoff is the paper's 1 Hz.
const PAD_EDGE = 0.1;
const DRAG_FILTER = { minCutoff: 1, beta: 0.007, dCutoff: 1 };
function padToBoard(u, edge, lo, hi) { // u: 0..1 across the pad; lo..hi: where the racket can be
  const t = (u - edge) / (1 - 2 * edge);
  return lo + Math.max(0, Math.min(1, t)) * (hi - lo);
}
function oneEuroFilter({ minCutoff, beta, dCutoff }) {
  const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  let x = null, dx = 0;
  return {
    reset(value) { x = value; dx = 0; },
    filter(value, dt) { // dt: seconds since the last value
      if (x === null) { x = value; return x; }
      dx += alpha(dCutoff, dt) * ((value - x) / dt - dx);
      x += alpha(minCutoff + beta * Math.abs(dx), dt) * (value - x);
      return x;
    },
  };
}
// ==================== PHYSICAL SIZE OF THE TOUCH CONTROLS ====================
// CSS pixels per millimetre on this screen, an estimate. Self-contained, so that every game can copy it unchanged:
// pass the facts (screenFacts() below reads them from a browser) and get px per mm, or null where sizes do not
// matter (no touch: keyboard and mouse). The web cannot read a screen's real size, but a CSS pixel is nearly the same
// size within a family of devices:
//   - a host app that knows its screen says so: window.HostPxPerMm (a number, or a function returning one); exact.
//   - the car's edition (window.CarEdition) without that: 3.09 (15.4-inch 2560 x 1600 screen at 2.5x: 78.4 CSS px
//     per inch); exact for that car.
//   - iPad (an 'iPad' user agent, or iPadOS's desktop mode: platform 'MacIntel' with touch points): 132 per inch, true
//     for the 9.7- to 13-inch iPads (Apple: 264 ppi at 2x); the iPad mini 6 (744 x 1133) 163 per inch. Older iPad
//     minis (768 x 1024, like a 9.7-inch iPad, at 163) are read as 132: their controls are 19 % smaller than meant.
//   - iPhone and iPod: 153 per inch with three pixels to a CSS px, 163 with two (Apple's own figures; the minis, 165,
//     are read as 153).
//   - any other tablet (shorter side 600 CSS px or more): 142 per inch. Android's 8- to 13-inch ones are 134 to 160,
//     most of them 137 to 149 (their makers round the density to a bucket).
//   - any other phone: today's tall ones (1.9 to 2.4 times as high as wide) have screens of nearly one width, 65 to
//     73 mm, however many CSS px their makers or owners give it (360 to 480): as wide as a 6.3-inch one, 65.7 mm. Older
//     and squarer ones: 160 per inch, Android's own definition of a dp.
const PHONE_WIDTH_MM = 65.7;
function cssPxPerMm(facts) {
  const f = facts || {};
  const host = typeof f.hostPxPerMm === 'function' ? f.hostPxPerMm() : f.hostPxPerMm;
  if (typeof host === 'number' && isFinite(host) && host > 0) return host;
  if (f.carEdition) return 3.09;
  const ua = String(f.userAgent || '');
  if (/iPad/.test(ua) || (f.platform === 'MacIntel' && f.maxTouchPoints > 1)) {
    const short = Math.min(f.screenWidth || 0, f.screenHeight || 0), long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
    return (short === 744 && long === 1133 ? 163 : 132) / 25.4;
  }
  if (/iPhone|iPod/.test(ua)) return (!f.pixelRatio ? 160 : f.pixelRatio > 2.5 ? 153 : 163) / 25.4;
  if (f.touch) {
    const short = Math.min(f.screenWidth || 0, f.screenHeight || 0), long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
    if (short >= 600) return 142 / 25.4;
    return short && long >= 1.9 * short && long <= 2.4 * short ? short / PHONE_WIDTH_MM : 160 / 25.4;
  }
  return null;
}
// Whether this screen has room for arrow keys a thumb can play on: every tablet, and the car; a phone where they are as
// large as on a tall 6.3-inch one: as wide (65.7 mm, less 4 %), and 1.9 times as high as wide at least (upright, the
// keys are under the board). A smaller phone has the stick and the pad alone.
const ARROWS_WIDTH_MM = 63;
function arrowKeysFit(facts) {
  const f = facts || {}, perMm = cssPxPerMm(f);
  const short = Math.min(f.screenWidth || 0, f.screenHeight || 0), long = Math.max(f.screenWidth || 0, f.screenHeight || 0);
  return !perMm || !short || short >= 600 || (short / perMm >= ARROWS_WIDTH_MM && long >= 1.9 * short);
}
// the facts cssPxPerMm needs, from this browser
function screenFacts() {
  const nav = window.navigator || {}, scr = window.screen || {};
  return { hostPxPerMm: window.HostPxPerMm, carEdition: !!window.CarEdition, userAgent: nav.userAgent, platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints || 0, screenWidth: scr.width, screenHeight: scr.height, pixelRatio: window.devicePixelRatio, touch: hasTouch && !hasFinePointer };
}

// The controls' sizes (CSS px), one rule for every game (the fingers are the same): keys of 12.3 mm, 64 px on an
// 11-inch iPad and 38 px on the car, a pitch of 14.8 mm, gaps of 0.17 of the pitch, action keys 1.25 pitches less a
// gap wide, the stick of two players two pitches across; the same size in millimetres everywhere, never larger,
// never under 7 mm a key. The order of the layout's priorities: what was better before is never made worse; the board
// as large as the agreed rules allow (two players on a phone: the full height; one player upright: the full width on
// a phone); then the controls as large as fits; then room around them (below); the controls at the foot.
// No corner keys in a match (Back pauses wherever it exists, game.js "BACK PAUSES"; an
// iPhone's or iPad's home-screen web app, which has no Back: a tap on the board, game.js "BOARD TAP PAUSES").
// Seen from the player a panel is the stack of two rotate keys, a gap, then the movement control: the arrow keys'
// block or the pad (three keys and two gaps wide, two keys and a gap high) or the stick (as wide as high, never
// smaller than the keys' block). Its length (along) is reckoned with the arrow keys' block, the widest, so that the
// keys keep one size in every mode; its height (across) is the stick's or the block's.
// The room around a panel, seen from the player, a key being the key's height (in landscape the controls first move
// off their centre towards the board; the board shrinks only where that is not enough): the foot
// (under the controls, to the screen's edge, beyond its safe area) at most a key, half a key first; the gap (above
// the controls, to the nearest item of the score and power-up bar) a fifth of a key at least; the foot more than half
// a key only while the gap is at least as large as the foot. The board gives way only where these do not fit.
//   - Landscape (two players on a phone or tablet): the panels stand at the sides in the middle of the height, their
//     keys half a key at least from the top and bottom edges. The keys have their full size wherever the screen has the room;
//     where they and the board cannot both have it, the size with the most of both: the key's side to the power
//     KEYS_COUNT times the board's side (the other games' measure for players who share a screen). Across, from the
//     screen's edge to the side bar's items (style.css --bar-reach: 38 px from the board, the bar's 40 less its 2 px
//     padding, where the power-up pills fill the text column; a single player's board itself), free is the room the
//     panel leaves: the foot half of free less a fifth of a key, at least half a key and at most a key, the gap the
//     rest (a fifth of a key more than the foot, or all that is left beyond half a key). The board, two players' the
//     full height where it can, is as large as leaves a foot of half a key and a gap of a fifth (style.css --board,
//     --pad-inset);
//     a stick larger than the keys' block gives way first (so that the board is the same in every mode).
//     The stick stands further from the rotate keys than a key gap (stickGap), so that a thumb
//     on the stick never reaches them: as far as the panel's length allows, never further than STICK_GAP_MAX. That cap is in CSS px, not
//     millimetres, because the older version's spacing was: d930cc0 (the last version before the redesign) put
//     the stick 80 CSS px from its round rotate buttons along the panel (style.css "gap: 14px 80px"; 84.6 px edge to
//     edge, its buttons being circles), measured the same in Chromium on every screen it was looked at.
//   - Upright (one player on a phone or tablet; vw x vh: the layout's own width and height, also where it is
//     turned): the board at the top, its HUD under it (42 px: its score row and progress bar, the gap's end), the
//     controls centred at the foot, the board and its HUD in the middle of the space above the controls (the same
//     space above the board as the gap). free is the height the board, the HUD and the controls leave: a third of it
//     for the foot where that is half a key or more (at most a key), else half a key (the gap a fifth of a key at
//     least), the rest shared equally above the board and in the gap. Where free is under 0.9 of a key: on a phone,
//     whose board spans the width, the keys are smaller (never under 7 mm), then the board; on a tablet the board,
//     its keys keeping their size. A stick larger than the keys' block keeps the phone's board its full width.
//     The stick within the arrow keys' panel (never outside the room the keys would take): free,
//     the room the keys' block and its gap leave beside the stick; at its right (stickAfter) a key's width, less
//     where free has not a key and a half; at its left (stickGap) the rest, half a key at least where free has it.
//   - The car (car: window.CarEdition, one player or two): its screen stands upright in front of both players, so nothing is turned towards a
//     player. As upright, but with the screen's whole width: the board centred at the top, its HUD under it, and under
//     them the panels upright in the bottom corners (Day's at the left, Night's at the right; one player, their own),
//     each as far from the screen's side as from its foot (the car's Back is a swipe in from a side edge: the
//     controls keep clear of both edges alike). Two players: the room as upright, the board giving way as a tablet's:
//     half a key under the controls, more (up to a key) only while the gap above them and the room above the board
//     are as large. One player: the board and its HUD the full height, a fifth of a key above and under them, centred in the
//     width beside the player's controls; the controls a key off the foot and the side (the room above them is as
//     large). The corner keys stand at the top right in a match in the car (game.js "CORNER KEYS"): the board clears
//     them.
// safe: the layout's safe-area insets (top, right, bottom, left); mode: 'stick', 'drag' or 'keys'; car: the car's
// layout (window.CarEdition).
const KEY_PITCH_MM = 77 / (132 / 25.4); // (a pitch of 77 px on an 11-inch iPad: keys of 64, gaps of 13)
const STICK_PER_PITCH = 115.2 / 58;
const KEY_MIN_MM = 7;
const PANEL_PAD = 4;
const CORNER_KEY_W = 56;
const CORNER_KEY_H = 48;
const CORNER_CLEAR = 8;
const SOLO_HUD_H = 42;
const STICK_GAP_MAX = 80;
// in keys: the foot at least (FOOT_MIN) and at most (FOOT_MAX), the gap at least (GAP_MIN)
const FOOT_MIN = 0.5;
const FOOT_MAX = 1;
const GAP_MIN = 0.2;
// how much a key's size counts against the board's where two players' keys and board cannot both have the room
const KEYS_COUNT = { phone: 1.2, tablet: 1.5 };
// two players' side bars: 40 px, their items from 2 px off their outer edge (style.css --bar-reach)
const SIDE_BAR_REACH = 38;
function touchKeySizes({ vw, vh, pxPerMm, players, landscape, safe, mode = 'stick', car = false, side = 'day' }) {
  if (!pxPerMm) return null;
  const sa = Object.assign({ top: 0, right: 0, bottom: 0, left: 0 }, safe || {});
  const at = p => {
    const g = Math.round(0.17 * p), key = p - g, wide = Math.floor(1.25 * p) - g;
    const clusterH = 2 * key + g, clusterW = 3 * key + 2 * g;
    return { pitch: p, key, gap: g, wide, clusterW, clusterH, stick: Math.round(STICK_PER_PITCH * p), along: wide + g + clusterW + 2 * PANEL_PAD };
  };
  const small = Math.min(vw, vh) < LARGE_TOUCH_SCREEN;
  const minKey = Math.round(KEY_MIN_MM * pxPerMm);
  const ref = Math.round(KEY_PITCH_MM * pxPerMm);
  // the largest pitch, from the reference down, that fits (never under 7 mm a key: the smallest is kept where none fits)
  const largest = fits => { let p = ref; while (p > 1 && !fits(at(p)) && at(p - 1).key >= minKey) p--; return p; };
  const visible = s => mode === 'stick' ? Math.max(s.clusterH, s.stick) : s.clusterH;
  const corner = { layout: 'column', w: CORNER_KEY_W, h: CORNER_KEY_H };
  // an upright panel: the stick within the arrow keys' panel, a key's width at its right where the room has a key
  // and a half, half a key at its left at least
  const stickInPanel = s => {
    const free0 = s.gap + s.clusterW - s.stick;
    s.stickAfter = mode === 'stick' ? Math.max(0, Math.min(s.key, Math.floor(free0 - s.key / 2))) : 0;
    s.stickGap = mode === 'stick' ? Math.max(s.gap, free0 - s.stickAfter) : s.gap;
  };
  // the board, its HUD and an upright panel's room in a height: the board as large as leaves the foot's least
  // (footMin) and a fifth of a key above the controls and above the board; the foot a third of what is left where
  // that is footMin or more (at most a key), else footMin; the rest shared above the board and in the gap
  const uprightRoom = (s, width, height, footMin) => {
    const a = visible(s);
    const board = Math.max(0, Math.floor(Math.min(width, height - a - footMin - 2 * GAP_MIN * s.key)));
    const free = height - board - a;
    let foot = free / 3 >= footMin ? Math.min(FOOT_MAX * s.key, free / 3)
      : Math.max(0, Math.min(footMin, free - 2 * GAP_MIN * s.key));
    foot = Math.round(foot * 10) / 10;
    return { board, margin: (free - foot) / 2, foot, controls: a };
  };
  if (car) {
    // the car: the two panels side by side under the board, a key between them at least
    const s = at(largest(s => 2 * s.along + 2 * s.key <= vw - sa.left - sa.right));
    stickInPanel(s);
    s.corner = corner;
    const width = vw - sa.left - sa.right, height = vh - sa.top - sa.bottom - SOLO_HUD_H;
    if (players === 2) {
      const r = uprightRoom(s, width, height, FOOT_MIN * s.key);
      s.car = { board: r.board, top: sa.top + r.margin, left: sa.left + (width - r.board) / 2, foot: sa.bottom + r.foot,
        side: r.foot, margin: r.margin, controls: r.controls, footMargin: r.foot, spacing: null };
      return s;
    }
    // one player: the board and its HUD the full height, a fifth of a key above and under them; the controls in the
    // player's bottom corner, a key off the foot (nothing stands above them: the room above is as large) and as far
    // off the side; the board in the middle of the width beside them (the same room on either side of it). Day's
    // board has the corner keys beyond it (top right): where it would come within 8 px of them, the width it is
    // centred in ends at their edge instead.
    const k = s.key, a = visible(s), edge = GAP_MIN * k;
    const footMargin = Math.round(Math.max(FOOT_MIN * k, Math.min(FOOT_MAX * k, (vh - sa.top - sa.bottom - a) / 2)) * 10) / 10;
    // the side edge (inside the safe area) to the controls' inner edge: the panel's length, less the room at the
    // stick's right (the stick's panel is not turned: that room is on the inner side of Day's, the outer of Night's)
    const reach = footMargin + s.along - 2 * PANEL_PAD - (side === 'night' ? 0 : s.stickAfter);
    let room = width - reach;
    let board = Math.max(0, Math.floor(Math.min(height - 2 * edge, room - 2 * edge)));
    if (side !== 'night' && reach + (room + board) / 2 > width - CORNER_KEY_W - CORNER_CLEAR) {
      room = width - CORNER_KEY_W - CORNER_CLEAR - reach;
      board = Math.max(0, Math.floor(Math.min(board, room - 2 * edge)));
    }
    const spacing = (room - board) / 2;
    s.car = { board, top: sa.top + (height - board) / 2, left: sa.left + (side === 'night' ? spacing : reach + spacing),
      foot: sa.bottom + footMargin, side: footMargin, margin: (height - board) / 2, controls: a, footMargin, spacing };
    return s;
  }
  if (landscape) {
    const reach = players === 2 ? SIDE_BAR_REACH : 0;
    // the board beside the keys' block (style.css --board), and the panel's longest: its keys half a key off both ends
    const boardFor = s => Math.min(players === 2 ? vh : vh - 26, vw - 2 * (reach + s.clusterH + (FOOT_MIN + GAP_MIN) * s.key));
    const lengthFor = s => vh - 2 * FOOT_MIN * s.key + 2 * PANEL_PAD;
    const weight = small ? KEYS_COUNT.phone : KEYS_COUNT.tablet;
    let s = null, most = 0;
    for (let p = ref; p > 1 && at(p).key >= minKey; p--) {
      const c = at(p), worth = Math.pow(c.key, weight) * Math.max(0, boardFor(c));
      if (c.along <= lengthFor(c) && worth > most) { s = c; most = worth; }
    }
    if (!s) s = at(largest(() => false));
    // the stick no larger than its gutter has room for
    const stickRoom = (vw - boardFor(s)) / 2 - reach - (FOOT_MIN + GAP_MIN) * s.key;
    s.stick = Math.max(s.clusterH, Math.min(s.stick, Math.floor(stickRoom)));
    // the gap between the rotate keys and the stick: as wide as the panel's length has room for, at most
    // STICK_GAP_MAX, never under the key gap (the pad and the arrow keys: the key gap)
    s.stickGap = mode !== 'stick' ? s.gap
      : Math.max(s.gap, Math.min(STICK_GAP_MAX, Math.floor(lengthFor(s) - (s.wide + s.stick + 2 * PANEL_PAD))));
    s.stickAfter = 0;
    s.corner = corner;
    return s;
  }
  // upright: one player (two players upright are asked to turn the device)
  const width = vw - sa.left - sa.right;
  const height = vh - sa.top - sa.bottom - SOLO_HUD_H; // the board, the controls and the room above, between and under
  const least = s => (FOOT_MIN + 2 * GAP_MIN) * s.key; // the room the rules need at the least: 0.9 of a key
  const alongMax = width - 16;
  // a phone's board spans the width: its keys no larger than the room under it has
  const p = largest(s => s.along <= alongMax && (!small || s.clusterH + least(s) <= height - width));
  const s = at(p);
  if (small) s.stick = Math.max(s.clusterH, Math.min(s.stick, Math.floor(height - width - least(s))));
  stickInPanel(s);
  const r = uprightRoom(s, width, height, FOOT_MIN * s.key);
  s.corner = corner;
  s.solo = { board: r.board, top: sa.top + r.margin, foot: sa.bottom + r.foot, margin: r.margin, controls: r.controls, footMargin: r.foot };
  return s;
}
// The safe-area insets of the screen (CSS px: a notch, a home indicator; env() read through a probe element).
let safeProbe = null;
function screenSafeArea() {
  if (!document.body || typeof getComputedStyle !== 'function') return { top: 0, right: 0, bottom: 0, left: 0 };
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.setAttribute('aria-hidden', 'true');
    safeProbe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;'
      + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(safeProbe);
  }
  const cs = getComputedStyle(safeProbe), n = v => parseFloat(v) || 0;
  return { top: n(cs.paddingTop), right: n(cs.paddingRight), bottom: n(cs.paddingBottom), left: n(cs.paddingLeft) };
}
// The screen's safe-area insets in the layout's own frame (turned: the screen's right edge is the layout's foot on a
// landscape-primary screen, its left edge on a landscape-secondary one).
function layoutSafeArea(scr, turn) {
  if (turn === -90) return { top: scr.left, right: scr.top, bottom: scr.right, left: scr.bottom };
  if (turn === 90) return { top: scr.right, right: scr.bottom, bottom: scr.left, left: scr.top };
  return scr;
}
// Sets the sizes for this screen and match (style.css reads --key, --key-gap, --key-wide, --stick, --stick-gap and
// --stick-after, the corner keys' --ck-w, upright --solo-board, --solo-top and --solo-foot, and in the car --car-board,
// --car-top, --car-left, --car-foot and --car-side); without touch, or on a laptop with a mouse, the stylesheet's own sizes stay.
function sizeTouchControls() {
  const body = document.body, st = body && body.style;
  if (!st || typeof st.setProperty !== 'function') return null;
  const frame = layoutFrame();
  const safe = layoutSafeArea(screenSafeArea(), layoutTurn);
  for (const [k, v] of Object.entries(safe)) st.setProperty('--safe-' + k[0], v + 'px');
  const s = hasFinePointer ? null : touchKeySizes({ vw: frame.width, vh: frame.height, pxPerMm: cssPxPerMm(screenFacts()),
    players: settings.mode === 'ai' ? 1 : 2, landscape: !frame.upright, safe, mode: touchMovement(), car: carLayout(),
    side: settings.humanSide === 'night' ? 'night' : 'day' });
  const solo = s && s.solo && settings.mode === 'ai' ? s.solo : null;
  const car = s && s.car;
  for (const [name, v] of [['--key', s && s.key], ['--key-gap', s && s.gap], ['--key-wide', s && s.wide], ['--stick', s && s.stick],
    ['--stick-gap', s && s.stickGap], ['--stick-after', s && s.stickAfter],
    ['--ck-w', s && s.corner.w], ['--solo-board', solo && solo.board], ['--solo-top', solo && solo.top], ['--solo-foot', solo && solo.foot],
    ['--car-board', car && car.board], ['--car-top', car && car.top], ['--car-left', car && car.left], ['--car-foot', car && car.foot], ['--car-side', car && car.side]]) {
    if (v || v === 0) st.setProperty(name, v + 'px'); else st.removeProperty(name);
  }
  return s;
}

// ==================== ONE PLAYER UPRIGHT ====================
// One player on a phone or a tablet plays upright: the board, its HUD and the controls under them, as on a portrait screen. Not on the car
// (window.CarEdition: its screen is landscape for good; it has a layout of its own, carLayout), nor on a laptop or
// desktop. Where the browser can, the screen is locked upright (lockMatchOrientation: Android's browsers in full
// screen); where it cannot (iOS, or not in full screen) and the screen is landscape, the upright layout is drawn
// turned a quarter (style.css body.turned), so that it reads upright once the device is turned: its foot at the
// screen's natural bottom (the right edge in landscape-primary, from screen.orientation, else window.orientation,
// else landscape-primary is assumed). Touches are mapped through the turn (toLayout, layoutDelta).
// The car (window.CarEdition): its screen stands upright in front of both players: a match with a player by touch has the car's layout
// (body.car-layout, style.css "THE CAR"; touchKeySizes): the board and its HUD at the top, the panels upright in the
// bottom corners. AI vs AI, with no controls, keeps the board and its HUD as on any landscape screen.
function carLayout() {
  return !!window.CarEdition && touchMode && !hasFinePointer && settings.mode !== 'aivsai';
}
function wantsUpright() {
  return settings.mode === 'ai' && touchMode && !hasFinePointer && !window.CarEdition;
}
// The turn of the layout on the screen: 0, -90 (a quarter anticlockwise: its foot on the right) or 90.
let layoutTurn = 0;
function turnFor({ inMatch, upright, landscape, orientationType, windowOrientation }) {
  if (!inMatch || !upright || !landscape) return 0;
  if (typeof orientationType === 'string' && orientationType) return /secondary/.test(orientationType) ? 90 : -90;
  if (typeof windowOrientation === 'number') return windowOrientation === -90 ? 90 : -90;
  return -90;
}
// The window's size (CSS px) with no zoom, whatever the zoom is now. Safari on an iPhone or iPad zooms a page with two
// fingers whatever the page asks for (user-scalable=no, touch-action), and its window is then smaller by the zoom: a
// part of the page is out of sight. The scale alone does not tell: a host app can show the whole page at a scale of its
// own (an Android WebView's initial scale).
function pageZoom() {
  const vv = window.visualViewport;
  return vv && vv.scale > 1.01 && vv.width < document.documentElement.clientWidth - 1 ? vv.scale : 1;
}
function windowSize() {
  const zoom = pageZoom(), vv = window.visualViewport;
  return zoom === 1 ? { w: window.innerWidth, h: window.innerHeight } : { w: Math.round(vv.width * zoom), h: Math.round(vv.height * zoom) };
}
// The layout's own width and height (CSS px) and whether it is upright.
function layoutFrame() {
  const { w, h } = windowSize();
  return layoutTurn ? { width: h, height: w, upright: true } : { width: w, height: h, upright: !window.matchMedia('(orientation: landscape)').matches };
}
function syncUpright() {
  const body = document.body;
  if (!body) return;
  layoutTurn = turnFor({
    inMatch: body.classList.contains('game-active'), upright: wantsUpright(),
    landscape: window.matchMedia('(orientation: landscape)').matches,
    orientationType: window.screen && window.screen.orientation && window.screen.orientation.type,
    windowOrientation: window.orientation,
  });
  const frame = layoutFrame();
  body.classList.toggle('upright', frame.upright);
  body.classList.toggle('turned', layoutTurn !== 0);
  body.classList.toggle('turned-secondary', layoutTurn === 90);
  body.classList.toggle('car-layout', carLayout());
  if (body.style && typeof body.style.setProperty === 'function') {
    body.style.setProperty('--vw', frame.width / 100 + 'px');
    body.style.setProperty('--vh', frame.height / 100 + 'px');
  }
  markCanvasResolutionDirty();
}
// A point on the screen (client px) in the layout's own frame, and a move on the screen in it.
function toLayout(x, y) {
  if (layoutTurn === -90) return [windowSize().h - y, x];
  if (layoutTurn === 90) return [y, windowSize().w - x];
  return [x, y];
}
function layoutDelta(dx, dy) {
  if (layoutTurn === -90) return [-dy, dx];
  if (layoutTurn === 90) return [dy, -dx];
  return [dx, dy];
}
// A rectangle on the screen (a getBoundingClientRect) in the layout's own frame.
function layoutRect(r) {
  const [x1, y1] = toLayout(r.left, r.top), [x2, y2] = toLayout(r.right, r.bottom);
  const left = Math.min(x1, x2), top = Math.min(y1, y2);
  return { left, top, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
}
// Two players face each other across a landscape screen; one player on a phone or tablet plays upright. A browser
// that cannot lock (not in full screen, iOS) says no, and the turned layout stands in.
function lockMatchOrientation(inFullscreen) {
  const landscape = inFullscreen ? settings.mode !== 'ai' : settings.mode === '2p' && hasTouch;
  const want = landscape ? 'landscape' : wantsUpright() ? 'portrait' : null;
  const o = window.screen && window.screen.orientation;
  if (!want || !o || typeof o.lock !== 'function') return;
  try {
    const result = o.lock(want);
    if (result && typeof result.catch === 'function') result.catch(() => { });
  } catch (e) { /* not here */ }
}
// Safari's zoom is refused: two thumbs on the keys are enough for it, and a page zoomed by them keeps its place in the
// zoom, the match half off the screen. Its gesture anywhere, and the browser's own use of a finger that plays (in a
// match, on no menu nor button of one). A page zoomed all the same can be zoomed back: nothing is refused until it is.
// The controls go by pointer events, which come all the same; other browsers do as the page asks (touch-action).
function playsOn(target) {
  if (!document.body.classList.contains('game-active')) return false;
  return !(target && typeof target.closest === 'function' && target.closest('.overlay, a, input, button:not(.rot-btn)'));
}
function refuseZoom() {
  if (!('GestureEvent' in window) || !(navigator.maxTouchPoints > 0)) return;
  const refuse = e => { if (e.cancelable && pageZoom() === 1) e.preventDefault(); };
  for (const kind of ['gesturestart', 'gesturechange']) document.addEventListener(kind, refuse, { passive: false });
  for (const kind of ['touchstart', 'touchmove', 'touchend']) {
    document.addEventListener(kind, e => { if (playsOn(e.target)) refuse(e); }, { passive: false, capture: true });
  }
}
refuseZoom();
function syncMatchLayout() { syncUpright(); sizeTouchControls(); }
window.addEventListener('resize', syncMatchLayout);
window.addEventListener('orientationchange', syncMatchLayout);
if (window.screen && window.screen.orientation && typeof window.screen.orientation.addEventListener === 'function') {
  window.screen.orientation.addEventListener('change', syncMatchLayout);
}

function touchMovement() {
  const chosen = settings.touchMovement;
  if (chosen === 'stick' || chosen === 'drag' || (chosen === 'keys' && arrowKeysFit(screenFacts()))) return chosen;
  const { w, h } = windowSize();
  return Math.min(w, h) >= LARGE_TOUCH_SCREEN ? 'drag' : 'stick';
}
function applyTouchMovement() {
  const mode = touchMovement();
  document.body.classList.toggle('touch-drag', mode === 'drag');
  document.body.classList.toggle('touch-arrows', mode === 'keys');
  const help = document.getElementById('touch-move-help');
  if (help) help.textContent = mode === 'drag' ? 'Drag on your side\'s pad to move'
    : mode === 'keys' ? 'Hold your side\'s arrow keys to move' : 'Use side joysticks to move';
  // the stick is taller than the keys: an upright board's place depends on the mode
  if (document.body.classList.contains('game-active')) sizeTouchControls();
}
window.addEventListener('resize', () => { if (settings.touchMovement == null) applyTouchMovement(); });

// Joystick — minimal-latency using Pointer Events + setPointerCapture.
// Geometry is cached on layout changes (not per-touch), and input objects are
// reused to avoid GC allocations in the hot path.
function setupJoystick(areaId, knobId, pKeyOf) {
  // pKeyOf: 'p1' or 'p2', or a function that says whose it is when a finger comes down (the bottom panel
  // belongs to whichever side the player takes against the computer)
  let pKey = typeof pKeyOf === 'function' ? pKeyOf() : pKeyOf;
  const area = document.getElementById(areaId);
  const knob = document.getElementById(knobId);
  if (!area || !knob) return;
  let maxD = 22, halfKnob = 12;
  let active = false;
  // Pre-allocate input object — mutated in place, never recreated
  const inputObj = { dx: 0, dy: 0 };
  // Detect CSS rotation on the panel to counter-rotate knob visuals
  let cosR = 1, sinR = 0;

  function cacheGeometry() {
    const rect = area.getBoundingClientRect();
    maxD = Math.max(22, rect.width * 0.4);
    halfKnob = knob.offsetWidth / 2;
    // Detect panel rotation
    const panel = area.closest('.mobile-panel');
    if (!panel) { cosR = 1; sinR = 0; return; }
    const st = getComputedStyle(panel).transform;
    if (!st || st === 'none') { cosR = 1; sinR = 0; return; }
    const m = st.match(/matrix\(([^)]+)\)/);
    if (m) {
      const v = m[1].split(',').map(Number);
      cosR = v[0]; sinR = -v[1];
    }
  }

  // Cache geometry on layout changes instead of every pointer-down
  const layoutObserver = new ResizeObserver(cacheGeometry);
  layoutObserver.observe(area);
  window.addEventListener('orientationchange', () => setTimeout(cacheGeometry, 100));
  // Initial cache after first layout
  requestAnimationFrame(cacheGeometry);

  // Stick: the centre the finger's distance is measured from (screen space). Drag: the rectangle that
  // stands for the board, and its outer edge.
  let originX = 0, originY = 0;
  let dragging = false, padLeft = 0, padTop = 0, padWidth = 1, padHeight = 1, padEdge = PAD_EDGE, overBoard = false;
  function onDown(e) {
    if (externalControls) return;
    if (active) return; // already tracking a pointer
    active = true;
    if (typeof pKeyOf === 'function') pKey = pKeyOf();
    area.setPointerCapture(e.pointerId);
    audio.init(); audio.resume();
    if (touchMovement() === 'drag') {
      // in the layout's own frame (it may be turned on the screen: syncUpright)
      const board = layoutRect(canvas.getBoundingClientRect());
      const pad = layoutRect(area.getBoundingClientRect());
      const midX = pad.left + pad.width / 2, midY = pad.top + pad.height / 2;
      overBoard = midX > board.left && midX < board.right && midY > board.top && midY < board.bottom;
      const r = overBoard ? board : pad;
      padLeft = r.left; padTop = r.top; padWidth = Math.max(1, r.width); padHeight = Math.max(1, r.height);
      padEdge = overBoard ? 0 : PAD_EDGE;
      dragTarget[pKey] = { x: 0, y: 0, fx: oneEuroFilter(DRAG_FILTER), fy: oneEuroFilter(DRAG_FILTER), released: false };
      dragging = true;
      area.classList.add('dragging');
      dragTo(e);
      return;
    }
    // The stick's centre is where the finger lands: it starts still, whatever part of the area it touched.
    originX = e.clientX; originY = e.clientY;
    processPointer(e);
  }
  // Drag: the board point the finger's place on the pad stands for, where the racket's centre can be.
  function dragTo(e) {
    const target = dragTarget[pKey];
    if (!target) return;
    const player = pKey === 'p1' ? player1 : player2;
    const reach = getRotatedAABB(0, 0, player.width, player.height, player.angle);
    const [x, y] = toLayout(e.clientX, e.clientY);
    const u = (x - padLeft) / padWidth, v = (y - padTop) / padHeight;
    if (overBoard) {
      target.x = Math.max(reach.right, Math.min(CANVAS_SIZE - reach.right, u * CANVAS_SIZE));
      target.y = Math.max(reach.bottom, Math.min(CANVAS_SIZE - reach.bottom, v * CANVAS_SIZE));
    } else {
      target.x = padToBoard(u, padEdge, reach.right, CANVAS_SIZE - reach.right);
      target.y = padToBoard(v, padEdge, reach.bottom, CANVAS_SIZE - reach.bottom);
    }
  }
  function onMove(e) {
    if (externalControls || !active) return;
    // Screen space, like the joystick: the board is never turned.
    if (dragging) { dragTo(e); return; }
    processPointer(e);
  }
  function processPointer(e) {
    // Screen-space deltas from the stick's centre, which follows a finger that goes past the rim
    let sdx = e.clientX - originX, sdy = e.clientY - originY;
    const d = Math.hypot(sdx, sdy);
    if (d > maxD) {
      sdx *= maxD / d; sdy *= maxD / d;
      originX = e.clientX - sdx; originY = e.clientY - sdy;
    }
    // In the layout's own frame (the board's: the same as the screen's unless the layout is turned, syncUpright)
    const [fdx, fdy] = layoutDelta(sdx, sdy);
    // The knob shows the deflection from the area's middle, in the panel's local space
    const ldx = fdx * cosR - fdy * sinR, ldy = fdx * sinR + fdy * cosR;
    knob.style.transform = `translate3d(${ldx - halfKnob}px,${ldy - halfKnob}px,0)`;
    // Game input uses the board's deltas (player movement is in the board's orientation)
    inputObj.dx = fdx / maxD;
    inputObj.dy = fdy / maxD;
    joystickInput[pKey] = inputObj;
  }
  function onUp() {
    if (dragging) {
      dragging = false;
      area.classList.remove('dragging');
      if (dragTarget[pKey]) dragTarget[pKey].released = true;
    }
    active = false;
    joystickInput[pKey] = null;
    knob.style.transform = 'translate(-50%,-50%)';
  }
  area.addEventListener('pointerdown', onDown);
  area.addEventListener('pointermove', onMove);
  area.addEventListener('pointerup', onUp);
  area.addEventListener('pointercancel', onUp);
  area.addEventListener('lostpointercapture', onUp);
  window.addEventListener('blur', onUp);
  // Prevent touch-based scrolling/zooming on the joystick area
  area.style.touchAction = 'none';
}

// A finger that lands beside the keys, no further from one than a fifth of a key, presses the nearest: the keys have
// clear edges, a thumb that plays without looking has not. Every key, the arrows and the rotate keys; the stick and the
// pad keep what lands on them.
const KEY_REACH = 0.2;
const pressableKeys = []; // { el, press }: every arrow and rotate key, and what a finger on it does
function nearestKey(keys, x, y) {
  let best = null, least = Infinity;
  for (const k of keys) {
    const r = k.el.getBoundingClientRect();
    if (r.right <= r.left) continue; // (a panel that is not shown)
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < least && d <= KEY_REACH * Math.min(r.right - r.left, r.bottom - r.top)) { best = k; least = d; }
  }
  return best;
}
window.addEventListener('pointerdown', e => {
  if (!pressableKeys.length || externalControls || !playsOn(e.target)) return;
  if (e.target && typeof e.target.closest === 'function' && e.target.closest('.rot-btn, .joystick-area, #corner-keys')) return;
  const key = nearestKey(pressableKeys, e.clientX, e.clientY);
  if (!key) return;
  e.stopPropagation(); // (no tap on the board)
  key.press(e);
}, true);

function setupRotateBtn(btnId, keyOf) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  let key = typeof keyOf === 'function' ? keyOf() : keyOf;
  btn.style.touchAction = 'none';
  const press = e => {
    if (externalControls) return;
    hapticFeedback('confirm');
    e.stopPropagation();
    btn.setPointerCapture(e.pointerId);
    if (typeof keyOf === 'function') key = keyOf();
    mobileRotate[key] = true; btn.classList.add('pressed');
  };
  btn.addEventListener('pointerdown', press);
  pressableKeys.push({ el: btn, press });
  const up = () => { mobileRotate[key] = false; btn.classList.remove('pressed'); };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('lostpointercapture', up);
}

// Keys: on-screen arrow keys, held like the keyboard's. Each finger holds the key it is on, and may slide
// to the next one without lifting; two fingers on two arrows go diagonally.
function setupTouchKeys(blockId, pKeyOf) {
  const block = document.getElementById(blockId);
  if (!block) return;
  const keyEls = Array.from(block.querySelectorAll('.tkey'));
  const keys = keyEls.map(el => ({ el, press }));
  pressableKeys.push(...keys);
  const fingers = new Map(); // pointerId -> direction
  let pKey = typeof pKeyOf === 'function' ? pKeyOf() : pKeyOf;
  function dirAt(x, y) {
    const key = nearestKey(keys, x, y);
    return key && key.el.dataset.dir;
  }
  // A panel turned to face a player at a side of the screen turns its keys with it: each key then moves the racket
  // the way it points on the screen (as the stick does), the key at the top up, the one towards the board towards
  // it. Its turn is read from the panel's transform (a quarter turn either way, or none).
  const SCREEN_DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  let turn = null; // [a, b, c, d] of the panel's matrix, read when the first finger lands
  function readTurn() {
    const panel = block.parentNode; // the panel (index.html)
    const t = panel && panel.nodeType === 1 ? getComputedStyle(panel).transform : 'none';
    const m = t && t !== 'none' && t.match(/matrix\(([^)]+)\)/);
    turn = m ? m[1].split(',').slice(0, 4).map(Number) : null;
  }
  function onScreen(dir) {
    if (!turn || !dir) return dir;
    const [a, b, c, d] = turn, [x, y] = SCREEN_DIR[dir];
    const sx = a * x + c * y, sy = b * x + d * y;
    return Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : (sy > 0 ? 'down' : 'up');
  }
  function sync() {
    const held = new Set(fingers.values()), moves = new Set(Array.from(held, onScreen));
    for (const dir of Object.keys(touchKeys[pKey])) touchKeys[pKey][dir] = moves.has(dir);
    for (const k of keyEls) k.classList.toggle('pressed', held.has(k.dataset.dir));
  }
  block.style.touchAction = 'none';
  function press(e) {
    if (externalControls) return;
    e.preventDefault();
    if (!fingers.size) { if (typeof pKeyOf === 'function') pKey = pKeyOf(); readTurn(); }
    try { block.setPointerCapture(e.pointerId); } catch (err) { }
    audio.init(); audio.resume();
    fingers.set(e.pointerId, dirAt(e.clientX, e.clientY));
    sync();
  }
  block.addEventListener('pointerdown', press);
  block.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return;
    const dir = dirAt(e.clientX, e.clientY);
    if (dir !== fingers.get(e.pointerId)) { fingers.set(e.pointerId, dir); sync(); }
  });
  const up = e => { if (fingers.delete(e.pointerId)) sync(); };
  block.addEventListener('pointerup', up);
  block.addEventListener('pointercancel', up);
  block.addEventListener('lostpointercapture', up);
  window.addEventListener('blur', () => { fingers.clear(); sync(); });
  block.addEventListener('contextmenu', e => e.preventDefault());
}

// ==================== KEYBINDING UI ====================
let listeningBtn = null;
let keybindReturnTo = null;

function keyDisplayName(key) {
  const m = {
    ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192',
    ' ': 'Space', Escape: 'Esc', ',': ',', '.': '.'
  };
  return m[key] || (key.length === 1 ? key.toUpperCase() : key);
}

function buildKeyBindUI() {
  const grid = document.getElementById('keybind-grid');
  grid.innerHTML = '';
  for (const [pKey, label] of [['p1', 'Player 1 (Day)'], ['p2', 'Player 2 (Night)']]) {
    const sec = document.createElement('div');
    sec.className = 'keybind-section';
    sec.innerHTML = `<h3>${label}</h3>`;
    for (const [action, name] of [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['rotL', 'Rotate \u21BA'], ['rotR', 'Rotate \u21BB']]) {
      const row = document.createElement('div');
      row.className = 'keybind-row';
      row.innerHTML = `<span>${name}</span><button class="keybind-btn" data-player="${pKey}" data-action="${action}">${keyDisplayName(keyBindings[pKey][action])}</button>`;
      row.querySelector('.keybind-btn').addEventListener('click', function () { startListening(this); });
      sec.appendChild(row);
    }
    grid.appendChild(sec);
  }
}

function startListening(btn) {
  if (listeningBtn) { listeningBtn.classList.remove('listening'); restoreListeningBtn(); }
  listeningBtn = btn;
  btn.classList.add('listening');
  btn.textContent = '...';
}

function restoreListeningBtn() {
  if (!listeningBtn) return;
  const p = listeningBtn.dataset.player, a = listeningBtn.dataset.action;
  listeningBtn.textContent = keyDisplayName(keyBindings[p][a]);
  listeningBtn.classList.remove('listening');
  listeningBtn = null;
}

function handleKeyBindPress(e) {
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') { restoreListeningBtn(); playFeedback('back'); return; }
  const p = listeningBtn.dataset.player, a = listeningBtn.dataset.action;
  keyBindings[p][a] = normalizeKey(e.key);
  listeningBtn.textContent = keyDisplayName(normalizeKey(e.key));
  listeningBtn.classList.remove('listening');
  listeningBtn = null;
  saveSettings();
  updateControlsHelp();
  playFeedback('success');
}

function openKeybindUI(from) {
  keybindReturnTo = from === 'settings' ? 'settings' : 'menu';
  buildKeyBindUI();
  document.getElementById('keybind-overlay').classList.remove('hidden');
}
function closeKeybindUI() {
  if (listeningBtn) restoreListeningBtn();
  document.getElementById('keybind-overlay').classList.add('hidden');
  if (keybindReturnTo === 'settings') {
    document.getElementById('settings-overlay').classList.remove('hidden');
    document.getElementById('settings-keys-btn').focus?.();
  } else document.getElementById('config-keys-link').focus?.();
  keybindReturnTo = null;
}

function updateControlsHelp() {
  const b = keyBindings;
  const el = document.getElementById('desktop-controls-help');
  if (el) {
    el.innerHTML = `P1: ${keyDisplayName(b.p1.up)} ${keyDisplayName(b.p1.left)} ${keyDisplayName(b.p1.down)} ${keyDisplayName(b.p1.right)} + ${keyDisplayName(b.p1.rotL)}/${keyDisplayName(b.p1.rotR)} rotate &bull; P2: ${keyDisplayName(b.p2.up)} ${keyDisplayName(b.p2.left)} ${keyDisplayName(b.p2.down)} ${keyDisplayName(b.p2.right)} + ${keyDisplayName(b.p2.rotL)}/${keyDisplayName(b.p2.rotR)} rotate<br><a id="config-keys-link" role="button" tabindex="0">Configure Keys</a> &bull; <a id="menu-settings-link" role="button" tabindex="0">&#x2699; Settings</a> &bull; ESC: Pause`;
    document.getElementById('config-keys-link').addEventListener('click', openKeybindUI);
    document.getElementById('menu-settings-link').addEventListener('click', () => openSettings('menu'));
  }
}

// ==================== SETTINGS UI ====================
function openSettings(from) {
  settingsReturnTo = from || 'menu';
  const isInGame = game.state === 'playing' || game.state === 'paused';
  if (game.state === 'playing') {
    pauseGame();
    document.getElementById('pause-overlay').classList.add('hidden');
  }

  // Grey out game-logic settings when in-game
  document.querySelectorAll('.game-logic-setting').forEach(el => {
    el.classList.toggle('disabled', isInGame);
    el.querySelectorAll('button, input, select').forEach(control => { control.disabled = isInGame; });
  });

  syncSettingsUI();
  document.getElementById('settings-overlay').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settings-overlay').classList.add('hidden');
  saveSettings();
  if (settingsReturnTo === 'playing') {
    resumeGame();
  } else if (settingsReturnTo === 'pause') {
    document.getElementById('pause-overlay').classList.remove('hidden');
  }
  // 'menu' — menu is already showing
}

function syncSettingsUI() {
  // Sound
  setToggle('snd-toggle', settings.soundEnabled ? 'on' : 'off');
  setToggle('music-toggle', settings.menuMusicEnabled ? 'on' : 'off');
  setToggle('haptics-toggle', settings.hapticsEnabled ? 'on' : 'off');
  const hapticsRow = document.getElementById('haptics-row');
  if (hapticsRow) hapticsRow.classList.toggle('hidden', externalControls || !hasTouch || typeof navigator.vibrate !== 'function');
  document.getElementById('volume-slider').value = settings.soundVolume;
  document.getElementById('volume-label').textContent = settings.soundVolume + '%';

  // FX
  setToggle('fx-master', settings.effectsEnabled ? 'on' : 'off');
  setToggle('fx-shake', settings.screenShake ? 'on' : 'off');
  setToggle('fx-outline', settings.racketOutline ? 'on' : 'off');
  setToggle('fx-grid', settings.gridEffect ? 'on' : 'off');
  setToggle('fx-particles', settings.particles ? 'on' : 'off');
  setToggle('fx-progbar', settings.progressionBar ? 'on' : 'off');
  document.getElementById('fx-sub').style.opacity = settings.effectsEnabled ? '1' : '0.35';
  document.getElementById('fx-sub').style.pointerEvents = settings.effectsEnabled ? 'auto' : 'none';

  // Powerups
  document.getElementById('pu-freq-slider').value = settings.powerupFrequency;
  document.getElementById('pu-freq-label').textContent = settings.powerupFrequency + 's';
  document.getElementById('pu-dur-slider').value = settings.powerupDuration;
  document.getElementById('pu-dur-label').textContent = settings.powerupDuration + 's';

  // Gameplay
  setToggle('free-move-toggle', settings.freeMovement ? 'on' : 'off');
  setToggle('pu-mirror-toggle', settings.mirroredPowerups ? 'on' : 'off');
  setToggle('touch-mode-toggle', touchMode ? 'on' : 'off');
  setToggle('touch-move-toggle', touchMovement());
  // (a small phone has no room for the arrow keys)
  const arrows = document.getElementById('touch-move-keys');
  if (arrows) arrows.classList.toggle('hidden', !arrowKeysFit(screenFacts()));
  const moveRow = document.getElementById('touch-move-row');
  if (moveRow) moveRow.classList.toggle('hidden', !hasTouch);
  setToggle('theme-toggle', settings.theme || 'cyber');
  const touchRow = document.getElementById('touch-mode-row');
  if (touchRow) touchRow.classList.toggle('hidden', !hasTouch);
}

function setToggle(groupId, value) {
  const group = document.getElementById(groupId);
  if (!group) return;
  group.querySelectorAll('button').forEach(b => {
    b.classList.toggle('active', b.dataset.value === value);
  });
}

function setupSettingsUI() {
  // Toggle groups in settings
  const settingsToggles = {
    'snd-toggle': v => { settings.soundEnabled = v === 'on'; },
    'music-toggle': v => { settings.menuMusicEnabled = v === 'on'; },
    'haptics-toggle': v => { settings.hapticsEnabled = v === 'on'; },
    'fx-master': v => {
      settings.effectsEnabled = v === 'on';
      document.getElementById('fx-sub').style.opacity = v === 'on' ? '1' : '0.35';
      document.getElementById('fx-sub').style.pointerEvents = v === 'on' ? 'auto' : 'none';
    },
    'fx-shake': v => { settings.screenShake = v === 'on'; },
    'fx-outline': v => { settings.racketOutline = v === 'on'; },
    'fx-grid': v => { settings.gridEffect = v === 'on'; },
    'fx-particles': v => { settings.particles = v === 'on'; },
    'fx-progbar': v => { settings.progressionBar = v === 'on'; },
    'free-move-toggle': v => { settings.freeMovement = v === 'on'; },
    'pu-mirror-toggle': v => { settings.mirroredPowerups = v === 'on'; },
    'theme-toggle': v => { settings.theme = v; applyTheme(v); },
    'touch-move-toggle': v => { settings.touchMovement = v; applyTouchMovement(); },
    'touch-mode-toggle': v => {
      touchMode = v === 'on';
      settings.touchControls = touchMode;
      applyTouchMode();
      if (touchMode) initJoysticks();
    },
  };

  for (const [id, handler] of Object.entries(settingsToggles)) {
    const group = document.getElementById(id);
    if (!group) continue;
    group.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        handler(btn.dataset.value);
        saveSettings();
      });
    });
  }

  // Sliders
  const volSlider = document.getElementById('volume-slider');
  volSlider.addEventListener('input', () => {
    const v = parseInt(volSlider.value);
    audio.setVolume(v);
    document.getElementById('volume-label').textContent = v + '%';
    saveSettings();
  });

  const freqSlider = document.getElementById('pu-freq-slider');
  freqSlider.addEventListener('input', () => {
    settings.powerupFrequency = parseInt(freqSlider.value);
    document.getElementById('pu-freq-label').textContent = settings.powerupFrequency + 's';
    saveSettings();
  });

  const durSlider = document.getElementById('pu-dur-slider');
  durSlider.addEventListener('input', () => {
    settings.powerupDuration = parseInt(durSlider.value);
    document.getElementById('pu-dur-label').textContent = settings.powerupDuration + 's';
    saveSettings();
  });

  // Reset buttons
  const resetMap = {
    soundEnabled: () => { settings.soundEnabled = DEFAULT_ADV.soundEnabled; syncSettingsUI(); saveSettings(); },
    menuMusicEnabled: () => { settings.menuMusicEnabled = DEFAULT_ADV.menuMusicEnabled; syncSettingsUI(); saveSettings(); },
    hapticsEnabled: () => { settings.hapticsEnabled = DEFAULT_ADV.hapticsEnabled; syncSettingsUI(); saveSettings(); },
    soundVolume: () => { settings.soundVolume = DEFAULT_ADV.soundVolume; audio.setVolume(settings.soundVolume); syncSettingsUI(); saveSettings(); },
    effectsEnabled: () => { settings.effectsEnabled = DEFAULT_ADV.effectsEnabled; syncSettingsUI(); saveSettings(); },
    screenShake: () => { settings.screenShake = DEFAULT_ADV.screenShake; syncSettingsUI(); saveSettings(); },
    racketOutline: () => { settings.racketOutline = DEFAULT_ADV.racketOutline; syncSettingsUI(); saveSettings(); },
    gridEffect: () => { settings.gridEffect = DEFAULT_ADV.gridEffect; syncSettingsUI(); saveSettings(); },
    particles: () => { settings.particles = DEFAULT_ADV.particles; syncSettingsUI(); saveSettings(); },
    progressionBar: () => { settings.progressionBar = DEFAULT_ADV.progressionBar; syncSettingsUI(); saveSettings(); },
    powerupFrequency: () => { settings.powerupFrequency = DEFAULT_ADV.powerupFrequency; syncSettingsUI(); saveSettings(); },
    powerupDuration: () => { settings.powerupDuration = DEFAULT_ADV.powerupDuration; syncSettingsUI(); saveSettings(); },
    freeMovement: () => { settings.freeMovement = DEFAULT_ADV.freeMovement; syncSettingsUI(); saveSettings(); },
    mirroredPowerups: () => { settings.mirroredPowerups = DEFAULT_ADV.mirroredPowerups; syncSettingsUI(); saveSettings(); },
    theme: () => { settings.theme = DEFAULT_ADV.theme; applyTheme(settings.theme); syncSettingsUI(); saveSettings(); },
    touchMovement: () => {
      settings.touchMovement = null;
      applyTouchMovement();
      syncSettingsUI(); saveSettings();
    },
    touchControls: () => {
      settings.touchControls = null;
      touchMode = hasTouch && !hasFinePointer;
      applyTouchMode();
      syncSettingsUI(); saveSettings();
    },
  };

  document.querySelectorAll('.reset-btn[data-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      if (resetMap[key]) resetMap[key]();
    });
  });

  // Close / open
  document.getElementById('close-settings-btn').addEventListener('click', closeSettings);
  document.getElementById('settings-keys-btn').addEventListener('click', () => {
    document.getElementById('settings-overlay').classList.add('hidden');
    openKeybindUI('settings');
  });

  // Gear button
  document.getElementById('gear-btn').addEventListener('click', () => {
    audio.init(); audio.resume();
    if (game.state === 'playing') {
      openSettings('playing');
    } else if (game.state === 'paused') {
      document.getElementById('pause-overlay').classList.add('hidden');
      openSettings('pause');
    } else if (game.state === 'menu') {
      openSettings('menu');
    } else if (game.state === 'gameover') {
      openSettings('menu');
    }
  });

  // The pause key (corner keys): in a match only in the car
  const pauseKey = document.getElementById('pause-btn');
  if (pauseKey) pauseKey.addEventListener('click', () => {
    if (game.state === 'playing' || game.state === 'paused') togglePause();
  });

  // Pause settings button
  document.getElementById('pause-settings-btn').addEventListener('click', () => {
    document.getElementById('pause-overlay').classList.add('hidden');
    openSettings('pause');
  });
}

// ==================== MENU LOGIC ====================
function setupMenu() {
  document.querySelectorAll('#menu .toggle-group').forEach(group => {
    group.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        handleOptionChange(group.id, btn.dataset.value);
      });
    });
  });

  const slider = document.getElementById('duration-slider');
  const label = document.getElementById('duration-label');
  slider.addEventListener('input', () => {
    settings.duration = parseInt(slider.value);
    label.textContent = formatTime(settings.duration);
  });
  // Hidden feature: click duration label to enter arbitrary time
  label.addEventListener('click', () => {
    const input = prompt('Enter duration in seconds:', settings.duration);
    if (input !== null) {
      const val = parseInt(input);
      if (val > 0) {
        settings.duration = val;
        slider.max = Math.max(300, val);
        slider.value = val;
        label.textContent = formatTime(val);
      }
    }
  });

  document.getElementById('start-btn').addEventListener('click', startGame);
  document.getElementById('play-again-btn').addEventListener('click', startGame);
  document.getElementById('menu-btn').addEventListener('click', showMenu);
  document.getElementById('resume-btn').addEventListener('click', togglePause);
  document.getElementById('quit-btn').addEventListener('click', showMenu);
  document.getElementById('config-keys-link').addEventListener('click', openKeybindUI);
  document.getElementById('close-keys-btn').addEventListener('click', closeKeybindUI);
  document.getElementById('reset-keys-btn').addEventListener('click', () => {
    keyBindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
    saveSettings(); buildKeyBindUI(); updateControlsHelp();
  });

  // Menu settings links
  const msl = document.getElementById('menu-settings-link');
  if (msl) msl.addEventListener('click', () => openSettings('menu'));
  const mslm = document.getElementById('menu-settings-link-mobile');
  if (mslm) mslm.addEventListener('click', () => openSettings('menu'));
}

function handleOptionChange(groupId, value) {
  switch (groupId) {
    case 'mode-select':
      settings.mode = value;
      // In "vs AI", hide Day AI difficulty and only present Night AI difficulty but labeled as "AI Difficulty"
      // In "AI vs AI", present both.
      document.getElementById('ai-options').classList.toggle('hidden', value !== 'aivsai');
      document.getElementById('ai2-options').classList.toggle('hidden', value !== 'ai' && value !== 'aivsai');
      const lbl2 = document.getElementById('ai2-difficulty-label');
      if (lbl2) lbl2.textContent = value === 'aivsai' ? 'Night AI Difficulty' : 'AI Difficulty';

      document.getElementById('side-options').classList.toggle('hidden', value !== 'ai');
      applyAIClasses();
      break;
    case 'side-select':
      settings.humanSide = value === 'night' ? 'night' : 'day';
      applyAIClasses();
      break;
    case 'difficulty-select': settings.ai1Difficulty = value; break;
    case 'difficulty2-select': settings.aiDifficulty = value; break;
    case 'win-select':
      settings.winCondition = value;
      document.getElementById('duration-options').classList.toggle('hidden', value === 'domination');
      break;
  }
}

function showMenu() {
  clearTimeout(gameoverTimeout);
  gameoverTimeout = null;
  clearGameInput();
  game.state = 'menu';
  syncWebMenuMusic();
  document.body.classList.remove('game-active');
  syncUpright();
  // full screen stays as the player set it (the main screen's key); Back no longer pauses
  fullscreenOnResume = false;
  disarmBack();
  syncCornerKeys();
  const hint = document.getElementById('board-hint');
  if (hint) hint.classList.remove('show');
  document.getElementById('menu').classList.remove('hidden');
  document.getElementById('gameover').classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  document.getElementById('settings-overlay').classList.add('hidden');
  if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
  // Clear inline styles that would override CSS display rules
  document.getElementById('progression-bar').style.display = '';
}

function formatTime(s) {
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
}

// Teleport icon: click/tap to explain how to trigger
document.addEventListener('click', e => {
  if (e.target.closest('.teleport-icon')) {
    const msg = touchMode
      ? 'Hold both rotate buttons for 2 seconds to teleport your ball to your racket.'
      : `Hold both rotate keys (${keyDisplayName(keyBindings.p1.rotL)}+${keyDisplayName(keyBindings.p1.rotR)} or ${keyDisplayName(keyBindings.p2.rotL)}+${keyDisplayName(keyBindings.p2.rotR)}) for 2 seconds to teleport your ball to your racket.`;
    alert(msg);
  }
});

// ==================== GAME INIT ====================
function makeBall(x, y, dx, dy, team) {
  return {
    x, y, dx, dy, team,
    oldX: x, oldY: y,
    bounceX: 0, bounceY: 0, bounceT: -1,
    paintColor: team === 'day' ? DAY_COLOR : NIGHT_COLOR,
    ballColor: team === 'day' ? DAY_BALL_COLOR : NIGHT_BALL_COLOR,
    radius: BASE_BALL_RADIUS, isExtra: false, expiresAt: Infinity,
    skipSquareCheck: 0,
    powerBoost: 0, powerBoostTime: 0
  }; // for physics power shot
}

// Who the computer plays: both sides in AI vs AI; against the computer, the side the player did not take.
function isAIPlayer(pKey) {
  if (settings.mode === 'aivsai') return true;
  if (settings.mode !== 'ai') return false;
  return pKey === (settings.humanSide === 'night' ? 'p1' : 'p2');
}
// The player's own side against the computer (also in 2 players, player 1's: the bottom panel's owner).
function soloKey() { return settings.mode === 'ai' && settings.humanSide === 'night' ? 'p2' : 'p1'; }
function applyAIClasses() {
  document.body.classList.toggle('p1-ai', isAIPlayer('p1'));
  document.body.classList.toggle('p2-ai', isAIPlayer('p2'));
  document.body.classList.toggle('ai-mode', settings.mode !== '2p');
  // 'solo': one player against the computer, on 'human-night' or Day's side
  document.body.classList.toggle('solo', settings.mode === 'ai');
  document.body.classList.toggle('human-night', settings.mode === 'ai' && settings.humanSide === 'night');
  syncUpright();
  syncCornerKeys();
  sizeTouchControls();
}

function startGame() {
  clearTimeout(gameoverTimeout);
  gameoverTimeout = null;
  clearGameInput();
  audio.init(); audio.resume();
  document.getElementById('menu').classList.add('hidden');
  document.getElementById('gameover').classList.add('hidden');
  document.getElementById('pause-overlay').classList.add('hidden');
  document.getElementById('keybind-overlay').classList.add('hidden');
  document.getElementById('settings-overlay').classList.add('hidden');
  document.body.classList.add('game-active');
  applyAIClasses();

  // Two players on a touch screen in landscape, one player on a phone or tablet upright (where the browser can lock)
  lockMatchOrientation(false);

  squares = [];
  for (let i = 0; i < NUM_SQUARES; i++) {
    squares[i] = [];
    for (let j = 0; j < NUM_SQUARES; j++)
      squares[i][j] = i < NUM_SQUARES / 2 ? DAY_COLOR : NIGHT_COLOR;
  }

  balls = [
    makeBall(CANVAS_SIZE * 0.25, CANVAS_SIZE / 2, BASE_BALL_SPEED, -BASE_BALL_SPEED, 'day'),
    makeBall(CANVAS_SIZE * 0.75, CANVAS_SIZE / 2, -BASE_BALL_SPEED, BASE_BALL_SPEED, 'night'),
  ];

  const hw = BASE_PLAYER_WIDTH / 2;
  player1 = {
    cx: 30 + hw, cy: CANVAS_SIZE / 2, width: BASE_PLAYER_WIDTH, height: BASE_PLAYER_HEIGHT,
    speed: BASE_PLAYER_SPEED, team: 'day', angle: 0,
    oldX: 30 + hw, oldY: CANVAS_SIZE / 2, oldAngle: 0
  };
  player2 = {
    cx: CANVAS_SIZE - 30 - hw, cy: CANVAS_SIZE / 2, width: BASE_PLAYER_WIDTH, height: BASE_PLAYER_HEIGHT,
    speed: BASE_PLAYER_SPEED, team: 'night', angle: 0,
    oldX: CANVAS_SIZE - 30 - hw, oldY: CANVAS_SIZE / 2, oldAngle: 0
  };

  powerups = []; activeEffects = { day: {}, night: {} };
  particles = []; ballTrails = []; _trailPool = [];
  resetScreenShake();
  _prevDayScore = -1; _prevNightScore = -1; _prevDayPct = -1; _prevShowBar = null;
  teleportState = { p1: { holdFrames: 0, remaining: TELEPORT_MAX }, p2: { holdFrames: 0, remaining: TELEPORT_MAX } };
  dayScore = TOTAL_SQUARES / 2; nightScore = TOTAL_SQUARES / 2;
  lastSpawn = { day: 0, night: 0 };
  mirroredSeq = []; mirroredIdx = { day: 0, night: 0 };
  aiState = { p1: makeAiState(player1.cx, player1.cy), p2: makeAiState(player2.cx, player2.cy) };

  game.state = 'playing'; game.tickCount = 0; game.winner = null;
  syncWebMenuMusic();
  playFeedback('start');
  game.timeRemaining = settings.winCondition === 'domination' ? Infinity : settings.duration;
  lastFrameTime = null; accumulator = 0;
  syncCornerKeys();
  armBack(); // the tap that started the match lets the page add its entry for Back
  showBoardHint(); // a home-screen web app: a tap on the board pauses
  // Sync side HUDs after layout settles
  requestAnimationFrame(syncSideHudAlignment);
}

// ==================== EMBEDDED HOST API ====================
// Hosts own device discovery/mapping and send a complete input snapshot per
// player. Axes are -1..1, +x is right, +y is down; booleans are held actions.
// The host applies its device deadzone. Teleport charges for two seconds, just
// like holding both web rotation buttons. This API is dormant on the website.
let touchModeBeforeExternal = touchMode;
window.PongGame = Object.freeze({
  version: 1,
  activateExternalControls(enabled = true) {
    const active = Boolean(enabled);
    if (active === externalControls) return;
    clearGameInput();
    if (active) { touchModeBeforeExternal = touchMode; touchMode = false; }
    else touchMode = touchModeBeforeExternal;
    externalControls = active;
    syncWebMenuMusic();
    document.body.classList.toggle('external-controls', active);
    applyTouchMode();
  },
  setInput(playerIndex, input = {}) {
    if (!externalControls || (playerIndex !== 0 && playerIndex !== 1)) return false;
    const axis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    externalInput[playerIndex === 0 ? 'p1' : 'p2'] = {
      x: axis(input.x), y: axis(input.y),
      rotateLeft: input.rotateLeft === true,
      rotateRight: input.rotateRight === true,
      teleport: input.teleport === true,
    };
    return true;
  },
  clearInput: clearGameInput,
  feedback: playFeedback,
  unlockAudio: unlockFeedback,
  setFeedbackActive,
  getDiagnostics() {
    const rect = canvas.getBoundingClientRect();
    let display = {}, sound = { backend: 'Web Audio', ready: !!audio.ctx };
    try {
      if (window.AndroidHost && AndroidHost.getDisplayInfo) display = JSON.parse(AndroidHost.getDisplayInfo());
      if (window.AndroidHost && AndroidHost.getAudioInfo) sound = JSON.parse(AndroidHost.getAudioInfo());
    } catch (_) { /* A missing diagnostic must never block the settings screen. */ }
    return {
      display,
      renderer: { width: canvas.width, height: canvas.height, cssWidth: rect.width, cssHeight: rect.height, dpr: window.devicePixelRatio || 1 },
      audio: sound,
    };
  },
  getSettings() {
    return JSON.parse(JSON.stringify(settings));
  },
  configure(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('Settings must be an object');
    const booleanKeys = ['soundEnabled', 'menuMusicEnabled', 'hapticsEnabled', 'effectsEnabled', 'freeMovement', 'mirroredPowerups',
      'screenShake', 'racketOutline', 'particles', 'gridEffect', 'progressionBar'];
    const ranges = { soundVolume: [0, 100], powerupFrequency: [5, 60], powerupDuration: [10, 120] };
    const logicKeys = ['freeMovement', 'mirroredPowerups', 'powerupFrequency', 'powerupDuration'];
    // Validate the whole update before changing anything or persisting it.
    for (const [key, value] of Object.entries(options)) {
      if (booleanKeys.includes(key)) {
        if (typeof value !== 'boolean') throw new TypeError(key + ' must be true or false');
      } else if (Object.prototype.hasOwnProperty.call(ranges, key)) {
        const [min, max] = ranges[key];
        if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(key + ' must be between ' + min + ' and ' + max);
      } else if (key === 'theme') {
        if (!['cyber', 'coral', 'sunset'].includes(value)) throw new RangeError('Unknown color theme');
      } else {
        throw new RangeError('Unknown setting: ' + key);
      }
      if (logicKeys.includes(key) && (game.state === 'playing' || game.state === 'paused')) {
        throw new Error('Gameplay settings cannot change during a match');
      }
    }
    Object.assign(settings, options);
    if (options.soundVolume !== undefined) audio.setVolume(options.soundVolume);
    if (options.theme !== undefined) applyTheme(options.theme);
    syncSettingsUI();
    saveSettings();
    return JSON.parse(JSON.stringify(settings));
  },
  getState() {
    return {
      state: game.state, mode: settings.mode, difficulty: settings.aiDifficulty,
      duration: settings.duration, winCondition: settings.winCondition,
      timeRemaining: Number.isFinite(game.timeRemaining) ? game.timeRemaining : null,
      winner: game.winner, scores: { day: dayScore, night: nightScore },
      players: [player1, player2].map(player => player ? {
        x: player.cx, y: player.cy, angle: player.angle, team: player.team,
      } : null),
      teleports: ['p1', 'p2'].map(key => ({
        remaining: teleportState[key].remaining,
        charge: teleportState[key].holdFrames / TELEPORT_HOLD_FRAMES,
      })),
      externalControls,
    };
  },
  start(options = {}) {
    if (options.mode !== undefined && !['ai', '2p', 'aivsai'].includes(options.mode)) throw new RangeError('Unknown game mode');
    if (options.side !== undefined && !['day', 'night'].includes(options.side)) throw new RangeError('Unknown side');
    if (options.difficulty !== undefined && !Object.prototype.hasOwnProperty.call(AI_SKILL, options.difficulty)) throw new RangeError('Unknown AI difficulty');
    if (options.duration !== undefined && (!Number.isFinite(options.duration) || options.duration <= 0)) throw new RangeError('Duration must be positive seconds');
    if (options.winCondition !== undefined && !['combined', 'timed', 'domination'].includes(options.winCondition)) throw new RangeError('Unknown win condition');
    if (options.mode !== undefined) handleOptionChange('mode-select', options.mode);
    if (options.side !== undefined) handleOptionChange('side-select', options.side);
    if (options.difficulty !== undefined) settings.aiDifficulty = settings.ai1Difficulty = options.difficulty;
    if (options.duration !== undefined) settings.duration = options.duration;
    if (options.winCondition !== undefined) settings.winCondition = options.winCondition;
    startGame();
  },
  pause: pauseGame,
  resume: resumeGame,
  showMenu,
});

// ==================== BOOT ====================
loadSettings();
applyTouchMovement();
syncMatchLayout();
setupMenu();
setupSettingsUI();
updateControlsHelp();

let joysticksInitialized = false;
function initJoysticks() {
  if (joysticksInitialized) return;
  joysticksInitialized = true;
  setupJoystick('joystick-p1', 'knob-p1', 'p1');
  setupJoystick('joystick-p2', 'knob-p2', 'p2');
  setupJoystick('joystick-p1b', 'knob-p1b', soloKey); // bottom panel (AI mode): the player's side
  setupTouchKeys('keys-p1', 'p1');
  setupTouchKeys('keys-p2', 'p2');
  setupTouchKeys('keys-p1b', soloKey);
  setupRotateBtn('rot-p1-ccw', 'p1ccw');
  setupRotateBtn('rot-p1-cw', 'p1cw');
  setupRotateBtn('rot-p2-ccw', 'p2ccw');
  setupRotateBtn('rot-p2-cw', 'p2cw');
  setupRotateBtn('rot-p1b-ccw', () => soloKey() + 'ccw'); // bottom panel rotate
  setupRotateBtn('rot-p1b-cw', () => soloKey() + 'cw');
}
if (touchMode) initJoysticks();

// ==================== CORNER KEYS ====================
// Back pauses, so a match needs no key of its own for it (in an iPhone's or iPad's home-screen web app, which has no
// Back, a tap on the board pauses: "BOARD TAP PAUSES" below). So with touch controls (body.is-mobile), the flat key in the top corner
// (index.html #corner-keys, style.css) shows only on the main screen and the game-over screen (body.corner-menu): the
// extra key alone, at the top right: a host app's key (window.HostCornerKey), else a full-screen toggle where the
// browser can go full screen, else none. In a match there is none, but in the car (carCornerKeys, body.corner-match): the extra key (the host's car key)
// above the pause key, a line between them, at the top right, where no car layout puts the board or the controls
// (touchKeySizes). Back still pauses there.
// The pause menu has the same extra key as a button of its own (#pause-screen-btn), labelled.
//
// window.HostCornerKey is optional; a host app (an Android app around the game) sets it before the page's load event:
//   attach(element) called once for each element that shows the host's key (the corner key, and the icon of the
//                   pause menu's button): the host fills and updates its content (an icon SVG) and its aria-label
//                   itself, which the pause menu's button shows as its label
//   tap()           the key was tapped (in a match, it is paused)
// The game shows the host's key itself wherever it is wanted (window.GamePlacesHostKey: a host adds none of its
// own, such as the car's key in the menus). Every call to it is guarded: a broken host never breaks the game.

// An iPhone's or iPad's home-screen web app: no Back, so a tap on the board pauses there.
// The car: the corner keys stay in a match (its screen's top right is free in every car layout).
function carCornerKeys() { return !!window.CarEdition && touchMode && !hasFinePointer; }
function homeScreenApp() {
  const nav = window.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  return !!nav && nav.standalone === true;
}

const FULLSCREEN_ENTER_SVG = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/></svg>';
const FULLSCREEN_EXIT_SVG = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4"/></svg>';
function fullscreenAvailable() { return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled); }
function fullscreenElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
let leavingFullscreen = false;   // our own exitFullscreen, not the browser's Back
let fullscreenOnResume = false;  // the browser left full screen in a match: Resume goes back to it
function enterFullscreen() {
  const page = document.documentElement;
  const request = page.requestFullscreen || page.webkitRequestFullscreen;
  if (!request) return;
  // Two players face each other across a landscape screen; one player on a phone or tablet plays upright.
  const lock = () => lockMatchOrientation(true);
  try {
    const result = request.call(page);
    if (result && result.then) result.then(lock, () => { }); else lock();
  } catch (e) { /* refused: the page stays as it is */ }
}
function exitFullscreen() {
  if (!fullscreenElement()) return;
  leavingFullscreen = true;
  if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  try {
    const result = exit && exit.call(document);
    if (result && result.catch) result.catch(() => { });
  } catch (e) { leavingFullscreen = false; /* already left */ }
}
function toggleFullscreen() {
  fullscreenOnResume = false;
  if (fullscreenElement()) exitFullscreen(); else enterFullscreen();
}
// A browser leaves full screen on its own with Back (Android: the first Back leaves full screen, and the page sees no
// Back): in a match with touch controls that pauses, and Resume goes back to full screen.
function onFullscreenChange() {
  if (!fullscreenElement()) {
    if (!leavingFullscreen && touchMode && (game.state === 'playing' || game.state === 'paused')) {
      if (game.state === 'playing') { pauseGame(); playFeedback('pause'); }
      fullscreenOnResume = true;
    }
    leavingFullscreen = false;
  }
  syncCornerKeys();
}

let cornerHost = null;       // the HostCornerKey attached to the extra keys
let cornerHostRefused = null; // one whose attach threw: the extra keys stay the game's
const drawnIcon = new Map();  // element -> 'enter' or 'exit', as drawn
function cornerExtraMode() { return cornerHost ? 'host' : fullscreenAvailable() ? 'fullscreen' : 'none'; }

function drawFullscreenIcon(el, label) {
  const icon = fullscreenElement() ? 'exit' : 'enter';
  if (drawnIcon.get(el) === icon) return;
  drawnIcon.set(el, icon);
  el.innerHTML = icon === 'exit' ? FULLSCREEN_EXIT_SVG : FULLSCREEN_ENTER_SVG;
  if (label) el.setAttribute('aria-label', icon === 'exit' ? 'Exit full screen' : 'Full screen');
}
// the pause menu's button: the host's icon and its aria-label as the button's text, else full screen's
function syncPauseScreenKey(mode) {
  const btn = document.getElementById('pause-screen-btn');
  const icon = document.getElementById('pause-screen-icon');
  const label = document.getElementById('pause-screen-label');
  if (!btn || !icon || !label) return;
  btn.classList.toggle('hidden', mode === 'none' || !touchMode);
  if (mode === 'fullscreen') {
    drawFullscreenIcon(icon, false);
    label.textContent = fullscreenElement() ? 'EXIT FULL SCREEN' : 'FULL SCREEN';
  } else if (mode === 'host') {
    label.textContent = String(icon.getAttribute('aria-label') || '').toUpperCase();
  }
}

function syncCornerKeys() {
  const column = document.getElementById('corner-keys');
  const extra = document.getElementById('corner-extra-btn');
  const icon = document.getElementById('pause-screen-icon');
  if (!column || !extra) return;
  const host = window.HostCornerKey;
  if (host && !cornerHost && host !== cornerHostRefused) {
    for (const el of [extra, icon]) {
      if (!el) continue;
      el.innerHTML = '';
      el.removeAttribute('aria-label');
      drawnIcon.delete(el);
    }
    try {
      host.attach(extra);
      if (icon) {
        host.attach(icon);
        // the host repaints its icon (pinned or not): the button's text follows its aria-label
        if (typeof MutationObserver === 'function') {
          new MutationObserver(() => syncPauseScreenKey(cornerExtraMode())).observe(icon, { attributes: true, attributeFilter: ['aria-label'] });
        }
      }
      cornerHost = host;
    } catch (e) {
      cornerHostRefused = host;
      console.error('HostCornerKey.attach failed:', e);
    }
  }
  const mode = cornerExtraMode();
  if (mode === 'fullscreen') drawFullscreenIcon(extra, true);
  syncPauseScreenKey(mode);
  const menus = game.state === 'menu' || game.state === 'gameover';
  const match = (game.state === 'playing' || game.state === 'paused') && carCornerKeys();
  column.setAttribute('data-extra', menus || match ? mode : 'none');
  document.body.classList.toggle('corner-menu', menus && mode !== 'none');
  document.body.classList.toggle('corner-match', match);
}

function tapCornerExtra() {
  if (cornerHost) {
    // Pause first (synchronous: paused when tap() runs)
    if (game.state === 'playing') { pauseGame(); playFeedback('pause'); }
    try { cornerHost.tap(); } catch (e) { console.error('HostCornerKey.tap failed:', e); }
  } else if (fullscreenAvailable()) {
    toggleFullscreen();
  }
}

(function setupCornerKeys() {
  window.GamePlacesHostKey = true;
  const extra = document.getElementById('corner-extra-btn');
  if (extra) extra.addEventListener('click', tapCornerExtra);
  const pauseScreen = document.getElementById('pause-screen-btn');
  // A tapped button keeps the focus, and browsers before :focus-visible (Chromium 83, the car's) ring it: the pause
  // menu stays up after this key (full screen, the car's screen and back), so a tap lets go of the focus; a key press
  // (detail 0) keeps it
  if (pauseScreen) pauseScreen.addEventListener('click', event => {
    if (event && event.detail && pauseScreen.blur) pauseScreen.blur();
    tapCornerExtra();
  });
  // Pressed: a state layer while the finger is on the key (style.css); :active alone does not show on every touch browser
  document.querySelectorAll('#corner-keys button').forEach(key => {
    key.addEventListener('pointerdown', () => key.classList.add('pressed'));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => key.addEventListener(type, () => key.classList.remove('pressed')));
  });
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(type => document.addEventListener(type, onFullscreenChange));
  window.addEventListener('resize', syncCornerKeys);
  window.addEventListener('load', syncCornerKeys); // a host's script may run after this one
  syncCornerKeys();
})();

// ==================== BOARD TAP PAUSES ====================
// An iPhone's or iPad's home-screen web app has no Back (no browser around it), and a pause key in a corner was too
// easy to tap by mistake. There, in a match with touch controls, a tap on the board pauses: no touch mode plays on the board
// (the stick, the pad and the arrow keys are in their own panels, which keep their own fingers: pointer capture), so
// the board is free. A tap only, so that a finger that slips does not pause: the touch starts on the board (a finger
// that comes down on the controls and slides onto the board belongs to the controls and never pauses), ends on it,
// lasts under BOARD_TAP_MS and moves under BOARD_TAP_MOVE CSS px; one finger alone (a second finger on the board
// while the first is down, or a cancelled touch, is no tap). The hint: the pause glyph, translucent, in the middle
// of the board when a match starts, faded out within 2 s (style.css #board-hint), every match since it is the only
// way to pause there.
const BOARD_TAP_MS = 300;
const BOARD_TAP_MOVE = 10;
function boardTapPauses() { return touchMode && homeScreenApp(); }
let boardTap = null; // the finger that may be a tap: { id, x, y, at }, or null
function boardPoint(e) {
  const r = canvas.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}
function onBoardDown(e) {
  if (boardTap || !boardTapPauses() || game.state !== 'playing') {
    boardTap = null; // a second finger: no tap
    return;
  }
  boardTap = { id: e.pointerId, x: e.clientX || 0, y: e.clientY || 0, at: performance.now() };
}
function onBoardMove(e) {
  if (boardTap && e.pointerId === boardTap.id
    && Math.hypot((e.clientX || 0) - boardTap.x, (e.clientY || 0) - boardTap.y) >= BOARD_TAP_MOVE) boardTap = null;
}
function onBoardUp(e) {
  const tap = boardTap;
  if (!tap || e.pointerId !== tap.id) return;
  boardTap = null;
  if (performance.now() - tap.at >= BOARD_TAP_MS) return;
  if (Math.hypot((e.clientX || 0) - tap.x, (e.clientY || 0) - tap.y) >= BOARD_TAP_MOVE || !boardPoint(e)) return;
  if (game.state === 'playing' && boardTapPauses()) { pauseGame(); playFeedback('pause'); }
}
function showBoardHint() {
  const hint = document.getElementById('board-hint');
  if (!hint) return;
  hint.classList.remove('show');
  if (!boardTapPauses()) return;
  // in the middle of the board (the hint is in #container, the board's own box)
  hint.style.left = (canvas.offsetLeft || 0) + (canvas.offsetWidth || 0) / 2 + 'px';
  hint.style.top = (canvas.offsetTop || 0) + (canvas.offsetHeight || 0) / 2 + 'px';
  void hint.offsetWidth; // the fade starts again
  hint.classList.add('show');
}
canvas.addEventListener('pointerdown', onBoardDown);
document.addEventListener('pointermove', onBoardMove, true);
document.addEventListener('pointerup', onBoardUp, true);
document.addEventListener('pointercancel', e => { if (boardTap && e.pointerId === boardTap.id) boardTap = null; }, true);

// ==================== BACK PAUSES ====================
// In a match with touch controls the browser's Back (Android's Back gesture or key, Safari's swipe from the left
// edge) pauses the match, and in the pause menu resumes it, as Escape does with a keyboard; it never leaves the page
// in the middle of a match where the browser lets the page keep it. The page adds one history entry for the match
// (backArmed); Back takes the browser back to the page's own entry (popstate), and the page adds its entry again.
// Chrome skips, for Back, an entry a page added without a tap since it was last tapped (its "history manipulation
// intervention"): the entry is added on a tap that starts or resumes the match, and again on the next tap where it
// was used; until then a second Back in a row leaves the page there, as it would without this. An Android app around
// the game (window.AndroidHost: the car, a TV) gives the game its Back key itself (the app's own script), so the page
// adds no entry there. Leaving the match takes the entry away again. Keyboard and mouse: unchanged (Escape).
let backArmed = false, backUnwinding = false;
function backTrapWanted() {
  const h = window.history;
  return touchMode && !window.AndroidHost && !!h && typeof h.pushState === 'function'
    && (game.state === 'playing' || game.state === 'paused' || game.state === 'gameover');
}
function armBack() {
  if (backArmed || !backTrapWanted()) return;
  try { window.history.pushState({ pongWarsMatch: true }, ''); backArmed = true; } catch (e) { /* not here */ }
}
function disarmBack() {
  if (!backArmed) return;
  backArmed = false;
  backUnwinding = true;
  try { window.history.back(); } catch (e) { backUnwinding = false; }
}
window.addEventListener('popstate', () => {
  if (backUnwinding) { backUnwinding = false; return; }
  if (!backArmed) return;
  backArmed = false;
  if (game.state === 'playing') { pauseGame(); playFeedback('pause'); }
  else if (game.state === 'paused') resumeGame();
  else if (game.state === 'gameover') { showMenu(); return; }
  armBack();
});
// a tap (pointerup or click: what browsers count as a user's activation) adds the entry again where Back used it
window.addEventListener('pointerup', armBack, true);
window.addEventListener('click', armBack, true);

requestAnimationFrame(gameLoop);

// Final color sync once all external stylesheets are definitely loaded
window.addEventListener('load', syncThemeColors);
