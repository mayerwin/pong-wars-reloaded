// The corner keys (index.html #corner-keys) and Back (Back pauses wherever it exists; no
// corner keys in a match, but in the car (its top right is free in every layout: the pause key and the extra key); in an iPhone's or iPad's home-screen web app, which has no Back, a tap on the board; full
// screen and a host app's key on the main screen and in the pause menu). The real HTML and handlers; layout and
// touches are checked in a real browser.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadWebsite } = require('./helpers/web-host.cjs');

const column = site => site.element('corner-keys');
const extraKey = site => column(site).querySelector('[data-corner="extra"]');
const pauseScreenKey = site => site.element('pause-screen-btn');
const paused = site => !site.element('pause-overlay').classList.contains('hidden');
const has = (site, name) => site.document.body.classList.contains(name);

// A browser that can go full screen; prefix 'webkit' for Safari's API only.
function fullscreenApi(prefix = '') {
  const calls = [];
  const name = base => prefix ? prefix + base : base[0].toLowerCase() + base.slice(1);
  return {
    calls,
    setup(window, document) {
      document[name('FullscreenEnabled')] = true;
      document[name('FullscreenElement')] = null;
      document[name('ExitFullscreen')] = function () { calls.push('exit'); return Promise.resolve(); };
      const html = document.children.find(el => el.tagName === 'HTML');
      html[name('RequestFullscreen')] = function () { calls.push('request'); return prefix ? undefined : Promise.resolve(); };
    },
  };
}
// The browser's session history: pushState adds an entry; back() goes back one, with a popstate where it stays on
// the page; a Back past the page's first entry leaves it.
function historyApi() {
  const h = { entries: [null], index: 0, left: false, window: null,
    pushState(state) { this.entries.splice(this.index + 1); this.entries.push(state); this.index++; },
    back() { if (this.index === 0) { this.left = true; return; } this.index--; this.window.emit('popstate', { state: this.entries[this.index] }); },
    get length() { return this.entries.length; },
  };
  return { h, setup(window) { h.window = window; window.history = h; } };
}
const both = (...setups) => (w, d) => setups.forEach(s => s(w, d));

test('no corner keys in a match: the main screen has the extra key alone, the match none, the pause menu its own key', () => {
  const full = fullscreenApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: full.setup });
  assert.ok(has(site, 'corner-menu'), 'the main screen: the extra key');
  assert.equal(column(site).getAttribute('data-extra'), 'fullscreen');
  assert.equal(has(site, 'corner-match'), false, 'the pause key (shown in a car match only) hidden');
  for (const start of [{ mode: '2p' }, { mode: 'ai', side: 'day' }, { mode: 'aivsai' }]) {
    site.api.start(start);
    assert.equal(has(site, 'corner-menu'), false, `${start.mode}: no key in the match`);
    assert.equal(has(site, 'corner-match'), false, `${start.mode}: no pause key in the match`);
    assert.equal(column(site).getAttribute('data-extra'), 'none');
    site.run('pauseGame()');
    assert.equal(pauseScreenKey(site).classList.contains('hidden'), false, 'the pause menu has the key');
    site.api.showMenu();
    assert.ok(has(site, 'corner-menu'), 'back on the main screen');
  }
  // game over: the key again
  site.api.start({ mode: '2p' }); site.run("triggerWin('day')");
  assert.ok(has(site, 'corner-menu'));
});

// The car, whose top right is free in every layout: in a match, played or
// paused, the pause key and the extra key above it, in every mode; Back still pauses.
test('the car: the pause key and the extra key in the top right in every match; the pause key pauses and resumes; Back too', () => {
  const hist = historyApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: both(hist.setup, w => { w.CarEdition = {}; }) });
  assert.equal(has(site, 'corner-match'), false, 'the main screen: the extra key alone');
  assert.equal(column(site).querySelectorAll('button').length, 2, 'the extra key and the pause key');
  for (const start of [{ mode: '2p' }, { mode: 'ai', side: 'day' }, { mode: 'ai', side: 'night' }, { mode: 'aivsai' }]) {
    site.api.start(start);
    assert.ok(has(site, 'corner-match'), `${start.mode}: the corner keys in the match`);
    assert.equal(has(site, 'corner-menu'), false, 'not the menus\' extra key alone');
    site.pointerClick('pause-btn', 'touch');
    assert.equal(site.api.getState().state, 'paused', `${start.mode}: the pause key pauses`);
    assert.ok(paused(site));
    assert.equal(site.feedbackCalls.at(-1), 'pause');
    assert.ok(has(site, 'corner-match'), 'the keys stay while paused');
    site.pointerClick('pause-btn', 'touch');
    assert.equal(site.api.getState().state, 'playing', 'and resumes');
    if (start.mode !== 'aivsai') {
      hist.h.back();
      assert.equal(site.api.getState().state, 'paused', 'Back still pauses');
      site.pointerClick('resume-btn', 'touch');
    }
    site.api.showMenu();
    assert.equal(has(site, 'corner-match'), false, 'the main screen: no pause key');
  }
  site.api.start({ mode: '2p' }); site.run("triggerWin('day')");
  assert.equal(has(site, 'corner-match'), false, 'game over: no pause key');
  // a keyboard and mouse in the car: none
  const kb = loadWebsite({ touch: false, landscape: true, setup: w => { w.CarEdition = {}; } });
  kb.api.start({ mode: '2p' });
  assert.equal(has(kb, 'corner-match'), false);
});

// A touch on the board (#pongCanvas: in the fake DOM its box is 0..100 both ways); times from the page's clock.
function touchBoard(site, { id = 1, x = 50, y = 50, to = [x, y], ms = 100, start = 'pongCanvas', moves = [] } = {}) {
  const board = site.element('pongCanvas');
  const down = typeof start === 'string' ? site.element(start) : start;
  down.emit('pointerdown', { pointerType: 'touch', pointerId: id, clientX: x, clientY: y });
  for (const [mx, my] of moves) board.emit('pointermove', { pointerType: 'touch', pointerId: id, clientX: mx, clientY: my });
  site.advance(ms);
  board.emit('pointerup', { pointerType: 'touch', pointerId: id, clientX: to[0], clientY: to[1] });
}
const homeScreen = w => { w.navigator = { standalone: true }; };

test('an iPhone\'s or iPad\'s home-screen web app has no Back: a tap on the board pauses; no pause key', () => {
  const site = loadWebsite({ touch: true, landscape: true, setup: homeScreen });
  for (const start of [{ mode: '2p' }, { mode: 'ai', side: 'day' }, { mode: 'ai', side: 'night' }, { mode: 'aivsai' }]) {
    site.api.start(start);
    assert.equal(column(site).getAttribute('data-extra'), 'none', 'no corner key in the match');
    assert.equal(has(site, 'corner-match'), false, 'no pause key');
    touchBoard(site);
    assert.equal(site.api.getState().state, 'paused', `${start.mode}: a tap on the board pauses`);
    assert.ok(paused(site), 'the pause menu shows');
    assert.equal(site.feedbackCalls.at(-1), 'pause');
    touchBoard(site);
    assert.equal(site.api.getState().state, 'paused', 'a tap in the pause menu does not resume: its Resume does');
    site.pointerClick('resume-btn', 'touch');
    assert.equal(site.api.getState().state, 'playing');
    site.api.showMenu();
  }
});

test('the board tap: only a short, still touch that starts and ends on the board, one finger alone', () => {
  const site = loadWebsite({ touch: true, landscape: true, setup: homeScreen });
  site.api.start({ mode: '2p' });
  const playing = what => assert.equal(site.api.getState().state, 'playing', what);
  touchBoard(site, { ms: 300 }); playing('300 ms or longer: a press, not a tap');
  touchBoard(site, { to: [60, 50] }); playing('10 px or more between down and up: a slide');
  touchBoard(site, { to: [56, 58] }); playing('10 px diagonally (6, 8)');
  touchBoard(site, { moves: [[50, 62]], to: [50, 51] }); playing('a finger that went 12 px away and came back');
  touchBoard(site, { x: 98, y: 50, to: [103, 50] }); playing('ends off the board');
  touchBoard(site, { start: 'joystick-p1', x: 90, y: 50 }); playing('a finger from the controls that slides onto the board');
  touchBoard(site, { start: 'rot-p1-ccw' }); playing('a finger from a rotate key');
  const board = site.element('pongCanvas');
  board.emit('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 50 });
  board.emit('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 20, clientY: 20 });
  board.emit('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 20, clientY: 20 });
  board.emit('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 50 });
  playing('two fingers on the board: neither is a tap');
  board.emit('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 50, clientY: 50 });
  board.emit('pointercancel', { pointerType: 'touch', pointerId: 3 });
  board.emit('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 50, clientY: 50 });
  playing('a cancelled touch (the system took it)');
  touchBoard(site, { ms: 299, to: [55, 58] });
  assert.equal(site.api.getState().state, 'paused', 'under 300 ms and under 10 px (5, 8: 9.4 px): a tap');
  // Back exists everywhere else: the board is only the board
  for (const setup of [w => { w.navigator = { standalone: false }; }, null]) {
    const tab = loadWebsite({ touch: true, landscape: true, setup });
    tab.api.start({ mode: '2p' }); touchBoard(tab);
    assert.equal(tab.api.getState().state, 'playing', 'a browser tab (Safari, Chrome): Back pauses, the board does not');
  }
  const keyboard = loadWebsite({ touch: false, landscape: true, setup: homeScreen });
  keyboard.api.start({ mode: '2p' }); touchBoard(keyboard);
  assert.equal(keyboard.api.getState().state, 'playing', 'touch controls off: Escape pauses');
  const menu = loadWebsite({ touch: true, landscape: true, setup: homeScreen });
  touchBoard(menu); assert.equal(menu.api.getState().state, 'menu', 'not in a match: nothing');
});

test('a finger that lands beside the keys presses the nearest, a fifth of a key away at most, and does not pause', () => {
  const site = loadWebsite({ touch: true, landscape: true, setup: homeScreen });
  site.api.start({ mode: '2p' });
  site.run('settings.touchMovement = "keys"');
  const place = (el, left, top, w, h) => { el.getBoundingClientRect = () => ({ left, top, right: left + w, bottom: top + h, width: w, height: h }); };
  // Day's keys, 50 px and 10 between them: the rotate keys one over the other, then the arrows
  const block = site.element('keys-p1');
  place(site.element('rot-p1-ccw'), 200, 200, 62, 50); place(site.element('rot-p1-cw'), 200, 260, 62, 50);
  for (const [dir, x, y] of [['up', 332, 200], ['left', 272, 260], ['down', 332, 260], ['right', 392, 260]])
    place(block.querySelectorAll('.tkey').find(k => k.dataset.dir === dir), x, y, 50, 50);
  const board = site.element('pongCanvas');
  const held = () => JSON.parse(JSON.stringify([...Object.entries(site.run('touchKeys.p1')), ...Object.entries(site.run('mobileRotate')).filter(([k]) => k.startsWith('p1'))]))
    .filter(([, on]) => on).map(([k]) => k);
  const press = (x, y, want, { from = board, release = null } = {}) => {
    from.emit('pointerdown', { pointerType: 'touch', pointerId: 5, clientX: x, clientY: y });
    assert.deepEqual(held(), want, `a finger at ${x}, ${y}`);
    (release || (want[0] && want[0].startsWith('p1') ? site.element('rot-p1-' + want[0].slice(2)) : want.length ? block : from))
      .emit('pointerup', { pointerType: 'touch', pointerId: 5, clientX: x, clientY: y });
    assert.deepEqual(held(), [], 'the finger lifts: nothing held');
  };
  press(451, 285, ['right']); // 9 px off its right edge
  press(357, 319, ['down']); // 9 px under it
  press(357, 321, []); // 11 px: further than a fifth of a key
  press(329, 285, ['down'], { from: block }); press(325, 285, ['left'], { from: block }); // the gap between two: the nearer
  press(266, 285, ['p1cw'], { from: block }); press(268, 285, ['left'], { from: block }); // the gap to the rotate keys
  press(191, 230, ['p1ccw']);
  assert.equal(site.api.getState().state, 'playing', 'none of them was a tap on the board');
  // the stick and the pad keep what lands on them, as a menu does
  press(266, 285, [], { from: site.element('joystick-p1') });
  site.api.pause();
  press(266, 285, [], { from: site.element('pause-overlay') });
});

test('the board-tap hint shows as every match starts in a home-screen web app, and nowhere else', () => {
  const site = loadWebsite({ touch: true, landscape: true, setup: homeScreen });
  const hint = site.element('board-hint');
  assert.equal(hint.getAttribute('aria-hidden'), 'true');
  assert.equal(hint.classList.contains('show'), false, 'not on the main screen');
  site.api.start({ mode: 'ai' });
  assert.ok(hint.classList.contains('show'), 'the match starts: the hint (style.css fades it out within 2 s)');
  site.api.showMenu();
  assert.equal(hint.classList.contains('show'), false, 'gone with the match');
  site.api.start({ mode: '2p' });
  assert.ok(hint.classList.contains('show'), 'every match');
  const tab = loadWebsite({ touch: true, landscape: true });
  tab.api.start({ mode: 'ai' });
  assert.equal(tab.element('board-hint').classList.contains('show'), false, 'a browser tab: Back pauses, no hint');
});

test('without full screen or a host: no key on the main screen, none in the pause menu', () => {
  const site = loadWebsite({ touch: true });
  assert.equal(column(site).getAttribute('data-extra'), 'none');
  assert.equal(has(site, 'corner-menu'), false);
  site.api.start({ mode: '2p' }); site.run('pauseGame()');
  assert.ok(pauseScreenKey(site).classList.contains('hidden'));
});

for (const prefix of ['', 'webkit']) {
  test(`the full-screen keys enter and leave full screen, and the main screen keeps it${prefix ? ' (webkit)' : ''}`, () => {
    const api = fullscreenApi(prefix);
    const site = loadWebsite({ touch: true, landscape: true, setup: api.setup });
    const key = extraKey(site);
    const element = prefix ? 'webkitFullscreenElement' : 'fullscreenElement';
    const change = prefix ? 'webkitfullscreenchange' : 'fullscreenchange';
    assert.equal(key.getAttribute('aria-label'), 'Full screen');
    site.pointerClick(key, 'touch');
    assert.deepEqual(api.calls, ['request']);
    site.document[element] = site.document.documentElement; site.document.emit(change);
    assert.equal(key.getAttribute('aria-label'), 'Exit full screen', 'full screen, it is the exit key');
    assert.equal(key.children[0].children[0].getAttribute('d'), 'M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4');
    site.api.start({ mode: 'ai' }); site.run('pauseGame()');
    assert.equal(site.element('pause-screen-label').textContent, 'EXIT FULL SCREEN');
    const menuKey = pauseScreenKey(site); let blurred = 0; menuKey.blur = () => { blurred++; };
    menuKey.focus(); menuKey.emit('click', { detail: 1 }); // a tap
    assert.deepEqual(api.calls, ['request', 'exit']);
    assert.equal(blurred, 1, 'a tap lets go of the focus: no ring on the pause menu\'s key in browsers before :focus-visible');
    site.document[element] = null; site.document.emit(change);
    assert.equal(site.api.getState().state, 'paused', 'the player\'s own exit: still paused');
    assert.equal(site.element('pause-screen-label').textContent, 'FULL SCREEN');
    site.pointerClick('resume-btn', 'touch');
    assert.deepEqual(api.calls, ['request', 'exit'], 'turned off by the player: Resume leaves it off');
    site.document[element] = site.document.documentElement;
    site.api.showMenu();
    assert.deepEqual(api.calls, ['request', 'exit'], 'leaving the match keeps full screen as the player set it');
    site.api.start({ mode: 'ai' }); site.run('pauseGame()');
    menuKey.focus(); menuKey.emit('click', { detail: 0 }); // Enter or Space on the focused key
    assert.equal(api.calls.length, 3, 'the key press works the key');
    assert.equal(blurred, 1, 'a key press keeps the focus where it is');
  });
}

test('Android leaves full screen on Back: the match pauses, Resume goes back to full screen', () => {
  const api = fullscreenApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: api.setup });
  site.pointerClick(extraKey(site), 'touch');
  site.document.fullscreenElement = site.document.documentElement; site.document.emit('fullscreenchange');
  site.api.start({ mode: '2p' });
  site.document.fullscreenElement = null; site.document.emit('fullscreenchange'); // the browser's Back
  assert.equal(site.api.getState().state, 'paused');
  assert.equal(site.feedbackCalls.at(-1), 'pause');
  site.pointerClick('resume-btn', 'touch');
  assert.equal(site.api.getState().state, 'playing');
  assert.deepEqual(api.calls, ['request', 'request'], 'back to full screen');
  // a keyboard player (no touch controls): Escape leaves full screen and nothing else, as before
  const desk = fullscreenApi();
  const laptop = loadWebsite({ touch: false, landscape: true, setup: desk.setup });
  laptop.api.start({ mode: '2p' });
  laptop.document.fullscreenElement = laptop.document.documentElement; laptop.document.emit('fullscreenchange');
  laptop.document.fullscreenElement = null; laptop.document.emit('fullscreenchange');
  assert.equal(laptop.api.getState().state, 'playing');
});

test('Back pauses a match played by touch, resumes it from the pause menu, and never leaves the page in a match', () => {
  const hist = historyApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: hist.setup });
  assert.equal(hist.h.length, 1, 'the main screen adds nothing');
  site.pointerClick('start-btn', 'touch');
  assert.equal(site.api.getState().state, 'playing');
  assert.equal(hist.h.length, 2, 'the match adds one entry');
  hist.h.back();
  assert.equal(site.api.getState().state, 'paused', 'Back pauses');
  assert.ok(paused(site));
  assert.equal(site.feedbackCalls.at(-1), 'pause');
  assert.equal(hist.h.index, 1, 'and the entry is back');
  hist.h.back();
  assert.equal(site.api.getState().state, 'playing', 'Back in the pause menu resumes');
  hist.h.back(); hist.h.back();
  assert.equal(hist.h.left, false, 'never left the page in the match');
  // Quit: the entry goes away again; the main screen's Back is the browser's
  site.run('pauseGame()'); site.pointerClick('quit-btn', 'touch');
  assert.equal(site.api.getState().state, 'menu');
  assert.equal(hist.h.index, 0, 'the entry is gone');
  assert.equal(site.api.getState().state, 'menu', 'its popstate changes nothing');
  hist.h.back();
  assert.ok(hist.h.left, 'Back on the main screen leaves the page');
});

test('Back on the game-over screen goes to the main screen; a keyboard, a host app: no entry', () => {
  const hist = historyApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: hist.setup });
  site.pointerClick('start-btn', 'touch'); site.run("triggerWin('night')");
  hist.h.back();
  assert.equal(site.api.getState().state, 'menu');
  assert.equal(hist.h.index, 0);

  const kb = historyApi();
  const laptop = loadWebsite({ touch: false, landscape: true, setup: kb.setup });
  laptop.pointerClick('start-btn');
  assert.equal(kb.h.length, 1, 'keyboard and mouse: Escape, as before');

  const app = historyApi();
  const native = loadWebsite({ touch: true, landscape: true, native: true, setup: app.setup });
  native.api.start({ mode: '2p' });
  assert.equal(app.h.length, 1, 'an Android app gives the game its Back key itself');
});

test('where Chrome skipped the entry: the next tap in the match adds it again', () => {
  const hist = historyApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: hist.setup });
  site.pointerClick('start-btn', 'touch');
  // the browser took the entry and the page's own one away (as if Back had skipped it)
  hist.h.entries = [null]; hist.h.index = 0; site.run('backArmed = false');
  site.window.emit('pointerup');
  assert.equal(hist.h.length, 2);
});

test('a host key is attached to the corner key and the pause menu\'s, pauses a match before tap, and labels the button', () => {
  const api = fullscreenApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: api.setup });
  const log = [];
  // Like the car edition: the host's script runs after the game's, before the page's load event.
  site.window.HostCornerKey = {
    attach(el) {
      log.push(['attach', el.getAttribute('data-corner') || el.id]);
      el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>';
      el.setAttribute('aria-label', 'Pin the game');
    },
    tap() { log.push(['tap', site.api.getState().state, paused(site)]); },
  };
  site.window.emit('load');
  assert.deepEqual(log, [['attach', 'extra'], ['attach', 'pause-screen-icon']]);
  assert.equal(column(site).getAttribute('data-extra'), 'host', 'the host key comes before full screen');
  assert.equal(site.window.GamePlacesHostKey, true, 'the host adds no key of its own');
  site.api.start({ mode: 'ai' }); site.window.emit('resize');
  assert.equal(log.length, 2, 'attached once');
  assert.equal(extraKey(site).getAttribute('aria-label'), 'Pin the game', 'the game does not touch the host\'s content');
  assert.equal(extraKey(site).children[0].children[0].getAttribute('d'), 'M2 2h20');
  site.run('pauseGame()');
  assert.equal(site.element('pause-screen-label').textContent, 'PIN THE GAME', 'the host\'s label on the button');
  site.pointerClick(pauseScreenKey(site), 'touch');
  assert.deepEqual(log.at(-1), ['tap', 'paused', true], 'a paused match stays paused');
  assert.deepEqual(api.calls, [], 'no full screen');
  site.run('resumeGame()'); site.run('tapCornerExtra()');
  assert.deepEqual(log.at(-1), ['tap', 'paused', true], 'a match is paused when tap() runs');
  site.api.showMenu(); site.pointerClick(extraKey(site), 'touch');
  assert.deepEqual(log.at(-1), ['tap', 'menu', false], 'outside a match it only taps');
});

test('a broken host never breaks the game', () => {
  const api = fullscreenApi();
  const site = loadWebsite({ touch: true, landscape: true, setup: api.setup });
  site.window.HostCornerKey = { attach() { throw new Error('attach'); }, tap() { throw new Error('tap'); } };
  site.window.emit('load');
  assert.equal(column(site).getAttribute('data-extra'), 'fullscreen', 'an attach that throws leaves the full-screen key');
  assert.equal(extraKey(site).getAttribute('aria-label'), 'Full screen');
  assert.equal(site.errors.length, 1);
  site.api.start({ mode: 'ai' });
  assert.equal(site.errors.length, 1, 'not attached again');

  const tapless = loadWebsite({ touch: true, landscape: true });
  tapless.window.HostCornerKey = { attach() {}, tap() { throw new Error('tap'); } };
  tapless.window.emit('load');
  assert.equal(column(tapless).getAttribute('data-extra'), 'host');
  tapless.api.start({ mode: '2p' });
  assert.doesNotThrow(() => tapless.run('tapCornerExtra()'));
  assert.equal(tapless.api.getState().state, 'paused');
  assert.equal(tapless.errors.length, 1);
});
