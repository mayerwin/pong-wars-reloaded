// Run with: node --test tests/game.test.cjs
// Exercise the actual game script with a minimal DOM, without a build tool or
// dependencies. Native Android input has separate tests in android/.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn({ preventDefault() {}, ...event });
    },
  };
}

function loadGame(savedStorage = new Map()) {
  const elements = new Map();
  function element(id) {
    if (elements.has(id)) return elements.get(id);
    const classes = new Set(id !== 'menu' ? ['hidden'] : []), attributes = new Map();
    const result = {
      ...eventTarget(), id, style: {}, dataset: {}, className: '', textContent: '',
      classList: {
        add(...values) { values.forEach(v => classes.add(v)); },
        remove(...values) { values.forEach(v => classes.delete(v)); },
        contains(value) { return classes.has(value); },
        toggle(value, enabled = !classes.has(value)) {
          if (enabled) classes.add(value); else classes.delete(value);
        },
      },
      querySelector(selector) { return element(id + selector); },
      querySelectorAll() { return []; },
      setAttribute(name, value) { attributes.set(name, String(value)); },
      getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
      removeAttribute(name) { attributes.delete(name); },
      getContext() { return {}; },
    };
    elements.set(id, result);
    return result;
  }
  const timeouts = new Map();
  let nextTimeout = 1;
  const window = { ...eventTarget(), matchMedia: () => ({ matches: true }) };
  const document = {
    ...eventTarget(), body: element('body'), hidden: false,
    getElementById: element, querySelectorAll: () => [],
  };
  const context = vm.createContext({
    window, document, navigator: { maxTouchPoints: 0 }, screen: {},
    localStorage: { getItem: key => savedStorage.get(key) || null, setItem: (key, value) => savedStorage.set(key, value) },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    performance: { now: () => 0 }, requestAnimationFrame() {},
    setTimeout(fn) { const id = nextTimeout++; timeouts.set(id, fn); return id; },
    clearTimeout(id) { timeouts.delete(id); },
  });
  vm.runInContext(source, context, { filename: 'game.js' });
  vm.runInContext('render = () => {}; Math.random = () => 0.5;', context);
  return {
    api: window.PongGame, window, document, element, storage: savedStorage,
    run: expression => vm.runInContext(expression, context),
    flushTimeouts() { for (const [id, fn] of [...timeouts]) { timeouts.delete(id); fn(); } },
  };
}

function startExternal(game) {
  game.api.activateExternalControls(true);
  game.api.start({ mode: '2p', difficulty: 'medium', duration: 180 });
  game.run('settings.freeMovement = true; settings.effectsEnabled = false; balls = [];');
}

test('the host API is opt-in and disabling it restores keyboard control', () => {
  const game = loadGame();
  assert.equal(game.api.setInput(0, { y: 1 }), false);
  game.api.start({ mode: '2p' });
  game.run('settings.freeMovement = true; balls = [];');
  game.document.emit('keydown', { key: 'd' });
  game.run('updatePlayers()');
  assert.equal(game.api.getState().players[0].y, 412);
  game.api.activateExternalControls(true);
  game.document.emit('keydown', { key: 'd' });
  game.run('updatePlayers()');
  assert.equal(game.api.getState().players[0].y, 412);
  game.api.activateExternalControls(false);
  game.document.emit('keydown', { key: 'd' });
  game.run('updatePlayers()');
  assert.equal(game.api.getState().players[0].y, 425); // Existing keyboard grid snap.
});

test('two controllers remain independent and analog movement keeps subpixels', () => {
  const game = loadGame();
  startExternal(game);
  game.run('player1.cx = 37.5; player2.cx = 762.5;');
  game.api.setInput(0, { x: 0.02 });
  game.api.setInput(1, { y: -0.5 });
  game.run('for (let i = 0; i < 10; i++) updatePlayers();');
  assert.ok(Math.abs(game.api.getState().players[0].x - 39.9) < 1e-8);
  assert.equal(game.api.getState().players[1].y, 340);
  const before = game.api.getState().players[0];
  game.api.setInput(0, { x: 1, y: 1 });
  game.run('updatePlayers()');
  const after = game.api.getState().players[0];
  assert.ok(Math.abs(Math.hypot(after.x - before.x, after.y - before.y) - 12) < 1e-8);
});

test('input validation prevents invalid axes, indices and game settings', () => {
  const game = loadGame();
  startExternal(game);
  assert.equal(game.api.setInput(2, { x: 1 }), false);
  game.api.setInput(0, { x: Infinity, y: NaN });
  game.run('updatePlayers()');
  assert.ok(Number.isFinite(game.api.getState().players[0].x));
  assert.throws(() => game.api.start({ duration: 0 }), /Duration/);
  assert.throws(() => game.api.start({ mode: 'bogus' }), /mode/);
  assert.throws(() => game.api.start({ difficulty: 'bogus' }), /difficulty/);
  const snapshot = game.api.getState();
  snapshot.players[0].x = -100;
  snapshot.teleports[0].remaining = -1;
  assert.notEqual(game.api.getState().players[0].x, -100);
  assert.equal(game.api.getState().teleports[0].remaining, 3);
});

test('rotation and the dedicated teleport action work without a key chord', () => {
  const game = loadGame();
  startExternal(game);
  game.run('player1.cx = 250;');
  game.api.setInput(0, { rotateRight: true });
  game.run('updatePlayers()');
  assert.equal(game.api.getState().players[0].angle, Math.PI / 4);
  game.api.setInput(0, { teleport: true });
  game.run('for (let i = 0; i < 119; i++) updatePlayers();');
  assert.equal(game.api.getState().teleports[0].remaining, 3);
  assert.ok(game.api.getState().teleports[0].charge > 0.99);
  game.run('updatePlayers()');
  assert.equal(game.api.getState().teleports[0].remaining, 2);
  assert.equal(game.api.getState().teleports[0].charge, 0);
});

test('pause, blur and resume clear movement and charge without a catch-up jump', () => {
  const game = loadGame();
  startExternal(game);
  game.api.setInput(0, { y: 1, teleport: true });
  game.run('gameLoop(0); gameLoop(20);');
  game.window.emit('blur');
  assert.equal(game.api.getState().state, 'paused');
  assert.equal(game.api.getState().teleports[0].charge, 0);
  const position = game.api.getState().players[0].y;
  const ticks = game.run('game.tickCount');
  game.api.resume();
  game.run('gameLoop(5000); gameLoop(5017);');
  assert.equal(game.api.getState().players[0].y, position);
  assert.equal(game.run('game.tickCount'), ticks + 1);
  game.document.hidden = true;
  game.document.emit('visibilitychange');
  assert.equal(game.api.getState().state, 'paused');
});

test('holding Escape only pauses once', () => {
  const game = loadGame();
  game.api.start();
  game.document.emit('keydown', { key: 'Escape' });
  game.document.emit('keydown', { key: 'Escape', repeat: true });
  assert.equal(game.api.getState().state, 'paused');
});

test('simulation and effects agree across 30, 60, 120 and 144 Hz displays', () => {
  const results = [30, 60, 120, 144].map(rate => {
    const game = loadGame();
    startExternal(game);
    game.api.setInput(0, { y: 0.1 });
    game.run('particles = [{x:0,y:0,vx:1,vy:2,life:10,decay:0.01}];');
    for (let frame = 0; frame <= rate * 2; frame++) game.run(`gameLoop(${frame * 1000 / rate});`);
    return game.run('JSON.stringify({ticks:game.tickCount,y:player1.cy,time:game.timeRemaining,particles})');
  });
  assert.equal(JSON.parse(results[0]).ticks, 120);
  assert.equal(new Set(results).size, 1);
});

test('a close victory is not reported as a draw after rounding percentages', () => {
  const game = loadGame();
  game.api.start();
  game.run("dayScore = 513; nightScore = 511; triggerWin('day', false);");
  game.flushTimeouts();
  assert.equal(game.element('winner-text').textContent, 'DAY WINS!');
  assert.match(game.element('final-score').textContent, /513.*511/);
});

test('ball physics and territory match at different display refresh rates', () => {
  const results = [30, 60, 120].map(rate => {
    const game = loadGame();
    game.api.start({ mode: 'aivsai', winCondition: 'timed' });
    game.run('settings.effectsEnabled = false;');
    for (let frame = 0; frame <= rate * 5; frame++) game.run(`gameLoop(${frame * 1000 / rate});`);
    return game.run('JSON.stringify({ticks:game.tickCount,dayScore,nightScore,balls,squares})');
  });
  assert.equal(JSON.parse(results[0]).ticks, 300);
  assert.equal(new Set(results).size, 1);
});

test('a delayed results overlay cannot cover a new match or the menu', () => {
  for (const transition of ['start', 'showMenu']) {
    const game = loadGame();
    game.api.start();
    game.run("triggerWin('day', true);");
    game.api[transition]();
    game.flushTimeouts();
    assert.equal(game.element('gameover').classList.contains('hidden'), true);
  }
});

test('host settings persist through the existing web settings format and refresh its controls', () => {
  const game = loadGame();
  game.run("keyBindings.p1.up = 'w';");
  const configured = game.api.configure({
    soundEnabled:false, soundVolume:35, effectsEnabled:false, theme:'coral',
    freeMovement:true, mirroredPowerups:false, powerupFrequency:25, powerupDuration:80,
  });
  assert.equal(configured.soundVolume, 35);
  assert.equal(game.element('volume-slider').value, 35);
  assert.equal(game.element('volume-label').textContent, '35%');
  assert.equal(game.element('pu-freq-slider').value, 25);
  assert.equal(game.element('pu-dur-slider').value, 80);
  assert.equal(game.document.body.classList.contains('theme-coral'), true);
  assert.equal(JSON.parse(game.storage.get('pongWarsSettings')).keyBindings.p1.up, 'w');
  const restored = loadGame(game.storage);
  assert.equal(restored.api.getSettings().freeMovement, true);
  assert.equal(restored.api.getSettings().powerupDuration, 80);
  assert.equal(restored.api.getSettings().soundEnabled, false);
  assert.equal(restored.run('keyBindings.p1.up'), 'w');
  configured.soundVolume = 1;
  const snapshot = restored.api.getSettings(); snapshot.freeMovement = false;
  assert.equal(game.api.getSettings().soundVolume, 35);
  assert.equal(restored.api.getSettings().freeMovement, true);
});

test('invalid host settings are rejected atomically and leave persistence unchanged', () => {
  const game = loadGame();
  game.api.configure({soundVolume:30});
  const stored = game.storage.get('pongWarsSettings');
  const before = JSON.stringify(game.api.getSettings());
  for (const bad of [
    {soundEnabled:'false'}, {effectsEnabled:0}, {freeMovement:1}, {mirroredPowerups:null},
    {soundVolume:-1}, {soundVolume:101}, {soundVolume:NaN}, {powerupFrequency:4},
    {powerupFrequency:61}, {powerupDuration:9}, {powerupDuration:121}, {theme:'unknown'},
    {duration:60}, {soundVolume:45, theme:'bad'},
  ]) {
    assert.throws(() => game.api.configure(bad));
    assert.equal(JSON.stringify(game.api.getSettings()), before);
    assert.equal(game.storage.get('pongWarsSettings'), stored);
  }
  assert.throws(() => game.api.configure(null));
  assert.throws(() => game.api.configure([]));
});

test('gameplay settings are locked during a match while sound and appearance remain editable', () => {
  const game = loadGame();
  game.api.start();
  for (const state of ['playing', 'paused']) {
    if (state === 'paused') game.api.pause();
    for (const options of [{freeMovement:true}, {mirroredPowerups:false}, {powerupFrequency:10}, {powerupDuration:60}]) {
      assert.throws(() => game.api.configure(options), /during a match/);
    }
    game.api.configure({soundEnabled:false, soundVolume:0, effectsEnabled:false, theme:'sunset'});
    assert.equal(game.api.getState().state, state);
    assert.equal(game.api.getSettings().theme, 'sunset');
  }
  game.api.showMenu();
  game.api.configure({freeMovement:true, powerupFrequency:5, powerupDuration:120});
  assert.equal(game.api.getSettings().freeMovement, true);
});

test('host visual detail toggles use strict booleans and remain editable when paused', () => {
  const game = loadGame();
  const values = {screenShake:false, racketOutline:false, particles:false, gridEffect:true, progressionBar:false};
  game.api.start(); game.api.pause();
  game.api.configure(values);
  for (const [key, value] of Object.entries(values)) {
    assert.equal(game.api.getSettings()[key], value);
    assert.throws(() => game.api.configure({[key]:'false'}), /true or false/);
  }
  assert.equal(game.api.getState().state, 'paused');
});

test('touch movement: drag on a large touch screen, the joystick on a phone, unless chosen', () => {
  const game = loadGame();
  Object.assign(game.window, { innerWidth: 1024, innerHeight: 640 });
  assert.equal(game.run('touchMovement()'), 'drag');
  Object.assign(game.window, { innerWidth: 844, innerHeight: 390 });
  assert.equal(game.run('touchMovement()'), 'stick');
  game.run('settings.touchMovement = "drag"');
  assert.equal(game.run('touchMovement()'), 'drag');
});

test('keys: on-screen arrow keys move the racket as the keyboard does, a finger may slide to the next key', () => {
  const game = loadGame();
  game.api.start({ mode: '2p' });
  game.run('settings.freeMovement = true; balls = []; settings.touchMovement = "keys";');
  const block = game.element('keys-p2');
  block.setPointerCapture = () => {};
  const rect = (left, top) => ({ left, top, right: left + 50, bottom: top + 50 });
  const keyEls = [['up', rect(50, 0)], ['left', rect(0, 50)], ['down', rect(50, 50)], ['right', rect(100, 50)]].map(([dir, r]) => {
    const el = game.element('key-' + dir);
    el.dataset.dir = dir;
    el.getBoundingClientRect = () => r;
    return el;
  });
  block.querySelectorAll = () => keyEls;
  game.run("setupTouchKeys('keys-p2', 'p2')");
  const pos = () => { const p = game.api.getState().players[1]; return [p.x, p.y]; };
  const [x0, y0] = pos();
  block.emit('pointerdown', { pointerId: 7, clientX: 75, clientY: 75 }); // down
  game.run('updatePlayers()');
  const [x1, y1] = pos();
  assert.equal(x1, x0);
  assert.ok(y1 > y0, 'down moves it down');
  block.emit('pointermove', { pointerId: 7, clientX: 25, clientY: 75 }); // slid onto left
  game.run('updatePlayers()');
  const [x2, y2] = pos();
  assert.ok(x2 < x1, 'left moves it left');
  assert.equal(y2, y1);
  block.emit('pointerup', { pointerId: 7 });
  game.run('updatePlayers()');
  assert.deepEqual(pos(), [x2, y2], 'a lifted finger lets go');
  assert.equal(game.run('touchKeys.p2.left'), false);
});

test('against the computer the player may take Night: the computer then plays Day', () => {
  const game = loadGame();
  game.api.start({ mode: 'ai', side: 'night' });
  assert.equal(game.run("isAIPlayer('p1')"), true);
  assert.equal(game.run("isAIPlayer('p2')"), false);
  assert.equal(game.run("soloKey()"), 'p2');
  assert.equal(game.document.body.classList.contains('p1-ai'), true);
  assert.equal(game.document.body.classList.contains('p2-ai'), false);
  game.api.start({ mode: 'ai', side: 'day' });
  assert.equal(game.run("isAIPlayer('p1')"), false);
  assert.equal(game.run("isAIPlayer('p2')"), true);
  assert.equal(game.run("soloKey()"), 'p1');
  game.api.start({ mode: 'aivsai' });
  assert.equal(game.run("isAIPlayer('p1') && isAIPlayer('p2')"), true);
  game.api.start({ mode: '2p' });
  assert.equal(game.run("isAIPlayer('p1') || isAIPlayer('p2')"), false);
});

// Touch pads and sticks in a minimal DOM: a pad or stick element with its place on the screen, and the board's.
function touchArea(game, id, rect, board = { left: 300, top: 0, width: 400, height: 400 }) {
  game.run('settings.freeMovement = true; balls = []; ResizeObserver = class { constructor(f) { this.f = f; } observe() { this.f(); } };');
  const box = r => ({ ...r, right: r.left + r.width, bottom: r.top + r.height });
  const area = game.element(id);
  area.setPointerCapture = () => {};
  area.getBoundingClientRect = () => box(rect);
  area.closest = () => null;
  game.element('pongCanvas').getBoundingClientRect = () => box(board);
  return area;
}

test('stick response: a radial dead zone, full speed before the rim, a curve between them', () => {
  const game = loadGame();
  const speed = d => game.run(`stickSpeed(${d})`);
  const [dead, full, curve] = game.run('[STICK_DEAD_ZONE, STICK_SATURATION, STICK_CURVE]');
  assert.ok(dead >= 0.08 && dead <= 0.1 && full >= 0.85 && full <= 0.9 && curve >= 1.6 && curve <= 2);
  assert.equal(speed(0), 0);
  assert.equal(speed(dead), 0, 'nothing within the dead zone');
  assert.ok(speed(dead + 0.01) > 0 && speed(dead + 0.01) < 0.01, 'the speed starts from 0 at its edge, no jump');
  assert.equal(speed(full), 1);
  assert.equal(speed(1), 1);
  assert.ok(Math.abs(speed((dead + full) / 2) - Math.pow(0.5, curve)) < 1e-12, 'the curve halfway');
  assert.ok(speed(0.5) > 0.25 && speed(0.5) < 0.4, 'about a third of full speed at half the radius');
  for (let d = 0; d < 1; d += 0.01) assert.ok(speed(d + 0.01) >= speed(d), 'never slower further out');
});

test('stick: the speed follows the deflection, up to the keyboard\'s, from where the finger lands', () => {
  const game = loadGame();
  game.api.start({ mode: '2p' });
  const area = touchArea(game, 'joystick-p1', { left: 0, top: 300, width: 100, height: 100 }); // radius 40
  game.run("settings.touchMovement = 'stick'; setupJoystick('joystick-p1', 'knob-p1', 'p1')");
  game.run('player1.cx = 400; player1.cy = 400;');
  const step = () => { const x = game.run('player1.cx'), y = game.run('player1.cy'); game.run('updatePlayers()'); return [game.run('player1.cx') - x, game.run('player1.cy') - y]; };
  area.emit('pointerdown', { pointerId: 1, clientX: 20, clientY: 320 }); // off the area's middle
  assert.deepEqual(step(), [0, 0], 'a finger landing anywhere starts with the stick still');
  area.emit('pointermove', { pointerId: 1, clientX: 30, clientY: 320 }); // a quarter of the radius
  const [slow] = step();
  area.emit('pointermove', { pointerId: 1, clientX: 44, clientY: 320 }); // 0.6 of the radius
  const [faster] = step();
  area.emit('pointermove', { pointerId: 1, clientX: 56, clientY: 320 }); // 0.9: full
  const [full] = step();
  assert.ok(slow > 0 && slow < faster && faster < full, `${slow} < ${faster} < ${full}`);
  assert.ok(Math.abs(slow - 12 * game.run('stickSpeed(0.25)')) < 1e-9);
  assert.equal(full, 12, 'full speed is the keyboard\'s');
  area.emit('pointermove', { pointerId: 1, clientX: 30, clientY: 320 + 0.9 * 40 }); // a diagonal, as fast
  const [dx, dy] = step();
  assert.ok(Math.abs(Math.hypot(dx, dy) - 12) < 1e-9);
  // far past the rim the centre follows the finger: turning back takes effect at once, not after the finger
  // has come all the way back to where it first landed
  area.emit('pointermove', { pointerId: 1, clientX: 200, clientY: 320 });
  assert.equal(step()[0], 12);
  area.emit('pointermove', { pointerId: 1, clientX: 180, clientY: 320 }); // 20 px back: slower at once
  const [slower] = step();
  assert.ok(slower > 0 && slower < 6, `${slower}`);
  area.emit('pointermove', { pointerId: 1, clientX: 140, clientY: 320 }); // a radius and a half back: the other way
  const [back] = step();
  assert.ok(back < 0, 'moves back as soon as the finger is past the centre');
  area.emit('pointerup', { pointerId: 1 });
  assert.deepEqual(step().map(Math.abs), [0, 0], 'a lifted finger lets go');
});

test('drag pad mapping: the middle is the board\'s middle, the outer edge the walls', () => {
  const game = loadGame();
  const map = (u, edge = 'PAD_EDGE') => game.run(`padToBoard(${u}, ${edge}, 75, 725)`);
  assert.equal(map(0.5), 400);
  assert.equal(map(0), 75);
  assert.equal(map(1), 725);
  const edge = game.run('PAD_EDGE');
  assert.ok(edge > 0 && edge <= 0.12);
  assert.equal(map(edge), 75, 'the outer few percent stand for the wall');
  assert.equal(map(1 - edge / 2), 725);
  assert.ok(map(0.6) > 400 && map(0.6) < map(0.7));
  assert.equal(map(0.25, 0), 75 + 0.25 * 650);
});

test('drag pad filter (One Euro): a resting finger\'s tremor is smoothed, a moving finger followed without lag', () => {
  const game = loadGame();
  const run = values => game.run(`(() => { const f = oneEuroFilter(DRAG_FILTER); return ${JSON.stringify(values)}.map(v => f.filter(v, 1 / 60)); })()`);
  // at rest, 10 board units of tremor (1 CSS px on a small pad)
  const rest = run(Array.from({ length: 120 }, (_, i) => 400 + (i % 2 ? 5 : -5))).slice(60);
  assert.ok(Math.max(...rest) - Math.min(...rest) < 2, 'tremor of 10 shows as less than 2');
  // a stroke across the board at 2000 units/s: the filter keeps up, behind by less than the racket moves in
  // two ticks, where a plain low-pass as still at rest would be ten times further behind
  const values = Array.from({ length: 24 }, (_, i) => 400 + i * 2000 / 60);
  const lag = 400 + 23 * 2000 / 60 - run(values)[23];
  const plain = 400 + 23 * 2000 / 60 - game.run(`(() => { const f = oneEuroFilter({ ...DRAG_FILTER, beta: 0 }); return ${JSON.stringify(values)}.map(v => f.filter(v, 1 / 60)); })()`)[23];
  assert.ok(lag < 24 && lag * 10 < plain, `lag ${lag}, without beta ${plain}`);
  // and it settles where the finger stops
  const settle = run([...Array(10).fill(100), ...Array(120).fill(500)]);
  assert.ok(Math.abs(settle.at(-1) - 500) < 0.5);
});

test('drag: from the pad\'s middle, one stroke to its edge sends the racket to the wall, at most at its speed', () => {
  const game = loadGame();
  game.api.start({ mode: '2p' });
  const pad = touchArea(game, 'joystick-p1', { left: 0, top: 300, width: 100, height: 100 });
  game.run("settings.touchMovement = 'drag'; setupJoystick('joystick-p1', 'knob-p1', 'p1')");
  game.run('player1.cx = 100; player1.cy = 100;');
  pad.emit('pointerdown', { pointerId: 1, clientX: 50, clientY: 350 }); // the pad's middle
  let most = 0;
  const tick = n => { for (let i = 0; i < n; i++) { const x = game.run('player1.cx'), y = game.run('player1.cy'); game.run('updatePlayers()'); most = Math.max(most, Math.hypot(game.run('player1.cx') - x, game.run('player1.cy') - y)); } };
  tick(60);
  assert.deepEqual([game.run('player1.cx'), game.run('player1.cy')], [400, 400], 'the board\'s middle');
  pad.emit('pointermove', { pointerId: 1, clientX: 99, clientY: 350 }); // the right edge, without lifting
  tick(60);
  assert.equal(game.run('player1.cx'), 800 - 12.5, 'at the far wall');
  pad.emit('pointermove', { pointerId: 1, clientX: 2, clientY: 398 }); // the bottom left corner
  tick(120);
  assert.deepEqual([game.run('player1.cx'), game.run('player1.cy')], [12.5, 725], 'in the corner');
  assert.ok(most <= 12 + 1e-9, 'never faster than the keys');
  // a quick tap: the racket finishes its way after the finger lifts, then the keys have it again
  pad.emit('pointermove', { pointerId: 1, clientX: 50, clientY: 350 });
  pad.emit('pointerup', { pointerId: 1 });
  tick(80);
  assert.deepEqual([game.run('player1.cx'), game.run('player1.cy')], [400, 400]);
  assert.equal(game.run('dragTarget.p1'), null, 'a lifted finger hands the racket back to the other controls');
  game.document.emit('keydown', { key: 'd' });
  tick(1);
  assert.ok(game.run('player1.cy') > 400, 'the keys move it again (d: down)');
});

test('drag: a pad laid over the board sends the racket to the point under the finger', () => {
  const game = loadGame();
  game.api.start({ mode: '2p' });
  const board = { left: 300, top: 0, width: 400, height: 400 };
  const pad = touchArea(game, 'joystick-p1', { left: 300, top: 0, width: 200, height: 400 }, board); // the left half
  game.run("settings.touchMovement = 'drag'; setupJoystick('joystick-p1', 'knob-p1', 'p1')");
  pad.emit('pointerdown', { pointerId: 1, clientX: 400, clientY: 150 }); // board (200, 300)
  game.run('for (let i = 0; i < 60; i++) updatePlayers();');
  assert.deepEqual([game.run('player1.cx'), game.run('player1.cy')], [200, 300]);
  pad.emit('pointermove', { pointerId: 1, clientX: 301, clientY: 2 }); // the top left corner: as far as it goes
  game.run('for (let i = 0; i < 60; i++) updatePlayers();');
  assert.deepEqual([game.run('player1.cx'), game.run('player1.cy')], [12.5, 75]);
});


// One player upright on a landscape screen that cannot be locked: the layout is drawn turned a quarter (style.css
// body.turned), so fingers on the screen must act in the board's own frame. layout -> screen for a turn:
// -90 (landscape-primary, the layout's foot at the right): (x, y) -> (y, H - x); 90: (x, y) -> (W - y, x).
function turnedScreen(game, turn, W, H) {
  Object.assign(game.window, { innerWidth: W, innerHeight: H });
  game.run(`layoutTurn = ${turn}`);
  const point = (x, y) => turn === -90 ? [y, H - x] : [W - y, x];
  const rect = r => {
    const [x1, y1] = point(r.left, r.top), [x2, y2] = point(r.left + r.width, r.top + r.height);
    return { left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
  };
  return { point, rect };
}

test('turned upright layout: the stick moves the racket the way it is pushed as the player sees it', () => {
  for (const turn of [-90, 90]) {
    const game = loadGame();
    game.api.start({ mode: '2p' });
    const screen = turnedScreen(game, turn, 667, 375);
    // the stick under the board in the layout (375 x 667), its middle at (250, 540)
    const area = touchArea(game, 'joystick-p1', screen.rect({ left: 200, top: 490, width: 100, height: 100 }), screen.rect({ left: 56, top: 92, width: 263, height: 263 }));
    game.run("settings.touchMovement = 'stick'; setupJoystick('joystick-p1', 'knob-p1', 'p1')");
    game.run('player1.cx = 400; player1.cy = 400;');
    const step = () => { const x = game.run('player1.cx'), y = game.run('player1.cy'); game.run('updatePlayers()'); return [game.run('player1.cx') - x, game.run('player1.cy') - y]; };
    const push = (lx, ly) => { const [x, y] = screen.point(lx, ly); area.emit('pointermove', { pointerId: 1, clientX: x, clientY: y }); };
    const [x0, y0] = screen.point(250, 540);
    area.emit('pointerdown', { pointerId: 1, clientX: x0, clientY: y0 });
    push(250, 500); // towards the board's top
    assert.deepEqual(step(), [0, -12], `turn ${turn}: up`);
    push(290, 540); // towards the layout's right
    assert.deepEqual(step(), [12, 0], `turn ${turn}: right`);
    area.emit('pointerup', { pointerId: 1 });
  }
});

test('turned upright layout: the pad maps the finger to the board in the board\'s frame', () => {
  for (const turn of [-90, 90]) {
    const game = loadGame();
    game.api.start({ mode: '2p' });
    const screen = turnedScreen(game, turn, 667, 375);
    const pad = touchArea(game, 'joystick-p1', screen.rect({ left: 113, top: 490, width: 150, height: 97 }), screen.rect({ left: 56, top: 92, width: 263, height: 263 }));
    game.run("settings.touchMovement = 'drag'; setupJoystick('joystick-p1', 'knob-p1', 'p1')");
    const finger = (type, lx, ly) => { const [x, y] = screen.point(lx, ly); pad.emit(type, { pointerId: 1, clientX: x, clientY: y }); };
    const at = () => [game.run('player1.cx'), game.run('player1.cy')];
    finger('pointerdown', 113 + 75, 490 + 48.5); // the pad's middle
    game.run('for (let i = 0; i < 90; i++) updatePlayers();');
    assert.deepEqual(at(), [400, 400], `turn ${turn}: the board's middle`);
    finger('pointermove', 114, 491); // the pad's top left corner, as the player sees it
    game.run('for (let i = 0; i < 120; i++) updatePlayers();');
    assert.deepEqual(at(), [12.5, 75], `turn ${turn}: the board's top left corner`);
    finger('pointerup', 114, 491);
  }
});

test('turned upright layout: each arrow key is found where it is drawn and moves the racket the way it points', () => {
  for (const turn of [-90, 90]) {
    const game = loadGame();
    game.api.start({ mode: '2p' });
    game.run('settings.freeMovement = true; balls = []; settings.touchMovement = "keys";');
    const screen = turnedScreen(game, turn, 667, 375);
    const block = game.element('keys-p1');
    block.setPointerCapture = () => {};
    // the inverted T under the board in the layout, keys of 44 px
    const keys = [['up', 200, 500], ['left', 150, 550], ['down', 200, 550], ['right', 250, 550]].map(([dir, left, top]) => {
      const el = game.element('turned-key-' + dir);
      el.dataset.dir = dir;
      const r = screen.rect({ left, top, width: 44, height: 44 });
      el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height });
      return el;
    });
    block.querySelectorAll = () => keys;
    game.run("setupTouchKeys('keys-p1', 'p1')");
    const pos = () => [game.run('player1.cx'), game.run('player1.cy')];
    for (const [dir, lx, ly, moves] of [['up', 222, 522, [0, -1]], ['right', 272, 572, [1, 0]], ['down', 222, 572, [0, 1]], ['left', 172, 572, [-1, 0]]]) {
      game.run('player1.cx = 400; player1.cy = 400;');
      const [x, y] = screen.point(lx, ly);
      block.emit('pointerdown', { pointerId: 3, clientX: x, clientY: y });
      game.run('updatePlayers()');
      const [x1, y1] = pos();
      assert.deepEqual([Math.sign(x1 - 400), Math.sign(y1 - 400)], moves, `turn ${turn}: ${dir}`);
      block.emit('pointerup', { pointerId: 3 });
    }
  }
});
