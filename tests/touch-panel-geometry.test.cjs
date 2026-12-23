// The touch controls' sizes and geometry: game.js cssPxPerMm (CSS px per millimetre on this screen) and touchKeySizes
// (one size in millimetres in every game, smaller only where a phone has no room), and where style.css then puts the side
// panels in landscape. The stylesheet's own formulas (custom properties written with calc, min, max and clamp) are
// read and evaluated here for each screen with the sizes game.js gives it; the panels' turn follows their transforms
// (turned about their middle, the outer edge at --pad-inset). The room around the controls, in keys (a key's height):
// under them (the foot) half a key to a key, above them (the gap, to the score and power-up bar's items) a fifth of a
// key at least, the foot more than half a key only while the gap is as large; the board gives way only where these do
// not fit. No corner keys in a match (an iPhone's or iPad's home-screen web app pauses on a tap on the board). One
// player on a phone or tablet plays upright (also turned on a landscape screen: the same layout, its own width and
// height swapped). The car (car: true) has the panels upright in the bottom corners under the board. Real browsers are
// checked by pictures; this keeps the numbers from drifting.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { loadWebsite } = require('./helpers/web-host.cjs');

// (as LF: a Windows checkout with core.autocrlf has CRLF, which the selectors below would not match)
const css = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8').replace(/\r\n/g, '\n');
const site = loadWebsite({ touch: true, landscape: true });
const pxPerMm = facts => site.run(`cssPxPerMm(${JSON.stringify(facts)})`);
const sizes = args => { const s = site.run(`touchKeySizes(${JSON.stringify(args)})`); return s && JSON.parse(JSON.stringify(s)); };

// the custom properties of the first rule with exactly this selector that declares the given one
function props(selector, declares) {
  for (let at = css.indexOf(selector + ' {'); at >= 0; at = css.indexOf(selector + ' {', at + 1)) {
    if (at > 0 && css[at - 1] !== '\n') continue;
    const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
    const out = {};
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
    if (declares in out) return out;
  }
  assert.fail(`a rule ${selector.trim()} declaring ${declares}`);
}

// a CSS length expression in px, on a screen of W x H CSS px
function evaluate(expr, vars, W, H, depth = 0) {
  assert.ok(depth < 20, 'no loop of custom properties');
  let js = expr.replace(/var\((--[\w-]+)\)/g, (_, name) => {
    assert.ok(name in vars, `${name} is declared`);
    return `(${evaluate(vars[name], vars, W, H, depth + 1)})`;
  });
  js = js.replace(/(\d+(?:\.\d+)?)vw/g, `($1*${W}/100)`).replace(/(\d+(?:\.\d+)?)vh/g, `($1*${H}/100)`)
    .replace(/(\d+(?:\.\d+)?)px/g, '$1')
    .replace(/(?<![.\w])calc\(/g, '(').replace(/(?<![.\w])min\(/g, 'Math.min(').replace(/(?<![.\w])max\(/g, 'Math.max(')
    .replace(/(?<![.\w])clamp\(/g, 'clamp(');
  assert.match(js, /^[\d\s.+\-*/(),a-zA-Z]*$/, `plain arithmetic: ${js}`);
  return Function('clamp', `return (${js});`)((lo, v, hi) => Math.max(lo, Math.min(v, hi)));
}

const base = props('body', '--key');
const movePad = props('body.touch-drag,\nbody.touch-arrows', '--move-w');
const units = props('body', '--vw');
const touch = props('body:not(.upright).is-mobile:not(.has-fine-pointer).game-active', '--board');
const solo = props('body:not(.upright).is-mobile:not(.has-fine-pointer).game-active.solo', '--board');
const withSizes = (vars, s) => ({ ...vars, '--key': `${s.key}px`, '--key-gap': `${s.gap}px`, '--key-wide': `${s.wide}px`, '--stick': `${s.stick}px`,
  '--stick-gap': `${s.stickGap}px`, '--stick-after': `${s.stickAfter}px`,
  ...(s.corner ? { '--ck-w': `${s.corner.w}px` } : {}) });

const ANDROID = 160 / 25.4, TABLET = 142 / 25.4, IPAD = 132 / 25.4, IPHONE = 160 / 25.4, CAR = 3.09;
const PITCH = 77 / IPAD; // a pitch in millimetres: 77 px on an 11-inch iPad, keys of 64
const mm = (px, perMm) => Math.round(px / perMm * 10) / 10;

test('px per mm: a host says it, the car, iPads, iPhones, other touch screens; none without touch', () => {
  assert.equal(pxPerMm({ hostPxPerMm: 3.2, carEdition: true, touch: true }), 3.2, 'a host app knows its screen');
  assert.equal(pxPerMm({ carEdition: true, touch: true }), 3.09, 'the car: 15.4 in, 2560 x 1600 at 2.5x');
  assert.equal(pxPerMm({ hostPxPerMm: 'x', carEdition: true }), 3.09, 'a host value that is no number is ignored');
  const ipadUa = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
  assert.equal(pxPerMm({ userAgent: ipadUa, touch: true, screenWidth: 834, screenHeight: 1194 }), IPAD);
  assert.equal(pxPerMm({ platform: 'MacIntel', maxTouchPoints: 5, userAgent: 'Macintosh', touch: true, screenWidth: 1194, screenHeight: 834 }), IPAD, 'iPadOS in desktop mode');
  assert.equal(pxPerMm({ userAgent: ipadUa, touch: true, screenWidth: 744, screenHeight: 1133 }), 163 / 25.4, 'iPad mini 6');
  assert.equal(pxPerMm({ platform: 'MacIntel', maxTouchPoints: 0, userAgent: 'Macintosh', touch: false }), null, 'a Mac');
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';
  assert.equal(pxPerMm({ userAgent: iphone, touch: true }), IPHONE);
  assert.equal(pxPerMm({ userAgent: iphone, touch: true, pixelRatio: 3, screenWidth: 393, screenHeight: 852 }), 153 / 25.4);
  assert.equal(pxPerMm({ userAgent: iphone, touch: true, pixelRatio: 2, screenWidth: 375, screenHeight: 667 }), 163 / 25.4);
  assert.equal(pxPerMm({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', maxTouchPoints: 5, touch: true }), ANDROID);
  assert.equal(pxPerMm({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', touch: true, screenWidth: 412, screenHeight: 732 }), ANDROID, 'a phone of the older shape: Android\'s dp');
  // today's tall phones: screens of one width in millimetres, whatever it is in CSS px
  for (const [w, h] of [[360, 780], [412, 915], [427, 952], [480, 1071]])
    assert.ok(near(w / pxPerMm({ userAgent: 'Mozilla/5.0 (Linux; Android 16)', touch: true, screenWidth: h, screenHeight: w }), 65.7), `${w} x ${h}: 65.7 mm wide`);
  assert.equal(pxPerMm({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X710)', touch: true, screenWidth: 1280, screenHeight: 800 }), TABLET, 'an Android tablet');
  assert.equal(pxPerMm({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', touch: false }), null, 'keyboard and mouse');
});

test('arrow keys: on every tablet and the car, and on a phone as wide and as tall as a 6.3-inch one; on a smaller one the stick and the pad alone', () => {
  const fits = (facts, w, h) => site.run(`arrowKeysFit(${JSON.stringify({ touch: true, screenWidth: w, screenHeight: h, ...facts })})`);
  const iphone = { userAgent: 'iPhone', pixelRatio: 3 }, android = { userAgent: 'Linux; Android 16' };
  for (const [name, facts, w, h] of [['an 11-inch iPad', { userAgent: 'iPad' }, 1180, 820], ['a tablet', android, 768, 1024], ['a small tablet', android, 600, 960],
    ['the car', { carEdition: true }, 1024, 640], ['a mouse', { touch: false }, 375, 667], ['a 6.3-inch phone', android, 427, 952], ['its landscape', android, 952, 427],
    ['a phone with fewer CSS px', android, 360, 780], ['a 6.1-inch iPhone', iphone, 393, 852], ['a 6.7-inch iPhone', iphone, 430, 932], ['a 6.1-inch iPhone of two pixels', { ...iphone, pixelRatio: 2 }, 414, 896]])
    assert.equal(fits(facts, w, h), true, name);
  for (const [name, facts, w, h] of [['a 4.7-inch iPhone', { ...iphone, pixelRatio: 2 }, 375, 667], ['a 5.8-inch iPhone', iphone, 375, 812], ['a small Android phone', android, 360, 640],
    ['a wide but short one', android, 412, 732], ['a folded one', android, 344, 882]])
    assert.equal(fits(facts, w, h), false, name);
  // the choice stands where they fit; elsewhere it is the phone's own way, the stick, and Settings does not offer them
  const small = loadWebsite({ touch: true, landscape: true, setup: w => { w.screen = { width: 375, height: 667 }; w.innerWidth = 667; w.innerHeight = 375; } });
  const tall = loadWebsite({ touch: true, landscape: true, setup: w => { w.screen = { width: 412, height: 915 }; w.innerWidth = 915; w.innerHeight = 412; } });
  for (const [page, mode, hidden] of [[small, 'stick', true], [tall, 'keys', false]]) {
    page.run('settings.touchMovement = "keys"; syncSettingsUI()');
    assert.equal(page.run('touchMovement()'), mode);
    assert.equal(page.element('touch-move-keys').classList.contains('hidden'), hidden);
    page.run('settings.touchMovement = "drag"');
    assert.equal(page.run('touchMovement()'), 'drag');
  }
});

test('one size in every game: 12.3 mm, 64 px on an 11-inch iPad, 38 px on the car: a pitch of 46, gaps of 8, rotate keys 49 wide, the stick 91', () => {
  assert.deepEqual((s => [s.pitch, s.key, s.gap, s.wide])(sizes({ vw: 1194, vh: 834, pxPerMm: IPAD, players: 2, landscape: true })), [77, 64, 13, 83]);
  for (const players of [1, 2]) {
    const s = sizes({ vw: 1024, vh: 640, pxPerMm: CAR, players, landscape: true, car: true });
    assert.deepEqual([s.pitch, s.key, s.gap, s.wide, s.stick], [46, 38, 8, 49, 91]);
    assert.equal(s.gap, Math.round(0.17 * s.pitch), 'Boom Buds touch.ts keyPitch: g = 0.17 p');
    assert.equal(s.wide, Math.floor(1.25 * s.pitch) - s.gap, 'the action keys 1.25 pitches less a gap wide');
  }
  assert.equal(sizes({ vw: 1024, vh: 640, pxPerMm: null, players: 2, landscape: true }), null, 'no touch: the stylesheet\'s sizes');
});

// Landscape: the board, and the panels' rectangles on the screen (mode: the stick, else the pad or the arrow keys).
function landscape(W, H, players, s, { mode = 'stick' } = {}) {
  const vars = withSizes({ ...base, ...(mode === 'stick' ? {} : movePad), ...touch, ...(players === 1 ? solo : {}) }, s);
  const v = name => evaluate(`var(${name})`, vars, W, H);
  const padW = v('--pad-w'), long = v('--pad-long'), inset = v('--pad-inset'), inner = v('--panel-pad');
  const left = { x: inset, y: H / 2 - long / 2, w: padW, h: long };
  const right = { x: W - inset - padW, y: H / 2 - long / 2, w: padW, h: long };
  // Night's stick, pad or keys: the end of the panel towards the top (the player's right)
  const nightMove = { x: right.x + inner, y: right.y + inner, w: padW - 2 * inner, h: v('--move-w') };
  // Day's rotate keys: the end towards the top (the player's left)
  const dayKeys = { x: left.x + inner, y: left.y + inner, w: padW - 2 * inner, h: v('--key-wide') };
  // the controls' depth across the gutter, the foot (screen edge to the controls) and the gap (the controls to the
  // side bar's items, 38 px from the board; one player's: the board)
  const depth = v('--move-h'), reach = v('--bar-reach'), foot = inset + inner, boardX = (W - v('--board')) / 2;
  const gap = boardX - reach - foot - depth;
  return { board: v('--board'), left, right, nightMove, dayKeys, padW, long, inset, key: v('--key'), depth, reach, foot, gap, boardX };
}
const middle = p => p.y + p.h / 2;
const near = (a, b) => Math.abs(a - b) < 0.01;

const LANDSCAPE = [
  ['small Android phone', 667, 375, ANDROID], ['Android phone', 844, 390, ANDROID], ['iPhone', 932, 430, IPHONE],
  ['Android tablet', 1024, 768, TABLET], ['iPad', 1024, 768, IPAD], ['11-inch iPad', 1194, 834, IPAD],
  ['Android tablet', 1280, 800, TABLET],
];
// the room rules across the gutter (what: for the messages): the foot half a key to a key, the gap a fifth at least,
// the foot more than half a key only while the gap is as large, the board smaller than its cap only where the foot
// and the gap are at their least
function roomRules(g, cap, what) {
  const k = g.key;
  assert.ok(g.foot >= k / 2 - 0.01 && g.foot <= k + 0.01, `the foot ${g.foot} within half a key and a key of ${k} (${what})`);
  assert.ok(g.gap >= 0.2 * k - 0.01, `the gap ${g.gap} a fifth of a key at least (${what})`);
  if (g.foot > k / 2 + 0.01) assert.ok(g.gap >= g.foot - 0.01, `more than half a key under the controls only while the gap is as large: ${g.foot}, ${g.gap} (${what})`);
  if (g.foot < k - 0.01) assert.ok(near(g.gap, g.foot + 0.2 * k) || near(g.foot, k / 2), `the foot as large as the gap allows (${what})`);
  assert.ok(g.board <= cap + 0.01, 'never larger than its cap');
  if (g.board < cap - 0.01) assert.ok(near(g.foot, k / 2) && near(g.gap, 0.2 * k), `the board gives way only for the least room: ${g.foot}, ${g.gap} (${what})`);
}
for (const [name, W, H, perMm] of LANDSCAPE) {
  test(`landscape, ${name} ${W} x ${H}, two players: the sizes, the board, the panels centred in the height and in the room beside the board`, () => {
    const small = Math.min(W, H) < 560;
    const ref = Math.round(PITCH * perMm);
    for (const mode of ['stick', 'keys', 'drag']) {
      {
        const s = sizes({ vw: W, vh: H, pxPerMm: perMm, players: 2, landscape: true, mode });
        const g = landscape(W, H, 2, s, { mode });
        const what = `${mode}, ${s.key} px keys (${mm(s.key, perMm)} mm)`;
        assert.ok(s.pitch <= ref, 'never larger than the one size');
        // the full size (12.3 mm) on every tablet; on a phone what the screen has room for, never under 7 mm
        assert.ok(s.key >= (small ? 7 : 12.3) * perMm - 0.5, `${what}: the full size ${small ? 'where it fits' : ''}`);
        // the keys half a key at least from the top and bottom edges
        assert.ok((H - g.long) / 2 + 4 >= s.key / 2 - 0.01, `the panel's ends off the edges (${what})`);
        for (const size of [s.key, s.wide, s.corner.w, s.corner.h]) assert.ok(size >= 40, 'every touch target is at least 40 px');
        assert.equal(g.padW, (mode === 'stick' ? Math.max(s.clusterH, s.stick) : s.clusterH) + 8, 'the stylesheet\'s panel is game.js\'s');
        if (mode !== 'stick') assert.ok(g.long <= s.along, 'the panel no longer than game.js reckoned');
        roomRules(g, H, what);
        if (small && W > 700) assert.ok(g.board >= 0.98 * H, `two players on a phone with room keep the full board (${what}: ${g.board})`);
        const boardX = g.boardX;
        for (const p of [g.left, g.right]) {
          assert.ok(p.x >= -0.01 && p.x + p.w <= W + 0.01 && p.y >= 0 && p.y + p.h <= H, `panel on screen ${JSON.stringify(p)}`);
        }
        // the controls (4 px inside the panel) off the side bar's items by the gap, the items 2 px inside the 40 px bar
        assert.ok(near(g.left.x + g.left.w - 4 + g.gap, boardX - 38), `Day's gap to the bar's items (${what})`);
        assert.ok(near(W - (g.right.x + 4) + g.gap, boardX - 38), `Night's gap to the bar's items (${what})`);
        assert.ok(near(middle(g.left), H / 2), `Day centred (${what})`);
        assert.ok(near(middle(g.right), H / 2), `Night centred (${what}): ${middle(g.right)}`);
      }
    }
  });
}

// Landscape, the numbers (the controls move off their centre first, then the board gives way): [board, foot, gap] per mode
const LANDSCAPE_ROOM = {
  'small Android phone': { keys: [266.6, 28, 11.2], stick: [266.6, 28, 11.2] },
  'Android phone': { keys: [385.6, 33, 13.2], stick: [385.6, 33, 13.2] },
  'iPhone': { keys: [430, 36, 18], stick: [430, 36, 15] },
  'Android tablet 1024': { keys: [547.4, 34.5, 13.8], stick: [547.4, 34.5, 13.8] },
  '11-inch iPad': { keys: [746.4, 32, 12.8], stick: [746.4, 32, 12.8] },
  'Android tablet 1280': { keys: [800, 34.5, 15.5], stick: [800, 34.5, 14.5] },
};
test('landscape, two players: the room rules\' numbers; the keys keep their size, a larger stick gives way before the board', () => {
  for (const [name, W, H, perMm] of LANDSCAPE) {
    const want = LANDSCAPE_ROOM[name === 'Android tablet' ? 'Android tablet ' + W : name];
    for (const mode of ['keys', 'stick', 'drag']) {
      const s = sizes({ vw: W, vh: H, pxPerMm: perMm, players: 2, landscape: true, mode });
      const g = landscape(W, H, 2, s, { mode });
      const r = x => Math.round(x * 10) / 10;
      if (want) assert.deepEqual([r(g.board), r(g.foot), r(g.gap)], want[mode === 'drag' ? 'keys' : mode], `${name} ${W} x ${H}, ${mode}`);
      if (mode === 'stick') {
        const k = landscape(W, H, 2, sizes({ vw: W, vh: H, pxPerMm: perMm, players: 2, landscape: true, mode: 'keys' }), { mode: 'keys' });
        assert.ok(near(g.board, k.board), `the stick's board is the keys' (${name} ${W} x ${H})`);
      }
    }
  }
});

// The car, whose screen stands upright in front of both players: the board centred at the
// top, its HUD under it (42 px), the panels upright in the bottom corners, as far from the side as from the foot.
// The corner keys (pause, and the extra key above it) in the top right in every car layout, clear of everything.
const car = (mode, players = 2, side = 'day') => sizes({ vw: 1024, vh: 640, pxPerMm: CAR, players, landscape: true, mode, car: true, side });
const CORNER = { left: 1024 - 56, bottom: 2 * 48, clear: 8 };
test('the car, two players: the board and its HUD at the top, the panels upright in the bottom corners, the room rules as upright, the board giving way', () => {
  for (const mode of ['stick', 'keys', 'drag']) {
    for (const players of [2]) {
      const s = sizes({ vw: 1024, vh: 640, pxPerMm: CAR, players, landscape: true, mode, car: true });
      const { board, top, foot, side, margin, controls, footMargin } = s.car;
      const k = s.key, what = `${mode}, ${players} player${players > 1 ? 's' : ''}, board ${board}`;
      assert.deepEqual(s, car(mode, 2, 'night'), `one layout for either side (${what})`);
      assert.deepEqual([s.key, s.wide, s.stick, s.along], [38, 49, 91, 195], 'the one size, the stick 91');
      assert.equal(controls, mode === 'stick' ? 91 : 84);
      // from the top: the room above the board, the board, its HUD, the gap, the controls, the foot
      const gap = 640 - foot - controls - (top + board + 42);
      assert.ok(near(top, margin) && near(gap, margin), `the same room above the board as under its HUD (${top}, ${gap}; ${what})`);
      assert.ok(gap >= 0.2 * k - 0.01, `a fifth of a key at least between the controls and the HUD (${what})`);
      assert.ok(footMargin >= k / 2 - 0.01 && footMargin <= k + 0.01, `the foot half a key to a key: ${footMargin} (${what})`);
      if (footMargin > k / 2 + 0.01) assert.ok(gap >= footMargin - 0.01 && top >= footMargin - 0.01, `more than half a key under them only while the room above is as large (${what})`);
      assert.equal(side, footMargin, 'as far from the side as from the foot');
      assert.equal(board, Math.floor(640 - 42 - controls - 0.9 * k), `the board as large as half a key and two fifths leave (${what})`);
      // the two panels side by side under the board, a key between them at least
      const long = evaluate('var(--pad-long)', withSizes({ ...base, ...(mode === 'stick' ? {} : movePad) }, s), 1024, 640);
      assert.equal(long, 195, 'the panel\'s length the same in every mode');
      assert.ok(1024 - 2 * (side + long - 4) >= k, 'a key between the panels at least');
      // centred; the corner keys clear of the board and of Night's panel under it
      assert.equal(s.car.left, (1024 - board) / 2);
      assert.ok(s.car.left + board + CORNER.clear <= CORNER.left, `the corner keys clear of the board (${what})`);
      assert.ok(640 - foot - controls >= CORNER.bottom + CORNER.clear, 'and of the controls');
    }
  }
  assert.deepEqual([car('keys').car.board, car('stick').car.board, car('keys').car.footMargin, car('keys').car.margin], [479, 472, 19, 8],
    'the numbers: a 479 px board (472 with the taller stick), the controls half a key off the foot and the side, 8 px above them and above the board');
  // the stick in the arrow keys' panel, as upright
  const st = car('stick');
  assert.deepEqual([st.stickGap, st.stickAfter], [19, 28], 'half a key at the stick\'s left, the rest at its right');
  assert.equal(car('keys').stickGap, 8);
});

// The car with one player, Day or Night: the board and its HUD the full height, the panel upright in the player's bottom corner, the board in the
// middle between the controls and the far edge; it gives way to the corner keys where they would be in the way.
test('the car, one player: the board the full height, in the middle beside the player\'s panel, clear of the corner keys', () => {
  for (const mode of ['stick', 'keys', 'drag']) {
    const day = car(mode, 1, 'day'), night = car(mode, 1, 'night');
    for (const [s, side] of [[day, 'day'], [night, 'night']]) {
      const { board, top, left, foot, margin, controls, footMargin, spacing } = s.car;
      const k = s.key, what = `${mode}, ${side}, board ${board}`;
      assert.deepEqual([s.key, s.wide, s.stick, s.along], [38, 49, 91, 195]);
      assert.equal(controls, mode === 'stick' ? 91 : 84);
      // the height: a fifth of a key at least above the board and under its HUD, the same room both
      assert.ok(near(top, margin) && near(640 - (top + board + 42), margin), `the same room above and under (${what})`);
      assert.ok(margin >= 0.2 * k - 0.01 && margin < 0.2 * k + 1, `the full height: ${margin} (${what})`);
      // the controls half a key to a key off the foot, as far off the side
      assert.ok(footMargin >= k / 2 - 0.01 && footMargin <= k + 0.01, `the foot: ${footMargin} (${what})`);
      assert.deepEqual([foot, s.car.side], [footMargin, footMargin]);
      // the same room between the controls' inner edge and the board as between the board and the far edge
      const inner = footMargin + s.along - 8 - (side === 'day' ? s.stickAfter : 0); // the visible controls (the stick's room at its right)
      const [near1, far1] = side === 'day' ? [left - inner, 1024 - (left + board)] : [(1024 - inner) - (left + board), left];
      assert.ok(near(near1, spacing) && near(far1, spacing), `even spacing: ${near1}, ${far1} (${what})`);
      assert.ok(spacing >= 0.2 * k, 'room on both sides');
      // the corner keys: clear of Day's board; Night's controls under them
      if (side === 'day') assert.ok(left + board + CORNER.clear <= CORNER.left, `the corner keys clear of the board (${what})`);
      else assert.ok(640 - foot - controls >= CORNER.bottom + CORNER.clear, `the corner keys clear of the controls (${what})`);
    }
    assert.equal(day.car.board, night.car.board, 'the same board either side');
    if (mode !== 'stick') assert.equal(night.car.left, 1024 - day.car.left - day.car.board, 'Night mirrored (the stick\'s panel is not turned)');
  }
  assert.deepEqual([car('keys', 1).car.board, car('keys', 1).car.left, car('keys', 1).car.spacing, car('keys', 1).car.footMargin], [582, 333.5, 108.5, 38],
    'the numbers: a 582 px board, 108.5 px either side of it, the controls a key off the foot and the side');
  assert.deepEqual([car('stick', 1).car.left, car('stick', 1).car.spacing, car('stick', 1, 'night').car.spacing], [319.5, 122.5, 108.5], 'the stick: Day\'s controls end 28 px sooner');
  // a narrower screen: the board gives way to the corner keys rather than run under them
  const narrow = sizes({ vw: 900, vh: 640, pxPerMm: CAR, players: 1, landscape: true, mode: 'keys', car: true, side: 'day' });
  assert.ok(narrow.car.left + narrow.car.board + CORNER.clear <= 900 - 56, 'clear of the corner keys on a narrower screen');
});

test('the car\'s stylesheet: the board and its HUD at the top, no side bars, the panels unturned in the bottom corners', () => {
  const pre = 'body\\.car-layout:not\\(\\.upright\\)\\.is-mobile:not\\(\\.has-fine-pointer\\)\\.game-active';
  const rule = (sel, body) => assert.match(css, new RegExp(pre + ' ' + sel + ' \\{' + body), sel);
  rule('#container', '[^}]*width: var\\(--car-board, 440px\\);[^}]*margin: var\\(--car-top, 10px\\) 0 0 var\\(--car-left, [^;]*\\);');
  rule('#pongCanvas', '[^}]*height: var\\(--car-board, 440px\\);[^}]*max-height: none;');
  rule('\\.side-hud-bar', '\\s*display: none !important;');
  rule('#hud', '\\s*display: flex !important;\\s*height: 20px;\\s*margin-top: 10px;');
  rule('#progression-bar', '\\s*display: flex !important;\\s*height: 6px;\\s*margin-top: 6px;');
  assert.match(css, new RegExp(pre + ' #mobile-panel-right \\{\\s*position: fixed;\\s*top: auto;\\s*bottom: calc\\(var\\(--car-foot, 24px\\) - var\\(--panel-pad\\)\\);\\s*transform: none;'));
  rule('#mobile-panel-left', '\\s*left: calc\\(var\\(--car-side, 24px\\) - var\\(--panel-pad\\)\\);');
  rule('#mobile-panel-right', '\\s*left: auto;\\s*right: calc\\(var\\(--car-side, 24px\\) - var\\(--panel-pad\\)\\);');
  // the car's rules come after the landscape ones they replace (same or higher specificity)
  assert.ok(css.indexOf('/* ===== THE CAR') > css.indexOf('.game-active.ai-mode #pongCanvas {\n  height: calc(100% - 26px);'));
  // game.js: the class in the car only, with a player by touch
  const carSite = loadWebsite({ touch: true, landscape: true, setup: w => { w.CarEdition = {}; } });
  for (const [start, want] of [[{ mode: '2p' }, true], [{ mode: 'ai', side: 'night' }, true], [{ mode: 'aivsai' }, false]]) {
    carSite.api.start(start);
    assert.equal(carSite.document.body.classList.contains('car-layout'), want, start.mode);
    carSite.api.showMenu();
  }
  site.api.start({ mode: '2p' });
  assert.equal(site.document.body.classList.contains('car-layout'), false, 'the website: never');
  site.api.showMenu();
});

// Upright (one player): W x H is the layout's own size, also where it is turned on a landscape screen.
const PORTRAIT = [['small phone', 375, 667, ANDROID], ['phone', 390, 844, ANDROID], ['iPhone', 430, 932, IPHONE],
  ['Android tablet', 768, 1024, TABLET], ['iPad', 768, 1024, IPAD], ['11-inch iPad', 834, 1194, IPAD]];
// the boards before the sizes in millimetres (measured in Chromium at d930cc0): never smaller now
const BEFORE = { '375x667': 293, '390x844': 390, '430x932': 430, '768x1024': 650, '834x1194': 779 };
for (const [name, W, H, perMm] of PORTRAIT) {
  test(`upright, ${name} ${W} x ${H}, one player: half a key to a key under the controls, the same room above the board as between its HUD and the controls, a fifth of a key at least`, () => {
    const small = Math.min(W, H) < 560;
    for (const safe of [undefined, { top: 24, right: 0, bottom: 34, left: 0 }]) {
      const sa = Object.assign({ top: 0, bottom: 0, left: 0, right: 0 }, safe || {});
      for (const mode of ['stick', 'keys', 'drag']) {
        {
          const s = sizes({ vw: W, vh: H, pxPerMm: perMm, players: 1, landscape: false, safe, mode });
          const what = `${mode}${safe ? ', safe areas' : ''}, ${s.key} px keys (${mm(s.key, perMm)} mm), board ${s.solo.board}`;
          assert.ok(s.along <= W - 16, 'the panel fits the width, 8 px off each edge');
          assert.ok(s.key >= Math.round(7 * perMm) && s.pitch <= Math.round(PITCH * perMm));
          const { board, top, foot, controls, footMargin, margin } = s.solo;
          const k = s.key;
          assert.equal(controls, mode === 'stick' ? Math.max(s.clusterH, s.stick) : s.clusterH);
          if (small) assert.equal(board, W, `a phone's board spans the width (${what})`);
          assert.ok(board <= W - sa.left - sa.right);
          assert.equal(foot, sa.bottom + footMargin);
          const top0 = sa.top;
          const above = top - top0, under = (H - foot - controls) - (top + board + 42);
          assert.ok(near(above, under), `the same space above the board as under its HUD (${above}, ${under}; ${what})`);
          assert.ok(near(above, margin));
          // the rules: the foot half a key to a key, the gap a fifth at least, the foot over half a key only while the
          // gap is as large; free shared: a third to the foot where that is half a key or more
          const free = H - top0 - sa.bottom - 42 - board - controls;
          assert.ok(near(footMargin + 2 * above, free), `the room shared (${what})`);
          assert.ok(footMargin >= k / 2 - 0.1 && footMargin <= k + 0.01, `the foot ${footMargin} (${what})`);
          assert.ok(above >= 0.2 * k - 0.01, `the gap ${above} a fifth of a key at least (${what})`);
          if (footMargin > k / 2 + 0.1) assert.ok(above >= footMargin - 0.1, `more than half a key under them only while the gap is as large (${what})`);
          const want = free / 3 >= k / 2 ? Math.min(k, free / 3) : Math.min(k / 2, free - 0.4 * k);
          assert.ok(Math.abs(footMargin - want) <= 0.05, `the foot: ${footMargin} against ${want} (${what})`);
          // the board gives way (a tablet's) or the keys are smaller (a phone's) only where free has not 0.9 of a key
          if (board < W - sa.left - sa.right) assert.ok(free < 0.9 * k + 1, `the board smaller only for the least room (${what})`);
        }
      }
    }
  });
}

test('upright, the sizes asked for: 71 px keys on the small phone, 74 on the 390 x 844, both boards the full width; half a key to a key under them', () => {
  const at = (W, H, perMm, mode = 'keys') => sizes({ vw: W, vh: H, pxPerMm: perMm, players: 1, landscape: false, mode });
  const sp = at(375, 667, ANDROID);
  assert.equal(sp.key, 71);
  assert.deepEqual([sp.solo.board, sp.solo.footMargin, Math.round(sp.solo.margin * 10) / 10], [375, 35.5, 28.8],
    'the small phone: half a key under the controls , the rest shared above and below the board');
  const ph = at(390, 844, ANDROID);
  assert.equal(ph.key, 74);
  assert.deepEqual([ph.solo.board, ph.solo.footMargin, ph.solo.margin], [390, 74, 87.5], 'the 390 x 844: a key');
  assert.deepEqual([at(430, 932, IPHONE).solo.footMargin, at(430, 932, IPHONE).solo.margin], [77, 106.5], 'the iPhone: a key');
  const tab = at(768, 1024, TABLET);
  assert.deepEqual([tab.key, tab.solo.board, tab.solo.footMargin, tab.solo.margin], [69, 767, 34.5, 14.25], 'the tablet: its board gives way for half a key and a fifth');
  const ipad = at(834, 1194, IPAD);
  assert.deepEqual([ipad.solo.board, ipad.solo.footMargin], [834, 59], 'the 11-inch iPad: a third of the room, the full width');
  assert.equal(ph.corner.layout, 'column', 'the corner key of the menus');
});

// Upright, the stick within the arrow keys' panel: a key's width at its right first, half a key at its left at least
test('upright, the stick: a key at its right where there is room for a key and a half, half a key at its left at least, in the arrow keys\' panel', () => {
  for (const [name, W, H, perMm] of PORTRAIT) {
    for (const safe of [undefined, { top: 24, right: 0, bottom: 34, left: 0 }]) {
      const s = sizes({ vw: W, vh: H, pxPerMm: perMm, players: 1, landscape: false, safe, mode: 'stick' });
      const k = sizes({ vw: W, vh: H, pxPerMm: perMm, players: 1, landscape: false, safe, mode: 'keys' });
      const what = `${name} ${W} x ${H}${safe ? ', safe areas' : ''}: left ${s.stickGap}, right ${s.stickAfter}, key ${s.key}`;
      const free = s.gap + s.clusterW - s.stick;
      assert.equal(s.stickGap + s.stickAfter, free, `the stick and its room fill the arrow keys' place (${what})`);
      assert.ok(s.stickAfter <= s.key, `a key at its right at most (${what})`);
      assert.ok(s.stickAfter === s.key || s.stickGap >= Math.floor(s.key / 2), `less than a key only for half a key at its left (${what})`);
      assert.ok(s.stickGap >= s.gap, `never nearer than a key gap (${what})`);
      const long = evaluate('var(--pad-long)', withSizes(base, s), W, H);
      assert.equal(long, evaluate('var(--pad-long)', withSizes({ ...base, ...movePad }, k), W, H), `the stick's panel is the arrow keys' (${what})`);
      assert.equal(k.stickAfter, 0, 'the arrow keys and the pad: nothing after them');
    }
  }
});

test('upright: the controls centred under the board; turned, the whole layout a quarter turn, its foot at the natural bottom', () => {
  assert.match(css, /body\.upright\.is-mobile:not\(\.has-fine-pointer\)\.game-active\.solo #mobile-panel-bottom \{\s*display: grid;\s*position: fixed;\s*bottom: calc\(var\(--solo-foot, 72px\) - var\(--panel-pad\)\);\s*left: 50%;\s*transform: translateX\(-50%\);/);
  assert.match(css, /\.game-active\.ai-mode\.solo #container \{\s*width: var\(--solo-board, [^;]+;\s*max-width: none;[^}]*margin: var\(--solo-top, 48px\) auto calc\(100 \* var\(--vh\) - var\(--solo-top, 48px\) - var\(--solo-board, 0px\) - 42px\);/);
  assert.match(css, /body\.turned #game-wrapper \{[^}]*width: calc\(100 \* var\(--vw\)\);\s*height: calc\(100 \* var\(--vh\)\);\s*transform-origin: 0 0;\s*transform: translate\(0, calc\(100 \* var\(--vw\)\)\) rotate\(-90deg\);/);
  assert.match(css, /body\.turned\.turned-secondary #game-wrapper \{\s*transform: translate\(calc\(100 \* var\(--vh\)\), 0\) rotate\(90deg\);/);
  const turn = facts => site.run(`turnFor(${JSON.stringify(facts)})`);
  const match = { inMatch: true, upright: true, landscape: true };
  assert.equal(turn({ ...match, orientationType: 'landscape-primary' }), -90, 'landscape-primary: the foot on the right');
  assert.equal(turn({ ...match, orientationType: 'landscape-secondary' }), 90);
  assert.equal(turn({ ...match, windowOrientation: 90 }), -90, 'iOS: window.orientation');
  assert.equal(turn({ ...match, windowOrientation: -90 }), 90);
  assert.equal(turn(match), -90, 'unknown: landscape-primary');
  assert.equal(turn({ ...match, landscape: false }), 0, 'upright already');
  assert.equal(turn({ ...match, upright: false }), 0, 'two players, the car, a laptop');
  assert.equal(turn({ ...match, inMatch: false }), 0, 'the menu');
});

test('the panel: a grid of the rotate keys stack and the movement control, the same in every mode', () => {
  const grid = css.slice(css.indexOf('body.is-mobile.game-active .mobile-panel {'));
  assert.match(grid, /^[^}]*grid-template-columns: var\(--key-wide\) var\(--move-w\);/);
  assert.match(grid, /^[^}]*grid-template-rows: var\(--key\) var\(--key\);/);
  assert.match(grid, /^[^}]*gap: var\(--key-gap\) var\(--move-gap\);/);
  // the pad is as large as the arrow keys' block, the stick Boom Buds'
  assert.match(css, /body\.is-mobile\.game-active\.touch-drag \.mobile-panel \.joystick-area \{\s*width: var\(--cluster-w\);\s*height: var\(--cluster-h\);/);
  assert.match(css, /body\.is-mobile\.game-active \.mobile-panel \.joystick-area \{\s*width: var\(--stick\);\s*height: var\(--stick\);/);
  // the rotate keys are keycaps in the arrow keys' rule (one look, one pressed state)
  assert.match(css, /\.tkey,\n\.rot-btn \{/);
  assert.match(css, /\.tkey\.pressed,\n\.rot-btn\.pressed,/);
  // flat: no shadow on any control or on the corner keys
  const controls = css.slice(css.indexOf("/* The keys' look"), css.indexOf('/* Side HUD bars'));
  const cornerKeys = css.slice(css.indexOf('/* ==================== CORNER KEYS'), css.indexOf('/* In landscape the board fills the height'));
  for (const part of [controls, cornerKeys]) {
    assert.ok(part.length > 500);
    for (const m of part.matchAll(/(box-shadow|text-shadow|filter)\s*:\s*([^;]+);/g)) assert.equal(m[2].trim(), 'none', m[0]);
  }
  assert.doesNotMatch(css, /\b(62|84)px/, 'no size of the old round buttons and stick is left');
});

// The stick's gap (as wide as the room allows, up to the older version's spacing):
// d930cc0 had them 80 CSS px apart along the panel on every screen (84.6 px edge to edge: its buttons were round).
const OLD_ALONG = 80, OLD_EDGE = 84.6;
// The sizes (pitch, key, gap, wide, stick, along; upright the board too), which the stick's gap takes nothing from: a
// laptop's keys on the tablets, two players' as large as a phone has room for beside the board.
const SIZES_BEFORE = {
  'small Android phone 667x375 2p': [67, 56, 11, 72, 123, 281], 'Android phone 844x390 2p': [79, 66, 13, 85, 145, 330],
  'iPhone 932x430 2p': [87, 72, 15, 93, 162, 362], 'car 1024x640': [46, 38, 8, 49, 91, 195],
  'Android tablet 1024x768 2p': [83, 69, 14, 89, 152, 346], '11-inch iPad 1194x834 2p': [77, 64, 13, 83, 141, 322],
  'small phone 375x667 1p': [86, 71, 15, 92, 171, 358, 375], 'phone 390x844 1p': [89, 74, 15, 96, 177, 371, 390],
  'iPhone 430x932 1p': [93, 77, 16, 100, 185, 387, 430], 'Android tablet 768x1024 1p': [83, 69, 14, 89, 165, 346, 754],
  'iPad 768x1024 1p': [77, 64, 13, 83, 153, 322, 768], '11-inch iPad 834x1194 1p': [77, 64, 13, 83, 153, 322, 834],
};
// the stick's visible circle to the nearer rotate key's rounded corner (radius 0.14 of a key), edge to edge
const edgeToEdge = s => {
  const R = s.stick / 2, rad = 0.14 * s.key;
  return Math.hypot(R + s.stickGap + rad, s.gap / 2 + rad) - rad - R;
};
test('the stick: never further from the rotate keys than d930cc0 had it, in landscape as far as the room allows; the board, the stick and the keys unchanged; the pad and the arrow keys keep the key gap', () => {
  const screens = [
    ...LANDSCAPE.map(([name, W, H, perMm]) => ({ name, W, H, perMm, players: 2, landscape: true })),
    ...[1, 2].map(players => ({ name: 'car', W: 1024, H: 640, perMm: CAR, players, landscape: true, car: true })),
    ...PORTRAIT.flatMap(([name, W, H, perMm]) => [undefined, { top: 24, right: 0, bottom: 34, left: 0 }].map(safe =>
      ({ name, W, H, perMm, players: 1, landscape: false, safe }))),
  ];
  const checked = new Set();
  for (const { name, W, H, perMm, players, landscape: wide, safe, car: inCar = false } of screens) {
    const what = `${name} ${W} x ${H}, ${players === 1 ? 'one player' : 'two players'}${safe ? ', safe areas' : ''}`;
    const sizesFor = mode => sizes({ vw: W, vh: H, pxPerMm: perMm, players, landscape: wide, safe, mode, car: inCar });
    const s = sizesFor('stick');
    assert.ok(s.stickGap >= s.gap, `never nearer than a key gap (${what})`);
    assert.ok(s.stickGap <= OLD_ALONG, `never further than d930cc0's ${OLD_ALONG} px along the panel (${what}: ${s.stickGap})`);
    assert.ok(edgeToEdge(s) <= OLD_EDGE, `nor edge to edge (${what}: ${edgeToEdge(s).toFixed(1)} against ${OLD_EDGE})`);
    // the panel's length in the stylesheet, and the room it may take: as large as that room allows up to the cap
    const vars = withSizes(base, s);
    const long = evaluate('var(--pad-long)', vars, W, H);
    assert.equal(long, s.wide + s.stickGap + s.stick + s.stickAfter + 8, `the stylesheet's panel has the gap (${what})`);
    const sa = Object.assign({ left: 0, right: 0 }, safe || {});
    // landscape: the keys half a key off the top and bottom; upright: 8 px off each side (the stick's place there:
    // the upright stick test); the car: two panels side by side, a key between them
    const room = inCar ? (W - 2 * s.key) / 2 : wide ? H - s.key + 8 : W - sa.left - sa.right - 16;
    assert.ok(long <= room, `within the room: ${long} of ${room} (${what})`);
    if (inCar) assert.equal(long, s.along, `the car: the stick in the arrow keys' panel (${what})`);
    if (wide && !inCar) assert.ok(s.stickGap === OLD_ALONG || room - long < 1, `as far as the room allows: ${s.stickGap} px, ${room - long} px left (${what})`);
    // nothing else changes: not the sizes, not the upright board
    const key = inCar ? `${name} ${W}x${H}` : `${name} ${W}x${H} ${players}p`;
    const before = SIZES_BEFORE[key];
    if (before && !safe) {
      assert.deepEqual([s.pitch, s.key, s.gap, s.wide, s.stick, s.along], before.slice(0, 6), `the sizes before the gap (${what})`);
      if (before[6]) assert.equal(s.solo.board, before[6], `the board before the gap (${what})`);
      checked.add(key);
    }
    for (const mode of ['keys', 'drag']) {
      const o = sizesFor(mode);
      assert.equal(o.stickGap, o.gap, `${mode}: the key gap (${what})`);
      assert.equal(evaluate('var(--move-gap)', withSizes({ ...base, ...movePad }, o), W, H), o.gap, `${mode}: the stylesheet's key gap (${what})`);
    }
    // the gap is the stick's alone: the other sizes are those of the same screen in the arrow keys' mode
    const k = sizesFor('keys');
    assert.deepEqual([s.pitch, s.key, s.gap, s.wide, s.along], [k.pitch, k.key, k.gap, k.wide, k.along], `one key size in every mode (${what})`);
  }
  assert.deepEqual([...checked].sort(), Object.keys(SIZES_BEFORE).sort(), 'every screen of the table was checked');
});

test('landscape, the stick gap reaches the older version\'s 80 px: two players on every phone and tablet', () => {
  for (const [name, W, H, perMm] of LANDSCAPE)
    assert.equal(sizes({ vw: W, vh: H, pxPerMm: perMm, players: 2, landscape: true, mode: 'stick' }).stickGap, 80, `${name} ${W} x ${H}`);
});

// Safari on an iPhone or iPad zooms a page with two fingers whatever the page asks for: its window is then smaller by the
// zoom, and the match keeps the layout of the whole one.
test('a zoomed page: the layout\'s size is the window\'s without the zoom; the zoom is refused to the fingers that play, in Safari alone', () => {
  const page = loadWebsite({ touch: true, landscape: true });
  const at = scale => JSON.parse(page.run(`(() => { document.documentElement.clientWidth = 1180; window.innerWidth = ${1180 / scale}; window.innerHeight = ${740 / scale};
    window.visualViewport = { scale: ${scale}, width: ${1180 / scale}, height: ${740 / scale} };
    const f = layoutFrame(); return JSON.stringify([f.width, f.height]); })()`));
  for (const scale of [1, 1.4, 2, 5]) assert.deepEqual(at(scale), [1180, 740], `zoom ${scale}`);
  // a host app's own scale is no zoom: the whole page is in sight
  assert.deepEqual(JSON.parse(page.run(`(() => { document.documentElement.clientWidth = 1024; window.innerWidth = 1024; window.innerHeight = 640;
    window.visualViewport = { scale: 2.5, width: 1024, height: 640 };
    const f = layoutFrame(); return JSON.stringify([f.width, f.height]); })()`)), [1024, 640]);
  const refused = page.run(`(() => {
    const on = {}, was = document.addEventListener;
    document.addEventListener = (kind, f) => { on[kind] = f; };
    refuseZoom();
    const none = Object.keys(on).length;
    window.GestureEvent = function () { };
    refuseZoom();
    document.addEventListener = was;
    const ask = (kind, target) => { let no = false; on[kind]({ cancelable: true, target, preventDefault() { no = true; } }); return no; };
    const key = { closest: () => null }, button = { closest: () => ({}) };
    window.visualViewport.scale = 1;
    document.body.classList.remove('game-active');
    const menu = [ask('gesturestart', key), ask('touchstart', key)];
    document.body.classList.add('game-active');
    const match = [ask('touchstart', key), ask('touchmove', key), ask('touchend', key), ask('touchstart', button)];
    window.visualViewport.scale = 1.4; window.visualViewport.width = 1024 / 1.4;
    const zoomed = [ask('gesturechange', key), ask('touchstart', key)];
    return JSON.stringify({ none, menu, match, zoomed });
  })()`);
  assert.deepEqual(JSON.parse(refused), { none: 0, menu: [true, false], match: [true, true, true, false], zoomed: [false, false] });
});
