// jsdom harness for vercel-deploy/index.html
//
//   cd tests && npm install && npm test
//
// The page is a single self-contained file, so the tests boot the real HTML
// rather than importing anything. Seeds must be written in `beforeParse`,
// before the inline script runs, or the app never sees them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { webcrypto } from 'node:crypto';
import jsQRmod from 'jsqr';
const jsQR = jsQRmod.default || jsQRmod;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(HERE, '..', 'vercel-deploy', 'index.html');
const SRC = fs.readFileSync(HTML, 'utf8');

const KEY = 'tennis-season-v2';
const LEGACY = 'tennis-camp-plan-v1';

let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else {
    fail++; failures.push(name);
    console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + extra : ''));
  }
}
function group(name) { console.log('\n[' + name + ']'); }

// seed must land BEFORE the inline script runs, or restore() never sees it.
// `extra` gets the same window, for tests that need to stand something else up
// before the page runs — a fake server, or the crypto jsdom does not ship.
function bootRaw(seed, extra, url) {
  return new JSDOM(SRC, {
    runScripts: 'dangerously',
    url: url || 'https://example.test/',
    pretendToBeVisual: true,
    beforeParse(window) {
      if (seed) for (const [k, v] of Object.entries(seed)) window.localStorage.setItem(k, v);
      if (extra) extra(window);
    },
  });
}
// Calendar is the landing view, but most of these tests read the training
// header, so switch to it on boot. Use bootRaw() to assert the real default.
function boot(seed, extra, url) {
  const dom = bootRaw(seed, extra, url);
  click(dom, dom.window.document.getElementById('nav-training'));
  return dom;
}
const click = (dom, el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const change = (dom, el, value) => {
  el.value = value;
  el.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};
const input = (dom, el, value) => {
  el.value = value;
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
};
const $ = (d, s) => d.querySelector(s);
const $$ = (d, s) => [...d.querySelectorAll(s)];
const realDays = d => $$(d, '#grid .day:not(.blank)').length;
// Every placement asks for a start time, so a tap on a slot opens the dialog
// and the test has to answer it. Pass time:null to leave the time blank,
// or omit `time` to accept whatever the slot offered.
function fill(dom, opts = {}) {
  const d = dom.window.document;
  ok_open(d);
  if ('time' in opts) d.getElementById('m-time').value = opts.time ?? '';
  if ('label' in opts) d.getElementById('m-label').value = opts.label;
  if ('hours' in opts) d.getElementById('m-dur').value = opts.hours;
  // The one question the dialog puts about somebody who is not on this tab:
  // `all` ticks every child it offers, `who` names the ones to tick.
  if (opts.all) [...d.querySelectorAll('#m-who input[data-who]')]
    .forEach(i => { i.checked = true; });
  (opts.who || []).forEach(id => {
    const i = d.querySelector(`#m-who input[data-who="${id}"]`);
    if (!i) throw new Error(`no tick for ${id} in the dialog`);
    i.checked = true;
  });
  click(dom, d.getElementById(opts.cancel ? 'm-cancel' : 'm-ok'));
}
function ok_open(d) {
  if (d.getElementById('modal').hidden) throw new Error('the time dialog did not open');
}
// arm a chip, tap a slot, answer the dialog
function tap(dom, type, slotEl, opts) {
  const d = dom.window.document;
  click(dom, $$(d, '.chip').find(c => c.dataset.type === type));
  click(dom, slotEl);
  if (type !== 'rest') fill(dom, opts);
}
// click something that opens the dialog, then answer it
function fillAt(dom, el, opts) { click(dom, el); fill(dom, opts); }
const drop = (dom, el, payload) => {
  const ev = new dom.window.Event('drop', { bubbles: true, cancelable: true });
  ev.dataTransfer = { getData: () => payload };
  el.dispatchEvent(ev);
};
const firstSlot = d => $(d, '#grid .day:not(.blank) .slot');
const daySlots = (d, i = 0) => [...$$(d, '#grid .day:not(.blank)')[i].querySelectorAll('.slot')];
const saved = dom => JSON.parse(dom.window.localStorage.getItem(KEY));
// A slot holds a list of entries, so a saved slot is read by position.
const slot = (dom, day, sl, idx = 0) => (saved(dom).blocks[0].plan[day] || {})[sl][idx];
const slotOf = (block, day, sl, idx = 0) => block.plan[day][sl][idx];

/* ------------------------------------------------------------------ */
group('cold boot — default block with the suggested plan');
{
  const dom = boot();
  const d = dom.window.document;
  ok('one block exists', $$(d, '.btab:not(.btab-add)').length === 1);
  ok('14 day cells', realDays(d) === 14, realDays(d));
  ok('21 grid cells (Sat start pads to 3 weeks)', $$(d, '#grid .day').length === 21,
     $$(d, '#grid .day').length);
  ok('total 19.0h', $(d, '#tot').textContent === '19.0', $(d, '#tot').textContent);
  ok('11 on-court days', $(d, '#ondays').textContent === '11', $(d, '#ondays').textContent);
  ok('3 rest days', $(d, '#restdays').textContent === '3', $(d, '#restdays').textContent);
  ok('header range', $(d, '#range').textContent === '21 Nov – 4 Dec', $(d, '#range').textContent);
  ok('two week caps + block cap', $$(d, '.wcap').length === 3, $$(d, '.wcap').length);
  ok('week 1 = 10.0h', $$(d, '.wcap')[0].textContent.includes('10.0'), $$(d, '.wcap')[0].textContent);
  ok('week 2 = 9.0h', $$(d, '.wcap')[1].textContent.includes('9.0'), $$(d, '.wcap')[1].textContent);
  ok('load checks rendered', $$(d, '#notes .note').length > 0);
  ok('5 session chips', $$(d, '#chips .chip').length === 5);
  ok('the non-training chip is marked as one, like its cards',
     $$(d, '#chips .chip.block').map(c => c.dataset.type).join() === 'other',
     $$(d, '#chips .chip.block').map(c => c.dataset.type).join());
  ok('state persisted under the v2 key', !!dom.window.localStorage.getItem(KEY));
}

/* ------------------------------------------------------------------ */
group('v1.0.0 migration');
{
  // v1 stored a single {start, plan} keyed by day offset.
  const v1 = JSON.stringify({
    start: '2026-03-07',
    plan: { 0: { am: 'p1', pm: null }, 1: { am: 'g2', pm: 'phys' }, 2: { am: 'rest', pm: null } },
  });
  const dom = boot({ [LEGACY]: v1 });
  const d = dom.window.document;
  ok('legacy plan becomes one block', $$(d, '.btab:not(.btab-add)').length === 1);
  ok('block named "Camp plan"', $(d, '#blockname').value === 'Camp plan', $(d, '#blockname').value);
  ok('legacy start date kept', $(d, '#start').value === '2026-03-07', $(d, '#start').value);
  ok('hours carried over (1 + 2 + 1 = 4.0)', $(d, '#tot').textContent === '4.0', $(d, '#tot').textContent);
  ok('rest day carried over', $$(d, '#grid .day.rest').length === 1);
  ok('migrated state written to the v2 key', !!dom.window.localStorage.getItem(KEY));
  ok('v1 key left intact for rollback',
     dom.window.localStorage.getItem(LEGACY) === v1);
}

/* ------------------------------------------------------------------ */
group('v2 state round-trip');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '.placed .x'));                       // remove one 1h private
  ok('removal drops the total to 18.0', $(d, '#tot').textContent === '18.0', $(d, '#tot').textContent);

  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  ok('reboot restores 18.0', $(dom2.window.document, '#tot').textContent === '18.0',
     $(dom2.window.document, '#tot').textContent);
}

/* ------------------------------------------------------------------ */
group('corrupt or stale state falls back without wedging');
{
  const cases = [
    ['garbage', 'not json'],
    ['null', JSON.stringify(null)],
    ['no blocks array', JSON.stringify({ version: 2, blocks: 'nope' })],
    ['empty blocks', JSON.stringify({ version: 2, blocks: [] })],
    ['unknown session type', JSON.stringify({ version: 2, blocks: [{ id: 'b1', name: 'X', start: '2026-11-21', days: 14, plan: { 0: { am: 'lasers', pm: null } } }] })],
    ['absurd day count', JSON.stringify({ version: 2, blocks: [{ id: 'b1', name: 'X', start: '2026-11-21', days: 9999, plan: {} }] })],
    ['bad start date', JSON.stringify({ version: 2, blocks: [{ id: 'b1', name: 'X', start: 'tuesday', days: 7, plan: {} }] })],
  ];
  for (const [label, seed] of cases) {
    const d = boot({ [KEY]: seed }).window.document;
    const days = realDays(d);
    ok(`${label} -> renders a usable grid`, days >= 1 && days <= 60, days);
  }
  // the surviving block from 'unknown session type' must have dropped it, not kept it
  const d2 = boot({ [KEY]: cases[4][1] }).window.document;
  ok('unknown type dropped, block kept', $(d2, '#tot').textContent === '0.0', $(d2, '#tot').textContent);
  const d3 = boot({ [KEY]: cases[5][1] }).window.document;
  ok('day count clamped to 60', realDays(d3) === 60, realDays(d3));
}

/* ------------------------------------------------------------------ */
group('multiple blocks');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-add'));
  ok('two blocks', $$(d, '.btab:not(.btab-add)').length === 2);
  ok('new block is active', $$(d, '.btab.on').length === 1);
  ok('new block is empty', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);
  ok('new block starts the day after the previous one ends',
     $(d, '#start').value === '2026-12-05', $(d, '#start').value);

  input(dom, $(d, '#blockname'), 'Spring camp');
  ok('rename updates the heading', $(d, '#title').textContent === 'Spring camp', $(d, '#title').textContent);
  ok('rename updates the tab', $(d, '.btab.on').textContent.includes('Spring camp'));

  const first = $$(d, '.btab:not(.btab-add)')[0];
  click(dom, first);
  ok('switching back restores the first block', $(d, '#tot').textContent === '19.0', $(d, '#tot').textContent);

  ok('both blocks persisted', saved(dom).blocks.length === 2, saved(dom).blocks.length);
  ok('reserved season keys are written', ['players','entries','trips','manualMatches']
     .every(k => Array.isArray(saved(dom)[k])));
  ok('anchorMatchId present but inert', saved(dom).blocks[0].anchorMatchId === null);
}

/* ------------------------------------------------------------------ */
group('delete a block');
{
  const dom = boot();
  const d = dom.window.document;
  dom.window.confirm = () => true;
  click(dom, $(d, '#btn-add'));
  click(dom, $(d, '#btn-delete'));
  ok('one block left after delete', $$(d, '.btab:not(.btab-add)').length === 1);
  ok('remaining block became active', $(d, '#tot').textContent === '19.0', $(d, '#tot').textContent);

  click(dom, $(d, '#btn-delete'));
  ok('deleting the last block leaves an empty state', $$(d, '.btab:not(.btab-add)').length === 0);
  ok('empty state shows guidance', $(d, '#notes').textContent.includes('No training blocks'));
  ok('empty state does not throw on the grid', $$(d, '#grid .day').length === 0);

  const dom3 = boot();
  const d3 = dom3.window.document;
  dom3.window.confirm = () => false;
  click(dom3, $(d3, '#btn-delete'));
  ok('cancelling the confirm keeps the block', $$(d3, '.btab:not(.btab-add)').length === 1);
}

/* ------------------------------------------------------------------ */
group('variable block length');
{
  /* A block is stored as a length, because that is what the grid and every
     check are counted in — but it is asked for as the day it ends on, which is
     what a camp actually has. The last day is a day of the block, so a block
     ending the day it starts is one day long. */
  const dom = boot();
  const d = dom.window.document;
  const start = $(d, '#start').value;
  // local, not toISOString: east of UTC that hands back the day before
  const plus = k => {
    const x = new Date(start + 'T00:00:00');
    x.setDate(x.getDate() + k);
    const p2 = v => String(v).padStart(2, '0');
    return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
  };

  ok('the block is asked for by the day it ends', $(d, '#ends').type === 'date',
     $(d, '#ends').type);
  ok('and it shows the last day, not the day after',
     $(d, '#ends').value === plus(13), $(d, '#ends').value);

  change(dom, $(d, '#ends'), plus(6));
  ok('7 days renders 7 cells', realDays(d) === 7, realDays(d));
  ok('7-day block reports one week + block cap', $$(d, '.wcap').length === 2, $$(d, '.wcap').length);
  ok('7-day total is week 1 only (10.0)', $(d, '#tot').textContent === '10.0', $(d, '#tot').textContent);

  change(dom, $(d, '#ends'), plus(13));
  ok('growing back restores the hidden days', $(d, '#tot').textContent === '19.0', $(d, '#tot').textContent);

  change(dom, $(d, '#ends'), plus(9));
  ok('10 days -> 2 week caps (7 + 3)', $$(d, '.wcap').length === 3, $$(d, '.wcap').length);
  ok('10-day grid pads to whole weeks', $$(d, '#grid .day').length % 7 === 0,
     $$(d, '#grid .day').length);

  change(dom, $(d, '#ends'), start);
  ok('ending the day it starts is one day', realDays(d) === 1, realDays(d));

  // neither end can be dragged past the other, nor the block past its ceiling
  ok('the box will not offer a day before the start', $(d, '#ends').min === start,
     $(d, '#ends').min);
  change(dom, $(d, '#ends'), plus(-3));
  ok('and one typed in anyway is refused', realDays(d) === 1, realDays(d));

  change(dom, $(d, '#ends'), plus(99));
  ok('a year away clamps to 60 days', realDays(d) === 60, realDays(d));
  ok('and the box says the sixtieth day', $(d, '#ends').value === plus(59),
     $(d, '#ends').value);
  ok('which is as far as it will offer', $(d, '#ends').max === plus(59), $(d, '#ends').max);

  change(dom, $(d, '#ends'), '');
  ok('emptying it leaves the block as it was', realDays(d) === 60, realDays(d));
  ok('and puts the date back', $(d, '#ends').value === plus(59), $(d, '#ends').value);
}

/* ------------------------------------------------------------------ */
group('start date drives the calendar');
{
  const dom = boot();
  const d = dom.window.document;

  change(dom, $(d, '#start'), '2026-11-25');            // Wednesday
  ok('Wed start -> 3 leading blanks',
     $$(d, '#grid .day').slice(0, 4).filter(c => c.classList.contains('blank')).length === 3);
  ok('grid stays a whole number of weeks', $$(d, '#grid .day').length % 7 === 0);
  ok('range follows the start date', $(d, '#range').textContent === '25 Nov – 8 Dec',
     $(d, '#range').textContent);
  ok('tab label follows too', $(d, '.btab.on').textContent.includes('25 Nov'));

  change(dom, $(d, '#start'), '2026-11-22');            // Sunday
  ok('Sun start -> exactly 14 cells', $$(d, '#grid .day').length === 14,
     $$(d, '#grid .day').length);
}

/* ------------------------------------------------------------------ */
group('buttons and placement');
{
  const dom = boot();
  const d = dom.window.document;

  click(dom, $(d, '#btn-clear'));
  ok('clear empties the block', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);
  ok('empty block warns', $(d, '#notes').textContent.includes('Empty block'));

  const g2 = $$(d, '.chip').find(c => c.dataset.type === 'g2');
  click(dom, g2);
  ok('chip arms', g2.classList.contains('armed'));
  click(dom, firstSlot(d));
  ok('tapping a slot opens the time dialog', !$(d, '#modal').hidden);
  ok('the dialog offers the slot default', $(d, '#m-time').value === '09:00', $(d, '#m-time').value);
  ok('nothing is placed until it is confirmed', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);
  click(dom, $(d, '#m-cancel'));
  ok('cancel leaves the grid alone', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);

  tap(dom, 'g2', firstSlot(d));
  ok('tap places 2h', $(d, '#tot').textContent === '2.0', $(d, '#tot').textContent);
  ok('the placed session shows its times',
     $(d, '#grid .placed .tm').textContent.includes('09:00–11:00'),
     $(d, '#grid .placed .tm').textContent);

  const rest = $$(d, '.chip').find(c => c.dataset.type === 'rest');
  click(dom, rest);
  click(dom, firstSlot(d));
  ok('rest never asks for a time', $(d, '#modal').hidden);
  ok('rest clears the day it lands on', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);
  ok('rest day renders as rest', $$(d, '#grid .day.rest').length === 1);

}

/* ------------------------------------------------------------------ */
group('three slots a day');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  ok('every day offers am, pm and evening', daySlots(d).length === 3, daySlots(d).length);
  ok('the slots are labelled', daySlots(d).map(s => s.textContent).join('|') === 'AM|PM|Eve',
     daySlots(d).map(s => s.textContent).join('|'));

  tap(dom, 'p1', daySlots(d)[2]);
  ok('the evening slot takes a session', $(d, '#tot').textContent === '1.0', $(d, '#tot').textContent);
  ok('and defaults to 17:00', $(d, '#grid .placed .tm').textContent.includes('17:00–18:00'),
     $(d, '#grid .placed .tm').textContent);

  tap(dom, 'p1', daySlots(d)[0]);
  tap(dom, 'phys', daySlots(d)[1]);
  ok('three sessions on one day add up', $(d, '#tot').textContent === '3.0', $(d, '#tot').textContent);
  ok('all three are saved', Object.keys(saved(dom).blocks[0].plan[0]).filter(
       k => saved(dom).blocks[0].plan[0][k].length).sort().join(',') === 'am,eve,pm');
}

/* ------------------------------------------------------------------ */
group('more than one thing in a slot');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  tap(dom, 'p1', daySlots(d)[0], { time: '09:00' });
  tap(dom, 'phys', daySlots(d)[0], { time: '10:30' });
  ok('a slot takes a second session', daySlots(d)[0].querySelectorAll('.placed').length === 2,
     daySlots(d)[0].querySelectorAll('.placed').length);
  ok('the second does not replace the first', $(d, '#tot').textContent === '2.0',
     $(d, '#tot').textContent);
  ok('both are saved in the one slot', saved(dom).blocks[0].plan[0].am.length === 2,
     JSON.stringify(saved(dom).blocks[0].plan[0].am));
  ok('a filled slot still offers room for another',
     !!daySlots(d)[0].querySelector('.add.more'));

  // the stack reads in clock order however it was entered
  tap(dom, 'p1', daySlots(d)[1], { time: '16:00' });
  tap(dom, 'g2', daySlots(d)[1], { time: '13:00' });
  const pm = [...daySlots(d)[1].querySelectorAll('.placed .tm')].map(e => e.textContent);
  ok('the earlier session is drawn first', pm[0].includes('13:00') && pm[1].includes('16:00'),
     pm.join(' / '));

  // removing one leaves the rest of the stack alone
  click(dom, daySlots(d)[0].querySelectorAll('.placed .x')[0]);
  ok('removing one leaves the other', daySlots(d)[0].querySelectorAll('.placed').length === 1,
     daySlots(d)[0].querySelectorAll('.placed').length);
  ok('and it is the one that was not removed', $(d, '#grid .placed .nm').textContent === 'Physical',
     $(d, '#grid .placed .nm').textContent);

  // rest empties the slot it lands on, and only that slot
  tap(dom, 'rest', daySlots(d)[0]);
  ok('rest clears the stack it lands on', daySlots(d)[0].querySelectorAll('.placed').length === 1,
     daySlots(d)[0].querySelectorAll('.placed').length);
  ok('and is the only thing in that slot', slot(dom, 0, 'am').type === 'rest',
     JSON.stringify(saved(dom).blocks[0].plan[0].am));
  ok('the afternoon is left alone', $(d, '#tot').textContent === '3.0', $(d, '#tot').textContent);
  ok('so the day is not a rest day', $$(d, '#grid .day.rest').length === 0);

  // and anything dropped on a resting slot ends the rest
  tap(dom, 'p1', daySlots(d)[0], { time: '09:00' });
  ok('a session ends the rest', slot(dom, 0, 'am').type === 'p1',
     JSON.stringify(saved(dom).blocks[0].plan[0].am));
  ok('without stacking on top of it', saved(dom).blocks[0].plan[0].am.length === 1,
     saved(dom).blocks[0].plan[0].am.length);
}

/* ------------------------------------------------------------------ */
group('a stacked slot has a ceiling');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  ['p1', 'phys', 'p1', 'phys'].forEach((t, k) =>
    tap(dom, t, daySlots(d)[0], { time: `0${6 + k}:00` }));
  ok('four fit in one slot', daySlots(d)[0].querySelectorAll('.placed').length === 4,
     daySlots(d)[0].querySelectorAll('.placed').length);
  ok('and then the + is withdrawn', !daySlots(d)[0].querySelector('.add:not(.full)'));
  ok('but the slot is still named', daySlots(d)[0].querySelector('.add.full').textContent === 'AM',
     daySlots(d)[0].querySelector('.add.full').textContent);

  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'p1'));
  click(dom, daySlots(d)[0]);
  ok('a fifth is refused rather than asked about', $(d, '#modal').hidden);
  ok('and nothing was added', saved(dom).blocks[0].plan[0].am.length === 4,
     saved(dom).blocks[0].plan[0].am.length);
}

/* ------------------------------------------------------------------ */
group('two things in one slot can still clash');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  tap(dom, 'p1', daySlots(d)[0], { time: '09:00' });
  tap(dom, 'phys', daySlots(d)[0], { time: '10:00' });
  ok('back to back inside one slot is fine', !$(d, '#notes').textContent.includes('Times overlap'));

  fillAt(dom, $$(d, '#grid .placed .tm')[1], { time: '09:30' });
  ok('an overlap inside one slot is caught', $(d, '#notes').textContent.includes('Times overlap'));

  // dragging the second of a stack moves that one, not the first
  drop(dom, daySlots(d, 1)[2],
       JSON.stringify({ entry: { type: 'phys', at: '09:30' }, from: { day: 0, slot: 'am', idx: 1 } }));
  ok('the dragged one left the stack', saved(dom).blocks[0].plan[0].am.length === 1,
     JSON.stringify(saved(dom).blocks[0].plan[0].am));
  ok('and it was the right one', slot(dom, 0, 'am').type === 'p1', slot(dom, 0, 'am').type);
  ok('it landed where it was dropped', slot(dom, 1, 'eve').type === 'phys',
     JSON.stringify(saved(dom).blocks[0].plan[1]));
  ok('and the clash is gone with it', !$(d, '#notes').textContent.includes('Times overlap'));
}

/* ------------------------------------------------------------------ */
group('a session sets its own length');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  // the dialog offers the chip's usual length, and it can be overridden
  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'g2'));
  click(dom, daySlots(d)[0]);
  ok('the dialog offers the usual length', $(d, '#m-dur').value === '2', $(d, '#m-dur').value);
  fill(dom, { time: '09:00', hours: '1.5' });
  ok('a shorter group is kept', slot(dom, 0, 'am').hrs === 1.5,
     JSON.stringify(slot(dom, 0, 'am')));
  ok('and it costs what it runs', $(d, '#tot').textContent === '1.5', $(d, '#tot').textContent);
  ok('the grid shows the real window', $(d, '#grid .placed .tm').textContent.includes('09:00–10:30'),
     $(d, '#grid .placed .tm').textContent);

  // and the length can be changed again from the grid
  fillAt(dom, $(d, '#grid .placed .tm'), { hours: '2.5' });
  ok('a length changed in place sticks', $(d, '#tot').textContent === '2.5', $(d, '#tot').textContent);
  ok('and redraws the end time', $(d, '#grid .placed .tm').textContent.includes('09:00–11:30'),
     $(d, '#grid .placed .tm').textContent);

  // the length is picked from a list now, so an impossible one cannot be
  // chosen at all — and what the picker cannot produce, the fallback catches
  tap(dom, 'phys', daySlots(d)[1], { time: '14:00', hours: '0' });
  ok('a length the list does not offer never reaches the plan',
     slot(dom, 0, 'pm').hrs === 1, JSON.stringify(slot(dom, 0, 'pm')));

  // rest has no length to set
  tap(dom, 'rest', daySlots(d)[2]);
  ok('rest never asks', $(d, '#modal').hidden);
  ok('and carries no length', slot(dom, 0, 'eve').hrs === undefined,
     JSON.stringify(slot(dom, 0, 'eve')));
  ok('and shows no time to set', $$(d, '#grid .placed.off .tm')[0].textContent === 'nothing booked',
     $$(d, '#grid .placed.off .tm')[0].textContent);
}

/* ------------------------------------------------------------------ */
group('the retired 1.5h private chip still reads');
{
  // Up to v2.2 a 1.5h private was its own type, `p15`.
  const dom = boot({
    [KEY]: JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'Old', start: '2026-11-21', days: 7,
                 plan: { 0: { am: { type: 'p15', at: '08:00' }, pm: 'p15' } } }],
      activeBlockId: 'b1',
    }),
  });
  const d = dom.window.document;
  ok('it loads as a private of that length', $(d, '#tot').textContent === '3.0',
     $(d, '#tot').textContent);
  ok('and is drawn as one', $(d, '#grid .placed .nm').textContent === 'Private',
     $(d, '#grid .placed .nm').textContent);
  ok('keeping its 90 minutes', $(d, '#grid .placed .tm').textContent.includes('08:00–09:30'),
     $(d, '#grid .placed .tm').textContent);
  // the bare type key, with no time on it, reads the same way
  const back = dom.window.sanitiseState(JSON.parse(dom.window.localStorage.getItem(KEY)), true);
  ok('the bare type key reads too', slotOf(back.blocks[0], 0, 'pm').hrs === 1.5,
     JSON.stringify(slotOf(back.blocks[0], 0, 'pm')));
}

/* ------------------------------------------------------------------ */
group('exact times');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  tap(dom, 'p1', daySlots(d)[0], { time: '07:30', hours: '1.5' });
  ok('the given time is kept', slot(dom, 0, 'am').at === '07:30',
     JSON.stringify(slot(dom, 0, 'am')));
  ok('the end time follows the length',
     $(d, '#grid .placed .tm').textContent.includes('07:30–09:00'),
     $(d, '#grid .placed .tm').textContent);
  ok('the length is still shown', $(d, '#grid .placed .tm').textContent.includes('1.5h'),
     $(d, '#grid .placed .tm').textContent);

  // clicking the time on a placed session reopens the dialog to change it
  click(dom, $(d, '#grid .placed .tm'));
  ok('the time is editable in place', !$(d, '#modal').hidden);
  ok('the dialog opens on the current time', $(d, '#m-time').value === '07:30', $(d, '#m-time').value);
  fill(dom, { time: '16:00' });
  ok('the new time sticks', slot(dom, 0, 'am').at === '16:00', slot(dom, 0, 'am').at);
  ok('and is drawn', $(d, '#grid .placed .tm').textContent.includes('16:00–17:30'),
     $(d, '#grid .placed .tm').textContent);

  // a blank time is allowed — the slot still says morning
  fillAt(dom, $(d, '#grid .placed .tm'), { time: null });
  ok('a session may carry no time at all', slot(dom, 0, 'am').at === null,
     JSON.stringify(slot(dom, 0, 'am')));
  ok('and says so on the grid', $(d, '#grid .placed .tm').textContent.includes('set a time'),
     $(d, '#grid .placed .tm').textContent);

  // a rubbish time is dropped rather than stored
  fillAt(dom, $(d, '#grid .placed .tm'), { time: '99:99' });
  ok('an impossible time is refused', slot(dom, 0, 'am').at === null,
     JSON.stringify(slot(dom, 0, 'am')));

  // midnight roll-over
  fillAt(dom, $(d, '#grid .placed .tm'), { time: '23:00' });
  ok('a session past midnight still reads', $(d, '#grid .placed .tm').textContent.includes('23:00–00:30'),
     $(d, '#grid .placed .tm').textContent);
}

/* ------------------------------------------------------------------ */
group('blocking a slot with study');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));

  tap(dom, 'p1', daySlots(d)[0]);
  tap(dom, 'other', daySlots(d)[1], { label: 'Study', hours: '2', time: '14:00' });

  ok('the block is named by hand', $$(d, '#grid .placed .nm')[1].textContent === 'Study',
     $$(d, '#grid .placed .nm')[1].textContent);
  ok('it shows its own length', $$(d, '#grid .placed .tm')[1].textContent.includes('14:00–16:00'),
     $$(d, '#grid .placed .tm')[1].textContent);
  ok('it is drawn as a block, not a session', $$(d, '#grid .placed')[1].className.includes('block'));
  ok('it does NOT add to the training load', $(d, '#tot').textContent === '1.0', $(d, '#tot').textContent);
  ok('the day still counts as one on-court day', $(d, '#ondays').textContent === '1',
     $(d, '#ondays').textContent);

  const pm = slot(dom, 0, 'pm');
  ok('label and length are persisted', pm.label === 'Study' && pm.hrs === 2, JSON.stringify(pm));

  // a day of nothing but study is still a rest day for the load checks
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'other', daySlots(d)[1], { label: 'School', hours: '6', time: '08:00' });
  ok('a blocked-only day carries no hours', $(d, '#tot').textContent === '0.0', $(d, '#tot').textContent);
  ok('and reads as a rest day', $(d, '#restdays').textContent === '14', $(d, '#restdays').textContent);

  // quarter hours, and a nonsense length falling back to an hour
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'other', daySlots(d)[0], { label: 'Piano', hours: '0.75', time: '10:00' });
  ok('quarter hours are kept', $(d, '#grid .placed .tm').textContent.includes('10:00–10:45'),
     $(d, '#grid .placed .tm').textContent);
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'other', daySlots(d)[0], { label: '', hours: '999', time: '10:00' });
  ok('an absurd length is not on offer, and falls back to an hour',
     slot(dom, 0, 'am').hrs === 1, JSON.stringify(slot(dom, 0, 'am')));
  ok('an unnamed block still gets a name', $(d, '#grid .placed .nm').textContent === 'Blocked',
     $(d, '#grid .placed .nm').textContent);

  // the name is a button on the same terms as the time: it opens the same
  // dialog, and what is typed there is what the grid reads back
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'other', daySlots(d)[0], { label: 'Study', hours: '2', time: '09:00' });
  ok('a block names itself with a button', !!$(d, '#grid .placed .nm button.txt'));
  fillAt(dom, $(d, '#grid .placed .nm button.txt'), { label: 'Museum' });
  ok('the name is editable from the grid', $(d, '#grid .placed .nm').textContent === 'Museum',
     $(d, '#grid .placed .nm').textContent);
  ok('and the time it was given survives the rename',
     $(d, '#grid .placed .tm').textContent.includes('09:00–11:00'),
     $(d, '#grid .placed .tm').textContent);
  ok('the new name is persisted', slot(dom, 0, 'am').label === 'Museum',
     JSON.stringify(slot(dom, 0, 'am')));

  // a session named by its type has no name to change
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', daySlots(d)[0]);
  ok('a training session offers no rename', !$(d, '#grid .placed .nm button.txt'));
}

/* ------------------------------------------------------------------ */
group('clashing times');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'g2', daySlots(d)[0], { time: '09:00' });   // 09:00-11:00
  ok('no clash yet', !$(d, '#notes').textContent.includes('Times overlap'));
  tap(dom, 'other', daySlots(d)[1], { label: 'Study', hours: '2', time: '10:00' });
  ok('an overlapping block is called out', $(d, '#notes').textContent.includes('Times overlap'),
     $(d, '#notes').textContent.slice(0, 140));
  fillAt(dom, $$(d, '#grid .placed .tm')[1], { time: '11:00' });
  ok('moving it clear of the session settles the check',
     !$(d, '#notes').textContent.includes('Times overlap'), $(d, '#notes').textContent.slice(0, 140));
}

/* ------------------------------------------------------------------ */
group('moving a placed session keeps its time');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', daySlots(d)[0], { time: '08:15' });

  const payload = JSON.stringify({ entry: { type: 'p1', at: '08:15' }, from: { day: 0, slot: 'am' } });
  drop(dom, daySlots(d, 1)[2], payload);
  ok('a move never asks for the time again', $(d, '#modal').hidden);
  ok('it left the old slot', saved(dom).blocks[0].plan[0].am.length === 0,
     JSON.stringify(saved(dom).blocks[0].plan[0]));
  ok('it landed in the new one with its time',
     slot(dom, 1, 'eve').at === '08:15', JSON.stringify(saved(dom).blocks[0].plan[1]));

  // a fresh session dragged from the palette still gets asked
  drop(dom, daySlots(d, 2)[0], JSON.stringify({ entry: { type: 'g2' } }));
  ok('a drag from the palette asks', !$(d, '#modal').hidden);
  fill(dom, { time: '10:00' });
  ok('and lands with the time it was given',
     slot(dom, 2, 'am').at === '10:00', JSON.stringify(saved(dom).blocks[0].plan[2]));
}

/* ------------------------------------------------------------------ */
group('v2.1 plans without times still load');
{
  // Up to v2.1 a slot held the type key on its own and there was no evening.
  const dom = boot({
    [KEY]: JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'Old', start: '2026-11-21', days: 7,
                 plan: { 0: { am: 'p1', pm: 'g2' }, 1: { am: 'rest', pm: null } } }],
      activeBlockId: 'b1',
    }),
  });
  const d = dom.window.document;
  ok('the hours survive', $(d, '#tot').textContent === '3.0', $(d, '#tot').textContent);
  ok('the sessions are still drawn', $$(d, '#grid .placed:not(.off)').length === 2,
     $$(d, '#grid .placed:not(.off)').length);
  ok('they simply have no time yet', $$(d, '#grid .placed .tm')[0].textContent.includes('set a time'),
     $$(d, '#grid .placed .tm')[0].textContent);
  ok('the rest day survives', $$(d, '#grid .day.rest').length === 1);
  ok('and an evening slot is now offered', daySlots(d).length === 3, daySlots(d).length);

  // v2.2 stored one entry object per slot rather than a list
  const dom22 = boot({
    [KEY]: JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'X', start: '2026-11-21', days: 7,
                 plan: { 0: { am: { type: 'p1', at: '08:00' }, pm: null } } }],
      activeBlockId: 'b1',
    }),
  });
  ok('a v2.2 slot holding a single session still loads',
     $$(dom22.window.document, '#grid .placed').length === 1);
  ok('and keeps the time it was given',
     $(dom22.window.document, '#grid .placed .tm').textContent.includes('08:00–09:00'),
     $(dom22.window.document, '#grid .placed .tm').textContent);

  // rest beside a session used to collapse the day; it now owns its slot alone
  const dom2 = boot({
    [KEY]: JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'X', start: '2026-11-21', days: 7,
                 plan: { 0: { am: 'rest', eve: { type: 'p1', at: '17:00' } } } }],
      activeBlockId: 'b1',
    }),
  });
  const d2 = dom2.window.document;
  ok('a rest morning no longer swallows the evening', $(d2, '#tot').textContent === '1.0',
     $(d2, '#tot').textContent);
  ok('and a day with something booked is not a rest day',
     $$(d2, '#grid .day.rest').length === 0, $$(d2, '#grid .day.rest').length);
  ok('the rest keeps its own slot', $$(d2, '#grid .placed.off').length === 1,
     $$(d2, '#grid .placed.off').length);

  // rest still cannot share a slot with a session
  const dom3 = boot({
    [KEY]: JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'X', start: '2026-11-21', days: 7,
                 plan: { 0: { am: ['rest', { type: 'p1', at: '09:00' }] } } }],
      activeBlockId: 'b1',
    }),
  });
  ok('rest alone in the slot it is in', $(dom3.window.document, '#tot').textContent === '0.0',
     $(dom3.window.document, '#tot').textContent);
}

/* ------------------------------------------------------------------ */
group('times reach the text and the backup');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', daySlots(d)[0], { time: '09:00' });
  tap(dom, 'other', daySlots(d)[1], { label: 'Study', hours: '2', time: '14:00' });

  const text = dom.window.asText();
  ok('the text export names the slot and the time',
     text.includes('AM 09:00–10:00 Private 1h'), text.split('\n')[2]);
  ok('a blocked slot is in the text too',
     text.includes('PM 14:00–16:00 Study 2h'), text.split('\n')[2]);
  tap(dom, 'phys', daySlots(d)[2], { time: '17:30' });
  ok('the evening slot reaches the text as EVE',
     dom.window.asText().includes('EVE 17:30–18:30 Physical 1h'), dom.window.asText().split('\n')[2]);

  tap(dom, 'phys', daySlots(d)[0], { time: '10:15' });
  ok('a second session in the same slot reaches the text too',
     dom.window.asText().includes('AM 10:15–11:15 Physical 1h'), dom.window.asText().split('\n')[2]);

  // round-trip through the sanitiser the backup restore uses
  const back = dom.window.sanitiseState(JSON.parse(dom.window.localStorage.getItem(KEY)), true);
  ok('a restored plan keeps its times', slotOf(back.blocks[0], 0, 'am').at === '09:00',
     JSON.stringify(back.blocks[0].plan[0]));
  ok('a restored block keeps its label and length',
     slotOf(back.blocks[0], 0, 'pm').label === 'Study' && slotOf(back.blocks[0], 0, 'pm').hrs === 2,
     JSON.stringify(back.blocks[0].plan[0].pm));
}


/* ------------------------------------------------------------------ */
/* Sync. The page talks to /api/plan; these stand a fake one up in front of it
   that keeps the same contract — 404 for an unused code, 409 when the stored
   copy has moved past the base a device is writing against. */
const SYNC_KEY = 'tennis-sync-v1';
function syncServer() {
  const kept = new Map();
  const calls = [];
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    if (!u.startsWith('/api/plan')) return reply(404, {});      // the data files
    const method = opts.method || 'GET';
    const k = new URLSearchParams(u.split('?')[1] || '').get('k') || '';
    calls.push([method, k]);
    if (!/^[a-f0-9]{64}$/.test(k)) return reply(400, { error: 'Bad sync key.' });
    if (method === 'GET') {
      const doc = kept.get(k);
      return doc ? reply(200, doc) : reply(404, { error: 'Nothing stored for that code yet.' });
    }
    if (method === 'PUT') {
      const body = JSON.parse(opts.body);
      const have = kept.get(k);
      if (body.base !== null && body.base !== undefined &&
          have && have.updatedAt > Number(body.base)) return reply(409, have);
      kept.set(k, { updatedAt: body.updatedAt, state: body.state });
      return reply(200, { updatedAt: body.updatedAt });
    }
    return reply(405, { error: 'Use GET or PUT.' });
  };
  // only one code is ever in play in these tests
  const only = () => [...kept.values()][0] || null;
  return { kept, calls, fetchImpl, only };
}
// `answer` stubs window.confirm before the page runs — a scanned link asks
// during boot, which is too early for the test to stub it afterwards.
function bootSynced(server, seed, url, answer) {
  return boot(seed, window => {
    if (answer !== undefined) window.confirm = () => answer;
    window.fetch = server.fetchImpl;
    // jsdom ships getRandomValues but neither subtle nor TextEncoder, and
    // hashing the code needs both. Any real browser has them.
    Object.defineProperty(window.crypto, 'subtle', {
      value: webcrypto.subtle, configurable: true,
    });
    window.TextEncoder = TextEncoder;
  }, url);
}
const settle = (ms = 60) => new Promise(r => setTimeout(r, ms));
const codeOf = d => (/([2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4})/
  .exec($(d, '#syncnote').textContent) || [])[1] || null;
const fmt4 = c => c.replace(/(.{4})(?=.)/g, '$1-');

group('turning sync on');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();

  ok('sync starts off', $(d, '#syncstat').textContent.includes('Off'), $(d, '#syncstat').textContent);
  ok('and nothing has been sent', server.calls.length === 0, JSON.stringify(server.calls));

  click(dom, $(d, '#btn-sync-on'));
  await settle();
  const code = codeOf(d);
  ok('turning it on shows a code', !!code, $(d, '#syncnote').textContent);
  ok('the code is grouped into fours', /^\w{4}-\w{4}-\w{4}-\w{4}$/.test(code || ''), code);
  ok('the plan is now on the server', !!server.only(), JSON.stringify(server.calls));
  ok('the server got the hash, never the code',
     server.calls.every(([, k]) => /^[a-f0-9]{64}$/.test(k) && !k.includes(code.slice(0, 4))),
     JSON.stringify(server.calls));
  ok('and the buttons swap over',
     $(d, '#btn-sync-on').hidden && !$(d, '#btn-sync-now').hidden);
  ok('the code is kept for next time',
     JSON.parse(dom.window.localStorage.getItem(SYNC_KEY)).code === code.replace(/-/g, ''),
     dom.window.localStorage.getItem(SYNC_KEY));

  // an edit goes up on its own, after the page goes quiet
  const before = server.only().updatedAt;
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'g2', firstSlot(d), { time: '09:00' });
  await settle(1500);
  ok('an edit pushes itself', server.only().updatedAt > before,
     `${before} -> ${server.only().updatedAt}`);
  ok('and it is the edited plan that went up',
     server.only().state.blocks[0].plan[0].am[0].type === 'g2',
     JSON.stringify(server.only().state.blocks[0].plan[0]));

  click(dom, $(d, '#btn-sync-off'));
  ok('stopping puts it back to off', $(d, '#syncstat').textContent.includes('Off'));
  ok('and forgets the code', !dom.window.localStorage.getItem(SYNC_KEY));
}

group('a second device joins with the code');
{
  const server = syncServer();
  const first = bootSynced(server);
  const d1 = first.window.document;
  await settle();
  click(first, $(d1, '#btn-sync-on'));
  await settle();
  click(first, $(d1, '#btn-clear'));
  tap(first, 'g2', firstSlot(d1), { time: '09:00' });
  await settle(1500);
  const code = codeOf(d1);

  // a different browser, its own plan, no shared storage
  const second = bootSynced(server);
  const d2 = second.window.document;
  await settle();
  ok('the second device starts on its own plan', $(d2, '#tot').textContent === '19.0',
     $(d2, '#tot').textContent);

  click(second, $(d2, '#btn-sync-use'));
  ok('asking to use a code opens the box', !$(d2, '#syncjoin').hidden);
  input(second, $(d2, '#sync-code'), code);

  // joining throws this device's plan away, so it has to be agreed to
  second.window.confirm = () => false;
  click(second, $(d2, '#btn-sync-join'));
  await settle(60);
  ok('backing out of the confirm changes nothing', $(d2, '#tot').textContent === '19.0',
     $(d2, '#tot').textContent);
  ok('and leaves sync off', $(d2, '#syncstat').textContent.includes('Off'),
     $(d2, '#syncstat').textContent);

  second.window.confirm = () => true;
  click(second, $(d2, '#btn-sync-join'));
  await settle(120);

  ok('joining takes the plan that is up there', $(d2, '#tot').textContent === '2.0',
     $(d2, '#tot').textContent);
  ok('and the grid is redrawn from it', $(d2, '#grid .placed .nm').textContent === 'Group',
     $(d2, '#grid .placed .nm').textContent);
  ok('the second device is now synced too', !$(d2, '#btn-sync-now').hidden);

  // and it keeps the plan across a reload of that same browser
  const back = bootSynced(server, {
    [KEY]: second.window.localStorage.getItem(KEY),
    [SYNC_KEY]: second.window.localStorage.getItem(SYNC_KEY),
  });
  await settle(120);
  ok('a reload comes back synced', $(back.window.document, '#tot').textContent === '2.0',
     $(back.window.document, '#tot').textContent);
}

group('when the server cannot be reached');
{
  // no fake server at all: every call fails the way an offline page does
  const dom = boot(null, window => {
    window.fetch = () => Promise.reject(new Error('offline'));
    Object.defineProperty(window.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
    window.TextEncoder = TextEncoder;
  });
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-sync-on'));
  await settle(120);

  ok('the trouble is reported', $(d, '#syncstat').textContent.includes('problem'),
     $(d, '#syncstat').textContent);
  ok('but the code is still on screen', !!codeOf(d), $(d, '#syncnote').textContent);
  ok('and it says the plan is not at risk', $(d, '#syncnote').textContent.includes('safe in this browser'),
     $(d, '#syncnote').textContent);
  ok('sync stays on so the next change retries', !$(d, '#btn-sync-now').hidden);

  // the plan still works, unsynced
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', firstSlot(d), { time: '09:00' });
  ok('and the planner carries on regardless', $(d, '#tot').textContent === '1.0',
     $(d, '#tot').textContent);
}

group('the second device turned sync on instead of joining');
{
  // the mistake that is easy to make: both devices press "Turn on sync", so
  // each starts its own plan and they never meet
  const server = syncServer();
  const first = bootSynced(server);
  const d1 = first.window.document;
  await settle();
  click(first, $(d1, '#btn-sync-on'));
  await settle();
  click(first, $(d1, '#btn-clear'));
  tap(first, 'g2', firstSlot(d1), { time: '09:00' });
  await settle(1500);
  const code = codeOf(d1);

  const second = bootSynced(server);
  const d2 = second.window.document;
  await settle();
  click(second, $(d2, '#btn-sync-on'));
  await settle();
  ok('the second device gets a code of its own', codeOf(d2) !== code, codeOf(d2));
  ok('so there are now two plans up there', server.kept.size === 2, server.kept.size);

  // it must be able to join the other one without working out that it has to
  // stop syncing first
  ok('the join button is still offered', !$(d2, '#btn-sync-use').hidden);
  ok('and says what it now does', $(d2, '#btn-sync-use').textContent === 'Use a different code',
     $(d2, '#btn-sync-use').textContent);
  ok('the note names the button to press on the other device',
     $(d1, '#syncnote').textContent.includes('Use a code'), $(d1, '#syncnote').textContent);

  click(second, $(d2, '#btn-sync-use'));
  input(second, $(d2, '#sync-code'), code);
  second.window.confirm = () => true;
  click(second, $(d2, '#btn-sync-join'));
  await settle(120);
  ok('switching codes takes the first device plan', $(d2, '#tot').textContent === '2.0',
     $(d2, '#tot').textContent);
  ok('and it is now on the same code', codeOf(d2) === code, codeOf(d2));
}

group('a Home Screen app says why it starts empty');
{
  const server = syncServer();
  const dom = bootSynced(server, null, undefined, undefined);
  const d = dom.window.document;
  await settle();
  ok('an ordinary tab is told to scan', $(d, '#syncnote').textContent.includes('scan the code'),
     $(d, '#syncnote').textContent);

  Object.defineProperty(dom.window.navigator, 'standalone', { value: true, configurable: true });
  dom.window.renderSync();
  const note = $(d, '#syncnote').textContent;
  ok('a Home Screen copy explains its own storage', note.includes('its own storage'), note);
  ok('and says nothing was lost', note.includes('Nothing is lost'), note);
  ok('and points at the one thing that works there', note.includes('paste the link'), note);
  ok('without telling it to scan, which opens the browser instead',
     !note.includes('scan the code'), note);
}

group('pasting the link instead of the code');
{
  const server = syncServer();
  const first = bootSynced(server);
  const d1 = first.window.document;
  await settle();
  click(first, $(d1, '#btn-sync-on'));
  await settle();
  click(first, $(d1, '#btn-clear'));
  tap(first, 'g2', firstSlot(d1), { time: '09:00' });
  await settle(1500);
  const code = codeOf(d1).replace(/-/g, '');

  const second = bootSynced(server);
  const d2 = second.window.document;
  await settle();
  click(second, $(d2, '#btn-sync-use'));
  // what "Copy link" puts on the clipboard, pasted whole
  input(second, $(d2, '#sync-code'), 'https://example.test/#s=' + code);
  second.window.confirm = () => true;
  click(second, $(d2, '#btn-sync-join'));
  await settle(120);
  ok('a pasted link joins the plan', $(d2, '#tot').textContent === '2.0', $(d2, '#tot').textContent);
  ok('and lands on the code inside it', codeOf(d2) === fmt4(code), codeOf(d2));

  // the letters in a link must not be mistaken for a code
  const third = bootSynced(server);
  const d3 = third.window.document;
  await settle();
  click(third, $(d3, '#btn-sync-use'));
  input(third, $(d3, '#sync-code'), 'https://example.test/no-code-here');
  click(third, $(d3, '#btn-sync-join'));
  await settle();
  ok('a link with no code in it is refused',
     $(d3, '#syncnote').textContent.includes('does not look like a code'),
     $(d3, '#syncnote').textContent);
  ok('and sync stays off', $(d3, '#syncstat').textContent.includes('Off'));
}

group('a tab left open catches up');
{
  const server = syncServer();
  const first = bootSynced(server);
  const d1 = first.window.document;
  await settle();
  click(first, $(d1, '#btn-sync-on'));
  await settle();
  const code = codeOf(d1);

  const second = bootSynced(server);
  const d2 = second.window.document;
  await settle();
  click(second, $(d2, '#btn-sync-use'));
  input(second, $(d2, '#sync-code'), code);
  second.window.confirm = () => true;
  click(second, $(d2, '#btn-sync-join'));
  await settle(120);
  ok('both devices start level', $(d2, '#tot').textContent === $(d1, '#tot').textContent,
     `${$(d1, '#tot').textContent} / ${$(d2, '#tot').textContent}`);

  // the first device works on while the second sits open and untouched
  click(first, $(d1, '#btn-clear'));
  tap(first, 'p1', firstSlot(d1), { time: '09:00' });
  await settle(1500);
  ok('the open tab has not noticed yet', $(d2, '#tot').textContent !== '1.0',
     $(d2, '#tot').textContent);

  // coming back to it is when it checks
  second.window.dispatchEvent(new second.window.Event('focus'));
  await settle(150);
  ok('coming back to the tab pulls the change', $(d2, '#tot').textContent === '1.0',
     $(d2, '#tot').textContent);
  ok('and it is the first device work that arrived',
     $(d2, '#grid .placed .tm').textContent.includes('09:00–10:00'),
     $(d2, '#grid .placed .tm').textContent);

  // and it does not re-ask on every alt-tab
  const before = server.calls.length;
  second.window.dispatchEvent(new second.window.Event('focus'));
  second.window.dispatchEvent(new second.window.Event('focus'));
  await settle(80);
  ok('but not on every single focus', server.calls.length === before, server.calls.length - before);
}

/* ------------------------------------------------------------------ */
group('the code as something to scan');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  ok('no code shown before sync is on', $(d, '#syncqr').hidden);

  click(dom, $(d, '#btn-sync-on'));
  await settle();
  const code = codeOf(d).replace(/-/g, '');
  const svg = $(d, '#syncqr svg');
  ok('turning sync on draws a QR code', !!svg);
  ok('and the panel is shown', !$(d, '#syncqr').hidden);
  ok('on a white ground, whatever the page theme',
     /fill="#fff"/.test($(d, '#syncqr').innerHTML));

  // read the page's own QR back the way a phone camera would
  const box = svg.getAttribute('viewBox').split(' ').map(Number);
  const dim = box[2], scale = 4;
  const px = new Uint8ClampedArray(dim * scale * dim * scale * 4).fill(255);
  // the path is a run of M<x> <y>h<w>v1h-<w>z per horizontal run of dark modules
  const runs = [...$(d, '#syncqr svg path').getAttribute('d')
    .matchAll(/M(\d+) (\d+)h(\d+)/g)].map(m => m.slice(1).map(Number));
  for (const [x, y, w] of runs) {
    for (let c = x; c < x + w; c++) for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) {
      const i = ((y * scale + sy) * dim * scale + (c * scale + sx)) * 4;
      px[i] = px[i + 1] = px[i + 2] = 0;
    }
  }
  const read = jsQR(px, dim * scale, dim * scale);
  ok('a scanner can read it', !!read, 'no code found');
  ok('and it carries a link to this page', !!read && read.data.startsWith('https://example.test/'),
     read && read.data);
  ok('with the sync code in the fragment', !!read && read.data.endsWith('#s=' + code),
     read && read.data);
  ok('the code never leaves the fragment, which servers never see',
     !!read && read.data.indexOf(code) > read.data.indexOf('#'), read && read.data);
}

/* ------------------------------------------------------------------ */
group('following a scanned link');
{
  const server = syncServer();
  const first = bootSynced(server);
  const d1 = first.window.document;
  await settle();
  click(first, $(d1, '#btn-sync-on'));
  await settle();
  click(first, $(d1, '#btn-clear'));
  tap(first, 'g2', firstSlot(d1), { time: '09:00' });
  await settle(1500);
  const code = codeOf(d1).replace(/-/g, '');

  // the other device opens the scanned link
  const second = bootSynced(server, null, 'https://example.test/#s=' + code, true);
  const d2 = second.window.document;
  await settle(200);

  ok('opening the link joins that plan', $(d2, '#tot').textContent === '2.0',
     $(d2, '#tot').textContent);
  ok('and it lands on the same code', codeOf(d2) === fmt4(code), codeOf(d2));
  ok('the code is taken out of the address bar', !second.window.location.hash,
     second.window.location.hash);
  ok('so a reload does not re-ask', second.window.location.href === 'https://example.test/',
     second.window.location.href);

  // declining leaves the device where it was
  const third = bootSynced(server, null, 'https://example.test/#s=' + code, false);
  await settle(200);
  ok('declining keeps this device plan', $(third.window.document, '#tot').textContent === '19.0',
     $(third.window.document, '#tot').textContent);
  ok('and still clears the fragment', !third.window.location.hash);

  // a link with a broken code is refused, not acted on
  const fourth = bootSynced(server, null, 'https://example.test/#s=NOPE');
  await settle(120);
  ok('a broken link does not turn sync on',
     $(fourth.window.document, '#syncstat').textContent.includes('Off'),
     $(fourth.window.document, '#syncstat').textContent);
}

group('a code that is not one');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-sync-use'));
  input(dom, $(d, '#sync-code'), 'nope');
  click(dom, $(d, '#btn-sync-join'));
  await settle();
  ok('a short code is refused', $(d, '#syncnote').textContent.includes('does not look like a code'),
     $(d, '#syncnote').textContent);
  ok('and sync stays off', $(d, '#syncstat').textContent.includes('Off'),
     $(d, '#syncstat').textContent);
  ok('nothing was sent', server.calls.length === 0, JSON.stringify(server.calls));
}

group('the other device got there first');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-sync-on'));
  await settle();
  const k = server.calls[server.calls.length - 1][1];

  // the other device saves something newer while this one is holding a change
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', firstSlot(d), { time: '09:00' });
  const theirs = JSON.parse(JSON.stringify(server.only().state));
  theirs.blocks[0].plan = { 0: { am: [{ type: 'g2', at: '11:00', hrs: 2 }], pm: [], eve: [] } };
  server.kept.set(k, { updatedAt: Date.now() + 60000, state: theirs });

  await settle(1500);
  ok('the push is refused rather than overwriting', !$(d, '#syncclash').hidden);
  ok('and says so plainly', $(d, '#syncnote').textContent.includes('newer'),
     $(d, '#syncnote').textContent);
  ok('this device still has its own work', $(d, '#tot').textContent === '1.0',
     $(d, '#tot').textContent);

  click(dom, $(d, '#btn-clash-theirs'));
  await settle();
  ok('taking their copy replaces the plan', $(d, '#tot').textContent === '2.0',
     $(d, '#tot').textContent);
  ok('and the warning clears', $(d, '#syncclash').hidden);
}

group('keeping this device instead');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-sync-on'));
  await settle();
  const k = server.calls[server.calls.length - 1][1];

  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', firstSlot(d), { time: '09:00' });
  const theirs = JSON.parse(JSON.stringify(server.only().state));
  server.kept.set(k, { updatedAt: Date.now() + 60000, state: theirs });
  await settle(1500);
  ok('the clash is raised', !$(d, '#syncclash').hidden);

  click(dom, $(d, '#btn-clash-mine'));
  await settle(120);
  ok('keeping mine overwrites the server',
     server.only().state.blocks[0].plan[0].am[0].type === 'p1',
     JSON.stringify(server.only().state.blocks[0].plan[0]));
  ok('and the warning clears', $(d, '#syncclash').hidden);
}

group('booting behind the other device');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-sync-on'));
  await settle();
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'g2', firstSlot(d), { time: '09:00' });
  await settle(1500);

  // this browser comes back later, with its own stale copy in storage
  const stale = JSON.parse(dom.window.localStorage.getItem(KEY));
  stale.updatedAt = 1;
  stale.blocks[0].plan = {};
  const back = bootSynced(server, {
    [KEY]: JSON.stringify(stale),
    [SYNC_KEY]: dom.window.localStorage.getItem(SYNC_KEY),
  });
  await settle(120);
  ok('a stale device pulls on load', $(back.window.document, '#tot').textContent === '2.0',
     $(back.window.document, '#tot').textContent);

  // and one that is ahead pushes instead
  const ahead = JSON.parse(dom.window.localStorage.getItem(KEY));
  ahead.updatedAt = Date.now() + 120000;
  ahead.blocks[0].plan = { 0: { am: [{ type: 'phys', at: '08:00', hrs: 1 }], pm: [], eve: [] } };
  bootSynced(server, {
    [KEY]: JSON.stringify(ahead),
    [SYNC_KEY]: dom.window.localStorage.getItem(SYNC_KEY),
  });
  await settle(120);
  ok('a device that is ahead pushes on load',
     server.only().state.blocks[0].plan[0].am[0].type === 'phys',
     JSON.stringify(server.only().state.blocks[0].plan[0]));
}

group('sync is off until it is turned on');
{
  const server = syncServer();
  const dom = bootSynced(server);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'p1', firstSlot(d), { time: '09:00' });
  await settle(1500);
  ok('an edit with sync off goes nowhere', server.calls.length === 0, JSON.stringify(server.calls));
  ok('and the plan is still local', $(d, '#tot').textContent === '1.0', $(d, '#tot').textContent);
}

/* ------------------------------------------------------------------ */
group('suggested plan respects a short block');
{
  // The suggested shape is laid down once, when there is no plan at all to
  // start from, so it is reached here the way the page reaches it rather than
  // through a button — there is none.
  const dom = boot();
  const d = dom.window.document;
  const w = dom.window;
  const short = { id: 'sb', name: 'Short', start: '2026-11-26', days: 5, plan: {} };
  w.applySuggested(short);
  ok('suggested only fills the first 5 days',
     Object.keys(short.plan).length === 5, Object.keys(short.plan).length);
  // days 0-4 of SUGGESTED: 1 + 2 + 2 + 2 + 2
  // a slot holds a list of sessions, each with its own length
  const hours = plan => Object.values(plan).reduce((t, day) =>
    t + ['am', 'pm', 'eve'].reduce((u, sl) =>
      u + (day[sl] || []).reduce((v, x) => v + (x.type === 'rest' ? 0 : x.hrs), 0), 0), 0);
  ok('5-day suggested total is 9.0h', hours(short.plan) === 9, hours(short.plan));
  ok('no sessions beyond the block end',
     Object.keys(short.plan).every(k => Number(k) < 5), Object.keys(short.plan).join());
}

/* ------------------------------------------------------------------ */
group('load checks');
{
  const dom = boot();
  const d = dom.window.document;
  // The shipped suggested plan is not "Balanced" — it trips two warnings
  // (a 5-day run, and only 2 group sessions). Carried over unchanged from
  // v1.0.0; asserted here so a future change to SUGGESTED is deliberate.
  ok('suggested plan raises no red flags', $(d, '#notes .note.bad') === null,
     $(d, '#notes').textContent.slice(0, 100));
  ok('suggested plan warns about the 5-day run',
     $(d, '#notes').textContent.includes('Long run'));
  ok('suggested plan warns about thin peer time',
     $(d, '#notes').textContent.includes('Thin peer time'));

  // stack four sessions onto one day -> heavy day
  click(dom, $(d, '#btn-clear'));
  tap(dom, 'g2', daySlots(d)[0]);
  tap(dom, 'g2', daySlots(d)[1]);
  ok('4h on one day trips the heavy-day check', $(d, '#notes').textContent.includes('Heavy days'),
     $(d, '#notes').textContent.slice(0, 120));

  // no group sessions at all -> peer-time check
  const dom2 = boot();
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#btn-clear'));
  tap(dom2, 'p1', firstSlot(d2));
  ok('a plan with no groups warns about peer time',
     d2.querySelector('#notes').textContent.includes('peer time'),
     d2.querySelector('#notes').textContent.slice(0, 120));
}

/* ------------------------------------------------------------------ */
group('timezone safety');
{
  // A block starting on the 1st, 31 days long, must hand the next block a
  // local date — toISOString() would shift it back a day east of UTC.
  const dom = boot();
  const d = dom.window.document;
  change(dom, $(d, '#start'), '2026-03-01');
  change(dom, $(d, '#ends'), '2026-03-31');
  click(dom, $(d, '#btn-add'));
  ok('next block starts 1 Apr, not 31 Mar', $(d, '#start').value === '2026-04-01',
     $(d, '#start').value);
}

/* ------------------------------------------------------------------ */
group('deploy hygiene');
{
  ok('no window.storage dependency', !SRC.includes('window.storage'));
  // A full UTC timestamp from toISOString() is fine (backup `exportedAt`).
  // Slicing a calendar date out of it is the bug — that shifts a day earlier
  // east of UTC, which is why iso() exists.
  ok('no calendar date sliced out of toISOString()',
     !/\.toISOString\s*\(\s*\)\s*\.slice/.test(SRC));
  ok('local iso() helper present', /function iso\(/.test(SRC));
  // A class that sets `display` outranks the browser's own [hidden] rule, so
  // every such class needs its own [hidden] escape or the attribute does
  // nothing. jsdom applies no CSS, so only the source can be checked.
  ok('rows that set display still honour hidden', /\.syncrow\[hidden\]\{display:none\}/.test(SRC));
  ok('the sync code is hashed before it is sent', /crypto\.subtle\.digest\('SHA-256'/.test(SRC));
  ok('and the raw code never goes in the URL', !/[?&]c(ode)?=\$\{/.test(SRC));
  ok('backup filename uses the local date helper', /iso\(new Date\(\)\)/.test(SRC));
  ok('has favicon', SRC.includes('rel="icon"'));
  ok('has meta description', SRC.includes('name="description"'));
  ok('legacy key is read but never written',
     SRC.includes("setItem(STORE_KEY") && !SRC.includes('setItem(LEGACY_KEY'));
}

/* ================================ part 2: tournaments ================== */

// Deadline logic is relative to today, so build dates relative to today too.
const offset = n => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const p = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
// Who the children are and which tournaments exist belong to the family, not
// to a tab, so they live on a view of their own. These do what a person has to
// do: go to Setup, do it, and come back to the view they were on.
const whoTabs = d => $$(d, '#whofilter button[data-who]');
const goTab = (dom, d, key) => {
  const b = whoTabs(d).find(x => x.dataset.who === key);
  if (b) click(dom, b);
};
const VIEWS = ['calendar', 'matches', 'training', 'setup'];
const currentView = d => VIEWS.find(v => $(d, '#view-' + v).classList.contains('on')) || 'calendar';
const goSetup = (dom, d) => click(dom, $(d, '#nav-setup'));
// Setup shows one season per tab; these helpers want every row.
const loadAllYears = (dom, d) => { const b = $(d, '#setupyears [data-syear="all"]'); if (b) click(dom, b); };
const onSetup = (dom, d, fn) => {
  const was = currentView(d);
  goSetup(dom, d);
  fn();
  click(dom, $(d, '#nav-' + was));
};
const addKid = (dom, d, name, birthYear) => onSetup(dom, d, () => {
  input(dom, $(d, '#kid-name'), name);
  if (birthYear !== undefined) input(dom, $(d, '#kid-year'), String(birthYear));
  click(dom, $(d, '#kid-add'));
});
const addTourn = (dom, d, { name, start, end, venue, cat, deadline, tag }) => onSetup(dom, d, () => {
  input(dom, $(d, '#t-name'), name);
  input(dom, $(d, '#t-start'), start);
  if (end) input(dom, $(d, '#t-end'), end);
  if (venue) input(dom, $(d, '#t-venue'), venue);
  if (cat) input(dom, $(d, '#t-cat'), cat);
  if (deadline) input(dom, $(d, '#t-deadline'), deadline);
  if (tag) input(dom, $(d, '#t-tag'), tag);
  click(dom, $(d, '#t-add'));
});

group('three views');
{
  const dom = bootRaw();
  const d = dom.window.document;
  ok('calendar is the default view', $(d, '#view-calendar').classList.contains('on'));
  ok('calendar nav marked active', $(d, '#nav-calendar').classList.contains('on'));
  ok('training hidden by default', !$(d, '#view-training').classList.contains('on'));
  ok('tournaments hidden by default', !$(d, '#view-matches').classList.contains('on'));
  ok('setup hidden by default', !$(d, '#view-setup').classList.contains('on'));
  ok('tab order is calendar, tournaments, training, setup',
     $$(d, '.navbtn').map(b => b.id).join(',') === 'nav-calendar,nav-matches,nav-training,nav-setup',
     $$(d, '.navbtn').map(b => b.id).join(','));

  click(dom, $(d, '#nav-matches'));
  ok('switches to tournaments', $(d, '#view-matches').classList.contains('on'));
  ok('training hidden', !$(d, '#view-training').classList.contains('on'));
  ok('header retitles', $(d, '#title').textContent === 'Tournaments', $(d, '#title').textContent);
  ok('stat labels swap', $(d, '#lab1').textContent === 'Upcoming', $(d, '#lab1').textContent);

  click(dom, $(d, '#nav-training'));
  ok('switches back', $(d, '#view-training').classList.contains('on'));
  ok('training header restored', $(d, '#lab1').textContent === 'Total hrs', $(d, '#lab1').textContent);
  ok('block total intact after view switching', $(d, '#tot').textContent === '19.0', $(d, '#tot').textContent);
}

group('kids');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  ok('starts with no kids', $(d, '#kidrow').textContent.includes('No kids yet'));

  addKid(dom, d, 'Mia');
  addKid(dom, d, 'Leo');
  ok('two kids listed', $$(d, '.kid').length === 2, $$(d, '.kid').length);
  ok('kid count in header', $(d, '#ondays').textContent === '2', $(d, '#ondays').textContent);
  ok('kids get distinct colours',
     $$(d, '.kid').map(e => e.getAttribute('style'))[0] !== $$(d, '.kid').map(e => e.getAttribute('style'))[1]);
  ok('blank name is ignored', (addKid(dom, d, '   '), $$(d, '.kid').length === 2), $$(d, '.kid').length);
  ok('kids persist', saved(dom).players.length === 2);

  // Who the children are is not the tournaments page's business at all: the
  // Kids box lives on Setup, whichever tab you are standing on.
  ok('the Kids box is not on the tournaments page',
     !$(d, '#view-matches').contains($(d, '#kidsbox')));
  ok('it is on Setup', $(d, '#view-setup').contains($(d, '#kidsbox')));
  goSetup(dom, d);
  dom.window.confirm = () => true;
  click(dom, $(d, '.kid .kx'));
  ok('removing a kid works', $$(d, '.kid').length === 1, $$(d, '.kid').length);
}

group('adding tournaments');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  ok('empty state shown', $(d, '#tournlist').textContent.includes('No tournaments yet'));
  ok('no feed note explains the missing file',
     $(d, '#feednote').textContent.includes('No data/matches.json'));

  addTourn(dom, d, { name: 'STA Junior Champs', start: '2026-11-21', end: '2026-11-23',
                     venue: 'Kallang', cat: '12U Girls, 14U Girls', deadline: '2026-11-01' });
  ok('one tournament row', $$(d, '#tournlist .tourn').length === 1, $$(d, '#tournlist .tourn').length);
  ok('date span collapses to one month', $(d, '#tournlist .tourn .tdate').textContent.includes('21–23 Nov'),
     $(d, '#tournlist .tourn .tdate').textContent);
  ok('venue and categories shown', $(d, '#tournlist .tourn .tmeta').textContent.includes('Kallang') &&
     $(d, '#tournlist .tourn .tmeta').textContent.includes('12U Girls'));
  ok('month heading rendered', $(d, '.monthhead').textContent === 'Nov 2026', $(d, '.monthhead')?.textContent);
  ok('nav shows the count', $(d, '#nav-ct').textContent === '1', $(d, '#nav-ct').textContent);
  ok('form cleared after add', $(d, '#t-name').value === '');
  ok('tournament persisted', saved(dom).manualMatches.length === 1);

  addTourn(dom, d, { name: 'No date', start: '' });
  ok('a tournament with no start date is rejected', $$(d, '#tournlist .tourn').length === 1, $$(d, '#tournlist .tourn').length);

  addTourn(dom, d, { name: 'Single day', start: '2026-12-05' });
  ok('single-day tournament shows one date',
     $$(d, '#tournlist .tourn .tdate')[0].textContent.includes('5 Dec'),
     $$(d, '#tournlist .tourn .tdate')[0].textContent);
  // A season is read from the end it is happening at, so the newest is on top.
  ok('newest first', $$(d, '#tournlist .tourn .tnm').map(e => e.textContent)
       .join('|').indexOf('Single day') === 0,
     $$(d, '#tournlist .tourn .tnm').map(e => e.textContent).join('|'));

  dom.window.confirm = () => true;
  click(dom, $(d, '.tdel'));
  ok('delete removes it', $$(d, '#tournlist .tourn').length === 1, $$(d, '#tournlist .tourn').length);
}

group('who is playing each tournament');
{
  // Being on a tournament is the whole of the statement — there is no entry to
  // confirm on top of it — so there is one state to set, and Setup is where it
  // is set: a child's own tab lists only what they are on, and taking them off
  // there would take the row and the chip to undo it with it.
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  addKid(dom, d, 'Mia');
  addTourn(dom, d, { name: 'Champs', start: offset(60) });   // while still editable
  addKid(dom, d, 'Leo');
  // Everyone: both children are on it, the age rule having nothing against
  // either, and the whole season is what this tab is for.
  ok('Everyone names everybody playing it', $$(d, '#tournlist .join').length === 2,
     $$(d, '#tournlist .join').map(c => c.textContent.trim()).join());
  // Everyone lists every tournament, so taking a child off cannot take the row
  // away with it: the change is offered here as well as on Setup.
  ok('and offers the change',
     $$(d, '#tournlist .join').every(c => c.tagName === 'BUTTON'),
     $$(d, '#tournlist .join').map(c => c.tagName).join());
  ok('both are counted in the header', $(d, '#restdays').textContent === '2',
     $(d, '#restdays').textContent);
  const evChip = name => $$(d, '#tournlist .join').find(b => b.textContent.trim() === name);
  click(dom, evChip('Mia'));
  ok('pressing a name on Everyone takes that child off',
     !evChip('Mia').classList.contains('on') && evChip('Leo').classList.contains('on'),
     $$(d, '#tournlist .join').map(b => b.textContent.trim() + (b.classList.contains('on') ? '*' : '')).join());
  ok('and the row stays, with the chip to undo it', $$(d, '#tournlist .tourn').length === 1);
  click(dom, evChip('Mia'));
  ok('pressing again puts them back',
     $$(d, '#tournlist .join.on').length === 2, $$(d, '#tournlist .join.on').length);
  // Nobody on it is nobody's season: the row leaves the tournaments page, and
  // Setup — which lists everything — is where it comes back from.
  click(dom, evChip('Mia'));
  click(dom, evChip('Leo'));
  ok('a row nobody is on leaves Everyone', $$(d, '#tournlist .tourn').length === 0,
     $$(d, '#tournlist .tourn').length);
  goSetup(dom, d);
  ok('but is kept on Setup, as on no one’s list',
     $$(d, '#setuplist .tourn').length === 1 && !!$(d, '#setuplist .tourn .nokid'));
  click(dom, $$(d, '#setuplist .join').find(b => b.textContent.trim() === 'Mia'));
  click(dom, $$(d, '#setuplist .join').find(b => b.textContent.trim() === 'Leo'));
  click(dom, $(d, '#nav-matches'));
  ok('and putting a name back on brings it back',
     $$(d, '#tournlist .tourn').length === 1 && $$(d, '#tournlist .join.on').length === 2,
     $$(d, '#tournlist .join.on').length);

  // A child's own tab lists only what they are on, so naming them against every
  // row of it says nothing. Who else is playing is still worth saying.
  click(dom, $$(d, '#whofilter button[data-who]')[1]);
  ok('a child’s tab does not name the child',
     $$(d, '#tournlist .join').length === 1,
     $$(d, '#tournlist .join').map(c => c.textContent.trim()).join());
  ok('it names the other one', $(d, '#tournlist .join').textContent.trim() === 'Leo',
     $(d, '#tournlist .join').textContent.trim());

  goSetup(dom, d);
  const chipFor = name => $$(d, '#setuplist .join')
    .find(b => b.textContent.trim() === name);
  ok('Setup offers the change', chipFor('Mia').tagName === 'BUTTON');
  click(dom, chipFor('Mia'));
  ok('taking a child off turns the chip off', !chipFor('Mia').className.includes('on'),
     chipFor('Mia').className);
  ok('and the other is left on it', chipFor('Leo').className.includes('on'));
  ok('the list it wrote is stored', saved(dom).forKids && Object.keys(saved(dom).forKids).length === 1,
     JSON.stringify(saved(dom).forKids));

  click(dom, $(d, '#nav-matches'));
  click(dom, $$(d, '#whofilter button[data-who]')[0]);      // Everyone
  ok('the tournaments view drops her from the row',
     $$(d, '#tournlist .join.on').length === 1 &&
     $(d, '#tournlist .join.on').textContent.trim() === 'Leo',
     $$(d, '#tournlist .join.on').map(c => c.textContent.trim()).join());
  ok('and the header counts one', $(d, '#restdays').textContent === '1',
     $(d, '#restdays').textContent);
  click(dom, $$(d, '#whofilter button[data-who]')[1]);      // Mia
  ok('and it is off her season entirely', $$(d, '#tournlist .tourn').length === 0,
     $$(d, '#tournlist .tourn').length);

  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#nav-matches'));
  ok('it survives a reload', $$(d2, '#tournlist .join.on').length === 1,
     $$(d2, '#tournlist .join.on').length);

  goSetup(dom2, d2);
  const back = () => $$(d2, '#setuplist .join').find(b => b.textContent.trim() === 'Mia');
  click(dom2, back());
  ok('and putting her back on works', back().className.includes('on'), back().className);
}

group('season checks');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  addKid(dom, d, 'Mia');

  // deadline inside the warning window, nobody committed
  addTourn(dom, d, { name: 'Closing soon', start: offset(40), deadline: offset(5) });
  ok('a closing deadline is flagged', $(d, '#mnotes').textContent.includes('Entry deadline closing'),
     $(d, '#mnotes').textContent.slice(0, 120));
  ok('the row is marked', $(d, '#tournlist .tourn').classList.contains('soon'));

  // taking the child off it should silence it — there is nothing else left to
  // decide, being on it is the whole of the answer
  goSetup(dom, d);
  click(dom, $(d, '#setuplist .tourn .forpick'));
  click(dom, $(d, '#nav-matches'));
  ok('taking her off clears the deadline warning',
     !$(d, '#mnotes').textContent.includes('Entry deadline closing'),
     $(d, '#mnotes').textContent.slice(0, 120));

  // overlapping tournaments for the same kid — she is on both by the age rule,
  // having no birth year to keep her off either
  addTourn(dom, d, { name: 'Clash A', start: offset(90), end: offset(93) });
  addTourn(dom, d, { name: 'Clash B', start: offset(92), end: offset(95) });
  ok('overlapping tournaments are flagged', $(d, '#mnotes').textContent.includes('Overlapping tournaments'),
     $(d, '#mnotes').textContent.slice(0, 200));

  // travel window
  const dom2 = boot();
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#nav-matches'));
  addKid(dom2, d2, 'Mia');
  addTourn(dom2, d2, { name: 'Early', start: offset(10) });
  addTourn(dom2, d2, { name: 'Late', start: offset(60) });
  ok('a long gap is reported as a travel window',
     $(d2, '#mnotes').textContent.includes('Travel window'), $(d2, '#mnotes').textContent.slice(0, 160));
  ok('the gap length is stated', /\b50 clear days\b/.test($(d2, '#mnotes').textContent),
     $(d2, '#mnotes').textContent.slice(0, 160));
}

group('training block linkage');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  // default block is 21 Nov - 4 Dec
  addTourn(dom, d, { name: 'Inside the block', start: '2026-11-28' });
  ok('a tournament inside a block names it',
     $(d, '#tournlist .tourn .tmeta').textContent.includes('During “Camp plan”'), $(d, '#tournlist .tourn .tmeta').textContent);

  addTourn(dom, d, { name: 'Well outside', start: '2027-05-01' });
  const metas = $$(d, '#tournlist .tourn .tmeta').map(e => e.textContent);
  ok('a tournament outside every block says nothing',
     !metas.some(m => m.includes('Well outside') && m.includes('During')));
}

group('corrupt part-2 state');
{
  const base = { version: 2, blocks: [{ id: 'b1', name: 'B', start: '2026-11-21', days: 14, plan: {} }] };
  const cases = [
    ['players not an array', { ...base, players: 'nope' }],
    ['player missing a name', { ...base, players: [{ id: 'p1' }] }],
    ['entry left over from the status cycle', { ...base, players: [{ id: 'p1', name: 'Mia' }], entries: [{ matchId: 'm1', playerId: 'p1', status: 'vibes' }] }],
    ['entry for a deleted kid', { ...base, players: [], entries: [{ matchId: 'm1', playerId: 'ghost', wins: 2 }] }],
    ['manual match with no date', { ...base, manualMatches: [{ id: 'm1', name: 'X' }] }],
    ['manual match not an object', { ...base, manualMatches: [42, null, 'x'] }],
  ];
  for (const [label, seed] of cases) {
    const dom = boot({ [KEY]: JSON.stringify(seed) });
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    ok(`${label} -> page still renders`, realDays(d) === 14 && $(d, '#tournlist') !== null);
  }
  const dd = boot({ [KEY]: JSON.stringify(cases[2][1]) }).window.document;
  // An entry is a result now. One that records nothing is not kept, and the
  // status it used to carry is not read on the way in.
  ok('a status is not stored', !JSON.stringify(dd.defaultView.localStorage.getItem(KEY)).includes('vibes'));
  ok('and an entry recording nothing is dropped',
     JSON.parse(dd.defaultView.localStorage.getItem(KEY)).entries.length === 0);
  const de = boot({ [KEY]: JSON.stringify(cases[3][1]) });
  ok('orphaned entry dropped', saved(de).entries.length === 0, saved(de).entries.length);
  const df = boot({ [KEY]: JSON.stringify(cases[4][1]) });
  ok('dateless manual match dropped', saved(df).manualMatches.length === 0, saved(df).manualMatches.length);
}

group('STA link lookup');
{
  // Shape copied from the live GetTournamentInfoBySlug response. Note this is
  // a tournament ABSENT from GetTournamentList — the case that used to fail.
  const BY_SLUG = {
    status: 'Success', message: '', data: {
      tournamentId: 297,
      slug: 'sta-spex-u10-red-competition-viii-2026',
      tournamentName: 'STA SPEX U10 Red Competition VIII 2026',
      tournamentLevelName: 'Junior (U10)', tournamentTypeName: 'STA', isU10: true,
      venue: 'Yio Chu Kang Tennis Centre',
      tournamentStartDate: '26/09/2026', tournamentEndDate: '04/10/2026',
      closingDeadline: '11/09/2026',
    },
  };
  const NOT_FOUND = { status: 'Failed', message: 'Unable to find this tournament.', data: null };
  // Boot with fetch stubbed. data/matches.json must still resolve as a 404.
  const bootWithApi = (impl) => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (url, opts) => {
        if (String(url).includes('singtennis.org.sg')) return impl(url, opts);
        return Promise.resolve({ ok: false, status: 404 });
      };
    },
  });
  const seen = { url: null, body: null };
  const okApi = (url, opts) => {
    seen.url = String(url);
    seen.body = opts && opts.body ? JSON.parse(opts.body) : null;
    const found = seen.body && seen.body.slug === BY_SLUG.data.slug;
    return Promise.resolve({ ok: true, status: 200,
      json: () => Promise.resolve(found ? BY_SLUG : NOT_FOUND) });
  };
  const settle = () => new Promise(r => setTimeout(r, 30));

  {
    const dom = bootWithApi(okApi);
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/sta-spex-u10-red-competition-viii-2026?type=information');
    click(dom, $(d, '#t-lookup'));
    await settle();
    // This tournament is NOT in GetTournamentList; resolving it by slug is the
    // whole point of the change.
    ok('a tournament missing from the list still resolves',
       $(d, '#t-name').value === 'STA SPEX U10 Red Competition VIII 2026', $(d, '#t-name').value);
    ok('start date converted dd/mm/yyyy -> iso', $(d, '#t-start').value === '2026-09-26', $(d, '#t-start').value);
    ok('end date converted', $(d, '#t-end').value === '2026-10-04', $(d, '#t-end').value);
    ok('entry deadline converted', $(d, '#t-deadline').value === '2026-09-11', $(d, '#t-deadline').value);
    ok('venue filled in', $(d, '#t-venue').value === 'Yio Chu Kang Tennis Centre', $(d, '#t-venue').value);
    ok('categories from type + level', $(d, '#t-cat').value === 'STA · Junior (U10)', $(d, '#t-cat').value);
    ok('note names the venue', $(d, '#lookupnote').textContent.includes('Yio Chu Kang'),
       $(d, '#lookupnote').textContent);
    ok('it calls GetTournamentInfoBySlug, not the whole list',
       seen.url.includes('GetTournamentInfoBySlug'), seen.url);
    ok('and posts the slug parsed out of the URL',
       seen.body.slug === 'sta-spex-u10-red-competition-viii-2026', JSON.stringify(seen.body));

    click(dom, $(d, '#t-add'));
    ok('the looked-up tournament is added', $$(d, '#tournlist .tourn').length === 1, $$(d, '#tournlist .tourn').length);
    ok('link rendered on the row', $(d, '#tournlist .tourn .tmeta a.tlink') !== null);
    ok('link stored', (saved(dom).manualMatches[0].url || '').includes('singtennis.org.sg'),
       saved(dom).manualMatches[0].url);
    ok('link field cleared after add', $(d, '#t-url').value === '');
  }

  {
    const dom = bootWithApi(okApi);
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    input(dom, $(d, '#t-url'), 'https://www.jttsingapore.com/page/jttl_information.html');
    click(dom, $(d, '#t-lookup'));
    await settle();
    ok('a non-STA link is rejected with a reason',
       $(d, '#lookupnote').textContent.includes('not an STA tournament link'), $(d, '#lookupnote').textContent);
    ok('non-STA lookup fills nothing', $(d, '#t-name').value === '');
  }

  {
    const dom = bootWithApi(okApi);
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/does-not-exist');
    click(dom, $(d, '#t-lookup'));
    await settle();
    ok('unknown slug reports no match', $(d, '#lookupnote').textContent.includes('No STA tournament matches'),
       $(d, '#lookupnote').textContent);
  }

  {
    const dom = bootWithApi(() => Promise.resolve({ ok: false, status: 503 }));
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/whatever');
    click(dom, $(d, '#t-lookup'));
    await settle();
    ok('an API failure is reported, not swallowed',
       $(d, '#lookupnote').textContent.includes('Could not reach the STA API'), $(d, '#lookupnote').textContent);
  }

  {
    const dom = bootWithApi(() => Promise.reject(new Error('offline')));
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/whatever');
    click(dom, $(d, '#t-lookup'));
    await settle();
    ok('a network error is reported', $(d, '#lookupnote').textContent.includes('Could not reach'),
       $(d, '#lookupnote').textContent);
  }

  {
    const dom = bootWithApi(okApi);
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    click(dom, $(d, '#t-lookup'));
    await settle();
    ok('empty link asks for one', $(d, '#lookupnote').textContent.includes('Paste a tournament link first'),
       $(d, '#lookupnote').textContent);
  }

  // a javascript: URL must never become a clickable anchor
  {
    const seed = JSON.stringify({
      version: 2,
      blocks: [{ id: 'b1', name: 'B', start: '2026-11-21', days: 14, plan: {} }],
      manualMatches: [{ id: 'm1', source: 'manual', name: 'Evil', start: '2026-11-25',
                        url: 'javascript:alert(1)' }],
    });
    const dom = boot({ [KEY]: seed });
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    ok('tournament with a javascript: url still renders', $$(d, '#tournlist .tourn').length === 1);
    ok('javascript: url is not rendered as a link', $(d, '#tournlist .tourn .tmeta a.tlink') === null);
    ok('javascript: url is stripped from storage', !JSON.stringify(saved(dom)).includes('javascript:'));
  }
}

group('bulk import from STA');
{
  const T = (id, name, level, type, start, end, deadline) => ({
    tournamentId: id, slug: 'slug-' + id, tournamentName: name, entryOpen: false,
    tournamentLevelName: level, tournamentTypeName: type,
    startDate: start, endDate: end, deadline,
  });
  const dmy = n => {
    const d = new Date(); d.setDate(d.getDate() + n);
    const p = x => String(x).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  };
  const PAYLOAD = {
    status: 'Success', data: [{ date: 'x', tournamentResps: [
      T(1, 'STA SPEX U10 Red Competition I 2026', 'Junior (U10)', 'STA', dmy(30), dmy(32), dmy(10)),
      T(2, 'ATF 14&U ActiveSG Cup Singapore (I) 2026', 'Junior', 'ATF', dmy(40), dmy(46), dmy(20)),
      T(3, 'ATF 16&U ActiveSG Cup Singapore (I) 2026', 'Junior', 'ATF', dmy(50), dmy(56), dmy(25)),
      T(4, 'J30 Singapore ITF Junior Championships (I) 2026', 'Junior', 'ITF', dmy(60), dmy(66), dmy(35)),
      T(5, 'STA Advanced Singles & Doubles I 2026', 'Advanced', 'STA', dmy(70), dmy(72), dmy(45)),
      T(6, 'M15 Singapore ITF World Tennis Tour 2026', 'Open', 'ITF', dmy(80), dmy(86), dmy(55)),
      T(7, 'STA SPEX U10 Orange Competition 2024', 'Junior (U10)', 'STA', dmy(-400), dmy(-398), dmy(-420)),
    ] }],
  };
  const bootImp = () => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = url => String(url).includes('singtennis.org.sg')
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PAYLOAD) })
        : Promise.resolve({ ok: false, status: 404 });
    },
  });
  const settle = () => new Promise(r => setTimeout(r, 40));
  const impKids = d => $$(d, '#agerow input[data-impkid]');
  const YEAR = new Date().getFullYear();

  {
    // no kids yet: the import falls back to every junior age group
    const dom = bootImp();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    const staLinks = $$(d, '#importbox .stalinks a').map(a => a.href);
    ok('the import box links both STA pages', staLinks.length === 2 &&
       staLinks.includes('https://www-new.singtennis.org.sg/tournaments/?type=All') &&
       staLinks.includes('https://www-new.singtennis.org.sg/red-orange-green'), staLinks.join());
    ok('and they open in a new tab', $$(d, '#importbox .stalinks a').every(a => a.target === '_blank' && a.rel === 'noopener'));
    ok('no kids -> no kid checkboxes, just an explanation', impKids(d).length === 0 &&
       $(d, '#agerow').textContent.includes('every junior age group'), $(d, '#agerow').textContent);

    click(dom, $(d, '#imp-run'));
    await settle();
    ok('imports the four junior tournaments', $$(d, '#tournlist .tourn').length === 4, $$(d, '#tournlist .tourn').length);
    ok('adult events excluded', !$(d, '#tournlist').textContent.includes('Advanced Singles'));
    ok('finished U10 event excluded by "upcoming only"',
       !$(d, '#tournlist').textContent.includes('Orange Competition'));
    ok('note reports what happened', /4 added/.test($(d, '#impnote').textContent), $(d, '#impnote').textContent);
    ok('note reports the skipped past event', /already finished/.test($(d, '#impnote').textContent),
       $(d, '#impnote').textContent);
    ok('imported rows carry the STA badge', $$(d, '#tournlist .tourn .src.sta').length === 4, $$(d, '#tournlist .tourn .src.sta').length);
    ok('imported rows link back to STA', $$(d, '#tournlist .tourn a.tlink').length === 4);
    ok('imported rows are deletable on Setup', $$(d, '#setuplist .tourn .tdel').length === 4);
  ok('and carry no × on the tournaments page', !$(d, '#tournlist .tourn .tdel'));
    ok('entry deadlines came through', $(d, '#tournlist').textContent.includes('Entry by'));

    // re-import must not duplicate
    click(dom, $(d, '#imp-run'));
    await settle();
    ok('re-import adds nothing', $$(d, '#tournlist .tourn').length === 4, $$(d, '#tournlist .tourn').length);
    ok('re-import says they are already there', /already there/.test($(d, '#impnote').textContent),
       $(d, '#impnote').textContent);

    const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('imports survive reload', $$(d2, '#tournlist .tourn').length === 4, $$(d2, '#tournlist .tourn').length);
    ok('STA source survives reload', $$(d2, '#tournlist .tourn .src.sta').length === 4, $$(d2, '#tournlist .tourn .src.sta').length);
  }

  {
    // A tournament deleted by hand stays deleted: the import only knew what was
    // stored, so the next run used to put it straight back.
    const dom = new JSDOM(SRC, {
      runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
      beforeParse(window) {
        window.fetch = (url, opts) => {
          const u = String(url);
          if (u.includes('GetTournamentInfoBySlug')) {
            const t = PAYLOAD.data[0].tournamentResps[0];
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({
              status: 'Success', data: { tournamentId: t.tournamentId, tournamentName: t.tournamentName,
                tournamentStartDate: t.startDate, tournamentEndDate: t.endDate, closingDeadline: t.deadline,
                tournamentLevelName: t.tournamentLevelName, tournamentTypeName: t.tournamentTypeName,
                venue: 'Kallang' } }) });
          }
          return u.includes('singtennis.org.sg')
            ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(PAYLOAD) })
            : Promise.resolve({ ok: false, status: 404 });
        };
      },
    });
    const d = dom.window.document;
    dom.window.confirm = () => true;
    click(dom, $(d, '#nav-setup'));
    click(dom, $(d, '#imp-run'));
    await settle();
    const rowFor = t => $$(d, '#setuplist .tourn').find(r => r.textContent.includes(t));
    ok('four imported to start with', $$(d, '#setuplist .tourn').length === 4);
    click(dom, rowFor('U10 Red').querySelector('.tdel'));
    ok('the × deletes it', $$(d, '#setuplist .tourn').length === 3);
    ok('and remembers it was deleted', JSON.stringify(saved(dom).deletedSta) === '["sta-1"]',
       JSON.stringify(saved(dom).deletedSta));

    click(dom, $(d, '#imp-run'));
    await settle();
    ok('a re-import does not bring it back', $$(d, '#setuplist .tourn').length === 3 && !rowFor('U10 Red'),
       $$(d, '#setuplist .tourn').length);
    ok('and says it skipped it', /1 you deleted, skipped/.test($(d, '#impnote').textContent),
       $(d, '#impnote').textContent);

    // It survives a reload, and so does the skipping.
    const dom3 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
    ok('the deleted list survives a reload', JSON.stringify(saved(dom3).deletedSta) === '["sta-1"]',
       JSON.stringify(saved(dom3).deletedSta));

    // A tournament added by hand is never on the list: only STA ids are kept.
    addTourn(dom, d, { name: 'Club Open Day', start: `${YEAR + 1}-02-01` });
    click(dom, rowFor('Club Open Day').querySelector('.tdel'));
    ok('a hand-added tournament is not remembered', JSON.stringify(saved(dom).deletedSta) === '["sta-1"]',
       JSON.stringify(saved(dom).deletedSta));

    // Adding it again from its link is how it is wanted back.
    input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/slug-1');
    click(dom, $(d, '#t-lookup'));
    await settle();
    click(dom, $(d, '#t-add'));
    ok('adding it from its link brings it back', !!rowFor('U10 Red'), $$(d, '#setuplist .tourn').length);
    ok('and forgets the deletion', JSON.stringify(saved(dom).deletedSta) === '[]',
       JSON.stringify(saved(dom).deletedSta));
  }

  {
    // A stored list is cleaned on the way in: strings, STA ids, once each.
    const st = saved(boot());
    st.deletedSta = ['sta-9', 'sta-9', 'm123', 7, null];
    const dom = boot({ [KEY]: JSON.stringify(st) });
    click(dom, $(dom.window.document, '#nav-setup'));   // any change writes it back
    addTourn(dom, dom.window.document, { name: 'Club Open Day', start: `${YEAR + 1}-02-01` });
    ok('a stored deleted list is sanitised', JSON.stringify(saved(dom).deletedSta) === '["sta-9"]',
       JSON.stringify(saved(dom).deletedSta));
  }

  {
    // a 9-year-old: U10 is her group, 14&U is one up, 16&U and ITF are not
    const dom = bootImp();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Olivia', YEAR - 9);
    ok('kid checkbox replaces the age groups', impKids(d).length === 1);
    ok('the chip shows her age group', $(d, '#agerow').textContent.includes('U10'),
       $(d, '#agerow').textContent);

    click(dom, $(d, '#imp-run'));
    await settle();
    const names = $$(d, '#tournlist .tourn .tnm').map(e => e.textContent);
    ok('U10 event imported for a 9-year-old', names.some(n => n.includes('U10 Red')), names);
    ok('14&U imported (one group up)', names.some(n => n.includes('14&U')), names);
    ok('16&U not imported', !names.some(n => n.includes('16&U')), names);
    ok('adult event not imported', !names.some(n => n.includes('Advanced')), names);
    ok('note names the child', $(d, '#impnote').textContent.includes('Olivia'),
       $(d, '#impnote').textContent);
  }

  {
    // two kids of different ages widen the import between them
    const dom = bootImp();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Olivia', YEAR - 9);
    addKid(dom, d, 'Ian', YEAR - 13);
    ok('two kid checkboxes', impKids(d).length === 2);
    click(dom, $(d, '#imp-run'));
    await settle();
    const names = $$(d, '#tournlist .tourn .tnm').map(e => e.textContent);
    ok('U10 imported for the younger', names.some(n => n.includes('U10 Red')), names);
    ok('16&U imported for the older', names.some(n => n.includes('16&U')), names);
    ok('note names both children', /Olivia and Ian/.test($(d, '#impnote').textContent),
       $(d, '#impnote').textContent);

    // untick the younger and the U10 event stops matching
    const olivia = impKids(d)[0];
    olivia.checked = false;
    olivia.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    click(dom, $(d, '#imp-run'));
    await settle();
    ok('unticking a child narrows the note to the other',
       $(d, '#impnote').textContent.includes('Ian') && !$(d, '#impnote').textContent.includes('Olivia and'),
       $(d, '#impnote').textContent);
  }

  {
    // include past events
    const dom = bootImp();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    const sel = $(d, '#imp-season');
    ok('the season picker starts on upcoming', sel.value === 'upcoming', sel.value);
    sel.value = 'all';
    click(dom, $(d, '#imp-run'));
    await settle();
    ok('"All years" pulls the finished one too', $$(d, '#tournlist .tourn').length === 5,
       $$(d, '#tournlist .tourn').length);
    ok('the past row is dimmed', $$(d, '#tournlist .tourn.past').length === 1, $$(d, '#tournlist .tourn.past').length);

    // Setup shows a season per tab, opening on the one being planned
    const oldYear = dmy(-400).slice(-4);
    const junYears = [...new Set([30, 40, 50, 60].map(n => dmy(n).slice(-4)))];
    goSetup(dom, d);
    const setupNames = () => $$(d, '#setuplist .tourn .tnm').map(e => e.textContent);
    const yearTabs = () => $$(d, '#setupyears button[data-syear]');
    const tabFor = y => yearTabs().find(b => b.dataset.syear === y);
    ok('a tab per year, in order, then all of them',
       yearTabs().map(b => b.dataset.syear).join() === [oldYear, ...junYears].sort().concat('all').join(),
       yearTabs().map(b => b.dataset.syear).join());
    ok('it opens on the season being planned, not the old one',
       !setupNames().some(n => n.includes('Orange')) &&
       $(d, '#setupyears .whotab.on').dataset.syear === junYears[0], setupNames().join('|'));
    ok('each tab says how many it holds', tabFor(oldYear).querySelector('.ct').textContent === '1' &&
       tabFor('all').querySelector('.ct').textContent === '5', tabFor('all').textContent);
    click(dom, tabFor(oldYear));
    ok('the old season’s tab shows only that year',
       setupNames().length === 1 && setupNames()[0].includes('Orange'), setupNames().join('|'));
    ok('and that tab is the one marked on', tabFor(oldYear).classList.contains('on'));
    click(dom, tabFor('all'));
    ok('All years shows the lot, oldest first', setupNames().length === 5 &&
       setupNames()[0].includes('Orange'), setupNames().join('|'));
  }

  {
    // one past season on its own
    const dom = bootImp();
    const d = dom.window.document;
    const oldYear = dmy(-400).slice(-4);
    const sel = $(d, '#imp-season');
    ok('the picker offers that season', [...sel.options].some(o => o.value === oldYear));
    sel.value = oldYear;
    click(dom, $(d, '#imp-run'));
    await settle();
    goSetup(dom, d);
    const names = $$(d, '#setuplist .tourn .tnm').map(e => e.textContent);
    ok('a past season imports only that year', names.length === 1 && names[0].includes('Orange'),
       names.join('|'));
    ok('and the note says which year', $(d, '#impnote').textContent.includes(`in ${oldYear}`),
       $(d, '#impnote').textContent);
  }

  {
    // every child unticked
    const dom = bootImp();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Olivia', YEAR - 9);
    for (const cb of impKids(d)) { cb.checked = false; cb.dispatchEvent(new dom.window.Event('change', { bubbles: true })); }
    click(dom, $(d, '#imp-run'));
    await settle();
    ok('no child ticked asks for one', $(d, '#impnote').textContent.includes('Tick at least one child'),
       $(d, '#impnote').textContent);
    ok('and imports nothing', $$(d, '#tournlist .tourn').length === 0);
  }

  {
    // API down
    const dom = new JSDOM(SRC, {
      runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
      beforeParse(window) { window.fetch = () => Promise.reject(new Error('offline')); },
    });
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    click(dom, $(d, '#imp-run'));
    await settle();
    ok('an unreachable API is reported', $(d, '#impnote').textContent.includes('Could not reach the STA API'),
       $(d, '#impnote').textContent);
    ok('nothing imported on failure', $$(d, '#tournlist .tourn').length === 0);
  }
}

group('per-kid eligibility');
{
  const Y = new Date().getFullYear();
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Olivia', Y - 9);    // U10
    addKid(dom, d, 'Ian', Y - 13);      // 14&U
    return { dom, d };
  };
  const rowNamed = (d, text) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(text));
  const kidsOn = row => row ? [...row.querySelectorAll('.join.on')].map(b => b.textContent.trim()) : [];

  const { dom, d } = setup();
  ok('chips show each age group', $(d, '#kidrow').textContent.includes('U10') &&
     $(d, '#kidrow').textContent.includes('14&U'), $(d, '#kidrow').textContent);
  ok('birth years persist', saved(dom).players.map(p => p.birthYear).join(',') === `${Y - 9},${Y - 13}`,
     saved(dom).players.map(p => p.birthYear).join(','));

  // Two children means the view opens on Everyone, which changes nothing —
  // tournaments go in from a child's tab, and Everyone is where they are read.
  const whoTabs = () => $$(d, '#whofilter button[data-who]');
  click(dom, whoTabs()[1]);
  addTourn(dom, d, { name: 'STA SPEX U10 Red Competition', start: `${Y}-11-02`, cat: 'STA, Junior (U10)' });
  addTourn(dom, d, { name: 'ATF 14&U ActiveSG Cup', start: `${Y}-11-10`, cat: 'ATF, Junior' });
  addTourn(dom, d, { name: 'ATF 16&U ActiveSG Cup', start: `${Y}-11-18`, cat: 'ATF, Junior' });
  addTourn(dom, d, { name: 'Club Open Day', start: `${Y}-11-24` });
  click(dom, whoTabs()[0]);

  ok('U10 event offers only the 9-year-old',
     kidsOn(rowNamed(d, 'U10 Red')).join(',') === 'Olivia', kidsOn(rowNamed(d, 'U10 Red')));
  ok('14&U offers both — her group up, his own',
     kidsOn(rowNamed(d, '14&U')).join(',') === 'Olivia,Ian', kidsOn(rowNamed(d, '14&U')));
  ok('16&U offers only the 13-year-old',
     kidsOn(rowNamed(d, '16&U')).join(',') === 'Ian', kidsOn(rowNamed(d, '16&U')));
  ok('an event with no age group offers everyone',
     kidsOn(rowNamed(d, 'Club Open Day')).join(',') === 'Olivia,Ian', kidsOn(rowNamed(d, 'Club Open Day')));

  // The age rule is a guess and a stated list beats it: naming the child is
  // what puts them on an event their age would have kept them off.
  const seed = JSON.parse(dom.window.localStorage.getItem(KEY));
  const u10 = seed.manualMatches.find(m => m.name.includes('U10'));
  const ian = seed.players.find(p => p.name === 'Ian');
  const olivia = seed.players.find(p => p.name === 'Olivia');
  seed.forKids = { [u10.id]: [olivia.id, ian.id] };
  const dom2 = boot({ [KEY]: JSON.stringify(seed) });
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#nav-matches'));
  ok('a kid named on a tournament is on it whatever their age',
     kidsOn(rowNamed(d2, 'U10 Red')).includes('Ian'), kidsOn(rowNamed(d2, 'U10 Red')));

  // and an entry alone no longer does: a result is what came back from an
  // afternoon, not a claim about who is playing
  const seedB = JSON.parse(dom.window.localStorage.getItem(KEY));
  seedB.entries.push({ matchId: u10.id, playerId: ian.id, wins: 2 });
  const dom2b = boot({ [KEY]: JSON.stringify(seedB) });
  const d2b = dom2b.window.document;
  click(dom2b, $(d2b, '#nav-matches'));
  ok('a stored result does not put a kid on a tournament',
     !kidsOn(rowNamed(d2b, 'U10 Red')).includes('Ian'), kidsOn(rowNamed(d2b, 'U10 Red')));

  // kids without a birth year are shown everywhere
  const dom3 = boot();
  const d3 = dom3.window.document;
  click(dom3, $(d3, '#nav-matches'));
  addKid(dom3, d3, 'Unknown');
  addTourn(dom3, d3, { name: 'STA SPEX U10 Red', start: `${Y}-11-02`, cat: 'STA, Junior (U10)' });
  // With one child there is no chip on the row — every row is theirs, so their
  // name on each of them says nothing. What shows the age rule let them through
  // is the tournament reaching their list at all, with their boxes under it.
  ok('a kid with no birth year still appears',
     $$(d3, '#tournlist .tourn').length === 1 && !!$(d3, '#tournlist .res'),
     $$(d3, '#tournlist .tourn').length);
  ok('chip says the age group is unset', $(d3, '#kidrow').textContent.includes('no age group'),
     $(d3, '#kidrow').textContent);

  // setting the year afterwards takes effect
  const yr = $(d3, '.kid .kyr');
  yr.value = String(Y - 13);
  yr.dispatchEvent(new dom3.window.Event('change', { bubbles: true }));
  // Too old for it, so nobody is on it: it leaves the tournaments page, and
  // Setup — which lists everything — says why.
  ok('filling the year in later applies the rules', $$(d3, '#tournlist .tourn').length === 0,
     $$(d3, '#tournlist .tourn').length);
  goSetup(dom3, d3);
  ok('and Setup says why', $(d3, '#setuplist .tourn .nokid') !== null);
}

group('a tab per child');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  ok('no tab strip with one kid or none', $(d, '#whofilter').textContent === '');

  addKid(dom, d, 'Olivia', Y - 9);
  ok('still none with a single kid', $(d, '#whofilter').textContent === '');

  addKid(dom, d, 'Ian', Y - 13);
  ok('a tab each, plus Everyone, with two kids',
     $$(d, '#whofilter button[data-who]').length === 3,
     $$(d, '#whofilter button[data-who]').map(b => b.textContent.trim()).join('|'));
  ok('and no Setup among them',
     !$$(d, '#whofilter button[data-who]').some(b => /setup/i.test(b.textContent)));

  // added from a child's tab, because Everyone changes nothing
  click(dom, $$(d, '#whofilter button[data-who]')[1]);
  addTourn(dom, d, { name: 'STA SPEX U10 Red', start: `${Y}-11-02`, cat: 'STA, Junior (U10)' });
  addTourn(dom, d, { name: 'ATF 16&U Cup', start: `${Y}-11-18`, cat: 'ATF, Junior' });
  click(dom, $$(d, '#whofilter button[data-who]')[0]);
  ok('everyone sees both', $$(d, '#tournlist .tourn').length === 2, $$(d, '#tournlist .tourn').length);

  const tabs = $$(d, '#whofilter button[data-who]');
  click(dom, tabs[1]);   // Olivia
  ok('her tab hides the 16&U event', $$(d, '#tournlist .tourn').length === 1,
     $$(d, '#tournlist .tourn').length);
  ok('and keeps her U10 event', $(d, '#tournlist .tourn').textContent.includes('U10 Red'));

  click(dom, $$(d, '#whofilter button[data-who]')[2]);   // Ian
  ok('his tab hides the U10 event', $$(d, '#tournlist .tourn').length === 1,
     $$(d, '#tournlist .tourn').length);
  ok('and keeps his 16&U event', $(d, '#tournlist .tourn').textContent.includes('16&U'));

  click(dom, $$(d, '#whofilter button[data-who]')[0]);   // Everyone
  ok('back to everyone shows both again', $$(d, '#tournlist .tourn').length === 2, $$(d, '#tournlist .tourn').length);
}

group('generated matches.json feed');
{
  const FEED = {
    generatedAt: '2026-08-07T00:00:00.000Z',
    sources: [{ id: 'jttl', fetchedAt: '2026-08-05T04:52:54.315Z', ok: true, count: 2 }],
    matches: [
      { id: 'jttl-p1', source: 'jttl', name: 'JTTL 2026 Season Two — weekend 1 of 6 (provisional)',
        start: '2026-09-19', end: '2026-09-20', venue: '', categories: ['JTTL'],
        entryDeadline: null, url: 'https://www.jttsingapore.com/x.html', provisional: true,
        note: 'Draw not yet published; weekend spacing taken from 2025 Season Two.' },
      { id: 'jttl-r1', source: 'jttl', name: 'Real fixture', start: '2026-10-10', end: '2026-10-10',
        venue: '', categories: [], entryDeadline: null, url: '', provisional: false },
    ],
  };
  const bootFeed = feed => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = url => String(url).includes('matches.json')
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(feed) })
        : Promise.resolve({ ok: false, status: 404 });
    },
  });
  const settle = () => new Promise(r => setTimeout(r, 40));

  const dom = bootFeed(FEED);
  const d = dom.window.document;
  await settle();
  click(dom, $(d, '#nav-matches'));
  ok('feed tournaments listed', $$(d, '#tournlist .tourn').length === 2, $$(d, '#tournlist .tourn').length);
  ok('feed note reports the count and date',
     /2 tournaments loaded/.test($(d, '#feednote').textContent), $(d, '#feednote').textContent);
  ok('JTTL badge shown', $$(d, '#tournlist .src.jttl').length === 2, $$(d, '#tournlist .src.jttl').length);
  ok('provisional badge only on the provisional one', $$(d, '#tournlist .src.prov').length === 1,
     $$(d, '.src.prov').length);
  ok('the provisional note is shown, not just the badge',
     $(d, '#tournlist .tourn .tnote').textContent.includes('Draw not yet published'),
     $(d, '#tournlist .tourn .tnote') && $(d, '#tournlist .tourn .tnote').textContent);
  ok('feed tournaments are not deletable', $$(d, '#tournlist .tourn .tdel').length === 0,
     $$(d, '#tournlist .tourn .tdel').length);
  ok('season check warns about provisional dates',
     $(d, '#mnotes').textContent.includes('Provisional dates'), $(d, '#mnotes').textContent.slice(0, 120));
  ok('feed matches are not written into local state',
     (saved(dom).manualMatches || []).length === 0);

  click(dom, $(d, '#nav-calendar'));
  while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
  ok('feed tournaments reach the calendar', $$(d, '.cell.ev').length === 3,
     $$(d, '.cell.ev').length);
}

group('backup export / import');
{
  const Y = new Date().getFullYear();
  // Drive the real file input by giving it a file-like with .text().
  const restore = (dom, d, text, confirmIt = true) => {
    dom.window.confirm = () => confirmIt;
    const inp = $(d, '#file-import');
    Object.defineProperty(inp, 'files', {
      configurable: true,
      value: [{ name: 'backup.json', text: () => Promise.resolve(text) }],
    });
    inp.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    return new Promise(r => setTimeout(r, 30));
  };

  {
    const dom = boot();
    const d = dom.window.document;
    ok('data bar counts what is stored', /1 training block · 0 kids/.test($(d, '#dstat').textContent),
       $(d, '#dstat').textContent);
    ok('the note warns that storage is per-browser',
       $(d, '#datanote').textContent.includes('stored in this browser'));
    ok('and warns about Safari eviction', $(d, '#datanote').textContent.includes('Safari'));

    // build something worth backing up
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Olivia', Y - 9);
    addTourn(dom, d, { name: 'Champs', start: `${Y}-11-02` });
    change(dom, $(d, '#tournlist .rwin'), '3');
    ok('data bar updates', /1 kid · 1 tournament · 1 entry/.test($(d, '#dstat').textContent),
       $(d, '#dstat').textContent);

    // export: capture the payload without a real download. The anchor click is
    // stubbed too — jsdom tries to navigate to the blob: URL otherwise.
    let captured = null, filename = null;
    dom.window.URL.createObjectURL = blob => { captured = blob; return 'blob:x'; };
    dom.window.URL.revokeObjectURL = () => {};
    dom.window.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
    click(dom, $(d, '#btn-export'));
    ok('export reports success', $(d, '#datanote').textContent.includes('Saved'),
       $(d, '#datanote').textContent);
    ok('a blob was produced', captured !== null);
    ok('filename is dated', /^tennis-season-\d{4}-\d{2}-\d{2}\.json$/.test(filename || ''), filename);
    ok('blob is json', captured && captured.type === 'application/json', captured && captured.type);

    const text = JSON.stringify(backupOf(dom));
    function backupOf(dm) {
      return { app: 'tennis-season-planner', version: 2, exportedAt: '2026-08-07T00:00:00.000Z',
               state: JSON.parse(dm.window.localStorage.getItem(KEY)) };
    }

    // restore into a fresh browser
    const dom2 = boot();
    const d2 = dom2.window.document;
    await restore(dom2, d2, text);
    click(dom2, $(d2, '#nav-matches'));
    ok('restore brings the kid back', $$(d2, '.kid').length === 1, $$(d2, '.kid').length);
    ok('restore brings the tournament back', $$(d2, '#tournlist .tourn').length === 1, $$(d2, '#tournlist .tourn').length);
    ok('restore brings the result back',
       $(d2, '#tournlist .rwin').value === '3', $(d2, '#tournlist .rwin').value);
    ok('restore reports what it did', $(d2, '#datanote').textContent.includes('Restored'),
       $(d2, '#datanote').textContent);
    ok('restore names the backup date', $(d2, '#datanote').textContent.includes('2026-08-07'),
       $(d2, '#datanote').textContent);
    ok('restored state is persisted', JSON.parse(dom2.window.localStorage.getItem(KEY)).players.length === 1);
  }

  {
    // declining the confirm must change nothing
    const dom = boot();
    const d = dom.window.document;
    const before = dom.window.localStorage.getItem(KEY);
    await restore(dom, d, JSON.stringify({ app: 'tennis-season-planner', state: {
      version: 2, blocks: [], players: [{ id: 'p', name: 'Ghost' }], entries: [], manualMatches: [], trips: [] } }), false);
    ok('cancelling the restore leaves data untouched',
       dom.window.localStorage.getItem(KEY) === before);
    ok('and says so', $(d, '#datanote').textContent.includes('cancelled'), $(d, '#datanote').textContent);
  }

  {
    // an empty planner round-trips rather than being rejected
    const dom = boot();
    const d = dom.window.document;
    await restore(dom, d, JSON.stringify({ app: 'tennis-season-planner', state: {
      version: 2, blocks: [], players: [], entries: [], manualMatches: [], trips: [] } }));
    ok('a backup with no blocks restores as empty', $$(d, '.btab:not(.btab-add)').length === 0,
       $$(d, '.btab:not(.btab-add)').length);
    ok('and does not fall back to the suggested plan', $(d, '#tot').textContent === '0',
       $(d, '#tot').textContent);
  }

  {
    // bad files are refused with a reason, and change nothing
    const cases = [
      ['not json', 'this is not json', 'not valid JSON'],
      ['json but not ours', JSON.stringify({ hello: 'world' }), 'does not look like'],
      ['null', JSON.stringify(null), 'does not contain a plan'],
      ['blocks not an array', JSON.stringify({ state: { blocks: 'nope' } }), 'does not look like'],
    ];
    for (const [label, text, expect] of cases) {
      const dom = boot();
      const d = dom.window.document;
      const before = dom.window.localStorage.getItem(KEY);
      await restore(dom, d, text);
      ok(`${label} -> refused with a reason`, $(d, '#datanote').textContent.includes(expect),
         $(d, '#datanote').textContent);
      ok(`${label} -> data untouched`, dom.window.localStorage.getItem(KEY) === before);
    }
  }

  {
    // a bare state object (no envelope) still restores
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 13);
    const bare = dom.window.localStorage.getItem(KEY);

    const dom2 = boot();
    const d2 = dom2.window.document;
    await restore(dom2, d2, bare);
    click(dom2, $(d2, '#nav-matches'));
    ok('a bare state object restores too', $$(d2, '.kid').length === 1, $$(d2, '.kid').length);
  }
}

group('year calendar');
{
  const HOLIDAYS = {
    verifiedOn: '2026-08-06',
    periods: [
      { name: 'March break', type: 'vacation', start: '2026-03-14', end: '2026-03-22' },
      { name: 'Year-end break', type: 'vacation', start: '2026-11-21', end: '2026-12-31' },
      { name: 'National Day (observed)', type: 'holiday', start: '2026-08-10', end: '2026-08-10' },
      { name: 'bad row', type: 'vacation', start: 'nope', end: '2026-01-01' },
      { name: 'backwards', type: 'vacation', start: '2026-05-05', end: '2026-05-01' },
    ],
  };
  const bootCal = (periods) => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (url) => String(url).includes('sg-school-holidays')
        ? Promise.resolve({ ok: true, status: 200,
            json: () => Promise.resolve(periods === undefined ? HOLIDAYS : periods) })
        : Promise.resolve({ ok: false, status: 404 });
    },
  });
  const settle = () => new Promise(r => setTimeout(r, 40));

  {
    const dom = bootCal();
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-calendar'));
    ok('calendar view shows', $(d, '#view-calendar').classList.contains('on'));
    ok('other views hidden', !$(d, '#view-training').classList.contains('on') &&
                             !$(d, '#view-matches').classList.contains('on'));
    ok('twelve months rendered', $$(d, '.mon').length === 12, $$(d, '.mon').length);
    ok('header retitles', $(d, '#title').textContent === 'Calendar', $(d, '#title').textContent);
    // 3 fixed entries + a grey "Tournament" while there are no kids; kids add one each
    ok('legend rendered', $$(d, '.legend .lg').length === 4, $$(d, '.legend .lg').length);

    // 2026 is the default year here only if today is 2026; drive it explicitly
    while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
    ok('year navigation works', $(d, '#cal-year').textContent === '2026');

    // March break 14-22 Mar = 9 days, year-end 21 Nov - 31 Dec = 41 days
    ok('school holidays shaded', $$(d, '.cell.vac').length === 9 + 41,
       $$(d, '.cell.vac').length);
    ok('public holiday shaded separately', $$(d, '.cell.hol').length === 1,
       $$(d, '.cell.hol').length);
    ok('malformed holiday rows dropped', !$(d, '#holidaylist').textContent.includes('bad row'));
    ok('backwards date range dropped', !$(d, '#holidaylist').textContent.includes('backwards'));

    // default training block 21 Nov - 4 Dec = 14 days
    ok('training block underlined on the calendar', $$(d, '.cell.blk').length === 14,
       $$(d, '.cell.blk').length);

    ok('holiday list sorted longest first',
       $$(d, '.holrow')[0].textContent.includes('Year-end'), $$(d, '.holrow')[0].textContent);
    ok('holiday length shown', $$(d, '.holrow')[0].textContent.includes('41 days'),
       $$(d, '.holrow')[0].textContent);
    ok('source note shown', $(d, '#holnote').textContent.includes('MOE'), $(d, '#holnote').textContent);
    ok('header counts holiday days', $(d, '#ondays').textContent === '50', $(d, '#ondays').textContent);
    ok('header counts blocks in year', $(d, '#restdays').textContent === '1', $(d, '#restdays').textContent);
  }

  {
    // tournaments appear on the calendar, and light up once someone is entered
    const dom = bootCal();
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Mia');
    addTourn(dom, d, { name: 'Champs', start: '2026-04-10', end: '2026-04-12' });
    click(dom, $(d, '#nav-calendar'));
    while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
    ok('tournament days marked', $$(d, '.cell.ev').length === 3, $$(d, '.cell.ev').length);
    ok('day carries a tooltip', $(d, '.cell.ev').getAttribute('title').includes('Champs'),
       $(d, '.cell.ev').getAttribute('title'));

    // Mia has no birth year, so the age rule puts her on it — and being on it
    // is the whole of what "entered" ever meant.
    ok('a tournament a child is on is highlighted', $$(d, '.cell.ev.ent').length === 3,
       $$(d, '.cell.ev.ent').length);
    ok('the kid now has a dot on those days',
       $$(d, '.cell.ev .dots i:not(.none)').length === 3,
       $$(d, '.cell.ev .dots i:not(.none)').length);
    ok('tooltip names who is playing',
       $(d, '.cell.ev').getAttribute('title').includes('Playing: Mia'),
       $(d, '.cell.ev').getAttribute('title'));

    // a tournament inside a school holiday is flagged in the holiday list
    click(dom, $(d, '#nav-matches'));
    addTourn(dom, d, { name: 'In the break', start: '2026-03-16' });
    click(dom, $(d, '#nav-calendar'));
    while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
    const march = $$(d, '.holrow').find(r => r.textContent.includes('March break'));
    ok('holiday row reports tournaments inside it', march.textContent.includes('1 tournament inside'),
       march.textContent);
    const yearEnd = $$(d, '.holrow').find(r => r.textContent.includes('Year-end'));
    ok('a clear holiday says so', yearEnd.textContent.includes('clear'), yearEnd.textContent);
  }

  {
    // per-kid dots: two kids, different tournaments
    const dom = bootCal();
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Mia');
    addKid(dom, d, 'Leo');
    // Everyone changes nothing with two kids, so this is all done on Mia's tab.
    // Neither child has a birth year, so every tournament shows on either tab.
    click(dom, $$(d, '#whofilter button[data-who]')[1]);
    addTourn(dom, d, { name: 'Both go', start: '2026-04-10' });
    addTourn(dom, d, { name: 'Only Mia', start: '2026-04-20' });
    addTourn(dom, d, { name: 'Nobody', start: '2026-04-25' });

    // Both start on all three, neither having a birth year. Who is playing what
    // is set on Setup, so the trimming is done there.
    goSetup(dom, d);
    const rowChips = i => $$(d, '#setuplist .tourn')[i].querySelectorAll('.forpick');
    click(dom, rowChips(1)[1]);           // Leo off "Only Mia"
    click(dom, rowChips(2)[0]);           // and both off "Nobody"
    click(dom, rowChips(2)[1]);

    click(dom, $(d, '#nav-calendar'));
    while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
    const cells = $$(d, '.cell.ev');
    // Nobody on it is nobody's season — the same rule as the Tournaments tab.
    ok('two tournament days: the one nobody is on is not drawn', cells.length === 2, cells.length);
    ok('the shared day shows two kid dots',
       cells[0].querySelectorAll('.dots i:not(.none)').length === 2,
       cells[0].querySelectorAll('.dots i').length);
    ok('the solo day shows one kid dot',
       cells[1].querySelectorAll('.dots i:not(.none)').length === 1,
       cells[1].querySelectorAll('.dots i').length);
    ok('no grey dot anywhere', !$(d, '.dots i.none'));
    ok('the day nobody is going to is plain',
       !$$(d, '.cell').some(c => (c.getAttribute('title') || '').includes('Nobody')));
    ok('a kid taken off gets no dot', cells[1].querySelectorAll('.dots i').length === 1 &&
       cells[1].getAttribute('title').includes('Playing: Mia') &&
       !cells[1].getAttribute('title').includes('Leo'), cells[1].getAttribute('title'));
    ok('kid dots use each kid colour',
       cells[0].querySelectorAll('.dots i')[0].getAttribute('style') !==
       cells[0].querySelectorAll('.dots i')[1].getAttribute('style'));
    ok('legend lists both kids plus the fixed entries, and no grey dot',
       $$(d, '.legend .lg').length === 5 && !$(d, '.legend .kd.none'), $$(d, '.legend .lg').length);
    ok('legend names the kids', $(d, '.legend').textContent.includes('Mia') &&
       $(d, '.legend').textContent.includes('Leo'));

    // training block still visible alongside
    ok('training block days still marked', $$(d, '.cell.blk').length === 14,
       $$(d, '.cell.blk').length);

    // and a tournament nobody is on does not make a holiday look busy
    addTourn(dom, d, { name: 'In the break', start: '2026-03-16' });
    goSetup(dom, d);
    const breakRow = () => $$(d, '#setuplist .tourn').find(r => r.textContent.includes('In the break'));
    breakRow().querySelectorAll('.forpick').forEach(b => { if (b.classList.contains('on')) click(dom, b); });
    click(dom, $(d, '#nav-calendar'));
    while ($(d, '#cal-year').textContent !== '2026') click(dom, $(d, '#cal-prev'));
    const march = $$(d, '.holrow').find(r => r.textContent.includes('March break'));
    ok('a holiday holding only a tournament nobody is on reads clear',
       march.textContent.includes('clear'), march.textContent);
  }

  {
    // a year with no data must not break
    const dom = bootCal();
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-calendar'));
    for (let i = 0; i < 12; i++) click(dom, $(d, '#cal-next'));
    ok('a far year still renders 12 months', $$(d, '.mon').length === 12);
    ok('and says there are no holidays on file',
       $(d, '#holidaylist').textContent.includes('No school holidays on file'),
       $(d, '#holidaylist').textContent.slice(0, 60));
  }

  {
    // holidays file missing entirely
    const dom = new JSDOM(SRC, {
      runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
      beforeParse(window) { window.fetch = () => Promise.resolve({ ok: false, status: 404 }); },
    });
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-calendar'));
    ok('calendar still renders with no holiday file', $$(d, '.mon').length === 12);
    ok('and says the file could not be read',
       $(d, '#holnote').textContent.includes('could not be read'), $(d, '#holnote').textContent);
  }

  {
    // malformed holiday payload
    const dom = bootCal({ periods: 'not an array' });
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-calendar'));
    ok('a malformed holiday file does not break the calendar', $$(d, '.mon').length === 12);
  }
}

group('tournament rewards');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;                       // definitely finished, whenever this runs
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const rewLine = (d, t) => {
    const el = rowNamed(d, t).querySelector('.trew');
    return el ? el.textContent.replace('Only here', '') : '';
  };
  const isException = (d, t) => rowNamed(d, t).querySelector('[data-rew]').classList.contains('set');
  const openRew = (dom, d, t) => click(dom, rowNamed(d, t).querySelector('[data-rew]'));
  // the standard scheme, up in its own box
  const kidRow = (d, kid) =>
    [...$$(d, '.rewkid')].find(r => r.textContent.trim().startsWith(kid));
  const kidLine = (d, kid) => {
    const el = kidRow(d, kid).querySelector('.rkline');
    return el ? el.textContent : '';
  };
  const openKidRew = (dom, d, kid) => click(dom, kidRow(d, kid).querySelector('button'));
  const saveRew = (dom, d, o = {}) => {
    for (const [id, v] of Object.entries({
      'r-win': o.win, 'r-p1': o.p1, 'r-p2': o.p2,
      'r-p3': o.p3, 'r-imp': o.imp,
    })) input(dom, $(d, '#' + id), v ?? '');
    click(dom, $(d, '#r-ok'));
  };
  const resRow = (d, t, kid) =>
    [...rowNamed(d, t).querySelectorAll('.res')].find(r => r.textContent.trim().startsWith(kid));
  const setRes = (dom, d, t, kid, field, v) =>
    change(dom, resRow(d, t, kid).querySelector(field === 'wins' ? '.rwin' : '.rpl'), v);
  const paid = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rpay');
    return el ? el.textContent : null;
  };
  const why = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rwhy');
    return el ? el.textContent : '';
  };
  // Two red ball events, the same scheme on each: $5 a win, 1st $50, 2nd $30,
  // and $5 for beating the previous count.
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 9);
    addTourn(dom, d, { name: 'U10 Red Ball Series One', start: `${PAST}-03-01` });
    addTourn(dom, d, { name: 'U10 Red Ball Series Two', start: `${PAST}-06-01` });
    return { dom, d };
  };
  // Being on a tournament is what says a child is playing it, and the age rule
  // has already put them on these — so there is nothing left to enter. The
  // helper stays as the place that would say otherwise if that changed.
  const enter = () => {};

  {
    const { dom, d } = setup();
    ok('a tournament with no scheme of its own is not marked as an exception',
       !isException(d, 'Series One'));
    ok('and shows no rewards line', rewLine(d, 'Series One') === '');
    // How a child did is worth recording whether or not it pays, so the boxes
    // follow the list and only the money follows the scheme.
    ok('but result boxes all the same', !!rowNamed(d, 'Series One').querySelector('.results'));
    ok('saying nothing about money',
       !rowNamed(d, 'Series One').querySelector('.rpay') &&
       !rowNamed(d, 'Series One').textContent.includes('No result yet'));

    openRew(dom, d, 'Series One');
    ok('the dialog says it is for this tournament alone',
       $(d, '#r-title').textContent === 'Rewards, only here — U10 Red Ball Series One',
       $(d, '#r-title').textContent);
    saveRew(dom, d, { win: 5, p1: 50, p2: 30, imp: 5 });

    ok('the rewards line reads the whole scheme',
       rewLine(d, 'Series One') ===
         '$5 a win · 1st $50 · 2nd $30 · $5 for beating last count',
       rewLine(d, 'Series One'));
    ok('the row is now marked as an exception', isException(d, 'Series One'));
    ok('the scheme is saved under the match id',
       saved(dom).rewards[saved(dom).manualMatches.find(m => m.name.includes('One')).id].perWin === 5,
       JSON.stringify(saved(dom).rewards));
    ok('a scheme on one tournament does not leak onto the other',
       rewLine(d, 'Series Two') === '', rewLine(d, 'Series Two'));

    // once it pays, a box with nothing in it is money not worked out yet
    ok('the kid on it has a result box', !!resRow(d, 'Series One', 'Ian'));
    ok('and it says there is no result yet',
       !!resRow(d, 'Series One', 'Ian').querySelector('.rtodo'));

    setRes(dom, d, 'Series One', 'Ian', 'wins', '3');
    setRes(dom, d, 'Series One', 'Ian', 'place', '4');
    ok('three wins at $5, and 4th pays nothing', paid(d, 'Series One', 'Ian') === '$15',
       paid(d, 'Series One', 'Ian'));
    ok('the sum is shown in full', why(d, 'Series One', 'Ian') === '3 wins $15',
       why(d, 'Series One', 'Ian'));
    ok('no bonus with nothing earlier to beat',
       !why(d, 'Series One', 'Ian').includes('beat'), why(d, 'Series One', 'Ian'));
    ok('the result rides on the entry',
       saved(dom).entries[0].wins === 3 && saved(dom).entries[0].place === 4,
       JSON.stringify(saved(dom).entries[0]));

    // the second event: more wins than last time earns the bonus
    openRew(dom, d, 'Series Two');
    saveRew(dom, d, { win: 5, p1: 50, p2: 30, imp: 5 });
    enter(dom, d, 'Series Two');
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '4');
    setRes(dom, d, 'Series Two', 'Ian', 'place', '2');
    ok('four wins, 2nd place and one more win than last time pays $55',
       paid(d, 'Series Two', 'Ian') === '$55', paid(d, 'Series Two', 'Ian'));
    ok('and says which count was beaten',
       why(d, 'Series Two', 'Ian') === '4 wins $20 · 2nd $30 · beat 3 $5',
       why(d, 'Series Two', 'Ian'));

    setRes(dom, d, 'Series Two', 'Ian', 'wins', '3');
    ok('matching the last count is not beating it',
       paid(d, 'Series Two', 'Ian') === '$45', paid(d, 'Series Two', 'Ian'));
    setRes(dom, d, 'Series Two', 'Ian', 'place', '1');
    ok('first place pays the top prize', paid(d, 'Series Two', 'Ian') === '$65',
       paid(d, 'Series Two', 'Ian'));

    // zero is a result, not a blank
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '0');
    setRes(dom, d, 'Series Two', 'Ian', 'place', '');
    ok('nought wins still counts as a result', paid(d, 'Series Two', 'Ian') === '$0',
       paid(d, 'Series Two', 'Ian'));
    ok('and a blank place is stored as absent, not as zero',
       !('place' in saved(dom).entries.find(e => e.wins === 0)),
       JSON.stringify(saved(dom).entries));

    // the season checks
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '4');
    setRes(dom, d, 'Series Two', 'Ian', 'place', '2');
    ok('the summary totals what was earned',
       $(d, '#sumrows').textContent.includes('$70') &&
       $(d, '#sumrows').textContent.includes('2 results'),
       $(d, '#sumrows').textContent);
  }

  {
    // a finished paying tournament with nobody's result on it
    const { dom, d } = setup();
    openRew(dom, d, 'Series One');
    saveRew(dom, d, { win: 5 });
    enter(dom, d, 'Series One');
    ok('a finished tournament with no result is chased',
       $(d, '#mnotes').textContent.includes('Results not in') &&
       $(d, '#mnotes').textContent.includes('Ian at U10 Red Ball Series One'),
       $(d, '#mnotes').textContent);
    setRes(dom, d, 'Series One', 'Ian', 'wins', '2');
    ok('and stops once the result is in',
       !$(d, '#mnotes').textContent.includes('Results not in'), $(d, '#mnotes').textContent);
  }

  {
    // clearing, deleting, and what survives a reload
    const { dom, d } = setup();
    openRew(dom, d, 'Series One');
    saveRew(dom, d, { win: 5, p1: 50 });
    openRew(dom, d, 'Series One');
    ok('the dialog opens on what was saved',
       $(d, '#r-win').value === '5' && $(d, '#r-p1').value === '50' && $(d, '#r-p2').value === '',
       [$(d, '#r-win').value, $(d, '#r-p1').value, $(d, '#r-p2').value].join(','));
    click(dom, $(d, '#r-cancel'));
    ok('cancel changes nothing', rewLine(d, 'Series One') === '$5 a win · 1st $50',
       rewLine(d, 'Series One'));

    openRew(dom, d, 'Series One');
    click(dom, $(d, '#r-clear'));
    ok('clear drops the line', rewLine(d, 'Series One') === '');
    ok('and the row is no longer an exception', !isException(d, 'Series One'));

    openRew(dom, d, 'Series Two');
    saveRew(dom, d, { win: 5 });
    const two = saved(dom).manualMatches.find(m => m.name.includes('Two')).id;
    dom.window.confirm = () => true;
    // Deleting is setting up, so the × is on the Setup list.
    click(dom, $$(d, '#setuplist .tourn').find(r => r.textContent.includes('Series Two'))
                 .querySelector('.tdel'));
    ok('deleting a tournament takes its scheme with it', !(two in saved(dom).rewards),
       JSON.stringify(saved(dom).rewards));
  }

  {
    // a scheme and a result survive a reload
    const { dom, d } = setup();
    openRew(dom, d, 'Series One');
    saveRew(dom, d, { win: 5, p2: 30 });
    enter(dom, d, 'Series One');
    setRes(dom, d, 'Series One', 'Ian', 'wins', '6');
    const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('the scheme comes back', rewLine(d2, 'Series One') === '$5 a win · 2nd $30',
       rewLine(d2, 'Series One'));
    ok('and so does the result', paid(d2, 'Series One', 'Ian') === '$30',
       paid(d2, 'Series One', 'Ian'));
  }

  {
    // rubbish in the stored state must not reach the page
    const { dom } = setup();
    const seed = saved(dom);
    const one = seed.manualMatches.find(m => m.name.includes('One')).id;
    seed.rewards = { [one]: { perWin: -5, places: ['x', 1e9, 30], improve: 'lots', note: 42 } };
    seed.entries = [{ matchId: one, playerId: seed.players[0].id, status: 'entered',
                      wins: 900, place: 0 }];
    const dom2 = boot({ [KEY]: JSON.stringify(seed) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('impossible money is dropped', rewLine(d2, 'Series One') === '3rd $30',
       rewLine(d2, 'Series One'));
    ok('an out-of-range result is dropped',
       !!resRow(d2, 'Series One', 'Ian').querySelector('.rtodo'),
       resRow(d2, 'Series One', 'Ian').textContent);

    // a scheme carries figures and nothing else now: a stored note is dropped
    // on the way in rather than shown, so there is no text to escape either
    const dom3 = boot({ [KEY]: JSON.stringify({ ...seed,
      rewards: { [one]: { perWin: 5, note: '<img src=x onerror=alert(1)>' } } }) });
    const d3 = dom3.window.document;
    click(dom3, $(d3, '#nav-matches'));
    ok('a note left on an old scheme is not stored',
       !JSON.stringify(saved(dom3).rewards).includes('img'),
       JSON.stringify(saved(dom3).rewards));
    ok('nor shown, nor rendered',
       !rowNamed(d3, 'Series One').querySelector('img') &&
       rewLine(d3, 'Series One') === '$5 a win', rewLine(d3, 'Series One'));
  }
}

group('rewards belong to the shape of the draw');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const rewLine = (d, t) => {
    const el = rowNamed(d, t).querySelector('.trew');
    return el ? el.textContent.replace('Only here', '') : '';
  };
  const isException = (d, t) => rowNamed(d, t).querySelector('[data-rew]').classList.contains('set');
  const tagRow = (d, tag) => $$(d, '.rewkid').find(r => r.textContent.trim().startsWith(tag));
  const tagLine = (d, tag) => {
    const el = tagRow(d, tag).querySelector('.rkline');
    return el ? el.textContent : '';
  };
  const fillRew = (dom, d, o) => {
    for (const [id, v] of Object.entries({
      'r-win': o.win, 'r-p1': o.p1, 'r-p2': o.p2,
      'r-p3': o.p3, 'r-imp': o.imp,
    })) input(dom, $(d, '#' + id), v ?? '');
    click(dom, $(d, '#r-ok'));
  };
  // A tournament says which shape of draw it is, and that is what joins it to a
  // scheme. It is part of what a tournament is, so it is chosen on Setup.
  const tagIt = (dom, d, t, tag) => {
    const back = $(d, '#view-matches').classList.contains('on');
    goSetup(dom, d);
    loadAllYears(dom, d);
    change(dom, $$(d, '#setuplist .tourn').find(r => r.textContent.includes(t))
                  .querySelector('[data-tag]'), tag);
    if (back) click(dom, $(d, '#nav-matches'));
  };
  // What the season says the draw is, which is read-only where the season is read
  const drawOf = (d, t) => {
    const el = rowNamed(d, t).querySelector('.tdraw');
    return el ? el.textContent : '';
  };
  const setupTags = d => $$(d, '#setuplist .ttag.set').length;
  const drawSel = (d, t) => $$(d, '#setuplist .tourn')
    .find(r => r.textContent.includes(t)).querySelector('[data-tag]');
  // Writing the scheme a tag is filed under. Adding one and editing one are the
  // same dialog, told apart by whether the tag is already on the page.
  const setTagRew = (dom, d, tag, o) => {
    const row = tagRow(d, tag);
    click(dom, row ? row.querySelector('button') : $(d, '.rewadd button'));
    input(dom, $(d, '#r-tag'), tag);
    fillRew(dom, d, o);
  };
  // Everyone changes nothing, so every edit below goes through a child's tab.
  const tabTo = (dom, d, kid) => {
    const t = $$(d, '#whofilter button[data-who]')
      .find(b => b.textContent.trim().startsWith(kid));
    if (t) click(dom, t);
  };
  const tabAll = (dom, d) => {
    const t = $$(d, '#whofilter button[data-who]')[0];
    if (t) click(dom, t);
  };

  const setMatchRew = (dom, d, t, o, kid) => {
    tabTo(dom, d, kid || 'Ian');
    click(dom, rowNamed(d, t).querySelector('[data-rew]'));
    fillRew(dom, d, o);
  };
  const resRow = (d, t, kid) => {
    const box = rowNamed(d, t).querySelector('.results');
    return box ? [...box.querySelectorAll('.res')].find(r => r.textContent.trim().startsWith(kid)) : null;
  };
  const setRes = (dom, d, t, kid, field, v) => {
    tabTo(dom, d, kid);
    change(dom, resRow(d, t, kid).querySelector(field === 'wins' ? '.rwin' : '.rpl'), v);
  };
  const paid = (d, t, kid, dom2) => {
    if (dom2) tabTo(dom2, d, kid);
    const r = resRow(d, t, kid);
    const el = r && r.querySelector('.rpay');
    return el ? el.textContent : null;
  };
  // Being on a tournament is what says a child is playing it, and the age rule
  // has already put them on these — so there is nothing left to enter. The
  // helper stays as the place that would say otherwise if that changed.
  const enter = (dom, d, t, i) => tabTo(dom, d, i === 0 ? 'Ian' : 'Olivia');
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 9);
    addKid(dom, d, 'Olivia', Y - 9);
    // Everyone changes nothing with two kids, so the setup goes in on a tab
    // and comes back to Everyone, which is where the view opens.
    click(dom, $$(d, '#whofilter button[data-who]')[1]);
    addTourn(dom, d, { name: 'U10 Red Ball Series One', start: `${PAST}-11-14` });
    addTourn(dom, d, { name: 'U10 Red Ball Series Two', start: `${Y}-03-07` });
    // Both are group draws, which is what joins them to a scheme.
    tagIt(dom, d, 'Series One', 'Group');
    tagIt(dom, d, 'Series Two', 'Group');
    click(dom, $$(d, '#whofilter button[data-who]')[0]);
    return { dom, d };
  };

  {
    const { dom, d } = setup();
    ok('a tag in use gets a line in the rewards box, whoever plays it',
       $$(d, '.rewkid .rknm').map(e => e.textContent).join() === 'Group',
       $$(d, '.rewkid .rknm').map(e => e.textContent).join());
    ok('and starts with no scheme behind it',
       tagRow(d, 'Group').textContent.includes('no scheme yet'),
       tagRow(d, 'Group').textContent);
    ok('it says how many tournaments carry it',
       tagRow(d, 'Group').textContent.includes('2 tournaments'),
       tagRow(d, 'Group').textContent);

    setTagRew(dom, d, 'Group', { win: 5, p1: 50, p2: 30, imp: 5 });
    ok('the scheme is listed once, up in the box',
       tagLine(d, 'Group') === '$5 a win · 1st $50 · 2nd $30 · $5 for beating last count',
       tagLine(d, 'Group'));
    ok('and is stored under its tag, on no child and no tournament',
       saved(dom).schemes.Group.perWin === 5 &&
       Object.keys(saved(dom).rewards).length === 0 &&
       !('rewards' in saved(dom).players[0]),
       JSON.stringify(saved(dom).schemes));
    ok('no tournament repeats it',
       rewLine(d, 'Series One') === '' && rewLine(d, 'Series Two') === '');
    // the Rewards button on a row is a child's business, so it wants a tab
    tabTo(dom, d, 'Ian');
    ok('and none is marked an exception',
       !isException(d, 'Series One') && !isException(d, 'Series Two'));

    // one scheme, and it pays whoever is playing
    ok('the child on it gets result boxes', !!resRow(d, 'Series One', 'Ian'));
    tabTo(dom, d, 'Olivia');
    ok('and so does the other one', !!resRow(d, 'Series One', 'Olivia'));
    setRes(dom, d, 'Series One', 'Ian', 'wins', '3');
    setRes(dom, d, 'Series One', 'Olivia', 'wins', '3');
    tabAll(dom, d);
    ok('the tag is what pays, and pays them both alike',
       paid(d, 'Series One', 'Ian') === '$15' && paid(d, 'Series One', 'Olivia') === '$15',
       [paid(d, 'Series One', 'Ian'), paid(d, 'Series One', 'Olivia')].join(' / '));
    ok('with nobody filtered for it still shows, and is still editable',
       resRow(d, 'Series One', 'Ian').textContent.includes('$15') &&
       !!resRow(d, 'Series One', 'Ian').querySelector('input'),
       resRow(d, 'Series One', 'Ian').textContent);

    // an untagged tournament joins no scheme, and so pays nothing
    tagIt(dom, d, 'Series Two', '');
    tabTo(dom, d, 'Ian');
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '3');
    ok('taking the tag off a tournament stops it paying',
       paid(d, 'Series Two', 'Ian') === null, paid(d, 'Series Two', 'Ian'));
    ok('and the other one is untouched', paid(d, 'Series One', 'Ian') === '$15',
       paid(d, 'Series One', 'Ian'));
  }

  {
    // one child, two shapes of draw — the thing a scheme per child could not do
    const { dom, d } = setup();
    setTagRew(dom, d, 'Group', { win: 5 });
    tagIt(dom, d, 'Series Two', 'Knockout');
    click(dom, $(d, '.rewadd button'));
    input(dom, $(d, '#r-tag'), 'Knockout');
    click(dom, $(d, '#r-kind-knockout'));
    input(dom, $(d, '#r-win'), '20');
    input(dom, $(d, '#r-init'), '20');
    click(dom, $(d, '#r-ok'));

    ok('both schemes stand side by side',
       $$(d, '.rewkid .rknm').map(e => e.textContent).sort().join() === 'Group,Knockout',
       $$(d, '.rewkid .rknm').map(e => e.textContent).join());
    tabTo(dom, d, 'Ian');
    setRes(dom, d, 'Series One', 'Ian', 'wins', '3');
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '3');
    ok('the same child is paid by the group scheme on a group draw',
       paid(d, 'Series One', 'Ian') === '$15', paid(d, 'Series One', 'Ian'));
    ok('and by the knockout scheme on a knockout',
       paid(d, 'Series Two', 'Ian') === '$80', paid(d, 'Series Two', 'Ian'));
  }

  {
    // one tournament paying differently
    const { dom, d } = setup();
    setTagRew(dom, d, 'Group', { win: 5, imp: 5 });
    setRes(dom, d, 'Series One', 'Ian', 'wins', '3');

    setMatchRew(dom, d, 'Series Two', { win: 10 });
    ok('an exception shows on its row only', rewLine(d, 'Series Two') === '$10 a win',
       rewLine(d, 'Series Two'));
    ok('and is badged as such', isException(d, 'Series Two'));
    ok('the other tournament is untouched', rewLine(d, 'Series One') === '');
    ok('the tag’s own line is unchanged',
       tagLine(d, 'Group') === '$5 a win · $5 for beating last count', tagLine(d, 'Group'));
    setRes(dom, d, 'Series Two', 'Ian', 'wins', '4');
    ok('the exception is what pays, bonus and all',
       paid(d, 'Series Two', 'Ian') === '$40', paid(d, 'Series Two', 'Ian'));

    // and back to the standard
    click(dom, rowNamed(d, 'Series Two').querySelector('[data-rew]'));
    ok('the button offers the tag’s scheme back',
       $(d, '#r-clear').textContent === 'Use the tag’s', $(d, '#r-clear').textContent);
    ok('and the dialog says it is for this tournament alone',
       $(d, '#r-title').textContent.startsWith('Rewards, only here'), $(d, '#r-title').textContent);
    click(dom, $(d, '#r-clear'));
    ok('the exception goes', rewLine(d, 'Series Two') === '' && !isException(d, 'Series Two'));
    ok('and the tag pays again, bonus included',
       paid(d, 'Series Two', 'Ian') === '$25', paid(d, 'Series Two', 'Ian'));

    // an empty exception means this one pays nothing
    setMatchRew(dom, d, 'Series Two', {});
    ok('an emptied tournament pays nothing at all', paid(d, 'Series Two', 'Ian') === null,
       paid(d, 'Series Two', 'Ian'));
    ok('though what he did there is still on the row', !!resRow(d, 'Series Two', 'Ian'));
    ok('and the tag still pays everywhere else',
       paid(d, 'Series One', 'Ian') === '$15', paid(d, 'Series One', 'Ian'));
  }

  {
    // deleting a scheme, and what survives a reload
    const { dom, d } = setup();
    setTagRew(dom, d, 'Group', { win: 5, p2: 30 });
    setRes(dom, d, 'Series One', 'Ian', 'wins', '6');

    const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('the scheme comes back', tagLine(d2, 'Group') === '$5 a win · 2nd $30',
       tagLine(d2, 'Group'));
    ok('and the tags with it', (goSetup(dom2, d2), loadAllYears(dom2, d2), setupTags(d2) === 2), setupTags(d2));
    ok('and it still pays', paid(d2, 'Series One', 'Ian') === '$30',
       paid(d2, 'Series One', 'Ian'));

    click(dom2, tagRow(d2, 'Group').querySelector('button'));
    ok('a scheme’s own dialog offers to delete it',
       $(d2, '#r-clear').textContent === 'Delete', $(d2, '#r-clear').textContent);
    click(dom2, $(d2, '#r-clear'));
    ok('deleting it stops everything carrying the tag paying',
       tagRow(d2, 'Group').textContent.includes('no scheme yet') &&
       paid(d2, 'Series One', 'Ian') === null, tagRow(d2, 'Group').textContent);
    ok('the tournaments keep the tag, ready for a scheme written again',
       (goSetup(dom2, d2), loadAllYears(dom2, d2), setupTags(d2) === 2), setupTags(d2));
    click(dom2, $(d2, '#nav-matches'));
    tabTo(dom2, d2, 'Ian');   // the boxes are his, so they want his tab
    ok('and the six wins he recorded are untouched',
       resRow(d2, 'Series One', 'Ian').querySelector('.rwin').value === '6',
       resRow(d2, 'Series One', 'Ian')?.querySelector('.rwin').value);
  }

  {
    // two children on one draw: one bargain, two purses
    const { dom, d } = setup();
    setTagRew(dom, d, 'Group', { win: 5, p1: 20 });
    setRes(dom, d, 'Series One', 'Ian', 'wins', '4');
    setRes(dom, d, 'Series One', 'Olivia', 'wins', '4');
    setRes(dom, d, 'Series One', 'Olivia', 'place', '1');
    tabAll(dom, d);   // Everyone is where both purses are read side by side
    ok('the same terms pay them both, and the placing tells them apart',
       paid(d, 'Series One', 'Ian') === '$20' && paid(d, 'Series One', 'Olivia') === '$40',
       [paid(d, 'Series One', 'Ian'), paid(d, 'Series One', 'Olivia')].join(' / '));
    const sums = [...$$(d, '#sumrows .sumrow')].map(r => r.textContent);
    ok('and the summary keeps the two purses apart',
       sums.some(t => t.startsWith('Ian') && t.includes('$20')) &&
       sums.some(t => t.startsWith('Olivia') && t.includes('$40')), sums.join(' | '));
    ok('the pooled figure is nowhere on the page',
       !$(d, '#summarybox').textContent.includes('$60'), $(d, '#summarybox').textContent);
  }

  {
    // rubbish under a tag must not reach the page
    const { dom } = setup();
    const seed = saved(dom);
    seed.schemes = { Group: { perWin: 'five', places: 'nope', improve: -1, note: {} } };
    const dom2 = boot({ [KEY]: JSON.stringify(seed) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('a broken scheme reads as none at all',
       tagRow(d2, 'Group').textContent.includes('no scheme yet'),
       tagRow(d2, 'Group').textContent);
  }

  {
    // a plan written when a scheme belonged to a child
    const { dom } = setup();
    const seed = saved(dom);
    delete seed.schemes;
    delete seed.matchTag;
    seed.players[0].rewards =
      { kind: 'group', perWin: 5, places: [50], improve: 0, bestEver: 0, note: '' };
    const dom2 = boot({ [KEY]: JSON.stringify(seed) });
    const d2 = dom2.window.document;
    click(dom2, $(d2, '#nav-matches'));
    ok('the child’s old standard becomes the scheme for its shape',
       saved(dom2).schemes.Group.perWin === 5, JSON.stringify(saved(dom2).schemes));
    ok('and every tournament it was paying takes that shape as its tag',
       (goSetup(dom2, d2), loadAllYears(dom2, d2), setupTags(d2) === 2), setupTags(d2));
    click(dom2, $(d2, '#nav-matches'));
    ok('so the same afternoons go on paying the same money',
       (click(dom2, $$(d2, '#whofilter button[data-who]')[1]),
        change(dom2, resRow(d2, 'Series One', 'Ian').querySelector('.rwin'), '3'),
        paid(d2, 'Series One', 'Ian') === '$15'),
       paid(d2, 'Series One', 'Ian'));
    ok('and nothing is left on the child', !('rewards' in saved(dom2).players[0]),
       JSON.stringify(saved(dom2).players[0]));
  }
}

group('a group draw and a knockout draw pay for different things');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const rewLine = (d, t) => {
    const el = rowNamed(d, t).querySelector('.trew');
    return el ? el.textContent.replace('Only here', '') : '';
  };
  const openRew = (dom, d, t) => click(dom, rowNamed(d, t).querySelector('[data-rew]'));
  const pick = (dom, d, kind) => click(dom, $(d, '#r-kind-' + kind));
  const on = (d, kind) => $(d, '#r-kind-' + kind).getAttribute('aria-checked') === 'true';
  const shows = (d, row) => !$(d, '#r-row-' + row).hidden;
  // The type is chosen first, because choosing it empties the line the other
  // shape owns — which is exactly what a parent filling this in would do.
  const saveRew = (dom, d, kind, o = {}) => {
    pick(dom, d, kind);
    for (const [id, v] of Object.entries({
      'r-init': o.init, 'r-win': o.win, 'r-qf': o.qf, 'r-p1': o.p1,
      'r-p2': o.p2, 'r-p3': o.p3, 'r-p4': o.p4, 'r-imp': o.imp,
      'r-best': o.best,
    })) input(dom, $(d, '#' + id), v ?? '');
    click(dom, $(d, '#r-ok'));
  };
  const resRow = (d, t, kid) =>
    [...rowNamed(d, t).querySelectorAll('.res')].find(r => r.textContent.trim().startsWith(kid));
  const setRes = (dom, d, t, kid, field, v) =>
    change(dom, resRow(d, t, kid).querySelector(field === 'wins' ? '.rwin' : '.rpl'), v);
  const paid = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rpay');
    return el ? el.textContent : null;
  };
  const why = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rwhy');
    return el ? el.textContent : '';
  };
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 9);
    addTourn(dom, d, { name: 'Autumn Cup', start: `${PAST}-03-01` });
    return { dom, d };
  };
  // Being on a tournament is what says a child is playing it, and the age rule
  // has already put them on these — so there is nothing left to enter. The
  // helper stays as the place that would say otherwise if that changed.
  const enter = () => {};
  const schemeOf = dom => Object.values(saved(dom).rewards)[0];

  {
    // the shape is asked for before any figure is
    const { dom, d } = setup();
    openRew(dom, d, 'Autumn Cup');
    ok('the dialog opens on a group draw', on(d, 'group') && !on(d, 'knockout'));
    ok('which is the shape with a third place', shows(d, 'p3'));
    ok('and no quarterfinal rung', !shows(d, 'qf'));
    ok('its win line is priced per match', $(d, '#r-winlab').textContent === 'Per win',
       $(d, '#r-winlab').textContent);

    pick(dom, d, 'knockout');
    ok('picking knockout moves the mark', on(d, 'knockout') && !on(d, 'group'));
    ok('a quarterfinal rung appears', shows(d, 'qf'));
    ok('and money for turning up at all', shows(d, 'init'));
    ok('and the third and fourth places go, because a knockout has neither',
       !shows(d, 'p3') && !shows(d, 'p4'));
    ok('its win line is priced per round', $(d, '#r-winlab').textContent === 'Per round',
       $(d, '#r-winlab').textContent);
    ok('both improvement lines stand whatever the shape is',
       shows(d, 'imp') && shows(d, 'best'));
    ok('and it offers its own figures to start from',
       ['init', 'win', 'qf', 'p2', 'p1', 'imp', 'best']
         .map(k => $(d, '#r-' + k).placeholder).join() === '20,20,50,80,100,15,20',
       ['init', 'win', 'qf', 'p2', 'p1', 'imp', 'best']
         .map(k => $(d, '#r-' + k).placeholder).join());
    ok('the ladder is drawn bottom up', $(d, '#r-rows').classList.contains('ko'));

    pick(dom, d, 'group');
    ok('back on a group the podium runs to fourth', shows(d, 'p3') && shows(d, 'p4'));
    ok('with the starting money gone with it', !shows(d, 'init'));
    ok('and the group figures back', $(d, '#r-win').placeholder === '5',
       $(d, '#r-win').placeholder);
  }

  {
    // switching shape must not cost the parent what they already typed
    const { dom, d } = setup();
    openRew(dom, d, 'Autumn Cup');
    input(dom, $(d, '#r-p1'), '60');
    input(dom, $(d, '#r-p3'), '10');
    input(dom, $(d, '#r-p4'), '5');
    input(dom, $(d, '#r-best'), '25');
    pick(dom, d, 'knockout');
    ok('a line both shapes share keeps what was typed', $(d, '#r-p1').value === '60',
       $(d, '#r-p1').value);
    ok('and so does an improvement line, which both shapes have',
       $(d, '#r-best').value === '25', $(d, '#r-best').value);
    ok('the places only a group has are emptied in plain sight',
       $(d, '#r-p3').value === '' && $(d, '#r-p4').value === '',
       [$(d, '#r-p3').value, $(d, '#r-p4').value].join(','));
    input(dom, $(d, '#r-qf'), '15');
    input(dom, $(d, '#r-init'), '20');
    pick(dom, d, 'group');
    ok('and so are both lines only a knockout has',
       $(d, '#r-qf').value === '' && $(d, '#r-init').value === '',
       [$(d, '#r-qf').value, $(d, '#r-init').value].join(','));
    ok('the shared line is still there', $(d, '#r-p1').value === '60', $(d, '#r-p1').value);
  }

  {
    // what a knockout scheme reads like, and what it pays
    const { dom, d } = setup();
    openRew(dom, d, 'Autumn Cup');
    saveRew(dom, d, 'knockout',
            { init: 20, win: 20, qf: 30, p1: 100, p2: 50, imp: 30, best: 50 });
    ok('the line reads up the ladder, the way the draw is played',
       rewLine(d, 'Autumn Cup') ===
         '$20 to start · $20 a round · quarterfinal $30 · 2nd $50 · 1st $100 · ' +
         '$30 for beating last count · $50 for a personal best',
       rewLine(d, 'Autumn Cup'));
    ok('the tag standing in follows the shape',
       $(d, '#r-tag').placeholder === 'Knockout', $(d, '#r-tag').placeholder);
    ok('the shape is saved with the figures', schemeOf(dom).kind === 'knockout',
       JSON.stringify(schemeOf(dom)));
    ok('and so are the two lines only a knockout has',
       schemeOf(dom).qf === 30 && schemeOf(dom).initial === 20,
       JSON.stringify(schemeOf(dom)));

    openRew(dom, d, 'Autumn Cup');
    ok('it opens again on the shape it was written for', on(d, 'knockout'));
    ok('with both of those figures in it',
       $(d, '#r-qf').value === '30' && $(d, '#r-init').value === '20',
       [$(d, '#r-qf').value, $(d, '#r-init').value].join(','));
    click(dom, $(d, '#r-cancel'));

    enter(dom, d, 'Autumn Cup');
    setRes(dom, d, 'Autumn Cup', 'Ian', 'wins', '0');
    ok('turning up and losing the first round still earns the starting money',
       paid(d, 'Autumn Cup', 'Ian') === '$20', paid(d, 'Autumn Cup', 'Ian'));
    ok('and says that is what it was for',
       why(d, 'Autumn Cup', 'Ian') === 'played $20', why(d, 'Autumn Cup', 'Ian'));

    setRes(dom, d, 'Autumn Cup', 'Ian', 'wins', '2');
    setRes(dom, d, 'Autumn Cup', 'Ian', 'place', '5');
    ok('losing the quarterfinal still earns the quarterfinal money',
       paid(d, 'Autumn Cup', 'Ian') === '$90', paid(d, 'Autumn Cup', 'Ian'));
    ok('and the sum counts rounds, not wins',
       why(d, 'Autumn Cup', 'Ian') === 'played $20 · 2 rounds $40 · quarterfinal $30',
       why(d, 'Autumn Cup', 'Ian'));

    setRes(dom, d, 'Autumn Cup', 'Ian', 'wins', '4');
    setRes(dom, d, 'Autumn Cup', 'Ian', 'place', '1');
    ok('winning it earns the rung they went through as well as the trophy',
       paid(d, 'Autumn Cup', 'Ian') === '$230', paid(d, 'Autumn Cup', 'Ian'));
    ok('and says so line by line',
       why(d, 'Autumn Cup', 'Ian') ===
         'played $20 · 4 rounds $80 · quarterfinal $30 · 1st $100',
       why(d, 'Autumn Cup', 'Ian'));
    ok('with no improvement money at a first tournament, having nothing to beat',
       !why(d, 'Autumn Cup', 'Ian').includes('beat') &&
       !why(d, 'Autumn Cup', 'Ian').includes('best yet'), why(d, 'Autumn Cup', 'Ian'));

    setRes(dom, d, 'Autumn Cup', 'Ian', 'place', '9');
    ok('a finish outside the last eight earns none of the quarterfinal money',
       paid(d, 'Autumn Cup', 'Ian') === '$100', paid(d, 'Autumn Cup', 'Ian'));
    ok('with nothing about a quarterfinal in the sum',
       !why(d, 'Autumn Cup', 'Ian').includes('quarterfinal'), why(d, 'Autumn Cup', 'Ian'));
  }

  {
    // a group scheme is untouched by any of it
    const { dom, d } = setup();
    openRew(dom, d, 'Autumn Cup');
    saveRew(dom, d, 'group', { win: 5, p1: 50, p2: 30, p3: 20, p4: 10, imp: 5 });
    ok('a group draw still reads down the podium',
       rewLine(d, 'Autumn Cup') ===
         '$5 a win · 1st $50 · 2nd $30 · 3rd $20 · 4th $10 · $5 for beating last count',
       rewLine(d, 'Autumn Cup'));
    ok('and is saved as one', schemeOf(dom).kind === 'group', JSON.stringify(schemeOf(dom)));
    ok('a group runs to a fourth place, which a knockout cannot award',
       schemeOf(dom).places.length === 4, JSON.stringify(schemeOf(dom).places));
    ok('carrying neither of the knockout figures',
       schemeOf(dom).qf === 0 && schemeOf(dom).initial === 0,
       JSON.stringify(schemeOf(dom)));

    enter(dom, d, 'Autumn Cup');
    setRes(dom, d, 'Autumn Cup', 'Ian', 'wins', '3');
    setRes(dom, d, 'Autumn Cup', 'Ian', 'place', '3');
    ok('and it pays exactly as it always did', paid(d, 'Autumn Cup', 'Ian') === '$35',
       paid(d, 'Autumn Cup', 'Ian'));
    ok('still counting wins', why(d, 'Autumn Cup', 'Ian') === '3 wins $15 · 3rd $20',
       why(d, 'Autumn Cup', 'Ian'));
  }

  {
    // what the stored file may hold, and what the page will believe of it
    const { dom, d } = setup();
    const seed = saved(dom);
    const cup = seed.manualMatches[0].id;
    const reads = rewards => {
      const dom2 = boot({ [KEY]: JSON.stringify({ ...seed, rewards: { [cup]: rewards } }) });
      const d2 = dom2.window.document;
      click(dom2, $(d2, '#nav-matches'));
      return { line: rewLine(d2, 'Autumn Cup'), dom: dom2, d: d2 };
    };

    ok('a scheme saved before there was a choice is a group draw',
       reads({ perWin: 5, places: [50, 30, 20] }).line === '$5 a win · 1st $50 · 2nd $30 · 3rd $20',
       reads({ perWin: 5, places: [50, 30, 20] }).line);
    ok('an unreadable shape is a group draw too',
       reads({ kind: 'sudden death', perWin: 5, places: [50] }).line === '$5 a win · 1st $50',
       reads({ kind: 'sudden death', perWin: 5, places: [50] }).line);
    ok('a group draw cannot smuggle in either knockout figure',
       reads({ kind: 'group', perWin: 5, qf: 99, initial: 99 }).line === '$5 a win',
       reads({ kind: 'group', perWin: 5, qf: 99, initial: 99 }).line);
    ok('starting money on its own is a scheme worth showing',
       reads({ kind: 'knockout', initial: 20 }).line === '$20 to start',
       reads({ kind: 'knockout', initial: 20 }).line);
    ok('and a knockout drops the places it has no way to award',
       reads({ kind: 'knockout', perWin: 10, places: [50, 30, 20, 10] }).line ===
         '$10 a round · 2nd $30 · 1st $50',
       reads({ kind: 'knockout', perWin: 10, places: [50, 30, 20, 10] }).line);
    ok('a quarterfinal figure on its own is a scheme worth showing',
       reads({ kind: 'knockout', qf: 15 }).line === 'quarterfinal $15',
       reads({ kind: 'knockout', qf: 15 }).line);
    ok('and impossible quarterfinal money is dropped like any other',
       reads({ kind: 'knockout', perWin: 10, qf: -5 }).line === '$10 a round',
       reads({ kind: 'knockout', perWin: 10, qf: -5 }).line);
  }

  {
    // a scheme filed under a tag carries a shape as well
    const { dom, d } = setup();
    click(dom, $(d, '.rewadd button'));
    input(dom, $(d, '#r-tag'), 'Knockout');
    saveRew(dom, d, 'knockout', { init: 20, win: 20, qf: 30, p1: 100 });
    ok('a blank improvement line is simply not paid',
       saved(dom).schemes.Knockout.bestEver === 0,
       JSON.stringify(saved(dom).schemes));
    ok('a scheme can be a knockout one',
       saved(dom).schemes.Knockout.kind === 'knockout',
       JSON.stringify(saved(dom).schemes));
    const line = [...$$(d, '.rewkid')]
      .find(r => r.textContent.trim().startsWith('Knockout')).querySelector('.rkline');
    ok('and reads as one in the rewards box',
       line.textContent === '$20 to start · $20 a round · quarterfinal $30 · 1st $100',
       line.textContent);
  }
}

group('beating last time and beating everything are different achievements');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const openRew = (dom, d, t) => click(dom, rowNamed(d, t).querySelector('[data-rew]'));
  const saveRew = (dom, d, o = {}) => {
    click(dom, $(d, '#r-kind-group'));
    for (const [id, v] of Object.entries({
      'r-win': o.win, 'r-p1': o.p1, 'r-p2': o.p2, 'r-p3': o.p3, 'r-p4': o.p4,
      'r-imp': o.imp, 'r-best': o.best,
    })) input(dom, $(d, '#' + id), v ?? '');
    click(dom, $(d, '#r-ok'));
  };
  const resRow = (d, t, kid) =>
    [...rowNamed(d, t).querySelectorAll('.res')].find(r => r.textContent.trim().startsWith(kid));
  const setRes = (dom, d, t, kid, field, v) =>
    change(dom, resRow(d, t, kid).querySelector(field === 'wins' ? '.rwin' : '.rpl'), v);
  const paid = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rpay');
    return el ? el.textContent : null;
  };
  const why = (d, t, kid) => {
    const el = resRow(d, t, kid).querySelector('.rwhy');
    return el ? el.textContent : '';
  };
  // Being on a tournament is what says a child is playing it, and the age rule
  // has already put them on these — so there is nothing left to enter. The
  // helper stays as the place that would say otherwise if that changed.
  const enter = () => {};

  // Three events in order, each paying $5 a win, $5 for beating last time and
  // $20 for beating everything before it.
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  addKid(dom, d, 'Ian', Y - 9);
  const NAMES = ['Spring Meet', 'Summer Meet', 'Winter Meet'];
  addTourn(dom, d, { name: NAMES[0], start: `${PAST}-03-01` });
  addTourn(dom, d, { name: NAMES[1], start: `${PAST}-06-01` });
  addTourn(dom, d, { name: NAMES[2], start: `${PAST}-11-01` });
  NAMES.forEach(n => {
    openRew(dom, d, n);
    saveRew(dom, d, { win: 5, imp: 5, best: 20 });
    enter(dom, d, n);
  });

  setRes(dom, d, NAMES[0], 'Ian', 'wins', '3');
  ok('a first tournament has nothing behind it to beat, so neither bonus pays',
     paid(d, NAMES[0], 'Ian') === '$15', paid(d, NAMES[0], 'Ian'));
  ok('and the sum says only what was won',
     why(d, NAMES[0], 'Ian') === '3 wins $15', why(d, NAMES[0], 'Ian'));

  setRes(dom, d, NAMES[1], 'Ian', 'wins', '2');
  ok('a worse day beats neither the last count nor the best',
     paid(d, NAMES[1], 'Ian') === '$10', paid(d, NAMES[1], 'Ian'));

  setRes(dom, d, NAMES[2], 'Ian', 'wins', '4');
  ok('beating last time and beating everything can land on one afternoon',
     paid(d, NAMES[2], 'Ian') === '$45', paid(d, NAMES[2], 'Ian'));
  ok('and the sum names both, and what each was measured against',
     why(d, NAMES[2], 'Ian') === '4 wins $20 · beat 2 $5 · best yet, over 3 $20',
     why(d, NAMES[2], 'Ian'));

  // 3 wins beats the last count of 2, but only matches the best of 3
  setRes(dom, d, NAMES[2], 'Ian', 'wins', '3');
  ok('matching the best is not beating it, though last time still is',
     paid(d, NAMES[2], 'Ian') === '$20', paid(d, NAMES[2], 'Ian'));
  ok('so only the one bonus is named',
     why(d, NAMES[2], 'Ian') === '3 wins $15 · beat 2 $5', why(d, NAMES[2], 'Ian'));

  // the fourth place #19 opened up is a real placing, and pays
  openRew(dom, d, NAMES[0]);
  saveRew(dom, d, { win: 5, p4: 10 });
  setRes(dom, d, NAMES[0], 'Ian', 'place', '4');
  ok('fourth place is a placing a group can pay for',
     paid(d, NAMES[0], 'Ian') === '$25', paid(d, NAMES[0], 'Ian'));
  ok('and is named as one', why(d, NAMES[0], 'Ian') === '3 wins $15 · 4th $10',
     why(d, NAMES[0], 'Ian'));
  setRes(dom, d, NAMES[0], 'Ian', 'place', '5');
  ok('fifth is still past the end of the podium', paid(d, NAMES[0], 'Ian') === '$15',
     paid(d, NAMES[0], 'Ian'));
}

group('a tournament left serving nobody is offered up, not taken');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;
  const rows = d => $$(d, '#setuplist .tourn').map(r => r.querySelector('.tnm').textContent);
  const kidX = (d, name) =>
    $$(d, '#kidrow .kx').find(b => b.getAttribute('aria-label') === 'Remove ' + name);
  // Two confirms now stand between a child and the list: the one that removes
  // them, and the offer that follows. The tests answer them by turn.
  const answering = (dom, ...replies) => {
    const asked = [];
    dom.window.confirm = msg => { asked.push(msg); return replies[asked.length - 1] ?? true; };
    return asked;
  };
  // Ian is 9 and Ada is 15, so an U10 event fits him alone and a U16 her alone.
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 9);
    addKid(dom, d, 'Ada', Y - 15);
    addTourn(dom, d, { name: 'U10 Red Ball Open', start: `${PAST}-03-01`, cat: 'U10' });
    addTourn(dom, d, { name: 'U16 Junior Masters', start: `${PAST}-06-01`, cat: 'U16' });
    goSetup(dom, d);
    return { dom, d };
  };

  {
    const { dom, d } = setup();
    ok('both tournaments are on the list', rows(d).length === 2, rows(d).join(' | '));

    const asked = answering(dom, true, true);
    click(dom, kidX(d, 'Ian'));
    ok('removing Ian asks twice', asked.length === 2, asked.length);
    ok('the second question names what is left serving nobody',
       asked[1].includes('U10 Red Ball Open') && asked[1].includes('serves nobody'), asked[1]);
    ok('it does not name the one Ada is still on',
       !asked[1].includes('U16 Junior Masters'), asked[1]);
    ok('saying yes takes it', rows(d).join() === 'U16 Junior Masters', rows(d).join(' | '));
    ok('and it is gone from the file',
       saved(dom).manualMatches.length === 1, JSON.stringify(saved(dom).manualMatches));
  }

  {
    // the offer is an offer
    const { dom, d } = setup();
    answering(dom, true, false);
    click(dom, kidX(d, 'Ian'));
    ok('saying no keeps it', rows(d).length === 2, rows(d).join(' | '));
    ok('and the child still goes', saved(dom).players.length === 1,
       JSON.stringify(saved(dom).players.map(p => p.name)));
    ok('the row it left behind is still there to delete by hand',
       !!$$(d, '#setuplist .tourn')
          .find(r => r.textContent.includes('U10 Red Ball Open'))
          .querySelector('.tdel'));
  }

  {
    // backing out of the first question changes nothing at all
    const { dom, d } = setup();
    const asked = answering(dom, false);
    click(dom, kidX(d, 'Ian'));
    ok('cancelling the removal never reaches the offer', asked.length === 1, asked.length);
    ok('the child stays', saved(dom).players.length === 2);
    ok('and so do both tournaments', rows(d).length === 2, rows(d).join(' | '));
  }

  {
    // Naming a child holds a tournament on the list on its own — even Ada's, on
    // an event three age groups below her, which is exactly the case the age
    // rule alone would throw away.
    const { dom } = setup();
    const seed = saved(dom);
    const u10 = seed.manualMatches.find(m => m.name.includes('U10')).id;
    const ada = seed.players.find(p => p.name === 'Ada').id;
    seed.forKids = { [u10]: [ada] };
    const dom2 = boot({ [KEY]: JSON.stringify(seed) });
    const d2 = dom2.window.document;
    goSetup(dom2, d2);
    const asked = answering(dom2, true, true);
    click(dom2, kidX(d2, 'Ian'));
    ok('a tournament Ada is named on is never offered up', asked.length === 1, asked.length);
    ok('and stays on the list', rows(d2).length === 2, rows(d2).join(' | '));
  }

  {
    // with nobody left, everything trivially serves nobody — so nothing is asked
    const { dom, d } = setup();
    answering(dom, true, false);            // Ada goes; her U16 event is kept
    click(dom, kidX(d, 'Ada'));
    const asked = answering(dom, true, true);
    click(dom, kidX(d, 'Ian'));
    ok('removing the last child asks only about the child', asked.length === 1, asked.length);
    ok('and leaves the whole season standing for whoever comes next',
       saved(dom).manualMatches.length === 2,
       JSON.stringify(saved(dom).manualMatches.map(m => m.name)));
    ok('with nobody on the list at all', saved(dom).players.length === 0);
  }

  {
    // a scheme and its entries go with the row, exactly as the × would take them
    const { dom, d } = setup();
    const seed = saved(dom);
    const u10 = seed.manualMatches.find(m => m.name.includes('U10')).id;
    seed.rewards = { [u10]: { kind: 'group', perWin: 5 } };
    const dom2 = boot({ [KEY]: JSON.stringify(seed) });
    const d2 = dom2.window.document;
    goSetup(dom2, d2);
    answering(dom2, true, true);
    click(dom2, kidX(d2, 'Ian'));
    ok('the scheme goes with the tournament it was written for',
       !(u10 in saved(dom2).rewards), JSON.stringify(saved(dom2).rewards));
  }
}

group('a suggested scheme is the weakest one');
{
  const Y = new Date().getFullYear();
  const KID = { id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' };
  // The feed is a file in the repo. It must never quietly outbid a figure the
  // parent set on the child, and a stray empty object must not silence one.
  const feedOf = rewards => ({ matches: [{
    id: 'f1', source: 'jttl', name: 'U10 Red Ball Feed Event',
    start: `${Y - 1}-05-05`, end: `${Y - 1}-05-05`, venue: '', categories: [],
    entryDeadline: null, url: '', provisional: false, rewards }] });
  const seedOf = kidRewards => JSON.stringify({
    version: 2, updatedAt: Date.now(),
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-08-01`, days: 14, plan: {} }],
    activeBlockId: 'b1',
    players: [{ ...KID, rewards: kidRewards }],
    manualMatches: [], trips: [], rewards: {},
    entries: [{ matchId: 'f1', playerId: 'p1', status: 'confirmed', wins: 4 }],
  });
  const bootBoth = (kidRewards, feedRewards) => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.localStorage.setItem(KEY, seedOf(kidRewards));
      window.fetch = url => String(url).includes('matches.json')
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(feedOf(feedRewards)) })
        : Promise.resolve({ ok: false, status: 404 });
    },
  });
  const settle = () => new Promise(r => setTimeout(r, 40));
  const STANDARD = { perWin: 5, places: [], improve: 0, note: '' };
  const paidOn = async (kidRewards, feedRewards) => {
    const dom = bootBoth(kidRewards, feedRewards);
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-matches'));
    const row = $$(d, '#tournlist .tourn')[0];
    const el = row && row.querySelector('.rpay');
    return { paid: el ? el.textContent : null, row, d, dom };
  };

  {
    const { paid } = await paidOn(STANDARD, { perWin: 1 });
    ok('the tag’s scheme outranks what the feed suggests', paid === '$20', paid);
  }
  {
    const { paid } = await paidOn(null, { perWin: 1 });
    ok('but the suggestion still pays where the tag has no scheme',
       paid === '$4', paid);
  }
  {
    // the bug: any object at all used to count as a scheme and swallow the rest
    const { paid } = await paidOn(STANDARD, { note: '' });
    ok('an empty suggestion does not stop the tag paying', paid === '$20', paid);
  }
  {
    const { paid, row } = await paidOn(STANDARD, undefined);
    ok('no suggestion at all is the same story', paid === '$20', paid);
    ok('and a feed row is never badged as an exception',
       !row.querySelector('[data-rew]').classList.contains('set'));
  }
  {
    // an exception set here still beats both
    const dom = bootBoth(STANDARD, { perWin: 1 });
    const d = dom.window.document;
    await settle();
    click(dom, $(d, '#nav-matches'));
    click(dom, $$(d, '#tournlist .tourn')[0].querySelector('[data-rew]'));
    // Whatever is paying today is what it opens on, so leaving it alone changes
    // nothing — here the tag's scheme, which outranks the feed's suggestion.
    ok('the dialog opens on what pays now, ready to accept',
       $(d, '#r-win').value === '5', $(d, '#r-win').value);
    input(dom, $(d, '#r-win'), '9');
    click(dom, $(d, '#r-ok'));
    ok('an exception set here beats the tag and the suggestion both',
       $$(d, '#tournlist .tourn')[0].querySelector('.rpay').textContent === '$36',
       $$(d, '#tournlist .tourn')[0].querySelector('.rpay').textContent);
    ok('and only then is the row badged',
       $$(d, '#tournlist .tourn')[0].querySelector('[data-rew]').classList.contains('set'));
  }
  {
    // the buttons name what they act on
    const { d } = await paidOn(STANDARD, undefined);
    ok('a scheme’s button names its tag',
       $(d, '[data-rewtag]').getAttribute('aria-label') === 'Edit the Group scheme',
       $(d, '[data-rewtag]').getAttribute('aria-label'));
    ok('and a row’s button names the tournament',
       $(d, '[data-rew]').getAttribute('aria-label') === 'Rewards for U10 Red Ball Feed Event',
       $(d, '[data-rew]').getAttribute('aria-label'));
  }
}

group('a child’s tab scopes the whole view');
{
  const Y = new Date().getFullYear();
  const PAST = Y - 1;
  const tabs = d => $$(d, '#whofilter button[data-who]');
  const tabNamed = (d, name) => tabs(d).find(b => b.textContent.trim().startsWith(name));
  const notes = d => $(d, '#mnotes').textContent.replace(/\s+/g, ' ');
  const rewNames = d => $$(d, '.rewkid .rknm').map(e => e.textContent);

  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  addKid(dom, d, 'Ian', Y - 9);
  addTourn(dom, d, { name: 'Club Open Day', start: `${PAST}-11-01` });   // while editable
  addKid(dom, d, 'Olivia', Y - 9);

  // Everyone changes nothing, so all of this is done on the children's tabs.
  const goTab = name => click(dom, name === null ? tabs(d)[0] : tabNamed(d, name));
  const row = () => $$(d, '#tournlist .tourn')[0];
  // One scheme, tagged, paying whoever plays a draw of that shape. What tells
  // the two purses apart is the afternoon each of them had.
  goSetup(dom, d);
  change(dom, $(d, '#setuplist .tourn [data-tag]'), 'Group');
  click(dom, $(d, '#nav-matches'));
  click(dom, $(d, '.rewadd button'));
  input(dom, $(d, '#r-tag'), 'Group');
  input(dom, $(d, '#r-win'), '5');
  click(dom, $(d, '#r-ok'));
  // both are on it already, the age rule having nothing against either, so each
  // has boxes on their own tab
  goTab('Ian');
  change(dom, row().querySelector('.rwin'), '3');
  goTab('Olivia');
  change(dom, row().querySelector('.rwin'), '2');
  goTab(null);

  ok('the filter opens on all of them', tabs(d)[0].textContent.includes('All players'));
  ok('and every child has one, and nothing else', tabs(d).length === 3,
     tabs(d).map(b => b.textContent.trim()).join('|'));
  ok('each carries the count of what it would leave',
     tabs(d)[0].querySelector('.ct').textContent === '1', tabs(d)[0].textContent);

  // with nobody filtered for, everything is shown
  const sumOf = kid => ([...$$(d, '#sumrows .sumrow')]
    .find(r => r.textContent.trim().startsWith(kid)) || {}).textContent || '';
  ok('the summary lists both purses',
     sumOf('Ian').includes('$15') && sumOf('Olivia').includes('$10'),
     [...$$(d, '#sumrows .sumrow')].map(r => r.textContent).join(' | '));
  ok('and both result boxes', row().querySelectorAll('.res').length === 2);

  // on Ian's tab, only Ian
  click(dom, tabNamed(d, 'Ian'));
  ok('filtering to him shows his purse alone',
     sumOf('Ian').includes('$15') && !sumOf('Olivia'),
     [...$$(d, '#sumrows .sumrow')].map(r => r.textContent).join(' | '));
  // who else is in it is a fact about the event; his own name on his own tab
  // is not, that tab holding only the tournaments he is on
  ok('the row still shows who else is in it',
     [...row().querySelectorAll('.join.on')].map(c => c.textContent.trim()).join() === 'Olivia',
     [...row().querySelectorAll('.join.on')].map(c => c.textContent.trim()).join());
  ok('but only his result box', row().querySelectorAll('.res').length === 1,
     [...row().querySelectorAll('.res .rnm')].map(e => e.textContent).join(','));

  // and back
  click(dom, tabs(d)[0]);
  ok('clearing the filter brings the other child back',
     sumOf('Olivia').includes('$10'),
     [...$$(d, '#sumrows .sumrow')].map(r => r.textContent).join(' | '));

  // the family-wide check belongs to Everyone, but the adding does not
  goTab('Ian');
  addTourn(dom, d, { name: 'Far Away Cup', start: `${Y + 1}-06-01` });
  addTourn(dom, d, { name: 'Later Still Cup', start: `${Y + 1}-08-20` });
  goTab(null);
  ok('Everyone still reports the travel window',
     notes(d).includes('Travel window'), notes(d).slice(0, 160));
}

group('Everyone changes nothing');
{
  const Y = new Date().getFullYear();
  const tabs = d => $$(d, '#whofilter button[data-who]');
  const setup = () => {
    const dom = boot();
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    addKid(dom, d, 'Ian', Y - 9);
    return { dom, d };
  };

  {
    // one child: no strip, and nothing is taken away
    const { dom, d } = setup();
    addTourn(dom, d, { name: 'Club Open Day', start: `${Y}-11-01` });
    ok('one child has no tab strip', tabs(d).length === 0);
    ok('and still edit rewards', !!$(d, '.rewkid button'));
    ok('and the row still offers Rewards', !!$(d, '#tournlist .tourn .trewbtn'));
    ok('and no lock line is shown', $(d, '#wholock').hidden);
    // Setting up is a view of its own whether there is one child or three.
    goSetup(dom, d);
    ok('Setup can add a kid', !$(d, '#kidaddrow').hidden);
    ok('and import', !$(d, '#importbox').hidden);
    ok('and add a tournament', !$(d, '#addbox').hidden);
    ok('and delete one', !!$(d, '#setuplist .tourn .tdel'));
  }

  {
    // a second child brings a filter, and a filter locks nothing
    const { dom, d } = setup();
    addTourn(dom, d, { name: 'Club Open Day', start: `${Y}-11-01` });
    addKid(dom, d, 'Olivia', Y - 13);

    ok('a second child brings the filter', tabs(d).length === 3, tabs(d).length);
    ok('and it opens on all of them', tabs(d)[0].classList.contains('on'));
    ok('nothing is read-only any more', $(d, '#wholock').hidden);

    // Setting up is not on this page at all — no tab of it, no box of it.
    ok('no Kids box on this page', !$(d, '#view-matches').contains($(d, '#kidsbox')));
    ok('nor the import box', !$(d, '#view-matches').contains($(d, '#importbox')));
    ok('nor the add form', !$(d, '#view-matches').contains($(d, '#addbox')));
    ok('a scheme can be set', !!$(d, '.rewkid button'));
    ok('a row offers Rewards with no child picked', !!$(d, '#tournlist .tourn .trewbtn'));
    ok('and Results too', !!$(d, '#tournlist .tourn [data-sc]'));
    ok('no deleting a tournament from here', !$(d, '#tournlist .tourn .tdel'));
    ok('who is playing can be changed on Everyone',
       $$(d, '#tournlist .tourn .join').every(c => c.tagName === 'BUTTON'),
       $$(d, '#tournlist .tourn .join').map(c => c.tagName).join());

    // and the whole season is legible with it
    ok('the schemes are listed', $$(d, '#rewrow .rewkid').length >= 1,
       $$(d, '#rewrow .rewkid').length);
    ok('and the tournament is there', $$(d, '#tournlist .tourn').length === 1);
    ok('and the season check reads, under the figures', !$(d, '#summarybox').hidden);
    ok('both children have a result box on it, on one page',
       $$(d, '#tournlist .tourn .res').length === 2,
       [...$$(d, '#tournlist .tourn .res .rnm')].map(e => e.textContent).join());
    ok('and both are typed into rather than read',
       $$(d, '#tournlist .tourn .rwin').length === 2 && !$(d, '#tournlist .tourn .rv'),
       $$(d, '#tournlist .tourn .rwin').length);

    // filtering to one child narrows the list and changes nothing else
    click(dom, tabs(d)[1]);
    ok('filtering leaves one child’s boxes', $$(d, '#tournlist .tourn .res').length === 1,
       $$(d, '#tournlist .tourn .res').length);
    ok('and they are still editable', !!$(d, '#tournlist .tourn .rwin'));
    click(dom, tabs(d)[0]);
    ok('and back to all of them', $$(d, '#tournlist .tourn .res').length === 2,
       $$(d, '#tournlist .tourn .res').length);

    ok('the line says what the page is',
       $(d, '#sub').textContent.includes('newest first'), $(d, '#sub').textContent);

    // Setup is a view, not a tab: the children and the tournaments are there
    goSetup(dom, d);
    ok('Setup is the view on show', $(d, '#view-setup').classList.contains('on'));
    ok('and the tournaments page is not', !$(d, '#view-matches').classList.contains('on'));
    ok('its list offers a delete', !!$(d, '#setuplist .tourn .tdel'));
    ok('but no rewards or results there',
       !$(d, '#setuplist .tourn .trewbtn') && !$(d, '#setuplist .tourn .res'));
    ok('what it does carry is who the tournament is for',
       $$(d, '#setuplist .tourn .forpick').length === 2,
       $$(d, '#setuplist .tourn .forpick').length);
    ok('it says what it is for',
       $(d, '#sub').textContent.includes('Which children, and which tournaments'),
       $(d, '#sub').textContent);
    ok('and counts the family in the header',
       $(d, '#lab1').textContent === 'Kids' && $(d, '#tot').textContent === '2',
       $(d, '#lab1').textContent + ' ' + $(d, '#tot').textContent);
  }

  {
    // a result typed with no child filtered, which used to be impossible
    const { dom, d } = setup();
    addTourn(dom, d, { name: 'Club Open Day', start: `${Y - 1}-11-01` });
    addKid(dom, d, 'Olivia', Y - 13);
    goSetup(dom, d);
    change(dom, $(d, '#setuplist .tourn [data-tag]'), 'Group');
    click(dom, $(d, '#nav-matches'));
    click(dom, $(d, '.rewadd button'));
    input(dom, $(d, '#r-tag'), 'Group');
    input(dom, $(d, '#r-win'), '5');
    click(dom, $(d, '#r-ok'));

    // the finished one folds away, so it has to be opened to be typed into
    ok('a finished tournament is folded', !!$(d, '#pastfold'), 'no fold');
    ok('and it is put away rather than removed', $(d, '.pastwrap').hidden);
    click(dom, $(d, '#pastfold'));
    ok('opening it brings the rows back', !$(d, '.pastwrap').hidden);
    // the list redraws on every change, so the row is found again each time
    const ian = () => [...$$(d, '#tournlist .res')]
      .find(r => r.textContent.trim().startsWith('Ian'));
    change(dom, ian().querySelector('.rwin'), '4');
    ok('it totals up with nobody filtered for',
       ian().querySelector('.rpay').textContent === '$20',
       ian().querySelector('.rpay').textContent);
    ok('and the summary reads',
       $(d, '#sumrows').textContent.includes('$20'), $(d, '#sumrows').textContent);
  }
}

/* ------------------------------------------------------------------ */
/* Training, once there are two children. A block belongs to one of them:
   the hours, the rest days and every load check are judgements about one
   body, so the page has to say whose. */

const trainTabs = d => $$(d, '#trainwho button[data-who]');
const blockTabs = d => $$(d, '#blockbar .btab:not(.btab-add)');
const activeBlock = dom => {
  const s = saved(dom);
  return s.blocks.find(b => b.id === s.activeBlockId);
};
// Two children, a block each, and a 4h day in both — the same day that is over
// the ceiling at nine and an ordinary one at thirteen.
const twoKidPlan = (opts = {}) => {
  const Y = new Date().getFullYear();
  return JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [
      { id: 'ba', name: 'Her block', start: `${Y}-06-01`, days: 7,
        playerId: opts.unowned ? null : 'pa', plan: { 0: { am: 'g2', pm: 'g2' } } },
      { id: 'bb', name: 'His block', start: `${Y}-06-15`, days: 7,
        playerId: 'pb', plan: { 0: { am: 'g2', pm: 'g2' } } },
    ],
    activeBlockId: 'ba',
    players: [
      { id: 'pa', name: 'Olivia', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  });
};

group('a training tab per child');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  ok('no strip with no kids', trainTabs(d).length === 0 && $(d, '#trainwho').hidden);
  ok('and no owner picker either', $(d, '#blockwho').hidden);

  addKid(dom, d, 'Olivia', Y - 9);
  ok('still none with a single kid', trainTabs(d).length === 0);
  ok('and still nothing to pick', $(d, '#blockwho').hidden);

  addKid(dom, d, 'Ian', Y - 13);
  ok('Everyone plus a tab each, with two kids', trainTabs(d).length === 3,
     trainTabs(d).map(b => b.textContent.trim()).join('|'));
  ok('the block that was here already belongs to nobody',
     activeBlock(dom).playerId === null);

  const kids = saved(dom).players;
  /* Everyone is one calendar with every block already drawn on it, so the
     questions about a single block are put where they can be answered — and a
     block added on a child's tab is theirs, which is the point of standing
     there. */
  click(dom, trainTabs(d)[1]);
  ok('so the page asks whose it is', !$(d, '#blockwho').hidden);
  ok('so it shows on the strip with a hollow dot',
     $(d, '#blockbar .btab .bdot') && !$(d, '#blockbar .btab .bdot').getAttribute('style'));
  click(dom, $(d, '#btn-add'));
  ok('a block added on her tab is hers', activeBlock(dom).playerId === kids[0].id,
     activeBlock(dom).playerId);
  ok('and the tab carries her colour',
     ($(d, '#blockbar .btab.on .bdot').getAttribute('style') || '').includes(kids[0].colour),
     $(d, '#blockbar .btab.on .bdot').getAttribute('style'));
  ok('the header says whose block is on screen',
     $(d, '#sub').textContent.startsWith('Olivia’s block.'), $(d, '#sub').textContent);

  click(dom, trainTabs(d)[2]);
  ok('his tab does not show hers', blockTabs(d).length === 1, blockTabs(d).length);
  ok('but an unassigned block stays reachable from it',
     blockTabs(d)[0].textContent.includes('Camp plan'), blockTabs(d)[0].textContent);
  ok('and the grid follows to a block his tab actually shows',
     activeBlock(dom).name === 'Camp plan', activeBlock(dom).name);

  click(dom, trainTabs(d)[0]);
  /* Everyone reads; a child's tab edits. Every question the bar puts is about
     one child — whose week this is, what it is called, when it ends — and a
     block made here would belong to nobody, which leaves no age to read a load
     ceiling from. */
  ok('the overview is not where a block is described', $(d, '#blockedit').hidden);
  ok('nor where one is started', !$(d, '#btn-add'));
  ok('nor where a session is dragged from', $(d, '.palette').hidden);
  // Nothing left to pick between: both blocks are already on the one calendar.
  ok('and there are no chips to switch between',
     blockTabs(d).length === 0 && $(d, '#blockbar').hidden, blockTabs(d).length);
  ok('but the blocks themselves are all still here and readable',
     $$(d, '#grid .day:not(.blank)').length > 0 &&
     $(d, '#grid').textContent.includes('Olivia'),
     $$(d, '#grid .day:not(.blank)').length);

  click(dom, trainTabs(d)[1]);
  ok('her tab asks the questions again', !$(d, '#blockedit').hidden && !!$(d, '#btn-add'));
  input(dom, $(d, '#blockname'), 'Renamed on her tab');
  ok('and takes the answers', saved(dom).blocks.some(b => b.name === 'Renamed on her tab'));
}

/* Two children, the same fortnight, both on court. The question a house with
   two players actually has is not "how is her block shaped" — that is what her
   tab is for — but "who is out on Thursday morning, and is anybody free at the
   same time". Answering that by tabbing between two identically named camps is
   holding the fortnight in your head, so Everyone draws them onto one grid. */
const sameWeekPlan = () => {
  const Y = new Date().getFullYear();
  return JSON.stringify({
    version: 2, updatedAt: 1,
    // The younger child's block is stored second on purpose: a cell is read in
    // the order of the strip above, and neither the lanes nor the tally under
    // them should fall back on which block was added first.
    blocks: [
      { id: 'bb', name: 'Camp plan', start: `${Y}-06-01`, days: 7, playerId: 'pb',
        plan: { 0: { am: [{ type: 'p1', at: '08:00' }] } } },
      { id: 'ba', name: 'Camp plan', start: `${Y}-06-01`, days: 7, playerId: 'pa',
        // stored out of order on purpose — a lane runs to the clock, not to
        // whichever session was dropped on the morning first
        plan: { 0: { am: [{ type: 'p1', at: '10:00' }, { type: 'phys', at: '07:00' }] },
                1: { pm: 'g2' } } },
    ],
    activeBlockId: 'ba',
    players: [
      { id: 'pa', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  });
};

group('Everyone is one calendar');
{
  const dom = boot({ [KEY]: sameWeekPlan() });
  const d = dom.window.document;
  const days = () => $$(d, '#grid .day:not(.blank)');

  ok('it opens on Everyone', trainTabs(d)[0].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  ok('with no chips to pick between',
     blockTabs(d).length === 0 && $(d, '#blockbar').hidden, blockTabs(d).length);
  ok('and nothing to drag, nothing here being editable', $(d, '.palette').hidden);
  ok('the header names the family rather than a block',
     $(d, '#title').textContent === 'Everyone', $(d, '#title').textContent);
  ok('the two camps are one fortnight, not two', days().length === 7, days().length);

  /* The whole point: one morning, both children, without changing tab — and
     side by side rather than stacked, so the slot reads across and a child with
     nothing booked leaves a gap you can see. */
  const am = $(days()[0], '.slot');
  const lanes = $$(am, '.whocol');
  ok('a shared morning is one row with a lane each', lanes.length === 2, lanes.length);
  ok('and says so to the layout', am.parentNode.classList.contains('tight') &&
     am.parentNode.getAttribute('style').includes('--cols: 2'),
     am.parentNode.getAttribute('style'));
  // Lanes follow the strip above, so a child keeps the same side of every cell
  // all the way down the calendar.
  ok('the lanes run in the order of the strip, not of the clock',
     $(lanes[0], '.who').textContent.includes('Olivia') &&
     $(lanes[1], '.who').textContent.includes('Ian'),
     lanes.map(l => $(l, '.who').textContent).join('|'));
  ok('each lane takes that child’s colour rather than the session type’s',
     ($(lanes[1], '.placed').getAttribute('style') || '').includes('#D6E64B'),
     $(lanes[1], '.placed').getAttribute('style'));
  ok('a lane runs to the clock inside itself',
     $$(lanes[0], '.placed .rg').map(e => e.textContent).join(' → ') ===
     '07:00–08:00 → 10:00–11:00',
     $$(lanes[0], '.placed .rg').map(e => e.textContent).join(' → '));
  ok('and one lane apiece when only one thing is booked',
     $$(lanes[1], '.placed').length === 1, $$(lanes[1], '.placed').length);
  // The name is written even where the lane is too narrow to show it, so the
  // hover and the phone layout both have it to hand — and it ends by saying
  // where the card goes, which is the one thing the card does.
  ok('every card carries the whole line in its title',
     $(lanes[1], '.placed').title ===
       'Ian · Private 08:00–09:00 1h · not confirmed yet — edit on Ian’s tab',
     $(lanes[1], '.placed').title);
  ok('but no handles on any of them — this is the reading tab',
     !$(days()[0], '.placed .x') && !$(days()[0], '.add'));

  /* Hours stay one child's. Two bodies averaged into a single figure describe
     neither, so the foot lists them side by side against their own ceilings. */
  const foot = $$(days()[0], '.dhrs');
  ok('the foot reads each child’s hours separately', foot.length === 2, foot.length);
  ok('and names whose is whose',
     foot.map(f => f.textContent).join('|').includes('Olivia'),
     foot.map(f => f.textContent).join('|'));
  // Read down the cell and the names come in one order: the tally under the
  // lanes lists the children the lanes were drawn in, not the order the blocks
  // happened to be added in.
  ok('the foot runs in the order of the lanes above it',
     foot.map(f => f.textContent.replace(/[\d.—]+$/, '')).join('|') === 'Olivia|Ian',
     foot.map(f => f.textContent).join('|'));
  ok('the readout counts days instead, the diary being the shared thing',
     $(d, '#lab1').textContent === 'Planned days' && $(d, '#tot').textContent === '7',
     `${$(d, '#lab1').textContent}/${$(d, '#tot').textContent}`);
  ok('a day nobody is booked on reads as clear',
     $(d, '#lab3').textContent === 'Days clear' && $(d, '#restdays').textContent === '5',
     `${$(d, '#lab3').textContent}/${$(d, '#restdays').textContent}`);
  ok('a season total per child, because that is whose it is',
     $$(d, '#weekcaps .wcap.who').length === 2, $$(d, '#weekcaps .wcap').length);
  const ckTabs = () => $$(d, '#cktabs .whotab');
  ok('and the load checks are read a child at a time, from a tab each',
     ckTabs().map(t => t.textContent.replace(/\d+$/, '').trim()).join('|')
       .includes('Olivia Lin'),
     ckTabs().map(t => t.textContent).join('|'));
  // the name used to be glued to the front of all eleven rows, and before that
  // both children's rows were stacked into one column two screens long
  ok('one child\u2019s rows at a time, not both stacked',
     !$(d, '#notes').textContent.includes('Olivia Lin \u00b7') && !$(d, '#notes .ckgroup'),
     $(d, '#notes').textContent.slice(0, 80));
  ok('and a shared note box under the calendar, for what belongs to neither plan',
     $$(d, '#noteboxes .blocknote').length === 1 && !!$(d, '.cknotebox.all'),
     $$(d, '#noteboxes .blocknote').length);
  ok('with no named box for a child who has written nothing',
     !$(d, '.cknotelab .who'), $(d, '#noteboxes').textContent.slice(0, 60));

  // A child's tab is still where a block is written.
  click(dom, trainTabs(d)[1]);
  ok('her tab is one block again',
     blockTabs(d).length === 1 && !$(d, '#blockbar').hidden, blockTabs(d).length);
  ok('with the palette back', !$(d, '.palette').hidden);
  ok('the hours are hers again', $(d, '#lab1').textContent === 'Total hrs' &&
     $(d, '#tot').textContent === '4.0', $(d, '#tot').textContent);
  ok('and his morning is off the grid', !$(d, '#grid').textContent.includes('Ian'),
     $(d, '#grid').textContent.slice(0, 90));
}

group('a card on Everyone is the way back to the grid');
{
  /* The overview is where a clash is seen and a child's tab is where it is
     fixed. Working out whose card it was and which of two identically named
     camps it came from is the tabbing this tab exists to remove, so the card
     makes the trip itself. */
  const dom = boot({ [KEY]: sameWeekPlan() });
  const d = dom.window.document;
  const lanes = () => $$($(d, '#grid .day:not(.blank) .slot'), '.whocol');

  const his = $(lanes()[1], '.placed');
  ok('a card says it is a way somewhere',
     his.getAttribute('role') === 'button' && his.tabIndex === 0,
     `${his.getAttribute('role')}/${his.tabIndex}`);
  click(dom, his);
  ok('clicking it opens his tab', trainTabs(d)[2].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  ok('on the block the card came from, not whichever was active',
     saved(dom).activeBlockId === 'bb', saved(dom).activeBlockId);
  ok('with that session’s own dialog already up', !$(d, '#modal').hidden);
  fill(dom, { time: '09:00' });
  ok('and the edit lands on his morning',
     slotOf(saved(dom).blocks.find(b => b.id === 'bb'), 0, 'am').at === '09:00',
     JSON.stringify(saved(dom).blocks.find(b => b.id === 'bb').plan[0]));

  /* A lane runs to the clock and a block stores what was dropped on it first,
     so the card's place in the column is not its place in the plan. The second
     card in her lane is the first session in her morning. */
  click(dom, trainTabs(d)[0]);
  click(dom, $$(lanes()[0], '.placed')[1]);
  ok('her tab this time', trainTabs(d)[1].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  fill(dom, { time: '11:00' });
  // Saving re-sorts the morning to the clock, so read the two by type rather
  // than by position: the private moved, the physical did not.
  const am = saved(dom).blocks.find(b => b.id === 'ba').plan[0].am;
  const at = t => (am.find(e => e.type === t) || {}).at;
  ok('a card carries its own session, not the one above it in the lane',
     at('p1') === '11:00' && at('phys') === '07:00', JSON.stringify(am));
}

group('what a card does when there is nobody to open it on');
{
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [
      { id: 'bb', name: 'His camp', start: `${Y}-06-01`, days: 7, playerId: 'pb',
        plan: { 0: { am: [{ type: 'rest' }] } } },
      // filed under nobody — one made on Everyone, or left behind by a child
      { id: 'bn', name: 'Nobody’s camp', start: `${Y}-06-01`, days: 7, playerId: null,
        plan: { 0: { pm: [{ type: 'p1', at: '15:00' }] } } },
    ],
    activeBlockId: 'bb',
    players: [
      { id: 'pa', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d = dom.window.document;
  const day0 = () => $$(d, '#grid .day:not(.blank)')[0];

  // Rest has no time to set, so it travels and asks nothing.
  click(dom, $(day0(), '.placed.off'));
  ok('a rest card still opens his tab', trainTabs(d)[2].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  ok('and asks nothing, there being no time on it', $(d, '#modal').hidden);

  // A block nobody has claimed is on every child's tab, and on none of them by
  // name — so it lands on the first, which can edit it, rather than on Everyone,
  // which cannot.
  click(dom, trainTabs(d)[0]);
  const loose = $$(d, '#grid .placed').find(c => c.title.includes('this block'));
  ok('an unclaimed card says it is the block that is opened', !!loose,
     $$(d, '#grid .placed').map(c => c.title).join('|'));
  click(dom, loose);
  ok('and it lands on a tab that can edit it', trainTabs(d)[1].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  ok('on the unclaimed block', saved(dom).activeBlockId === 'bn', saved(dom).activeBlockId);
  fill(dom, { time: '16:00' });
  ok('and the edit lands on it',
     slotOf(saved(dom).blocks.find(b => b.id === 'bn'), 0, 'pm').at === '16:00',
     JSON.stringify(saved(dom).blocks.find(b => b.id === 'bn').plan[0]));
}

group('the same morning on both plans');
{
  /* A museum trip is one morning for the family, but the calendar knows only
     plans, and a plan belongs to a child. So the dialog that describes the
     morning is where it is asked, and it writes the morning into each of
     theirs. */
  const dom = boot({ [KEY]: sameWeekPlan() });
  const d = dom.window.document;
  const his = () => saved(dom).blocks.find(b => b.id === 'bb');
  const hers = () => saved(dom).blocks.find(b => b.id === 'ba');

  click(dom, trainTabs(d)[1]);                       // her tab, where a plan is written
  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'other'));
  click(dom, daySlots(d)[1]);
  ok('the dialog asks who the morning is for', !$(d, '#m-whorow').hidden);
  ok('and names the child who is not on this tab',
     $(d, '#m-who').textContent.includes('Ian'), $(d, '#m-who').textContent);
  ok('with the child whose plan it is ticked and not in question',
     $(d, '#m-who .wpk.fixed').textContent.trim() === 'Olivia' &&
     $(d, '#m-who .wpk.fixed input').disabled &&
     $(d, '#m-who .wpk.fixed input').checked,
     $(d, '#m-who .wpk.fixed').textContent);
  ok('and nobody else answered for yet',
     !$$(d, '#m-who input[data-who]:checked').length,
     $$(d, '#m-who input[data-who]').map(i => i.checked).join());
  ok('with no All to mean one child', !$(d, '#m-who input[data-all]'));
  fill(dom, { label: 'Museum', hours: '2', time: '09:00', all: true });

  ok('it lands on the plan it was written on',
     slotOf(hers(), 0, 'pm').label === 'Museum', JSON.stringify(hers().plan[0].pm));
  ok('and on the other child’s, on the same date',
     slotOf(his(), 0, 'pm').label === 'Museum' && slotOf(his(), 0, 'pm').at === '09:00' &&
     slotOf(his(), 0, 'pm').hrs === 2, JSON.stringify(his().plan[0].pm));
  ok('written into his own block rather than shared with hers',
     his().plan[0].pm.length === 1 && hers().plan[0].pm.length === 1,
     `${his().plan[0].pm.length}/${hers().plan[0].pm.length}`);

  /* An edit pushed across finds the copy it made last time — rename it on one
     plan and the other is renamed, not given a second outing. */
  click(dom, $$(d, '#grid .placed .nm button.txt')[0]);
  fill(dom, { label: 'Aquarium', all: true });
  ok('an edit follows the copy it made',
     slotOf(his(), 0, 'pm').label === 'Aquarium' && his().plan[0].pm.length === 1,
     JSON.stringify(his().plan[0].pm));

  // ...and left alone when the question is not answered: these are copies, and
  // the two go their own ways from the moment one is made.
  fillAt(dom, $(daySlots(d)[1], '.placed .tm'), { time: '14:00' });
  ok('an edit that says nothing about him leaves his alone',
     slotOf(his(), 0, 'pm').at === '09:00' && slotOf(hers(), 0, 'pm').at === '14:00',
     `${slotOf(his(), 0, 'pm').at}/${slotOf(hers(), 0, 'pm').at}`);
  ok('and ticking it twice does not lay a second card beside the first',
     his().plan[0].pm.length === 1, JSON.stringify(his().plan[0].pm));

  /* Nobody agrees to a session on another child's behalf. The coach said yes
     to her Tuesday; his copy is a question again. */
  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'p1'));
  click(dom, daySlots(d)[2]);
  fill(dom, { time: '17:00', all: true });
  ok('a session copied across is unconfirmed', slotOf(his(), 0, 'eve').confirmed === false,
     JSON.stringify(his().plan[0].eve));
}

group('three children, and picking which of them');
{
  /* Two children is one question with a yes and a no. Three is a list, and a
     family Sunday that is only two of them is a real answer — so the ticks are
     named, and All is the shorthand rather than the only way to say more than
     one. */
  const Y = new Date().getFullYear();
  const week = id => ({ id, name: id, start: `${Y}-06-01`, days: 7, playerId: 'p' + id.slice(-1),
                        plan: {} });
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [week('bl1'), week('bl2'), week('bl3')],
    activeBlockId: 'bl1',
    players: [
      { id: 'p1', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'p2', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
      { id: 'p3', name: 'Ada Lin',    birthYear: Y - 11, colour: '#E8A33D' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d = dom.window.document;
  const plan = id => saved(dom).blocks.find(b => b.id === id).plan;

  click(dom, trainTabs(d)[1]);                        // Olivia's tab
  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'other'));
  click(dom, daySlots(d)[0]);
  ok('every child is named, in the order of the strip',
     $$(d, '#m-who .wpk').map(l => l.textContent.trim()).join('|') ===
       'All|Olivia|Ian|Ada',
     $$(d, '#m-who .wpk').map(l => l.textContent.trim()).join('|'));
  ok('All is offered once there are two others to mean',
     !!$(d, '#m-who input[data-all]'));
  ok('and is off while the others are', !$(d, '#m-who input[data-all]').checked);

  // one of the two, which is the answer two children could not give
  fill(dom, { label: 'Museum', time: '09:00', who: ['p2'] });
  ok('the named child gets it', !!plan('bl2')[0], JSON.stringify(plan('bl2')));
  ok('and the one not named does not', !plan('bl3')[0], JSON.stringify(plan('bl3')));

  // All is a shorthand for the names: it ticks them, and they tick it
  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'other'));
  click(dom, daySlots(d)[1]);
  const all = $(d, '#m-who input[data-all]');
  all.checked = true;
  all.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  ok('All ticks every name under it',
     $$(d, '#m-who input[data-who]').every(i => i.checked),
     $$(d, '#m-who input[data-who]').map(i => i.checked).join());
  fill(dom, { label: 'Sunday', time: '14:00' });
  ok('so the afternoon lands on all three',
     slotOf(saved(dom).blocks.find(b => b.id === 'bl2'), 0, 'pm').label === 'Sunday' &&
     slotOf(saved(dom).blocks.find(b => b.id === 'bl3'), 0, 'pm').label === 'Sunday' &&
     slotOf(saved(dom).blocks.find(b => b.id === 'bl1'), 0, 'pm').label === 'Sunday',
     JSON.stringify([plan('bl1')[0].pm, plan('bl2')[0].pm, plan('bl3')[0].pm]));

  /* A dialog opens on the plan it is editing and nobody else — a copy is its
     own session from the moment it is made, so there is nothing to remember. */
  click(dom, $(daySlots(d)[1], '.placed .nm button.txt'));
  ok('a dialog opened again asks the question afresh',
     !$$(d, '#m-who input[data-who]:checked').length &&
     !$(d, '#m-who input[data-all]').checked,
     $$(d, '#m-who input[data-who]').map(i => i.checked).join());

  // and the names add up to All rather than the other way about
  const tick = el => { el.checked = !el.checked;
                       el.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  tick($(d, '#m-who input[data-all]'));
  tick($(d, '#m-who input[data-who]'));
  ok('a name unticked puts All out too', !$(d, '#m-who input[data-all]').checked);
  ok('and the names still read as picked or not',
     $$(d, '#m-who .wpk.on').map(l => l.textContent.trim()).join('|') === 'Olivia|Ada',
     $$(d, '#m-who .wpk.on').map(l => l.textContent.trim()).join('|'));
  fill(dom, { cancel: true });
}

group('when there is nobody to put the morning on');
{
  const Y = new Date().getFullYear();
  // one child on the page: the question has no second answer, so it is not put
  const one = boot();
  const d1 = one.window.document;
  click(one, $$(d1, '.chip').find(c => c.dataset.type === 'other'));
  click(one, firstSlot(d1));
  ok('one child is asked nothing', $(d1, '#m-whorow').hidden);
  fill(one, { cancel: true });

  // two children, but their camps do not overlap: nobody else's fortnight
  // covers the day, so there is still nothing to assign to
  const apart = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [
      { id: 'ba', name: 'June camp', start: `${Y}-06-01`, days: 7, playerId: 'pa', plan: {} },
      { id: 'bb', name: 'Sept camp', start: `${Y}-09-01`, days: 7, playerId: 'pb', plan: {} },
    ],
    activeBlockId: 'ba',
    players: [
      { id: 'pa', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d2 = apart.window.document;
  click(apart, trainTabs(d2)[1]);
  click(apart, $$(d2, '.chip').find(c => c.dataset.type === 'other'));
  click(apart, firstSlot(d2));
  ok('nor is a child whose fortnight does not cover the day', $(d2, '#m-whorow').hidden);
  fill(apart, { cancel: true });

  /* A slot already holding all it can is left alone: a plan is not quietly
     overfilled on a tab nobody is looking at. */
  const full = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [
      { id: 'ba', name: 'Hers', start: `${Y}-06-01`, days: 7, playerId: 'pa', plan: {} },
      { id: 'bb', name: 'His', start: `${Y}-06-01`, days: 7, playerId: 'pb',
        plan: { 0: { am: [{ type: 'p1', at: '07:00' }, { type: 'phys', at: '08:00' },
                          { type: 'g2', at: '09:00' }, { type: 'p1', at: '10:00' }] } } },
    ],
    activeBlockId: 'ba',
    players: [
      { id: 'pa', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d3 = full.window.document;
  click(full, trainTabs(d3)[1]);
  click(full, $$(d3, '.chip').find(c => c.dataset.type === 'other'));
  click(full, daySlots(d3)[0]);
  fill(full, { label: 'Museum', time: '11:00', all: true });
  const hisAm = saved(full).blocks.find(b => b.id === 'bb').plan[0].am;
  ok('a full morning is left as it is', hisAm.length === 4 && !hisAm.some(e => e.label),
     JSON.stringify(hisAm.map(e => e.type)));
  ok('and hers is written all the same',
     slotOf(saved(full).blocks.find(b => b.id === 'ba'), 0, 'am').label === 'Museum',
     JSON.stringify(saved(full).blocks.find(b => b.id === 'ba').plan[0].am));
}

group('the quiet months between two camps collapse');
{
  /* A season is mostly not a training block. Scrolling past three empty months
     to reach September would bury both camps, so the weeks nobody trains are
     said rather than drawn. */
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [
      { id: 'ba', name: 'June camp', start: `${Y}-06-01`, days: 7, playerId: 'pa', plan: {} },
      { id: 'bb', name: 'Sept camp', start: `${Y}-09-01`, days: 7, playerId: 'pb', plan: {} },
    ],
    activeBlockId: 'ba',
    players: [
      { id: 'pa', name: 'Olivia Lin', birthYear: Y - 9,  colour: '#5B9BD5' },
      { id: 'pb', name: 'Ian Lin',    birthYear: Y - 13, colour: '#D6E64B' },
    ],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d = dom.window.document;
  const gap = $$(d, '#grid .weekgap');
  ok('the empty weeks are a rule, not rows of blank cards', gap.length === 1, gap.length);
  ok('and it says how many there were', /\d+ weeks with nothing planned/.test(gap[0].textContent),
     gap[0].textContent);
  ok('both camps are still drawn', $(d, '#grid').textContent.includes('June camp') &&
     $(d, '#grid').textContent.includes('Sept camp'));
  // The camps never overlap, so no day has a sibling to share a cell with and
  // every card keeps the full width — name, time and length.
  ok('a child alone on a day keeps the whole cell', !$(d, '#grid .slots.tight'));
  ok('the span runs from the first to the last',
     $(d, '#range').textContent === '1 Jun – 7 Sep', $(d, '#range').textContent);
}

group('handing a block to a child');
{
  const dom = boot({ [KEY]: twoKidPlan({ unowned: true }) });
  const d = dom.window.document;
  const kids = saved(dom).players;

  // A block nobody has claimed is reachable from either tab, so it can never
  // go missing behind a child it does not belong to.
  click(dom, trainTabs(d)[1]);
  ok('an unowned block shows on her tab',
     blockTabs(d).some(b => b.textContent.includes('Her block')),
     blockTabs(d).map(b => b.textContent).join('|'));
  click(dom, trainTabs(d)[2]);
  ok('his tab shows his own and the unowned one', blockTabs(d).length === 2,
     blockTabs(d).map(b => b.textContent).join('|'));

  click(dom, trainTabs(d)[1]);
  click(dom, blockTabs(d)[0]);                       // Her block, still unowned
  ok('a block filed under nobody is asked whose it is', !$(d, '#blockwho').hidden);
  ok('and needs no label, "Nobody yet" being the question and the answer at once',
     !$(d, '#blockwho-lab') && $(d, '#blockwho').selectedOptions[0].textContent === 'Nobody yet',
     $(d, '#blockwho').selectedOptions[0].textContent);
  change(dom, $(d, '#blockwho'), kids[0].id);
  ok('the picker assigns it',
     saved(dom).blocks.find(b => b.id === 'ba').playerId === kids[0].id);
  // The tab it is read on names the child now, and so does the line under the
  // title, so the question has an answer everywhere it could be put again.
  ok('and is not asked again once it has an answer', $(d, '#blockwho').hidden);
  ok('the line under the title says whose it is',
     $(d, '#sub').textContent.startsWith('Olivia'), $(d, '#sub').textContent.slice(0, 30));

  click(dom, trainTabs(d)[2]);
  ok('and it drops off the other tab', blockTabs(d).length === 1,
     blockTabs(d).map(b => b.textContent).join('|'));
  ok('where nothing is asked about whose his own block is', $(d, '#blockwho').hidden);
}

group('claiming a block for the other child follows it there');
{
  // Filing it under the other child on their tab would file it out of sight,
  // so the page follows it rather than leaving the grid on a stranger.
  const dom = boot({ [KEY]: twoKidPlan({ unowned: true }) });
  const d = dom.window.document;
  const kids = saved(dom).players;

  click(dom, trainTabs(d)[1]);                       // Olivia, who has the unowned one
  click(dom, blockTabs(d)[0]);
  change(dom, $(d, '#blockwho'), kids[1].id);        // and it turns out to be his
  ok('claiming it moves you to the tab it went to',
     trainTabs(d)[2].classList.contains('on'),
     trainTabs(d).map(b => b.className).join('|'));
  ok('and the grid is still on that block', activeBlock(dom).id === 'ba');
  ok('while her tab is now empty', (click(dom, trainTabs(d)[1]), blockTabs(d).length === 0));
  ok('and says so by name', $(d, '#notes').textContent.includes('No blocks for Olivia'),
     $(d, '#notes').textContent);
}

group('a child leaving keeps their plans');
{
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  dom.window.confirm = () => true;
  click(dom, $(d, '#nav-matches'));
  goSetup(dom, d);
  click(dom, $$(d, '.kid .kx')[0]);                  // remove Olivia
  const after = saved(dom);
  ok('her block is not deleted with her', after.blocks.length === 2, after.blocks.length);
  ok('it goes back to unassigned', after.blocks.find(b => b.id === 'ba').playerId === null);
  click(dom, $(d, '#nav-training'));
  ok('and the strip is gone with only one kid left', trainTabs(d).length === 0);
  ok('so every block is on show again', blockTabs(d).length === 2);
}

group('load checks belong to one child');
{
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  ok('her 4h day is over a nine-year-old’s ceiling',
     $(d, '#notes').textContent.includes('Heavy days'), $(d, '#notes').textContent);
  ok('the check gives her age', /a 9-year-old/.test($(d, '#notes').textContent),
     $(d, '#notes').textContent);
  ok('and names her rather than guessing a pronoun',
     $(d, '#notes').textContent.includes('Olivia will stop learning'),
     $(d, '#notes').textContent);
  // Everyone puts each child's hours in the foot of the day, read against
  // their own ceiling — hers is over at nine, his is not at thirteen.
  ok('the day reads as over for her alone', $$(d, '#grid .dhrs.over').length === 1,
     $$(d, '#grid .dhrs.over').length);

  click(dom, trainTabs(d)[2]);                        // Ian, 13
  ok('the same 4h day is an ordinary one at thirteen',
     !$(d, '#notes').textContent.includes('Heavy days'), $(d, '#notes').textContent);
  ok('and his day bar is not over', $$(d, '#grid .load-bar i.over').length === 0);
  ok('his hours are his own, not the pair added up',
     $(d, '#tot').textContent === '4.0', $(d, '#tot').textContent);
}

group('the year view says whose training week it is');
{
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  click(dom, $(d, '#nav-calendar'));
  const blk = $$(d, '#months .cell.blk');
  ok('training days are still marked', blk.length === 14, blk.length);
  ok('and the tooltip names the child',
     blk.some(c => (c.getAttribute('title') || '').includes('Her block (Olivia)')),
     blk.map(c => c.getAttribute('title')).find(Boolean));
  ok('a day only one child trains takes their colour',
     blk.some(c => (c.getAttribute('style') || '').includes('#5B9BD5')));
  ok('and his week takes his', blk.some(c => (c.getAttribute('style') || '').includes('#D6E64B')));
}

group('which block a tournament is the build-up to');
{
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  // Her block covers the first, his covers the second; the age groups keep the
  // U10 event off his tab, which is what makes his row the interesting one.
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-06-03`, cat: 'Junior (U10)' });
  addTourn(dom, d, { name: 'Club 14&U Cup', start: `${Y}-06-17`, cat: 'STA, Junior' });
  goTab(dom, d, '');                                  // Everyone
  // newest first, so the row is found by name rather than by being on top
  const meet = () => $$(d, '#tournlist .tourn').find(r => r.textContent.includes('Club Meet'));
  ok('with nobody filtered for, the block is named with its child',
     meet().textContent.includes('During “Her block” (Olivia)'), meet().textContent);
  goTab(dom, d, 'pb');
  ok('his tab shows his own build-up',
     $$(d, '#tournlist .tourn').map(t => t.textContent).join('|').includes('During “His block”'),
     $$(d, '#tournlist .tourn').map(t => t.textContent).join('|'));
}

/* ------------------------------------------------------------------ */
/* Setting up is a view, not a tab. Both pages split by child now, so who the
   children are and which tournaments exist belong to neither of them. */

group('Setup is a view of its own');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;

  ok('there is a Setup nav button', !!$(d, '#nav-setup'));
  ok('and a Setup view to go with it', !!$(d, '#view-setup'));
  ok('the Kids box lives there', $(d, '#view-setup').contains($(d, '#kidsbox')));
  ok('so does Import from STA', $(d, '#view-setup').contains($(d, '#importbox')));
  ok('and Add a tournament', $(d, '#view-setup').contains($(d, '#addbox')));
  // a scheme is a standing fact about a shape of draw, so it keeps company with
  // the children and the tournaments rather than sitting over the season
  ok('rewards stay with the tournaments page, being the terms it is played on',
     $(d, '#view-matches').contains($(d, '#rewardsbox')));
  ok('and the summary carries the season check with it',
     $(d, '#view-matches').contains($(d, '#summarybox')) &&
     $(d, '#summarybox').contains($(d, '#mnotes')));

  goSetup(dom, d);
  ok('clicking it switches view', $(d, '#view-setup').classList.contains('on'));
  ok('and marks the nav button', $(d, '#nav-setup').classList.contains('on'));
  ok('the header names it', $(d, '#title').textContent === 'Setup', $(d, '#title').textContent);

  // Everything family-level is reachable from here with no kids at all — the
  // old Setup tab only existed once there were two children to hide it behind.
  ok('the add-a-kid row is there from the start', !$(d, '#kidaddrow').hidden);
  addKid(dom, d, 'Olivia', Y - 9);
  ok('adding a kid works with nobody else around', saved(dom).players.length === 1);
  addKid(dom, d, 'Ian', Y - 13);
  ok('and with two', saved(dom).players.length === 2);
  ok('Setup has no child strip of its own', !$(d, '#view-setup').querySelector('[data-who]'));
  ok('the header counts the family',
     $(d, '#tot').textContent === '2' && $(d, '#lab1').textContent === 'Kids',
     $(d, '#tot').textContent + '/' + $(d, '#lab1').textContent);

  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-11-02`, cat: 'Junior (U10)' });
  goSetup(dom, d);
  ok('its list shows every tournament, whoever can enter it',
     $$(d, '#setuplist .tourn').length === 1, $$(d, '#setuplist .tourn').length);
  ok('with a delete', !!$(d, '#setuplist .tourn .tdel'));
  ok('and no rewards or results',
     !$(d, '#setuplist .trewbtn') && !$(d, '#setuplist .res'));
  ok('only who it is for, and it can be changed',
     $$(d, '#setuplist .forpick').length === 2 &&
     $$(d, '#setuplist .forpick').every(b => b.tagName === 'BUTTON'),
     $$(d, '#setuplist .forpick').length);

  // The tournaments page keeps the season and loses the setting up.
  click(dom, $(d, '#nav-matches'));
  ok('the strip is Everyone and the children, nothing more',
     $$(d, '#whofilter button[data-who]').length === 3,
     $$(d, '#whofilter button[data-who]').map(b => b.textContent.trim()).join('|'));
  ok('the row says who is playing', !!$(d, '#tournlist .tourn .join'));
  ok('but no delete', !$(d, '#tournlist .tourn .tdel'));
}

group('Setup edits reach both pages');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia', Y - 9);
  addKid(dom, d, 'Ian', Y - 13);

  // A child added on Setup has to turn up on both strips without a reload.
  click(dom, $(d, '#nav-training'));
  ok('Training gained a strip', $$(d, '#trainwho button[data-who]').length === 3,
     $$(d, '#trainwho button[data-who]').map(b => b.textContent.trim()).join('|'));
  click(dom, $(d, '#nav-matches'));
  ok('and Tournaments gained one too', $$(d, '#whofilter button[data-who]').length === 3);

  // And removing one has to take both strips back down.
  dom.window.confirm = () => true;
  goSetup(dom, d);
  click(dom, $$(d, '.kid .kx')[0]);
  ok('a child removed on Setup is gone', saved(dom).players.length === 1);
  click(dom, $(d, '#nav-training'));
  ok('Training drops its strip', $$(d, '#trainwho button[data-who]').length === 0);
  click(dom, $(d, '#nav-matches'));
  ok('so does Tournaments', $$(d, '#whofilter button[data-who]').length === 0);
}

/* ------------------------------------------------------------------ */
/* Saying who a tournament is for. The age rule is a guess about which
   events a child could enter; this is the answer when a parent has
   actually said which ones are theirs. */

const forChips = d => $$(d, '#setuplist .tourn .forpick');
const forTicks = d => $$(d, '#forrow input[data-forkid]');
// Who it is for is a field in the row now, and its answers live in a panel the
// field opens — so the panel has to be open before there is anything to tick.
const openFor = (dom, d) => {
  if ($(d, '#t-for').getAttribute('aria-expanded') !== 'true') click(dom, $(d, '#t-for'));
};
// The panel redraws itself after every tick, so a box has to be found again
// each time rather than held from before.
const tickFor = (dom, d, name, want) => {
  const cb = forTicks(d).find(x => x.closest('label').textContent.trim() === name);
  if (!cb || cb.checked === want) return;
  cb.checked = want;
  cb.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};
// Tick boxes on the add form, then fill the form and add. Names not listed
// are unticked; passing nothing leaves every child ticked.
const addTournFor = (dom, d, fields, names) => onSetup(dom, d, () => {
  if (names) {
    openFor(dom, d);
    forTicks(d).map(cb => cb.closest('label').textContent.trim())
      .forEach(n => tickFor(dom, d, n, names.includes(n)));
  }
  input(dom, $(d, '#t-name'), fields.name);
  input(dom, $(d, '#t-start'), fields.start);
  if (fields.cat) input(dom, $(d, '#t-cat'), fields.cat);
  if (fields.deadline) input(dom, $(d, '#t-deadline'), fields.deadline);
  click(dom, $(d, '#t-add'));
});

group('an age cap written any of the ways it is written');
{
  const Y = new Date().getFullYear();
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const kidsOn = row => row ? [...row.querySelectorAll('.join.on')].map(b => b.textContent.trim()) : [];

  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia', Y - 9);    // U10
  addKid(dom, d, 'Ian', Y - 13);      // 14&U

  // The cap lives in the category line as often as in the title, and STA is not
  // consistent about how it writes one. The add form's own placeholder is
  // "12U Girls", which used to parse as an adult event and reach nobody.
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-11-02`, cat: '12U Girls' });
  addTourn(dom, d, { name: 'Autumn Cup', start: `${Y}-11-09`, cat: 'U12 Girls' });
  addTourn(dom, d, { name: 'Winter Cup', start: `${Y}-11-16`, cat: '16U Boys' });
  addTourn(dom, d, { name: 'Spring Cup', start: `${Y}-11-23`, cat: '10 & U Girls' });
  addTourn(dom, d, { name: 'Adults Only', start: `${Y}-11-30`, cat: 'Open Singles' });

  click(dom, $(d, '#nav-matches'));
  ok('12U in the category reaches the children it is for',
     kidsOn(rowNamed(d, 'Club Meet')).join(',') === 'Olivia,Ian',
     kidsOn(rowNamed(d, 'Club Meet')));
  ok('U12 written the other way round reads the same',
     kidsOn(rowNamed(d, 'Autumn Cup')).join(',') === 'Olivia,Ian',
     kidsOn(rowNamed(d, 'Autumn Cup')));
  ok('16U is the 13-year-old’s, not the 9-year-old’s',
     kidsOn(rowNamed(d, 'Winter Cup')).join(',') === 'Ian', kidsOn(rowNamed(d, 'Winter Cup')));
  ok('spaces around the & do not hide the token',
     kidsOn(rowNamed(d, 'Spring Cup')).join(',') === 'Olivia', kidsOn(rowNamed(d, 'Spring Cup')));
  ok('an adult event still reaches nobody',
     kidsOn(rowNamed(d, 'Adults Only')).length === 0, kidsOn(rowNamed(d, 'Adults Only')));
}

group('a year in the title is not an age cap');
{
  const Y = new Date().getFullYear();
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const kidsOn = row => row ? [...row.querySelectorAll('.join.on')].map(b => b.textContent.trim()) : [];

  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia', Y - 9);
  addKid(dom, d, 'Ian', Y - 13);
  // Closing up every space used to join the year to the token after it, so
  // "2016 U10" read as a 16&U event and the U10 child lost her own tournament.
  addTourn(dom, d, { name: 'Legacy 2016 U10 Red Competition', start: `${Y}-11-02` });
  addTourn(dom, d, { name: 'Founders 2018 Trophy', start: `${Y}-11-09`, cat: 'Open' });

  click(dom, $(d, '#nav-matches'));
  ok('the U10 token wins over the year beside it',
     kidsOn(rowNamed(d, 'Legacy')).join(',') === 'Olivia', kidsOn(rowNamed(d, 'Legacy')));
  ok('and a bare year is no age group at all',
     kidsOn(rowNamed(d, 'Founders')).length === 0, kidsOn(rowNamed(d, 'Founders')));
}

group('the add form asks who it is for');
{
  const dom = boot();
  const d = dom.window.document;
  goSetup(dom, d);
  ok('one child is asked nothing', $(d, '#forfld').hidden);

  addKid(dom, d, 'Olivia');
  goSetup(dom, d);
  ok('still nothing with one child', $(d, '#forfld').hidden);

  addKid(dom, d, 'Ian');
  goSetup(dom, d);
  ok('two children and the field appears', !$(d, '#forfld').hidden);
  ok('it sits in the row with the rest of the tournament',
     $(d, '#forfld').parentElement === $(d, '.formgrid'), $(d, '#forfld').parentElement?.className);
  ok('and before the button, which stays last',
     [...$(d, '.formgrid').children].indexOf($(d, '#forfld')) ===
     [...$(d, '.formgrid').children].indexOf($(d, '.addbtn')) - 1);
  ok('it says Everyone until told otherwise', $(d, '#t-for').textContent === 'Everyone',
     $(d, '#t-for').textContent);
  ok('the panel is shut', $(d, '#forrow').hidden);

  openFor(dom, d);
  ok('the field opens it', !$(d, '#forrow').hidden);
  ok('a tick box each', forTicks(d).length === 2, forTicks(d).length);
  ok('everyone ticked to start', forTicks(d).every(cb => cb.checked));
  ok('and it says what unticking means',
     $(d, '#fornote').textContent.includes('not the same as'), $(d, '#fornote').textContent);

  tickFor(dom, d, 'Olivia', false);
  ok('the field says who it is for now', $(d, '#t-for').textContent === 'Ian',
     $(d, '#t-for').textContent);
  tickFor(dom, d, 'Ian', false);
  ok('nobody ticked reads as Everyone, because that is what it does',
     $(d, '#t-for').textContent === 'Everyone', $(d, '#t-for').textContent);

  // a click anywhere else puts it away
  tickFor(dom, d, 'Olivia', true);
  tickFor(dom, d, 'Ian', true);
  click(dom, $(d, '#t-name'));
  ok('a click outside shuts the panel', $(d, '#forrow').hidden);
}

group('a tournament added for one child only');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');

  addTournFor(dom, d, { name: 'Ian only', start: offset(40) }, ['Ian']);
  const only = Object.values(saved(dom).forKids)[0];
  ok('the pick is stored', Array.isArray(only) && only.length === 1, JSON.stringify(saved(dom).forKids));
  ok('and it is Ian', only[0] === saved(dom).players.find(p => p.name === 'Ian').id);

  goSetup(dom, d);
  ok('both chips still show on Setup', forChips(d).length === 2, forChips(d).length);
  ok('Ian on, Olivia off',
     forChips(d).filter(b => b.className.includes('on')).length === 1,
     forChips(d).map(b => b.className).join('|'));

  // the tabs are the point: it is on his and not on hers
  click(dom, $(d, '#nav-matches'));
  goTab(dom, d, saved(dom).players.find(p => p.name === 'Ian').id);
  ok('it is on Ian’s tab', $$(d, '#tournlist .tourn').length === 1);
  goTab(dom, d, saved(dom).players.find(p => p.name === 'Olivia').id);
  ok('and not on Olivia’s', $$(d, '#tournlist .tourn').length === 0,
     $$(d, '#tournlist .tourn').length);
  goTab(dom, d, '');
  ok('Everyone still sees it — the season is the family’s',
     $$(d, '#tournlist .tourn').length === 1, $$(d, '#tournlist .tourn').length);

  // and the form went back to asking the whole question
  goSetup(dom, d);
  ok('the next add starts at Everyone again', $(d, '#t-for').textContent === 'Everyone',
     $(d, '#t-for').textContent);
  ok('with the panel shut', $(d, '#forrow').hidden);
  openFor(dom, d);
  ok('and everyone ticked', forTicks(d).every(cb => cb.checked));
}

group('every child ticked stores nothing');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');
  addTournFor(dom, d, { name: 'For anyone', start: offset(40) });
  ok('no list is written', Object.keys(saved(dom).forKids || {}).length === 0,
     JSON.stringify(saved(dom).forKids));

  // Unticking everyone is a real answer — nobody is playing this one — because
  // being on a tournament is now the whole of what says a child is playing it.
  // It appears on no child's tab, but Setup lists every tournament there is, so
  // it is never lost.
  addTournFor(dom, d, { name: 'For nobody', start: offset(41) }, []);
  ok('unticking everyone says nobody, and is stored',
     JSON.stringify(Object.values(saved(dom).forKids)) === '[[]]',
     JSON.stringify(saved(dom).forKids));
  goSetup(dom, d);
  ok('so only the first tournament has anyone on it',
     forChips(d).filter(b => b.className.includes('on')).length === 2,
     forChips(d).filter(b => b.className.includes('on')).length);
  ok('and the empty one says so',
     $$(d, '#setuplist .tourn').filter(r => r.querySelector('.nokid')).length === 1);
}

group('a tournament on nobody’s list says so');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia', Y - 9);
  addKid(dom, d, 'Ian', Y - 13);
  // an adult event: neither child's age group is anywhere near it
  addTournFor(dom, d, { name: 'Advanced Singles', start: offset(40), cat: 'Open' });
  goSetup(dom, d);
  ok('every chip is off', forChips(d).filter(b => b.className.includes('on')).length === 0,
     forChips(d).map(b => b.className).join('|'));
  ok('and the row says nobody has it',
     $(d, '#setuplist .tourn .nokid').textContent.includes('no one'),
     $(d, '#setuplist .tourn .nokid')?.textContent);

  click(dom, forChips(d)[1]);
  ok('pressing a name puts them on it', forChips(d).filter(b => b.className.includes('on')).length === 1);
  ok('and the warning goes', !$(d, '#setuplist .tourn .nokid'));
  ok('which is a stated list, against the age rule',
     Object.values(saved(dom).forKids)[0].length === 1, JSON.stringify(saved(dom).forKids));
  click(dom, $(d, '#nav-matches'));
  goTab(dom, d, saved(dom).players.find(p => p.name === 'Ian').id);
  ok('so it reaches his tab despite his age', $$(d, '#tournlist .tourn').length === 1,
     $$(d, '#tournlist .tourn').length);
}

group('changing who it is for, on the row');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');
  addTournFor(dom, d, { name: 'Club Meet', start: offset(40) });
  goSetup(dom, d);

  ok('both on to begin with', forChips(d).filter(b => b.className.includes('on')).length === 2);
  click(dom, forChips(d)[0]);
  ok('a click drops that child', forChips(d).filter(b => b.className.includes('on')).length === 1,
     forChips(d).map(b => b.className).join('|'));
  ok('which is what got written', Object.values(saved(dom).forKids)[0].length === 1);

  click(dom, forChips(d)[0]);
  ok('clicking back puts them on', forChips(d).filter(b => b.className.includes('on')).length === 2);
  ok('and a list that says what the age rule says is dropped',
     Object.keys(saved(dom).forKids).length === 0, JSON.stringify(saved(dom).forKids));

  // it has to survive a reload
  click(dom, forChips(d)[1]);
  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  const d2 = dom2.window.document;
  goSetup(dom2, d2);
  ok('the pick survives a reload',
     forChips(d2).filter(b => b.className.includes('on')).length === 1,
     forChips(d2).map(b => b.className).join('|'));
}

group('an entry outranks the list');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');
  addTournFor(dom, d, { name: 'Club Meet', start: offset(40) });

  // Olivia has a result on it. Taking her off is still allowed — as often a
  // mis-click as a change of plan — so the afternoon is kept rather than
  // deleted, and putting her back brings it with her.
  click(dom, $(d, '#nav-matches'));
  const olivia = saved(dom).players.find(p => p.name === 'Olivia').id;
  goTab(dom, d, olivia);
  change(dom, $(d, '#tournlist .rwin'), '4');
  ok('her result is stored', saved(dom).entries.length === 1, saved(dom).entries.length);

  goSetup(dom, d);
  const hers = () => forChips(d).find(b => b.dataset.p === olivia);
  ok('her chip is on and pressable', hers().className.includes('on') && !hers().disabled);

  click(dom, hers());
  ok('pressing it takes her off', !hers().className.includes('on'), hers().className);
  ok('and the result is kept, not deleted', saved(dom).entries.length === 1,
     JSON.stringify(saved(dom).entries));
  goTab(dom, d, olivia);
  ok('the tournament is off her season', $$(d, '#tournlist .tourn').length === 0,
     $$(d, '#tournlist .tourn').length);

  goSetup(dom, d);
  click(dom, hers());
  goTab(dom, d, olivia);
  ok('putting her back brings the afternoon with her',
     $(d, '#tournlist .rwin').value === '4', $(d, '#tournlist .rwin').value);
}

group('a child who is not on it has no deadline to miss');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');
  addTournFor(dom, d, { name: 'Ian only', start: offset(40), deadline: offset(5) }, ['Ian']);

  click(dom, $(d, '#nav-matches'));
  goTab(dom, d, saved(dom).players.find(p => p.name === 'Olivia').id);
  ok('nothing nags Olivia', !$(d, '#mnotes').textContent.includes('Entry deadline closing'),
     $(d, '#mnotes').textContent.slice(0, 90));
  goTab(dom, d, saved(dom).players.find(p => p.name === 'Ian').id);
  ok('it still nags Ian', $(d, '#mnotes').textContent.includes('Entry deadline closing'),
     $(d, '#mnotes').textContent.slice(0, 90));
}

group('a child leaving takes their list with them');
{
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Olivia');
  addKid(dom, d, 'Ian');
  addTournFor(dom, d, { name: 'Ian only', start: offset(40) }, ['Ian']);
  ok('a list exists', Object.keys(saved(dom).forKids).length === 1);

  dom.window.confirm = () => true;
  goSetup(dom, d);
  const ian = saved(dom).players.find(p => p.name === 'Ian').id;
  click(dom, $$(d, '#kidrow .kx').find(b => b.dataset.kid === ian));
  ok('Ian is gone', saved(dom).players.length === 1);
  ok('and the list he was the whole of goes too',
     Object.keys(saved(dom).forKids || {}).length === 0, JSON.stringify(saved(dom).forKids));
  click(dom, $(d, '#nav-matches'));
  ok('the tournament is still Olivia’s to see', $$(d, '#tournlist .tourn').length === 1);
}

group('a list of a child who is gone does not load');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'Block', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'pa', name: 'Olivia', birthYear: Y - 9, colour: '#5B9BD5' }],
    entries: [], manualMatches: [
      { id: 'm1', source: 'manual', name: 'Club Meet', start: `${Y}-11-02`, end: `${Y}-11-02` }],
    trips: [], rewards: {},
    forKids: { m1: ['ghost'], m2: ['pa'] },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  ok('a list naming nobody real is dropped', !saved(dom).forKids.m1, JSON.stringify(saved(dom).forKids));
  ok('a list naming a real child is kept', !!saved(dom).forKids.m2);
  click(dom, $(d, '#nav-matches'));
  ok('and the tournament is still readable', $$(d, '#tournlist .tourn').length === 1);
}

/* ------------------------------------------------------------------ */
/* The same tournament, twice. Only the bulk import ever checked, and it
   checked on an id the link path did not give itself — so an event added
   through its own STA link could be added again and again. */

group('the same tournament does not go in twice');
{
  const SLUG = 'sta-spex-u10-red-competition-vi-2026';
  const LINK = `https://www-new.singtennis.org.sg/tournaments/${SLUG}?type=information`;
  const BY_SLUG = {
    status: 'Success', message: '', data: {
      tournamentId: 297, slug: SLUG,
      tournamentName: 'STA SPEX U10 Red Competition VI 2026',
      tournamentLevelName: 'Junior (U10)', tournamentTypeName: 'STA', isU10: true,
      venue: 'Yio Chu Kang Tennis Centre',
      tournamentStartDate: '01/08/2026', tournamentEndDate: '09/08/2026',
      closingDeadline: '17/07/2026',
    },
  };
  const bootApi = () => new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (url, opts) => {
        if (!String(url).includes('singtennis.org.sg')) return Promise.resolve({ ok: false, status: 404 });
        const body = opts && opts.body ? JSON.parse(opts.body) : null;
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(
          body && body.slug === SLUG ? BY_SLUG : { status: 'Failed', message: '', data: null }) });
      };
    },
  });
  const settle = () => new Promise(r => setTimeout(r, 30));
  const lookAdd = async (dom, d, link) => {
    input(dom, $(d, '#t-url'), link);
    click(dom, $(d, '#t-lookup'));
    await settle();
    click(dom, $(d, '#t-add'));
  };

  const dom = bootApi();
  const d = dom.window.document;
  click(dom, $(d, '#nav-setup'));

  await lookAdd(dom, d, LINK);
  ok('a link-added tournament is in', $$(d, '#setuplist .tourn').length === 1,
     $$(d, '#setuplist .tourn').length);
  // sta-297 is the id the bulk import gives this same tournament, which is what
  // lets the two paths recognise each other at all.
  ok('and it takes the id the import would give it',
     saved(dom).manualMatches[0].id === 'sta-297', saved(dom).manualMatches[0].id);
  ok('so it is an STA tournament, badge and all',
     saved(dom).manualMatches[0].source === 'sta' && !!$(d, '#setuplist .tourn .src.sta'),
     saved(dom).manualMatches[0].source);

  await lookAdd(dom, d, LINK);
  ok('the same link a second time adds nothing', $$(d, '#setuplist .tourn').length === 1,
     $$(d, '#setuplist .tourn').length);
  ok('and says which one it is already', $(d, '#addnote').textContent.includes('already on the list'),
     $(d, '#addnote').textContent);
  ok('naming it', $(d, '#addnote').textContent.includes('Red Competition VI'), $(d, '#addnote').textContent);

  // typed by hand, no id to match on: the name and the day are all there is
  addTourn(dom, d, { name: 'sta spex u10 red competition vi 2026  ', start: '2026-08-01' });
  ok('the same name and day typed by hand adds nothing too',
     $$(d, '#setuplist .tourn').length === 1, $$(d, '#setuplist .tourn').length);
  ok('case and stray spaces do not get past it',
     $(d, '#addnote').textContent.includes('already on the list'), $(d, '#addnote').textContent);

  // a real second event: same name, a different weekend
  addTourn(dom, d, { name: 'STA SPEX U10 Red Competition VI 2026', start: '2026-09-05' });
  ok('the same name on another day is a different tournament',
     $$(d, '#setuplist .tourn').length === 2, $$(d, '#setuplist .tourn').length);
  ok('and the note is cleared once one goes in', $(d, '#addnote').textContent === '',
     $(d, '#addnote').textContent);
}

group('an edited link does not borrow the id');
{
  const SLUG = 'sta-spex-u10-red-competition-vi-2026';
  const BY_SLUG = {
    status: 'Success', message: '', data: {
      tournamentId: 297, slug: SLUG, tournamentName: 'Red Competition VI',
      tournamentLevelName: 'Junior (U10)', tournamentTypeName: 'STA',
      venue: 'Yio Chu Kang', tournamentStartDate: '01/08/2026',
      tournamentEndDate: '09/08/2026', closingDeadline: '17/07/2026',
    },
  };
  const dom = new JSDOM(SRC, {
    runScripts: 'dangerously', url: 'https://example.test/', pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = (url, opts) => {
        if (!String(url).includes('singtennis.org.sg')) return Promise.resolve({ ok: false, status: 404 });
        const body = opts && opts.body ? JSON.parse(opts.body) : null;
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(
          body && body.slug === SLUG ? BY_SLUG : { status: 'Failed', message: '', data: null }) });
      };
    },
  });
  const d = dom.window.document;
  click(dom, $(d, '#nav-setup'));
  input(dom, $(d, '#t-url'), `https://www-new.singtennis.org.sg/tournaments/${SLUG}`);
  click(dom, $(d, '#t-lookup'));
  await new Promise(r => setTimeout(r, 30));
  // the link is changed after the lookup: whatever is added now is not the
  // tournament that was resolved, so it must not carry its id
  input(dom, $(d, '#t-url'), 'https://www-new.singtennis.org.sg/tournaments/something-else');
  input(dom, $(d, '#t-name'), 'Something Else');
  input(dom, $(d, '#t-start'), '2026-08-01');
  click(dom, $(d, '#t-add'));
  ok('it is added', saved(dom).manualMatches.length === 1);
  ok('but with an id of its own, not the resolved one',
     saved(dom).manualMatches[0].id !== 'sta-297' && saved(dom).manualMatches[0].source === 'manual',
     saved(dom).manualMatches[0].id + '/' + saved(dom).manualMatches[0].source);
}

group('duplicates already on the list are pointed out');
{
  const Y = new Date().getFullYear();
  const twice = n => ({ id: n, source: 'manual', name: 'Red Competition VI',
                        start: `${Y}-08-01`, end: `${Y}-08-09` });
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'Block', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1', players: [], entries: [],
    manualMatches: [twice('m1'), twice('m2'),
                    { id: 'm3', source: 'manual', name: 'Something Else',
                      start: `${Y}-09-05`, end: `${Y}-09-05` }],
    trips: [], rewards: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-setup'));
  ok('both copies are still there — nothing is merged behind your back',
     $$(d, '#setuplist .tourn').length === 3, $$(d, '#setuplist .tourn').length);
  ok('and both are badged', $$(d, '#setuplist .tourn .dupe').length === 2,
     $$(d, '#setuplist .tourn .dupe').length);
  ok('the one that is not a duplicate is not badged',
     $$(d, '#setuplist .tourn').filter(r => r.textContent.includes('Something Else'))
       .every(r => !r.querySelector('.dupe')));

  // deleting one clears the badge from the other
  dom.window.confirm = () => true;
  click(dom, $(d, '#setuplist .tourn .tdel'));
  ok('one delete is the whole fix', $$(d, '#setuplist .tourn').length === 2 &&
     $$(d, '#setuplist .tourn .dupe').length === 0,
     $$(d, '#setuplist .tourn .dupe').length);
  ok('the tournaments page never badged anything',
     (click(dom, $(d, '#nav-matches')), !$(d, '#tournlist .dupe')));
}

/* ------------------------------------------------------------------ */
/* A result is a fact about the afternoon, not about money, and a season
   is worth keeping somewhere that is not one browser. */

group('results do not wait on rewards');
{
  const Y = new Date().getFullYear();
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const resOf = (d, t, kid) => {
    const box = rowNamed(d, t).querySelector('.results');
    return box ? [...box.querySelectorAll('.res')].find(r => r.textContent.trim().startsWith(kid)) : null;
  };

  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 13);
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });
  click(dom, $(d, '#nav-matches'));

  ok('he is on it, so the boxes are there with nothing set to pay',
     !!resOf(d, 'Club Meet', 'Ian'));
  ok('and the row says nothing about money',
     !resOf(d, 'Club Meet', 'Ian').querySelector('.rpay') &&
     !resOf(d, 'Club Meet', 'Ian').textContent.includes('No result yet'),
     resOf(d, 'Club Meet', 'Ian').textContent);

  change(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rwin'), '3');
  change(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rpl'), '2');
  const e = saved(dom).entries[0];
  ok('the wins are kept', e.wins === 3, JSON.stringify(e));
  ok('so is the place', e.place === 2, JSON.stringify(e));
  ok('still no money on a tournament that pays none',
     !resOf(d, 'Club Meet', 'Ian').querySelector('.rpay'));

  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#nav-matches'));
  ok('and they survive a reload',
     resOf(d2, 'Club Meet', 'Ian').querySelector('.rwin').value === '3',
     resOf(d2, 'Club Meet', 'Ian').querySelector('.rwin').value);
}

group('the shape of a draw is set where tournaments are');
{
  const NEW = '::new::';   // what "Something else…" is worth, in the markup
  // What shape a draw is belongs to the event, so it is answered on Setup with
  // the rest of what a tournament is — and the answer is worth having as the
  // tournament goes on the list, not chased afterwards. The season still reads
  // it, because a row that pays nothing has to give some account of itself.
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 9);
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });

  goSetup(dom, d);
  const pick = () => $(d, '#setuplist .tourn [data-tag]');
  ok('Setup carries the picker', !!pick() && pick().tagName === 'SELECT', pick() && pick().tagName);
  ok('and it starts untagged, which is a state rather than a fault',
     pick().value === '' && !pick().classList.contains('set'), pick().value);
  ok('the shapes the app names itself are always on offer, so the first is a pick',
     [...pick().options].map(o => o.textContent).slice(0, 3).join() === 'untagged,Group,Knockout',
     [...pick().options].map(o => o.textContent).join());

  click(dom, $(d, '#nav-matches'));
  ok('the season does not offer to change it', !$(d, '#tournlist .tourn [data-tag]'));
  ok('but says so, an untagged tournament being one that cannot pay',
     $(d, '#tournlist .tdraw').textContent.includes('untagged') &&
     $(d, '#tournlist .tdraw').classList.contains('none'),
     $(d, '#tournlist .tdraw').textContent);

  goSetup(dom, d);
  change(dom, pick(), 'Knockout');
  ok('choosing one marks the picker',
     pick().classList.contains('set') && pick().value === 'Knockout', pick().value);
  ok('and it is stored against the tournament',
     Object.values(saved(dom).matchTag).join() === 'Knockout',
     JSON.stringify(saved(dom).matchTag));

  click(dom, $(d, '#nav-matches'));
  ok('the season reads it back, plainly',
     $(d, '#tournlist .tdraw').textContent === 'Knockout' &&
     !$(d, '#tournlist .tdraw').classList.contains('none'),
     $(d, '#tournlist .tdraw').textContent);

  goSetup(dom, d);
  change(dom, pick(), '');
  ok('and untagged is a choice like any other',
     Object.keys(saved(dom).matchTag).length === 0, JSON.stringify(saved(dom).matchTag));

  // a shape nobody has used yet is still reachable, just not the usual way
  let asked = '';
  const sel = pick();
  sel.value = NEW;
  dom.window.prompt = msg => { asked = msg; return 'Round robin'; };
  sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  ok('“Something else…” asks for a name', asked.includes('shape of draw'), asked);
  ok('and files the tournament under it',
     Object.values(saved(dom).matchTag).join() === 'Round robin',
     JSON.stringify(saved(dom).matchTag));
  ok('which then joins the choices, so the next one is a pick',
     [...pick().options].map(o => o.textContent).includes('Round robin'),
     [...pick().options].map(o => o.textContent).join());

  // and backing out of it changes nothing
  addTourn(dom, d, { name: 'Second Meet', start: `${Y}-04-07` });
  goSetup(dom, d);
  const second = () => $$(d, '#setuplist .tourn').find(r => r.textContent.includes('Second'))
                          .querySelector('[data-tag]');
  const before = JSON.stringify(saved(dom).matchTag);
  const s2 = second();
  s2.value = NEW;
  dom.window.prompt = () => null;
  s2.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  ok('cancelling leaves the tournament as it was',
     JSON.stringify(saved(dom).matchTag) === before, JSON.stringify(saved(dom).matchTag));
  ok('and the picker goes back to what it was showing', second().value === '', second().value);
}

group('the draw type is answered as the tournament goes on');
{
  // Chasing it afterwards is how a tournament ends up untagged and quietly
  // paying nothing, so the form asks while the rest of the tournament is being
  // typed. Categories left the form with it: nothing there is worth typing by
  // hand, the age groups coming out of the name.
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 9);
  goSetup(dom, d);

  ok('the form asks for the draw type, and asks it as a choice',
     !!$(d, '#t-tag') && $(d, '#t-tag').tagName === 'SELECT',
     $(d, '#t-tag') && $(d, '#t-tag').tagName);
  ok('and no longer asks for categories',
     $(d, '#t-cat').closest('.fld').hidden, 'the field is still on show');

  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07`, tag: 'Knockout' });
  ok('the tournament goes on tagged',
     Object.values(saved(dom).matchTag).join() === 'Knockout',
     JSON.stringify(saved(dom).matchTag));
  ok('and the row says so straight away',
     $(d, '#setuplist .ttag').value === 'Knockout', $(d, '#setuplist .ttag').value);
  ok('the field goes back to untagged for the next one',
     $(d, '#t-tag').value === '', $(d, '#t-tag').value);

  ok('the shapes on offer are the same list every time',
     [...$(d, '#t-tag').options].map(o => o.textContent).slice(0, 3).join() ===
       'untagged,Group,Knockout',
     [...$(d, '#t-tag').options].map(o => o.textContent).join());

  // left unpicked, it is untagged — which is a state, not a failure to add
  addTourn(dom, d, { name: 'Second Meet', start: `${Y}-04-07` });
  ok('leaving it untagged still adds the tournament',
     $$(d, '#setuplist .tourn').length === 2, $$(d, '#setuplist .tourn').length);
  ok('untagged, and saying so',
     $$(d, '#setuplist .ttag').filter(b => b.value === '').length === 1,
     $$(d, '#setuplist .ttag').map(b => b.value).join());

  // the age rule still works without categories, reading the name instead
  addTourn(dom, d, { name: 'STA SPEX U10 Red Ball', start: `${Y}-05-07` });
  addKid(dom, d, 'Olivia', Y - 15);
  goSetup(dom, d);
  const u10 = $$(d, '#setuplist .tourn').find(r => r.textContent.includes('U10'));
  ok('the age group still comes out of the name with no categories typed',
     [...u10.querySelectorAll('.forpick.on')].map(b => b.textContent.trim()).join() === 'Ian',
     [...u10.querySelectorAll('.forpick')].map(b => b.textContent.trim() + (b.className.includes('on') ? '*' : '')).join());
}

group('a tag is spelled the way it is written');
{
  // Matching ignores case, so Group and group are one tag and not two quietly
  // paying different money. The spelling that shows is the one somebody typed.
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 9);
  addTourn(dom, d, { name: 'First Meet', start: `${Y}-03-07` });
  addTourn(dom, d, { name: 'Second Meet', start: `${Y}-04-07` });
  const NEW = '::new::';
  const setupRow = t => $$(d, '#setuplist .tourn').find(r => r.textContent.includes(t));
  const pickOf = t => setupRow(t).querySelector('[data-tag]');
  // Naming one nobody has used is the one place a spelling is still typed.
  const nameIt = (t, tag) => {
    const sel = pickOf(t);
    sel.value = NEW;
    dom.window.prompt = () => tag;
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  };

  goSetup(dom, d);
  change(dom, pickOf('First'), 'Knockout');
  ok('the capital is kept, not flattened away',
     pickOf('First').value === 'Knockout', pickOf('First').value);

  // a name typed in another case joins the tag already there
  nameIt('Second', 'knockout');
  ok('a different spelling joins the tag already there',
     pickOf('Second').value === 'Knockout', pickOf('Second').value);
  ok('so there is one tag stored and not two',
     new Set(Object.values(saved(dom).matchTag)).size === 1,
     JSON.stringify(saved(dom).matchTag));

  click(dom, $(d, '#nav-matches'));
  ok('and one line in the rewards box',
     $$(d, '.rewkid .rknm').map(e => e.textContent).join() === 'Knockout',
     $$(d, '.rewkid .rknm').map(e => e.textContent).join());

  // one scheme, written against the other spelling, still pays both
  click(dom, $(d, '.rewadd button'));
  input(dom, $(d, '#r-tag'), 'KNOCKOUT');
  click(dom, $(d, '#r-kind-knockout'));
  input(dom, $(d, '#r-win'), '20');
  click(dom, $(d, '#r-ok'));
  ok('a scheme written in another case files under the tag that exists',
     Object.keys(saved(dom).schemes).join() === 'Knockout',
     Object.keys(saved(dom).schemes).join());
  change(dom, $$(d, '#tournlist .rwin')[0], '2');
  ok('and pays the tournaments carrying it',
     $(d, '#tournlist .rpay').textContent === '$40', $(d, '#tournlist .rpay').textContent);

  // renaming is the one time the typed spelling wins outright
  click(dom, $(d, '#rewrow [data-rewtag]'));
  input(dom, $(d, '#r-tag'), 'Knock-out');
  click(dom, $(d, '#r-ok'));
  ok('a rename takes the tournaments with it',
     new Set(Object.values(saved(dom).matchTag)).has('Knock-out'),
     JSON.stringify(saved(dom).matchTag));
  ok('and the money never lapses', $(d, '#tournlist .rpay').textContent === '$40',
     $(d, '#tournlist .rpay').textContent);
}

group('tags written before they kept their case');
{
  // Everything used to be flattened on the way in. The two the app names itself
  // get their capitals back; anything a parent chose is left as they wrote it.
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' }],
    manualMatches: [
      { id: 'm1', source: 'manual', name: 'One', start: `${Y}-11-02`, end: `${Y}-11-02` },
      { id: 'm2', source: 'manual', name: 'Two', start: `${Y}-11-09`, end: `${Y}-11-09` },
      { id: 'm3', source: 'manual', name: 'Three', start: `${Y}-11-16`, end: `${Y}-11-16` }],
    entries: [], trips: [], rewards: {}, forKids: {},
    schemes: { group: { kind: 'group', perWin: 5, places: [], improve: 0, bestEver: 0, note: '' } },
    matchTag: { m1: 'group', m2: 'knockout', m3: 'red ball group' },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  const st = saved(dom);
  ok('the two the app names itself are capitalised',
     st.matchTag.m1 === 'Group' && st.matchTag.m2 === 'Knockout', JSON.stringify(st.matchTag));
  ok('a tag of somebody’s own choosing is left alone',
     st.matchTag.m3 === 'red ball group', st.matchTag.m3);
  ok('and the scheme moves with its tag',
     Object.keys(st.schemes).join() === 'Group', Object.keys(st.schemes).join());
  // "One" is the tournament tagged Group; newest first puts "Three" on top
  const one = () => $$(d, '#tournlist .tourn').find(r => r.textContent.includes('One'));
  ok('so it still pays what it did',
     (change(dom, one().querySelector('.rwin'), '3'),
      one().querySelector('.rpay').textContent === '$15'),
     one().querySelector('.rpay') && one().querySelector('.rpay').textContent);
}

group('taking the figures the dialog offers');
{
  // The grey figures are placeholders, so a dialog that looks filled in saves
  // nothing and every tournament then pays nothing, with no line anywhere to
  // say why. "Use these" turns them into values.
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 9);
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });
  goSetup(dom, d);
  change(dom, $(d, '#setuplist .tourn [data-tag]'), 'Group');
  click(dom, $(d, '#nav-matches'));

  click(dom, $(d, '#rewrow [data-rewtag]'));
  ok('the lines show figures without holding them',
     $(d, '#r-win').placeholder === '5' && $(d, '#r-win').value === '',
     `${$(d, '#r-win').placeholder}/${$(d, '#r-win').value}`);
  ok('and the note says they pay nothing until taken',
     $(d, '#r-hint').textContent.includes('pay nothing until taken'),
     $(d, '#r-hint').textContent);

  // saving against the placeholders is the trap: it stores nothing
  click(dom, $(d, '#r-ok'));
  // Whatever is written down, nothing is owed: every line came back nought, so
  // the box still says so and no tournament pays.
  ok('saving them untouched leaves nothing set',
     $(d, '#rewrow').textContent.includes('no scheme yet'), $(d, '#rewrow').textContent);
  ok('and no line is paid', (saved(dom).schemes.Group || {}).perWin === 0,
     JSON.stringify(saved(dom).schemes));

  click(dom, $(d, '#rewrow [data-rewtag]'));
  click(dom, $(d, '#r-take'));
  ok('“Use these” fills the lines as values',
     $(d, '#r-win').value === '5' && $(d, '#r-p1').value === '50' &&
     $(d, '#r-p3').value === '10' && $(d, '#r-best').value === '20',
     [$(d, '#r-win').value, $(d, '#r-p1').value, $(d, '#r-p3').value].join());
  ok('but not a line this shape has no way to pay',
     $(d, '#r-qf').value === '' && $(d, '#r-init').value === '',
     `${$(d, '#r-qf').value}/${$(d, '#r-init').value}`);

  click(dom, $(d, '#r-ok'));
  ok('and saving now stores the scheme', saved(dom).schemes.Group.perWin === 5,
     JSON.stringify(saved(dom).schemes));
  ok('so the box at the top reads it back',
     $(d, '#rewrow').textContent.includes('$5 a win'), $(d, '#rewrow').textContent);

  // and the money lands on the row, which is the whole point
  change(dom, $(d, '#tournlist .rwin'), '3');
  change(dom, $(d, '#tournlist .rpl'), '2');
  ok('a result now pays', $(d, '#tournlist .rpay').textContent === '$45',
     $(d, '#tournlist .rpay').textContent);
  ok('and shows how it was reached',
     $(d, '#tournlist .rwhy').textContent === '3 wins $15 · 2nd $30',
     $(d, '#tournlist .rwhy').textContent);

  // a knockout offers its own figures, and its own lines
  click(dom, $(d, '#rewrow [data-rewtag]'));
  click(dom, $(d, '#r-kind-knockout'));
  click(dom, $(d, '#r-take'));
  ok('the knockout column is taken whole',
     $(d, '#r-init').value === '20' && $(d, '#r-win').value === '20' &&
     $(d, '#r-qf').value === '50' && $(d, '#r-p2').value === '80',
     [$(d, '#r-init').value, $(d, '#r-win').value, $(d, '#r-qf').value].join());
  ok('and a knockout is given no third place, having none to award',
     $(d, '#r-p3').value === '' && $(d, '#r-p4').value === '',
     `${$(d, '#r-p3').value}/${$(d, '#r-p4').value}`);
}

group('a plan written for one child, fitted to the other');
{
  /* The weeks a block runs, the days it rests, the shape of a build-up — none
     of that is different because the child is. What differs is an hour here and
     a session there, which is an edit rather than a second afternoon's work. */
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  const blocks = () => saved(dom).blocks;
  const copier = () => $(d, '#copyto');
  const opts = () => [...copier().options];

  // Copying is an edit, so it is asked on the tab of the child being copied
  // from rather than on the overview, which edits nothing.
  click(dom, trainTabs(d)[1]);
  ok('the copier offers the child the block does not belong to',
     !copier().hidden && opts().length === 2 && opts()[1].textContent === 'Ian',
     opts().map(o => o.textContent).join('|'));
  ok('and never the child it already belongs to',
     !opts().some(o => o.value === 'pa'), opts().map(o => o.value).join('|'));

  const before = JSON.parse(JSON.stringify(activeBlock(dom)));
  change(dom, copier(), 'pb');

  ok('a copy is made rather than the block being handed over',
     blocks().length === 3, blocks().length);
  const copy = activeBlock(dom);
  ok('the page lands on the copy', copy.id !== before.id, copy.id);
  ok('which belongs to the other child', copy.playerId === 'pb', copy.playerId);
  ok('the original stays where it was',
     JSON.stringify(blocks().find(b => b.id === 'ba')) === JSON.stringify(before),
     JSON.stringify(blocks().find(b => b.id === 'ba')));
  ok('the copy keeps the name, the start and the length',
     copy.name === before.name && copy.start === before.start && copy.days === before.days,
     [copy.name, copy.start, copy.days].join(' / '));
  ok('and every session in the plan',
     JSON.stringify(copy.plan) === JSON.stringify(before.plan),
     JSON.stringify(copy.plan));

  ok('the strip moves to the child it was copied to',
     trainTabs(d).find(b => b.classList.contains('on')).textContent.startsWith('Ian'),
     trainTabs(d).map(b => b.textContent.trim()).join('|'));
  ok('and the copy is the block being shown',
     blockTabs(d).find(b => b.classList.contains('on')).textContent.includes('Her block'),
     blockTabs(d).map(b => b.textContent.trim()).join('|'));
  ok('the copier now offers the child it came from',
     opts().some(o => o.value === 'pa'), opts().map(o => o.textContent).join('|'));
  ok('and it goes back to asking rather than holding an answer',
     copier().value === '', copier().value);

  // The two go their own ways from the moment the copy is made — which is the
  // whole point of making one.
  tap(dom, 'g2', daySlots(d, 1)[0]);
  ok('editing the copy leaves the original alone',
     JSON.stringify(blocks().find(b => b.id === 'ba')) === JSON.stringify(before),
     JSON.stringify(blocks().find(b => b.id === 'ba')));
  ok('and the copy is the one that changed',
     JSON.stringify(activeBlock(dom).plan) !== JSON.stringify(before.plan),
     JSON.stringify(activeBlock(dom).plan));
}

group('with one child there is nobody to copy a plan to');
{
  const dom = boot();
  const d = dom.window.document;
  ok('the copier stays out of the way', $(d, '#copyto').hidden);
}

group('every child is asked the same questions about a block');
{
  /* The bar describes a block. On a child with none of their own it used to
     keep the last one's name and dates — somebody else's camp, shown as
     theirs, and shown without the two controls that would have said whose. */
  const dom = boot({ [KEY]: twoKidPlan() });
  const d = dom.window.document;
  const bar = () => $(d, '#blockedit');
  const shown = () => [...bar().querySelectorAll('[id]')]
    .filter(el => !el.hidden).map(el => el.id).sort().join('|');

  click(dom, trainTabs(d).find(b => b.textContent.startsWith('Olivia')));
  const hers = shown();
  ok('her block is described in full', !bar().hidden && hers.includes('copyto'), hers);

  click(dom, trainTabs(d).find(b => b.textContent.startsWith('Ian')));
  ok('his block is asked exactly the same', !bar().hidden && shown() === hers, shown());

  // and a child with no block of their own is shown no block at all
  click(dom, trainTabs(d).find(b => b.textContent.startsWith('Olivia')));
  dom.window.confirm = () => true;
  click(dom, $(d, '#btn-delete'));
  ok('with nothing of her own the bar goes rather than lying',
     bar().hidden, $(d, '#blockname').value);
  ok('and the page says why', $(d, '#notes').textContent.includes('No blocks for Olivia'),
     $(d, '#notes').textContent.trim());
}

group('the block bar is one row');
{
  const dom = boot();
  const d = dom.window.document;
  const bars = $$(d, '#view-training .bar');
  ok('the block is described and acted on from one bar', bars.length === 1, bars.length);
  ok('the fields and the actions are all in it',
     ['blockname', 'start', 'ends', 'copyto', 'btn-clear', 'btn-copy',
      'btn-print', 'btn-delete'].every(id => bars[0].contains($(d, '#' + id))),
     bars[0].textContent.trim());
  // A plan is somebody's work by the time they would think of reloading over it.
  ok('and nothing offers to lay the suggested plan down again',
     !$(d, '#btn-reset') && !bars[0].textContent.includes('suggested'),
     bars[0].textContent.trim());
}

group('a child can be renamed without losing them');
{
  /* A name was the one thing about a child that could not be changed, so
     correcting one — Ian to Ian Lin, so a draw sheet can be matched against
     it — cost the child themselves: removing and adding again takes their
     entries, their results and every list naming them with it. */
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' },
              { id: 'p2', name: 'Olivia', birthYear: Y - 9, colour: '#D6E64B' }],
    manualMatches: [{ id: 'm1', source: 'manual', name: 'Club Meet',
                      start: `${Y - 1}-03-07`, end: `${Y - 1}-03-08` }],
    entries: [{ matchId: 'm1', playerId: 'p1', wins: 4, place: 2 }],
    trips: [], rewards: {}, forKids: { m1: ['p1'] },
    schemes: { Group: { kind: 'group', perWin: 5, places: [], improve: 0, bestEver: 0 } },
    matchTag: { m1: 'Group' },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  goSetup(dom, d);

  const box = name => $$(d, '#kidrow .knm').find(i => i.value === name);
  ok('a name is a field, not a label', !!box('Ian') && box('Ian').tagName === 'INPUT',
     box('Ian') && box('Ian').tagName);

  change(dom, box('Ian'), 'Ian Lin');
  ok('the new name is stored', saved(dom).players[0].name === 'Ian Lin',
     saved(dom).players[0].name);
  ok('and the child is the same child', saved(dom).players[0].id === 'p1',
     saved(dom).players[0].id);
  ok('their result is untouched',
     JSON.stringify(saved(dom).entries) ===
       JSON.stringify([{ matchId: 'm1', playerId: 'p1', wins: 4, place: 2 }]),
     JSON.stringify(saved(dom).entries));
  ok('and the list naming them still names them',
     JSON.stringify(saved(dom).forKids.m1) === '["p1"]',
     JSON.stringify(saved(dom).forKids));

  click(dom, $(d, '#nav-matches'));
  click(dom, $(d, '#pastfold'));
  ok('the season reads the new name',
     $(d, '#tournlist .res .rnm').textContent === 'Ian Lin',
     $(d, '#tournlist .res .rnm').textContent);
  ok('and goes on paying what it paid',
     $(d, '#tournlist .rpay').textContent === '$20', $(d, '#tournlist .rpay').textContent);
  ok('the summary reads it too',
     $(d, '#sumrows').textContent.includes('Ian Lin'), $(d, '#sumrows').textContent);
  ok('and the filter', $$(d, '#whofilter button[data-who]')
       .some(b => b.textContent.trim().startsWith('Ian Lin')),
     $$(d, '#whofilter button[data-who]').map(b => b.textContent.trim()).join('|'));

  // a name is not a thing that can be taken away
  goSetup(dom, d);
  change(dom, box('Ian Lin'), '   ');
  ok('emptying it puts the name back rather than leaving nobody',
     saved(dom).players[0].name === 'Ian Lin', saved(dom).players[0].name);
  ok('and the box says so', !!box('Ian Lin'),
     $$(d, '#kidrow .knm').map(i => i.value).join('|'));

  change(dom, box('Ian Lin'), '  Ian   Lin  ');
  ok('stray spaces are tidied rather than stored',
     saved(dom).players[0].name === 'Ian Lin', JSON.stringify(saved(dom).players[0].name));

  change(dom, $$(d, '#kidrow .knm').find(i => i.value === 'Olivia'), 'Olivia Lin');
  ok('the other child is renamed on their own',
     saved(dom).players.map(p => p.name).join() === 'Ian Lin,Olivia Lin',
     saved(dom).players.map(p => p.name).join());
}

group('where the season stands, per child');
{
  /* The season check says what wants doing. The summary says where things
     stand, which is the other half of the same glance — and it reads above the
     list rather than under it. The schemes went the other way, to Setup: what a
     shape of draw pays is a standing fact about the family, not a wall of
     figures to hold over the season being read. */
  const Y = new Date().getFullYear();
  const sum = (d, kid) => ([...$$(d, '#sumrows .sumrow')]
    .find(r => r.textContent.trim().startsWith(kid)) || {}).textContent || '';
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' },
              { id: 'p2', name: 'Olivia', birthYear: Y - 9, colour: '#D6E64B' }],
    manualMatches: [
      { id: 'm1', source: 'manual', name: 'Old One', start: `${Y - 1}-03-01`, end: `${Y - 1}-03-02` },
      { id: 'm2', source: 'manual', name: 'Old Two', start: `${Y - 1}-05-01`, end: `${Y - 1}-05-02` },
      { id: 'm3', source: 'manual', name: 'To Come', start: `${Y + 1}-04-01`, end: `${Y + 1}-04-02` }],
    entries: [{ matchId: 'm1', playerId: 'p1', wins: 3, place: 2 },
              { matchId: 'm2', playerId: 'p1', wins: 4, place: 1 },
              { matchId: 'm1', playerId: 'p2', wins: 1, place: 6 }],
    trips: [], rewards: {},
    forKids: { m1: ['p1', 'p2'], m2: ['p1'], m3: ['p1', 'p2'] },
    schemes: { Group: { kind: 'group', perWin: 5, places: [], improve: 0, bestEver: 0 } },
    matchTag: { m1: 'Group', m2: 'Group', m3: 'Group' },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));

  ok('the season has a summary above it',
     !!$(d, '#summarybox') && $(d, '#view-matches').contains($(d, '#summarybox')));
  ok('and the season check is inside it rather than a box of its own',
     $(d, '#summarybox').contains($(d, '#mnotes')) && !$(d, '#checksbox'));
  ok('the terms are shown with all players', !$(d, '#rewardsbox').hidden);

  ok('a child is counted across the whole season',
     sum(d, 'Ian').includes('3 tournaments') && sum(d, 'Ian').includes('2 results'),
     sum(d, 'Ian'));
  ok('their wins are added up', sum(d, 'Ian').includes('7 wins'), sum(d, 'Ian'));
  ok('and so is what it paid', sum(d, 'Ian').includes('$35'), sum(d, 'Ian'));
  ok('the other child is counted separately',
     sum(d, 'Olivia').includes('2 tournaments') && sum(d, 'Olivia').includes('1 result') &&
     sum(d, 'Olivia').includes('$5'), sum(d, 'Olivia'));
  ok('one is singular and more than one is not',
     sum(d, 'Olivia').includes('1 result') && !sum(d, 'Olivia').includes('1 results'),
     sum(d, 'Olivia'));
  ok('the two purses are never added together',
     !$(d, '#summarybox').textContent.includes('$40'), $(d, '#summarybox').textContent);

  // it follows the filters, a year picked being a year summed
  const yearBtn = y => $$(d, '#whofilter button[data-year]')
    .find(b => b.textContent.trim() === y);
  click(dom, yearBtn(String(Y + 1)));
  ok('a year picked is a year summed',
     sum(d, 'Ian').includes('1 tournament') && sum(d, 'Ian').includes('0 results'),
     sum(d, 'Ian'));
  ok('and nothing earned says so rather than showing nought',
     sum(d, 'Ian').includes('nothing yet'), sum(d, 'Ian'));

  click(dom, yearBtn('All years'));
  const kidBtn = name => $$(d, '#whofilter button[data-who]')
    .find(b => b.textContent.trim().startsWith(name));
  click(dom, kidBtn('Olivia'));
  ok('a child picked is the only one summed',
     !!sum(d, 'Olivia') && !sum(d, 'Ian'),
     [...$$(d, '#sumrows .sumrow')].map(r => r.textContent).join(' | '));
  // filtered to one child the question is how their season is going, and the
  // terms the whole family plays on are not part of it
  ok('and the terms step aside for them', $(d, '#rewardsbox').hidden);
  ok('but the check still reads, under their figures',
     $(d, '#summarybox').contains($(d, '#mnotes')));

  // and the money is no longer said twice
  click(dom, kidBtn('All players'));
  ok('the season check no longer repeats the purses',
     !$(d, '#mnotes').textContent.includes('Rewards earned'), $(d, '#mnotes').textContent);
}

group('a season with nobody in it yet');
{
  const dom = boot();
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  ok('the summary says where to start rather than showing an empty row',
     $(d, '#sumrows').textContent.includes('Add a child on Setup'),
     $(d, '#sumrows').textContent);
}

group('one page, newest first, with what is over folded away');
{
  /* The season used to be a tab each and an Everyone that could be read but not
     touched — so the one view where both children's weekends could be seen
     against each other was the one view where nothing could be corrected. It is
     one page now, and the tabs are filters: a filter narrows what is shown and
     changes nothing about what may be done. */
  const Y = new Date().getFullYear();
  // What is actually on show. A folded row is still in the page, so a plain
  // selector finds it whether it is hidden or not.
  const names = d => $$(d, '#tournlist .tourn')
    .filter(r => !r.closest('.pastwrap[hidden]'))
    .map(r => r.querySelector('.tnm').textContent);
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' },
              { id: 'p2', name: 'Olivia', birthYear: Y - 9, colour: '#D6E64B' }],
    manualMatches: [
      { id: 'm1', source: 'manual', name: 'Long Ago', start: `${Y - 1}-03-01`, end: `${Y - 1}-03-02` },
      { id: 'm2', source: 'manual', name: 'Last Year', start: `${Y - 1}-11-01`, end: `${Y - 1}-11-02` },
      { id: 'm3', source: 'manual', name: 'Next Up', start: `${Y + 1}-04-01`, end: `${Y + 1}-04-02` },
      { id: 'm4', source: 'manual', name: 'Later Still', start: `${Y + 1}-09-01`, end: `${Y + 1}-09-02` }],
    entries: [], trips: [], rewards: {}, schemes: {}, matchTag: {},
    forKids: { m1: ['p1'], m2: ['p2'], m3: ['p1'], m4: ['p1', 'p2'] },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));

  ok('no tab is a mode any more — nothing is read-only', $(d, '#wholock').hidden);
  ok('the coming season reads soonest first',
     names(d).join() === 'Next Up,Later Still', names(d).join());
  ok('and what is over is folded, not gone',
     !!$(d, '#pastfold') && $(d, '.pastwrap').hidden, !!$(d, '#pastfold'));
  ok('the fold says how many', $(d, '#pastfold').textContent.includes('2 finished'),
     $(d, '#pastfold').textContent);

  click(dom, $(d, '#pastfold'));
  ok('opening it puts the finished ones underneath, newest first too',
     names(d).join() === 'Next Up,Later Still,Last Year,Long Ago', names(d).join());
  click(dom, $(d, '#pastfold'));
  ok('and it folds again', $(d, '.pastwrap').hidden);

  // filter by child
  const kidBtn = name => $$(d, '#whofilter button[data-who]')
    .find(b => b.textContent.trim().startsWith(name));
  click(dom, kidBtn('Olivia'));
  ok('filtering by child leaves only hers',
     names(d).join() === 'Later Still', names(d).join());
  ok('and her finished one is folded below',
     $(d, '#pastfold').textContent.includes('1 finished'), $(d, '#pastfold').textContent);
  ok('a filter is not a lock: her row can still be typed into',
     !!$(d, '#tournlist .tourn .rwin'));

  click(dom, kidBtn('All players'));
  ok('and back to both', names(d).join() === 'Next Up,Later Still', names(d).join());

  // filter by year
  const yearBtn = y => $$(d, '#whofilter button[data-year]')
    .find(b => b.textContent.trim() === y);
  ok('every year the season touches is offered',
     $$(d, '#whofilter button[data-year]').map(b => b.textContent.trim()).join() ===
       `All years,${Y + 1},${Y - 1}`,
     $$(d, '#whofilter button[data-year]').map(b => b.textContent.trim()).join());
  click(dom, yearBtn(String(Y - 1)));
  ok('a past year shows nothing until the fold is opened', names(d).join() === '', names(d).join());
  click(dom, $(d, '#pastfold'));
  ok('and then only that year', names(d).join() === 'Last Year,Long Ago', names(d).join());
  // the fold stays as it was left, so changing a filter does not shut it
  click(dom, kidBtn('Olivia'));
  ok('the fold survives a filter change', !$(d, '.pastwrap').hidden);
  ok('and the two filters work together', names(d).join() === 'Last Year', names(d).join());

  click(dom, yearBtn('All years'));
  click(dom, kidBtn('All players'));
  ok('clearing both brings the whole season back, the fold still as it was left',
     names(d).join() === 'Next Up,Later Still,Last Year,Long Ago', names(d).join());
  click(dom, $(d, '#pastfold'));
  ok('and folding it away leaves what is still to come',
     names(d).join() === 'Next Up,Later Still', names(d).join());
}

group('Setup keeps the order the season runs in');
{
  // The season is read from the end it is happening at. Setup is a list of what
  // exists, read to find a row and fix it, and that reads better in order.
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 9);
  addTourn(dom, d, { name: 'Earlier', start: `${Y}-03-01` });
  addTourn(dom, d, { name: 'Later', start: `${Y}-08-01` });
  goSetup(dom, d);
  ok('Setup runs oldest first',
     $$(d, '#setuplist .tourn .tnm').map(e => e.textContent).join() === 'Earlier,Later',
     $$(d, '#setuplist .tourn .tnm').map(e => e.textContent).join());
  ok('and folds nothing away, every tournament being there to be found',
     !$(d, '#setuplist .pastfold'));
}

group('reading a knockout draw off STA');
{
  /* A group sheet has to be pasted — it is a private file belonging to whoever
     ran the event. A knockout does not: STA publish the draw, so for these
     there is nothing to copy. The shape below is theirs, trimmed, including
     their spelling of GeTournamentDrawDetails. */
  const Y = new Date().getFullYear();
  const pl = (name, won) => ({ name, isWinner: won, details: [{ name }] });
  const pair = (a, b, won) => ({ name: `${a}/${b}`, isWinner: won,
                                 details: [{ name: a }, { name: b }] });
  const bye = { name: 'BYE', isWinner: false, details: null };
  const DRAW = [
    { roundOf: '128', matches: [
      { players: [pl('SHA HUANG', false), pl('Olivia Lin', true)] },
      { players: [pl('Olivia Koh', false), pl('Anya Lyu', true)] },
      // a bye is a round nobody won, and must not count as one
      { players: [pl('Mary Dolya', false), bye] } ] },
    { roundOf: '64', matches: [
      { players: [pl('Anya Lyu', true), pl('Olivia Lin', false)] },
      { players: [pl('Mary Dolya', true), pl('Ivy Tan', false)] } ] },
    { roundOf: '32', matches: [
      { players: [pl('Anya Lyu', true), pl('Mary Dolya', false)] } ] },
    // played to here; the rest is on the page with names in it and no winner
    { roundOf: '16', matches: [
      { players: [pl('Anya Lyu', false), pl('Ivy Tan', false)] } ] },
    { roundOf: 'Quarterfinal', matches: [] },
    { roundOf: 'Final', matches: [] },
  ];
  const DBL = [{ roundOf: '32', matches: [
    { players: [pair('Emma Wong', 'Faith Lee', false),
                pair('Ada Quill', 'Rory Vale', true)] } ] }];
  const EVENTS = [
    { id: 50, name: "10U Girls' Singles(Q)", eventType: 'Single', isQualifier: true },
    { id: 12, name: "10U Girls' Singles", eventType: 'Single', isQualifier: false },
    { id: 13, name: "10U Girls' Doubles", eventType: 'Double', isQualifier: false },
  ];

  let asked = [];
  const staFetch = (fail) => (w) => {
    w.fetch = url => {
      const u = String(url);
      asked.push(u);
      if (fail) return Promise.resolve({ ok: false, status: 500 });
      if (u.includes('GetTournamentEventLinkedList'))
        return Promise.resolve({ ok: true, json: async () => ({ status: 'Success', data: EVENTS }) });
      if (u.includes('GeTournamentDrawDetails')) {
        const ev = /eventId=(\d+)/.exec(u)[1];
        return Promise.resolve({ ok: true, json: async () => ({ status: 'Success',
          data: ev === '13' ? DBL : DRAW }) });
      }
      return Promise.resolve({ ok: false, status: 404 });
    };
  };
  const seedOf = kid => JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: kid, birthYear: Y - 9, colour: '#5B9BD5' }],
    manualMatches: [{ id: 'sta-322', source: 'sta', name: 'BABOLAT SPEX 3rd Junior',
                      start: `${Y}-09-05`, end: `${Y}-09-13` }],
    entries: [], trips: [], rewards: {}, schemes: {}, matchTag: {},
    // a Junior draw sits above a nine-year-old's age group, so she is named on
    // it — which is what a parent does on Setup
    forKids: { 'sta-322': ['p1'] },
  });
  const openDraw = (kid, fail) => {
    asked = [];
    const dom = boot({ [KEY]: seedOf(kid || 'Olivia Lin') }, staFetch(fail));
    const d = dom.window.document;
    click(dom, $(d, '#nav-matches'));
    click(dom, $(d, '#tournlist .tourn [data-sc]'));
    return { dom, d };
  };
  const settle = () => new Promise(r => setTimeout(r, 30));

  {
    const { d } = openDraw();
    ok('an STA tournament is offered its draw', !$(d, '#s-fetchrow').hidden);
  }

  {
    // a tournament of one's own has no draw anybody publishes
    const dom = boot({}, staFetch());
    const d = dom.window.document;
    addKid(dom, d, 'Olivia Lin', Y - 9);
    addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });
    click(dom, $(d, '#nav-matches'));
    click(dom, $(d, '#tournlist .tourn [data-sc]'));
    ok('a tournament that is not STA’s is not offered one', $(d, '#s-fetchrow').hidden);
  }

  {
    const { dom, d } = openDraw();
    click(dom, $(d, '#s-fetch'));
    await settle();

    const sta = asked.filter(u => u.includes('singtennis'));
    ok('the events are asked for first',
       sta[0].includes('GetTournamentEventLinkedList?id=322'), sta.join('\n'));
    ok('and the qualifying draw is left out of it, being a way in rather than a result',
       !asked.some(u => u.includes('eventId=50')), asked.join('\n'));
    ok('every other event is read', asked.some(u => u.includes('eventId=12')) &&
       asked.some(u => u.includes('eventId=13')), asked.join('\n'));

    ok('the child is found and her rounds counted',
       $(d, '#s-found').textContent.includes('found as Olivia Lin: 1 win, 64th'),
       $(d, '#s-found').textContent);
    ok('and the note says it was read rather than guessed',
       $(d, '#s-hint').textContent.includes('rounds are counted rather than guessed'),
       $(d, '#s-hint').textContent);

    click(dom, $(d, '#s-ok'));
    ok('saving writes the round she won', $(d, '#tournlist .rwin').value === '1',
       $(d, '#tournlist .rwin').value);
    ok('and where she went out', $(d, '#tournlist .rpl').value === '64',
       $(d, '#tournlist .rpl').value);
  }

  {
    // the trap this has to avoid: a draw is usually read while it is still on
    const { dom, d } = openDraw('Anya Lyu');
    click(dom, $(d, '#s-fetch'));
    await settle();
    ok('a player still in the draw is not reported as out of it',
       $(d, '#s-found').textContent.includes('not in this paste'),
       $(d, '#s-found').textContent);
    click(dom, $(d, '#s-ok'));
    ok('and nothing is written for her', saved(dom).entries.length === 0,
       JSON.stringify(saved(dom).entries));
  }

  {
    // a bye carries a player forward without their winning anything: Mary had
    // one in the first round, then won once and went out in the round of 32
    const { dom, d } = openDraw('Mary Dolya');
    click(dom, $(d, '#s-fetch'));
    await settle();
    ok('a bye is not counted as a round won',
       $(d, '#s-found').textContent.includes('found as Mary Dolya: 1 win, 32nd'),
       $(d, '#s-found').textContent);
  }

  {
    // a doubles pair is two children, each findable by their own name
    const { dom, d } = openDraw('Faith Lee');
    click(dom, $(d, '#s-fetch'));
    await settle();
    ok('a doubles pair is read as its players, not as a pair',
       $(d, '#s-found').textContent.includes('found as Faith Lee: 0 wins, 32nd'),
       $(d, '#s-found').textContent);
  }

  {
    // two children of one name in one draw is a real thing, not a hypothetical
    const { dom, d } = openDraw('Olivia');
    click(dom, $(d, '#s-fetch'));
    await settle();
    ok('two Olivias in one draw are named, not guessed between',
       $(d, '#s-found').textContent.includes('too close to call'),
       $(d, '#s-found').textContent);
    click(dom, $(d, '#s-ok'));
    ok('and nothing is filled in', saved(dom).entries.length === 0,
       JSON.stringify(saved(dom).entries));
  }

  {
    // STA being down is not the end of it: the box below still works
    const { dom, d } = openDraw('Olivia Lin', true);
    click(dom, $(d, '#s-fetch'));
    await settle();
    ok('a refusal is reported rather than swallowed',
       $(d, '#s-hint').textContent.includes('Could not read the draw'),
       $(d, '#s-hint').textContent);
    ok('and it says what still works',
       $(d, '#s-hint').textContent.includes('scorecard box below still works'),
       $(d, '#s-hint').textContent);
    ok('the button comes back rather than staying spent',
       !$(d, '#s-fetch').disabled && $(d, '#s-fetch').textContent === 'Read the draw from STA',
       $(d, '#s-fetch').textContent);
  }

  {
    // a paste is the more deliberate answer and takes over
    const { dom, d } = openDraw();
    click(dom, $(d, '#s-fetch'));
    await settle();
    change(dom, $(d, '#s-paste'),
      ['GROUP A,,Won,Rank,', '1,Olivia Lin,7,2,'].join('\n'));
    ok('typing into the box replaces what the draw said',
       $(d, '#s-found').textContent.includes('7 wins, 2nd'), $(d, '#s-found').textContent);
    click(dom, $(d, '#s-ok'));
    ok('and it is the paste that is saved', $(d, '#tournlist .rwin').value === '7',
       $(d, '#tournlist .rwin').value);
  }
}

group('reading a scorecard');
{
  // The shape of a real STA group sheet, with made-up players: a header naming
  // the columns, a row per player, a name with a comma in it, and a no-show
  // whose Won and Rank are dashes. Real children's names are not committed to
  // a public repo — the parser only cares about the shape.
  const GROUP_A = [
    'GROUP A,,1,,2,,3,,4,,5,,Won,Rank,',
    '1,Ian Testwood,,,8,2,7,6,6,5,5,4,4,2,63',
    '2,Ada Quill,2,8,,,2,7,2,5,1,5,1,5,',
    '3,"Vane, Bo Marchetti",6,7,7,2,,,7,3,4,5,3,3,68',
    '4,Rory Vale,5,6,5,2,3,7,,,5,3,2,4,',
    '5,Nell Ashby,0,10,0,10,0,10,0,10,,,-,-,',
  ].join('\n');
  // A second group, a different width, holding a player whose name also
  // contains "Ian" — the trap a loose match would fall into.
  const GROUP_B = [
    'GROUP B,,1,,2,,3,,4,,Won,Rank,',
    '1,Jo Ian Pemberton,,,0,10,0,10,0,10,0,4,',
    '2,Otto Vane,10,0,,,9,2,5,6,3,1,',
  ].join('\n');

  const dom = boot();
  const d = dom.window.document;
  const parse = t => dom.window.parseScorecard(t);
  const match = (kid, t) => dom.window.matchRow(kid, parse(t));

  const rows = parse(GROUP_A);
  ok('every player who played is read', rows.length === 4, rows.length);
  ok('the no-show is left out, a dash not being a nought',
     !rows.some(r => r.name === 'Nell Ashby'), JSON.stringify(rows.map(r => r.name)));
  const ian = rows.find(r => r.name === 'Ian Testwood');
  ok('the header aims it at the right columns', ian && ian.wins === 4 && ian.place === 2,
     JSON.stringify(ian));
  const quoted = rows.find(r => r.name === 'Vane, Bo Marchetti');
  ok('a quoted name holding a comma survives whole', !!quoted,
     JSON.stringify(rows.map(r => r.name)));
  ok('and keeps its own numbers', quoted && quoted.wins === 3 && quoted.place === 3,
     quoted && `${quoted.wins}/${quoted.place}`);

  ok('without a header nothing is read, there being no way to know the columns',
     parse('1,Ian Testwood,,,8,2,4,2,63').length === 0);
  ok('two groups of different widths both read, each re-aimed by its own header',
     parse(GROUP_A + '\n' + GROUP_B).length === 6, parse(GROUP_A + '\n' + GROUP_B).length);

  // a spreadsheet copies tab-separated, an exported csv comes comma-separated
  const tabbed = GROUP_A.split('\n')
    .map(l => dom.window.splitCells(l).join('\t')).join('\n');
  ok('tabs read the same as commas', parse(tabbed).length === 4, parse(tabbed).length);
  ok('and give the same numbers',
     parse(tabbed).find(r => r.name === 'Ian Testwood').wins === 4);

  const both = GROUP_A + '\n' + GROUP_B;
  // Selecting whole rows brings the scorecard's own RANK column along, far to
  // the left of the matrix's Won,Rank pair. The two usually agree, so picking
  // the wrong one passes by luck until the day it does not.
  const WHOLE_ROWS = [
    'GROUP A PLAYERS,,RANK,,TIMING,C1,,,,,,GROUP A,,1,,2,,3,,Won,Rank,',
    '1,Ian Testwood,9,,9:30:00 am,1 vs 8,,,10,,0,1,Ian Testwood,,,8,2,7,6,4,2,63',
  ].join('\n');
  const wide = parse(WHOLE_ROWS);
  ok('a whole-row paste reads the matrix, not the scorecard column beside it',
     wide.length === 1 && wide[0].wins === 4 && wide[0].place === 2,
     JSON.stringify(wide));

  // Selecting the players alone is the natural thing to do — the header sits
  // above a merged title and two blank lines. Rank gives the columns away: down
  // a group it runs 1,2,3… once each, which no column of scores ever does.
  const NO_HEADER = [
    '1\tIan Testwood\t\t\t6\t5\t3\t7\t11\t5\t7\t12\t5\t3\t3\t3\t40',
    '2\tAda Quill\t5\t6\t\t\t11\t3\t12\t8\t7\t12\t5\t4\t5\t1\t50',
    '3\tVane, Bo Marchetti\t7\t3\t3\t11\t\t\t6\t5\t2\t8\t6\t5\t4\t2\t29',
    '4\tRory Vale\t5\t11\t8\t12\t5\t6\t\t\t4\t9\t5\t4\t2\t4\t',
    '5\tNell Ashby\t12\t7\t12\t7\t8\t2\t9\t4\tE\t\t7\t6\t1\t5\t',
    '6\tOtto Vane\t3\t5\t4\t5\t5\t6\t4\t5\t6\t7\t\t\t0\t6\t',
  ].join('\n');
  const bare = parse(NO_HEADER);
  ok('a paste with no header still reads', bare.length === 6, bare.length);
  ok('and says the columns were worked out, not read',
     bare.aimedBy === 'shape', bare.aimedBy);
  ok('the placings come out a clean run, which is what found them',
     bare.map(r => r.place).sort((a, b) => a - b).join() === '1,2,3,4,5,6',
     bare.map(r => r.place).join());
  ok('and each player keeps their own wins',
     bare[0].wins === 3 && bare[0].place === 3, JSON.stringify(bare[0]));
  ok('a tab-pasted name holding a comma needs no quotes to survive',
     bare[2].name === 'Vane, Bo Marchetti', bare[2].name);
  ok('the wins add up to one per match played',
     bare.reduce((t, r) => t + r.wins, 0) === 15,
     bare.map(r => r.wins).join());
  ok('a header, when there is one, is what aims it',
     parse(GROUP_A).aimedBy === 'header', parse(GROUP_A).aimedBy);

  // Guessing needs something to go on. Two rows could agree by chance, and a
  // wrong result is worse than one typed by hand.
  ok('too few rows to be sure of anything is left alone',
     parse('1\tIan Testwood\t\t\t6\t5\t3\t2\n2\tAda Quill\t5\t6\t\t\t1\t1').length === 0);
  ok('and a block with no column that runs like a placing is left alone',
     parse([
       '1\tIan Testwood\t\t\t6\t5\t3\t7\t2\t2',
       '2\tAda Quill\t5\t6\t\t\t11\t3\t2\t2',
       '3\tRory Vale\t7\t3\t3\t11\t\t\t2\t2',
       '4\tOtto Vane\t5\t11\t8\t12\t5\t6\t2\t2',
     ].join('\n')).length === 0);

  /* A second sheet, laid out differently: rows labelled by group and position
     rather than by number, and a points difference sitting between Won and
     Rank. Invented players, real shape. */
  const DIFF_ROWS = [
    'D1\tHarvey Ashby\t\t\t6\t1\t7\t6\t5\t4\t8\t3\t6\t2\t4\t5\t5\t4\t6\t16\t2',
    'D2\tKelly Quill\t1\t6\t\t\t5\t6\t3\t4\t5\t7\t6\t5\t3\t5\t3\t10\t1\t-17\t8',
    'D3\tMarc Vale\t6\t7\t6\t5\t\t\t4\t7\t3\t8\t4\t6\t7\t4\t3\t4\t2\t-8\t7',
    'D4\tNeev Testwood\t4\t5\t4\t3\t7\t4\t\t\t3\t4\t5\t6\t4\t7\t4\t5\t2\t-3\t6',
    'D5\tOlivia Marchetti\t3\t8\t7\t5\t8\t3\t4\t3\t\t\t5\t6\t4\t6\t6\t4\t4\t2\t4',
    'D6\tRachel Dolya\t2\t6\t5\t6\t6\t4\t6\t5\t6\t5\t\t\t3\t6\t6\t5\t4\t-3\t3',
    'D7\tRafael Sung\t5\t4\t5\t3\t4\t7\t7\t4\t6\t4\t6\t3\t\t\t7\t3\t6\t12\t1',
    'D8\tRuoyu Pemberton\t4\t5\t10\t3\t4\t3\t5\t4\t4\t6\t5\t6\t3\t7\t\t\t3\t1\t5',
  ];
  // The header carries a blank between each opponent, the sheet merging the
  // score pair, so it lines up with the rows beneath it.
  const DIFF_HEAD =
    '\tGroup D\t1\t\t2\t\t3\t\t4\t\t5\t\t6\t\t7\t\t8\t\tWon\tDiff\tRank';
  const TRUTH = '6/2,1/8,2/7,2/6,4/4,4/3,6/1,3/5';
  const readOut = t => parse(t).map(r => `${r.wins}/${r.place}`).join();

  ok('a row labelled D1 is not read as a player called D1',
     parse(DIFF_HEAD + '\n' + DIFF_ROWS.join('\n'))[0].name === 'Harvey Ashby',
     parse(DIFF_HEAD + '\n' + DIFF_ROWS.join('\n'))[0].name);
  ok('a header skips the difference to reach Rank',
     readOut(DIFF_HEAD + '\n' + DIFF_ROWS.join('\n')) === TRUTH,
     readOut(DIFF_HEAD + '\n' + DIFF_ROWS.join('\n')));
  ok('and without a header the shape does the same',
     readOut(DIFF_ROWS.join('\n')) === TRUTH, readOut(DIFF_ROWS.join('\n')));
  ok('a difference is never mistaken for a count of wins',
     parse(DIFF_ROWS.join('\n')).every(r => r.wins < 8),
     parse(DIFF_ROWS.join('\n')).map(r => r.wins).join());
  ok('and the child is found by her first name',
     match('Olivia', DIFF_ROWS.join('\n')).row.name === 'Olivia Marchetti',
     JSON.stringify(match('Olivia', DIFF_ROWS.join('\n'))));

  ok('a first name finds the player it starts',
     match('Ian', both).row.name === 'Ian Testwood',
     JSON.stringify(match('Ian', both)));
  ok('rather than the one merely containing it',
     match('Ian', both).row.name !== 'Jo Ian Pemberton');
  ok('a full name matches outright', match('Ian Testwood', both).row.name === 'Ian Testwood');
  ok('a child who is not in the paste finds nothing', match('Olivia', both) === null);
  ok('and two names that tie are reported, never guessed between',
     (match('Vane', both).ambiguous || []).length === 2,
     JSON.stringify(match('Vane', both)));
}

group('a scorecard fills the boxes in');
{
  const Y = new Date().getFullYear();
  const SHEET = [
    'GROUP A,,1,,2,,3,,Won,Rank,',
    '1,Ian Lindqvist,,,8,2,7,6,6,1,63',
    '2,Ada Quill,2,8,,,2,7,1,3,',
  ].join('\n');

  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 13);
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });
  click(dom, $(d, '#nav-matches'));

  const row = () => $(d, '#tournlist .tourn');
  click(dom, row().querySelector('[data-sc]'));
  ok('the dialog names the tournament',
     $(d, '#s-title').textContent === 'Results — Club Meet', $(d, '#s-title').textContent);
  ok('and says nothing is stored but your own child’s numbers',
     $(d, '#s-hint').textContent.includes('nobody else'), $(d, '#s-hint').textContent);

  change(dom, $(d, '#s-paste'), SHEET);
  ok('the preview says who it found',
     $(d, '#s-found').textContent.includes('found as Ian Lindqvist: 6 wins, 1st'),
     $(d, '#s-found').textContent);
  ok('and how much of the paste it read',
     $(d, '#s-hint').textContent.includes('2 players read, 1 of yours matched'),
     $(d, '#s-hint').textContent);
  ok('a header read outright is not remarked on',
     !$(d, '#s-hint').textContent.includes('worked out'), $(d, '#s-hint').textContent);

  change(dom, $(d, '#s-link'), 'https://sheets.example.com/draw');
  click(dom, $(d, '#s-ok'));

  ok('the wins box is filled in', $(d, '#tournlist .rwin').value === '6',
     $(d, '#tournlist .rwin').value);
  ok('and the place box', $(d, '#tournlist .rpl').value === '1',
     $(d, '#tournlist .rpl').value);
  ok('only this child is stored, never the rest of the draw',
     saved(dom).entries.length === 1 &&
     !JSON.stringify(saved(dom)).includes('Ada Quill'),
     JSON.stringify(saved(dom).entries));
  ok('the link is the tournament’s, not the child’s',
     saved(dom).resultLinks[saved(dom).manualMatches[0].id] === 'https://sheets.example.com/draw',
     JSON.stringify(saved(dom).resultLinks));
  ok('and it shows on the tournament’s own line',
     [...row().querySelectorAll('.tmeta a')].some(a => a.textContent === 'Results'),
     row().querySelector('.tmeta').textContent);

  // a paste that names nobody on the tournament changes nothing
  const before = JSON.stringify(saved(dom).entries);
  click(dom, row().querySelector('[data-sc]'));
  change(dom, $(d, '#s-paste'), 'GROUP B,,Won,Rank\n1,Someone Else,3,4,');
  ok('a paste with no match says so',
     $(d, '#s-found').textContent.includes('not in this paste'), $(d, '#s-found').textContent);
  click(dom, $(d, '#s-ok'));
  ok('and leaves the result alone', JSON.stringify(saved(dom).entries) === before,
     JSON.stringify(saved(dom).entries));
}

group('the season as a spreadsheet');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 13);
  addKid(dom, d, 'Olivia', Y - 9);
  addTourn(dom, d, { name: 'Club "Open", Kallang', start: `${Y}-03-07`, venue: 'Kallang' });
  addTourn(dom, d, { name: 'Winter Cup', start: `${Y}-05-16` });
  click(dom, $(d, '#nav-matches'));

  // Both children are on the first — the age rule lets them both in — and Ian
  // has a result on it with the sheet it was read off. Nobody is taken off the
  // second, so it is two more rows with nothing in them.
  // The list redraws on every change, so the row is found again each time.
  const club = () => $$(d, '#tournlist .tourn').find(r => r.textContent.includes('Club'));
  const idOf = name => saved(dom).players.find(p => p.name === name).id;

  goTab(dom, d, idOf('Ian'));
  change(dom, club().querySelector('.rwin'), '4');
  change(dom, club().querySelector('.rpl'), '1');
  // the sheet is the tournament's, so it is set in its Results dialog
  click(dom, club().querySelector('[data-sc]'));
  change(dom, $(d, '#s-link'), 'https://docs.example.com/draw');
  click(dom, $(d, '#s-ok'));

  // nobody is playing the second, so it is nobody's row
  goSetup(dom, d);
  const winterChip = () => $$(d, '#setuplist .tourn')
    .find(r => r.textContent.includes('Winter'))
    .querySelector('.forpick.on');
  while (winterChip()) click(dom, winterChip());
  click(dom, $(d, '#nav-matches'));

  let captured = null, filename = null;
  dom.window.URL.createObjectURL = blob => { captured = blob; return 'blob:x'; };
  dom.window.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  click(dom, $(d, '#btn-results'));

  ok('it reports what it saved', $(d, '#datanote').textContent.includes('2 rows'),
     $(d, '#datanote').textContent);
  ok('the file is a dated csv', /^tennis-results-\d{4}-\d{2}-\d{2}\.csv$/.test(filename || ''), filename);
  ok('and is typed as one', captured && captured.type.startsWith('text/csv'),
     captured && captured.type);

  const csv = dom.window.resultsCsv();
  const lines = csv.trim().split('\r\n');
  ok('a header and a row per child per tournament', lines.length === 3, lines.length);
  ok('the header names the columns',
     lines[0] === 'Tournament,Starts,Ends,Venue,Categories,Source,Child,Wins,Place,Results,Earned,How',
     lines[0]);
  // a name with a comma and quotes in it must not break the record apart
  ok('a comma in a name is quoted', lines[1].startsWith('"Club ""Open"", Kallang",'), lines[1]);
  ok('Ian’s result is on his row', /,Ian,4,1,/.test(lines[1]), lines[1]);
  ok('and the sheet it was read off with it',
     lines[1].includes('https://docs.example.com/draw'), lines[1]);
  ok('a tournament that pays nothing leaves the money columns empty',
     lines[1].endsWith(',,'), lines[1]);
  // the sheet is the tournament's, so it is on her row too
  ok('a child on it with nothing recorded is still a row',
     /,Olivia,,,https:\/\/docs\.example\.com\/draw,,$/.test(lines[2]), lines[2]);
  ok('a tournament nobody is on is no row at all',
     !csv.includes('Winter Cup'), csv);
  ok('records end CRLF, as a spreadsheet expects', csv.endsWith('\r\n'));
}

group('nothing to save yet says so');
{
  const Y = new Date().getFullYear();
  const dom = boot();
  const d = dom.window.document;
  addKid(dom, d, 'Ian', Y - 13);
  addTourn(dom, d, { name: 'Club Meet', start: `${Y}-03-07` });
  // he is on it by the age rule, so take him off: with nobody on anything there
  // is no season to write down
  goSetup(dom, d);
  click(dom, $(d, '#setuplist .tourn .forpick'));
  click(dom, $(d, '#nav-matches'));
  let made = false;
  dom.window.URL.createObjectURL = () => { made = true; return 'blob:x'; };
  click(dom, $(d, '#btn-results'));
  ok('it says there is nothing yet',
     $(d, '#datanote').textContent.includes('No results to save yet'), $(d, '#datanote').textContent);
  ok('and downloads nothing', !made);
}

/* A plan is not a booking. Every session on this grid is something you are
   proposing to a coach who has not yet said yes, and until he has, a calendar
   that draws it the same as an agreed one is telling you it is settled when
   it is not. So a session carries the state of that conversation. */
group('asked, and answered');
{
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'Camp', start: `${Y}-06-01`, days: 3, playerId: 'p1',
      plan: { 0: { am: [{ type: 'p1', at: '09:00' }], pm: [{ type: 'g2', at: '14:00' }] },
              1: { am: [{ type: 'other', at: '09:00', label: 'School', hrs: 3 }],
                   pm: [{ type: 'rest' }] } } }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian Lin', birthYear: Y - 13, colour: '#D6E64B' }],
    entries: [], manualMatches: [], trips: [], rewards: {},
  }) });
  const d = dom.window.document;
  const cards = i => $$($$(d, '#grid .day:not(.blank)')[i], '.placed');

  ok('a plan read off disk has nothing agreed on it yet',
     $$(d, '#grid .placed.todo').length === 2, $$(d, '#grid .placed.todo').length);
  ok('and every one of those carries the dot to agree it',
     $$(d, '#grid .okdot').length === 2, $$(d, '#grid .okdot').length);
  /* School is not the coach's to agree to and rest is the absence of a session.
     Marking either would make "3 of 5 confirmed" a number about nothing. */
  ok('school and rest are nobody\u2019s to confirm, so they carry no dot',
     $$($$(d, '#grid .day:not(.blank)')[1], '.okdot').length === 0 &&
     cards(1).every(c => !c.classList.contains('todo')),
     cards(1).map(c => c.className).join('|'));

  click(dom, $(cards(0)[0], '.okdot'));
  ok('clicking the dot agrees that session', slot(dom, 0, 'am').confirmed === true,
     JSON.stringify(slot(dom, 0, 'am')));
  ok('and it is written down, not just drawn',
     JSON.parse(dom.window.localStorage.getItem(KEY)).blocks[0].plan[0].am[0].confirmed === true);
  // Two classes, not one: the agreed card has something of its own to be
  // brighter with, rather than only lacking the dashes of an asked-for one.
  ok('the card stops reading as proposed and starts reading as agreed',
     !cards(0)[0].classList.contains('todo') && cards(0)[0].classList.contains('done') &&
     $(cards(0)[0], '.okdot').classList.contains('yes'),
     cards(0)[0].className);
  ok('its neighbour is untouched \u2014 he agreed to one, not to the day',
     cards(0)[1].classList.contains('todo'), cards(0)[1].className);

  click(dom, $(cards(0)[0], '.okdot'));
  ok('and it can be taken back', slot(dom, 0, 'am').confirmed === false,
     JSON.stringify(slot(dom, 0, 'am')));

  // The call where he goes down the list and says yes to all of it, rather
  // than the same answer typed once per session.
  click(dom, $($$(d, '#grid .day:not(.blank)')[0], '.day-ok'));
  ok('a whole day can be agreed at once',
     slot(dom, 0, 'am').confirmed === true && slot(dom, 0, 'pm').confirmed === true);
  ok('and the button turns into taking the day back',
     $($$(d, '#grid .day:not(.blank)')[0], '.day-ok').textContent === 'Unconfirm',
     $($$(d, '#grid .day:not(.blank)')[0], '.day-ok').textContent);
  ok('a day with nothing to ask about is not offered one',
     !$($$(d, '#grid .day:not(.blank)')[2], '.day-ok'));

  /* Hours are the load you are proposing, and the warning about a heavy week
     is only useful while you can still redesign it — which is before the coach
     is asked, not after. So an unconfirmed session counts like any other. */
  const before = $(d, '#tot').textContent;
  click(dom, $($$(d, '#grid .day:not(.blank)')[0], '.day-ok'));
  ok('what is agreed changes no total \u2014 the load is what you are proposing',
     $(d, '#tot').textContent === before && before === '3.0', `${before}/${$(d, '#tot').textContent}`);

  // Nine o'clock on Tuesday was the question. Moved or re-timed, it is a new
  // one, and the tick must not follow it across.
  click(dom, $(cards(0)[0], '.okdot'));
  fillAt(dom, $(cards(0)[0], '.tm'), { time: '11:00' });
  ok('changing the time asks the question again',
     slot(dom, 0, 'am').at === '11:00' && slot(dom, 0, 'am').confirmed === false,
     JSON.stringify(slot(dom, 0, 'am')));

  click(dom, $(cards(0)[0], '.okdot'));
  ok('agreed again where it now sits', slot(dom, 0, 'am').confirmed === true);
  drop(dom, daySlots(d, 2)[0], JSON.stringify({
    entry: slot(dom, 0, 'am'), from: { day: 0, slot: 'am', idx: 0 } }));
  ok('and moving it to another day asks it again too',
     slot(dom, 2, 'am').confirmed === false, JSON.stringify(slot(dom, 2, 'am')));

  // What is still outstanding, said in words — the point being to know whether
  // there is a call still to make, without counting dots across a fortnight.
  const notes = () => $(d, '#notes').textContent;
  ok('the checks say how much is still only asked for',
     notes().includes('Not confirmed yet') && notes().includes('2 of 2 sessions'), notes());
  $$(d, '#grid .day:not(.blank) .day-ok').forEach(b => click(dom, b));
  ok('and say so plainly once the whole block is agreed',
     notes().includes('all 2 of them'), notes());
  ok('being unconfirmed is never itself a fault in the plan',
     !notes().includes('Not confirmed yet'), notes());

  /* The text is the message the coach is actually sent, which makes it the
     last place to be coy about what he has already said yes to. */
  ok('the pasted plan ticks what is settled',
     dom.window.asText().includes('Private 1h \u2713'), dom.window.asText());
  ok('and says the whole block is, once it is',
     dom.window.asText().includes('Everything here is confirmed'), dom.window.asText());
  click(dom, $($$(d, '#grid .day:not(.blank)')[0], '.day-ok'));
  ok('otherwise it counts what is still being asked for',
     dom.window.asText().includes('The other 1 still need confirming'), dom.window.asText());
  // A slot's sessions share a line, so the tick is read against the session it
  // follows rather than against the day.
  ok('and the one still being asked for carries no tick',
     dom.window.asText().includes('Group 2h') && !dom.window.asText().includes('Group 2h \u2713'),
     dom.window.asText());
}

/* Everyone reads across the children rather than editing one, so the state of
   the conversation shows there too — it is the tab you look at to see whether
   the fortnight is settled — but the answering belongs where the session can
   also be moved and removed. */
group('what is agreed reads across the children too');
{
  const dom = boot({ [KEY]: sameWeekPlan() });
  const d = dom.window.document;
  const cards = $$(d, '#grid .placed');
  ok('every session on the shared calendar reads as proposed',
     cards.length === 4 && cards.every(c => c.classList.contains('todo')) &&
     !cards.some(c => c.classList.contains('done')),
     cards.map(c => c.className).join('|'));
  ok('each carries the mark, so the state is visible here',
     $$(d, '#grid .okdot').length === 4, $$(d, '#grid .okdot').length);
  ok('but not as a button \u2014 this tab does not change a plan',
     $$(d, '#grid button.okdot').length === 0 && !$(d, '#grid .day-ok'),
     $$(d, '#grid button.okdot').length);
  ok('and the hover line says which it is',
     $(d, '#grid .placed').title.includes('not confirmed yet'), $(d, '#grid .placed').title);
}

/* A scheme covers a season and not every afternoon in it. When the arithmetic
   is right and the answer is still wrong — an abandoned draw, a consolation
   event nobody wrote terms for — the parent overrules it for that one child at
   that one tournament, and the figure it replaced stays beside it. */
group('a purse settled by hand');
{
  const Y = new Date().getFullYear();
  const rowNamed = (d, t) => $$(d, '#tournlist .tourn').find(r => r.textContent.includes(t));
  const resOf = (d, t, kid) => [...rowNamed(d, t).querySelectorAll('.res')]
    .find(r => r.textContent.trim().startsWith(kid));
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 11, colour: '#5B9BD5' }],
    manualMatches: [
      { id: 'm1', source: 'manual', name: 'Club Meet', start: `${Y}-03-07`, end: `${Y}-03-07` },
      { id: 'm2', source: 'manual', name: 'Nobody’s Terms', start: `${Y}-04-04`, end: `${Y}-04-04` }],
    entries: [{ matchId: 'm1', playerId: 'p1', wins: 4, place: 1 }],
    trips: [], rewards: {}, forKids: { m1: ['p1'], m2: ['p1'] },
    schemes: { Group: { kind: 'group', perWin: 5, places: [20], improve: 0, bestEver: 0 } },
    matchTag: { m1: 'Group' },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));

  ok('the scheme works the afternoon out on its own',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rpay').textContent === '$40',
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('and every row offers a way to overrule it',
     !!resOf(d, 'Club Meet', 'Ian').querySelector('.rfix'));
  // the point of the thing: a tournament no scheme reaches is exactly where a
  // hand-set purse is the only purse there can be
  ok('including one no scheme reaches',
     !!resOf(d, 'Nobody’s Terms', 'Ian').querySelector('.rfix') &&
     !resOf(d, 'Nobody’s Terms', 'Ian').querySelector('.rpay'));

  click(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rfix'));
  ok('the dialog opens on that child at that tournament',
     !$(d, '#paymodal').hidden && $(d, '#pay-title').textContent.includes('Ian') &&
     $(d, '#pay-title').textContent.includes('Club Meet'),
     $(d, '#pay-title').textContent);
  ok('it says what it is about to overrule, and how that was reached',
     $(d, '#pay-worked').textContent.includes('$40') &&
     $(d, '#pay-worked').textContent.includes('4 wins'),
     $(d, '#pay-worked').textContent);
  ok('the amount is a plain box to write in, not a spinner to nudge',
     $(d, '#pay-amt').type === 'text', $(d, '#pay-amt').type);
  ok('and it is called what the rest of the app calls this money',
     $(d, 'label[for="pay-amt"]').textContent.trim() === 'Reward',
     $(d, 'label[for="pay-amt"]').textContent);
  ok('the box starts empty rather than pre-agreeing to anything',
     $(d, '#pay-amt').value === '', $(d, '#pay-amt').value);
  ok('but the worked-out figure waits in it, so adding a fiver is not arithmetic',
     $(d, '#pay-amt').placeholder === '40', $(d, '#pay-amt').placeholder);
  ok('and there is nothing to put back yet', $(d, '#pay-clear').hidden);

  $(d, '#pay-amt').value = '45';
  $(d, '#pay-why').value = 'played the last two with a sprained wrist';
  click(dom, $(d, '#pay-ok'));
  ok('the dialog shuts', $(d, '#paymodal').hidden);
  ok('the hand-set figure is what shows',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rpay').textContent === '$45',
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('it reads as set by hand rather than worked out',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rpay').classList.contains('byhand'));
  ok('the reason is on the row',
     resOf(d, 'Club Meet', 'Ian').textContent.includes('sprained wrist'),
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('and so is the figure it replaced',
     resOf(d, 'Club Meet', 'Ian').textContent.includes('not $40 as worked out'),
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('the season counts the figure that was paid',
     $(d, '#sumrows').textContent.includes('$45'), $(d, '#sumrows').textContent);
  ok('the result is untouched — overruling the purse is not rewriting the afternoon',
     saved(dom).entries[0].wins === 4 && saved(dom).entries[0].place === 1,
     JSON.stringify(saved(dom).entries[0]));
  ok('the figure and the reason are both stored',
     saved(dom).entries[0].paid === 45 &&
     saved(dom).entries[0].payNote === 'played the last two with a sprained wrist',
     JSON.stringify(saved(dom).entries[0]));

  // a later win must not quietly undo a decision somebody made
  change(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rwin'), '6');
  ok('the scheme is not asked again once it has been overruled',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rpay').textContent === '$45',
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('and it still says what the scheme would say now',
     resOf(d, 'Club Meet', 'Ian').textContent.includes('not $50 as worked out'),
     resOf(d, 'Club Meet', 'Ian').textContent);

  // the tournament with no terms at all
  click(dom, resOf(d, 'Nobody’s Terms', 'Ian').querySelector('.rfix'));
  ok('a tournament with no terms says so rather than showing a sum',
     $(d, '#pay-worked').textContent.includes('no scheme reaches'),
     $(d, '#pay-worked').textContent);
  $(d, '#pay-amt').value = '0';
  click(dom, $(d, '#pay-ok'));
  ok('nought is a figure and not a blank — "this one pays nothing" is an answer',
     resOf(d, 'Nobody’s Terms', 'Ian').querySelector('.rpay').textContent === '$0',
     resOf(d, 'Nobody’s Terms', 'Ian').textContent);
  ok('and it is an entry of its own, with no result on it',
     !!saved(dom).entries.find(e => e.matchId === 'm2' && e.paid === 0 && !('wins' in e)),
     JSON.stringify(saved(dom).entries));

  // a figure the box cannot mean
  click(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rfix'));
  ok('the button says the purse is already set',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rfix').textContent === 'Change');
  $(d, '#pay-amt').value = '-5';
  click(dom, $(d, '#pay-ok'));
  ok('a reward that cannot be paid is refused rather than stored',
     !$(d, '#paymodal').hidden && $(d, '#pay-hint').classList.contains('bad'),
     $(d, '#pay-hint').textContent);
  ok('and the one that was there is untouched', saved(dom).entries[0].paid === 45);

  /* A free box means it arrives written the way money is written, and also
     written the way nothing is. Both have to be answered. */
  $(d, '#pay-amt').value = '45ish';
  click(dom, $(d, '#pay-ok'));
  ok('a figure with words round it is not a figure',
     !$(d, '#paymodal').hidden && saved(dom).entries[0].paid === 45,
     $(d, '#pay-hint').textContent);
  $(d, '#pay-amt').value = '$1,250.50';
  click(dom, $(d, '#pay-ok'));
  ok('but a dollar sign and a comma are only how money is written',
     $(d, '#paymodal').hidden && saved(dom).entries[0].paid === 1250.5,
     JSON.stringify(saved(dom).entries[0]));
  click(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rfix'));
  ok('and it reads back as the amount, not as what was typed',
     $(d, '#pay-amt').value === '1250.5', $(d, '#pay-amt').value);
  $(d, '#pay-amt').value = '45';
  click(dom, $(d, '#pay-ok'));
  click(dom, resOf(d, 'Club Meet', 'Ian').querySelector('.rfix'));   // left open for what follows

  // and the way back
  $(d, '#pay-amt').value = '';
  click(dom, $(d, '#pay-ok'));
  ok('an emptied box hands it back to the scheme',
     resOf(d, 'Club Meet', 'Ian').querySelector('.rpay').textContent === '$50',
     resOf(d, 'Club Meet', 'Ian').textContent);
  ok('and nothing of the revision is left behind',
     !('paid' in saved(dom).entries[0]) && !('payNote' in saved(dom).entries[0]),
     JSON.stringify(saved(dom).entries[0]));

  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  const d2 = dom2.window.document;
  click(dom2, $(d2, '#nav-matches'));
  ok('a purse set by hand survives a reload',
     resOf(d2, 'Nobody’s Terms', 'Ian').querySelector('.rpay').textContent === '$0',
     resOf(d2, 'Nobody’s Terms', 'Ian').textContent);
  const csv = dom2.window.resultsCsv();
  ok('the spreadsheet totals the figure that was paid',
     csv.includes(',0,') || /,0\r?$/m.test(csv) || csv.includes(',0,"'), csv);
  ok('and its How column says who set it',
     csv.includes('set by hand'), csv);
}

/* Back to the scheme is the other way out of a revision, and the one somebody
   reaches for when the figure was simply a mistake. */
group('putting a revised purse back');
{
  const Y = new Date().getFullYear();
  const resOf = (d, kid) => [...$$(d, '#tournlist .res')]
    .find(r => r.textContent.trim().startsWith(kid));
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7, plan: {} }],
    activeBlockId: 'b1',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 11, colour: '#5B9BD5' }],
    manualMatches: [{ id: 'm1', source: 'manual', name: 'Club Meet',
                      start: `${Y}-03-07`, end: `${Y}-03-07` }],
    entries: [{ matchId: 'm1', playerId: 'p1', wins: 2, paid: 100, payNote: 'typed in a hurry' }],
    trips: [], rewards: {}, forKids: { m1: ['p1'] },
    schemes: { Group: { kind: 'group', perWin: 5, places: [], improve: 0, bestEver: 0 } },
    matchTag: { m1: 'Group' },
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#nav-matches'));
  ok('a revision on a loaded file is honoured',
     resOf(d, 'Ian').querySelector('.rpay').textContent === '$100',
     resOf(d, 'Ian').textContent);

  click(dom, resOf(d, 'Ian').querySelector('.rfix'));
  ok('the dialog opens on what is set, not on a blank',
     $(d, '#pay-amt').value === '100' && $(d, '#pay-why').value === 'typed in a hurry',
     $(d, '#pay-amt').value);
  ok('and the way back is offered', !$(d, '#pay-clear').hidden);
  click(dom, $(d, '#pay-clear'));
  ok('the scheme answers again',
     resOf(d, 'Ian').querySelector('.rpay').textContent === '$10',
     resOf(d, 'Ian').textContent);
  ok('the result it was sitting over is still there',
     saved(dom).entries[0].wins === 2, JSON.stringify(saved(dom).entries[0]));
}

/* On a tablet the start time is a wheel you spin and the length was a box you
   typed a decimal into — the harder of the two by a long way, and the only one
   where a thumb can produce 15 where it meant 1.5. */
group('a length is picked, not typed');
{
  const dom = boot();
  const d = dom.window.document;
  const dur = () => $(d, '#m-dur');
  const offered = () => [...dur().options].map(o => Number(o.value));
  click(dom, $(d, '#btn-clear'));

  click(dom, $$(d, '.chip').find(c => c.dataset.type === 'g2'));
  click(dom, daySlots(d)[0]);
  ok('the length is a list rather than a box to type into',
     dur().tagName === 'SELECT', dur().tagName);
  ok('and the label no longer has to say what unit it wants',
     $(d, 'label[for="m-dur"]').textContent.trim() === 'Length',
     $(d, 'label[for="m-dur"]').textContent);
  ok('it opens on the chip’s usual length, already picked',
     dur().value === '2', dur().value);
  ok('the options read as lengths and not as numbers',
     [...dur().options].find(o => o.value === '1.5').textContent === '1.5h',
     [...dur().options].map(o => o.textContent).join(' '));

  const off = offered();
  ok('quarter hours are offered where sessions live',
     [0.25, 0.75, 1.25, 1.75, 2.75].every(v => off.includes(v)), off.join(' '));
  ok('and whole ones once they are school days rather than sessions',
     off.includes(6) && off.includes(8) && !off.includes(6.25), off.join(' '));
  ok('nothing impossible is on the list at all',
     !off.some(v => v <= 0 || v > 12), off.join(' '));
  ok('the list is in order, so a wheel spins the way the clock runs',
     off.every((v, i) => i === 0 || v > off[i - 1]), off.join(' '));

  fill(dom, { time: '09:00', hours: '1.5' });
  ok('what is picked is what is placed', slot(dom, 0, 'am').hrs === 1.5,
     JSON.stringify(slot(dom, 0, 'am')));
  click(dom, $(d, '#grid .placed .tm'));
  ok('and reopening a session opens on the length it carries',
     dur().value === '1.5', dur().value);
  click(dom, $(d, '#m-cancel'));
}

/* A plan written before there was a list, or one imported from somewhere with
   its own ideas, can carry a length the list does not offer. The box has to say
   what the session actually carries, so the odd one is added rather than
   dropped — the same bargain the draw-type picker strikes with a tag nobody
   else uses. */
group('a length the list does not offer still shows');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'B', start: `${Y}-06-01`, days: 7,
               plan: { 0: { am: [{ type: 'p1', at: '09:00', hrs: 4.25 }] } } }],
    activeBlockId: 'b1', players: [], entries: [], trips: [], manualMatches: [],
    rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  click(dom, $(d, '#grid .placed .tm'));
  ok('the odd length is what the box opens on',
     $(d, '#m-dur').value === '4.25', $(d, '#m-dur').value);
  ok('it is added to the list rather than the list being abandoned',
     [...$(d, '#m-dur').options].map(o => o.value).includes('1'),
     [...$(d, '#m-dur').options].map(o => o.value).join(' '));
  ok('and it sits where it belongs in the order',
     [...$(d, '#m-dur').options].map(o => Number(o.value))
       .every((v, i, a) => i === 0 || v > a[i - 1]),
     [...$(d, '#m-dur').options].map(o => o.value).join(' '));
  fill(dom, {});
  ok('leaving it alone keeps it', slot(dom, 0, 'am').hrs === 4.25,
     JSON.stringify(slot(dom, 0, 'am')));
  ok('and the grid still draws the window it runs for',
     $(d, '#grid .placed .tm').textContent.includes('09:00–13:15'),
     $(d, '#grid .placed .tm').textContent);
}

/* Eleven rows of full coaching advice, each prefixed with a name, is a wall
   rather than a check. A row now says its finding and the evidence for it, and
   says no more until it is asked — the advice is worth reading once per problem
   and worth nobody's time on the tenth row. */
group('a check says its finding first');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' }],
    blocks: [{ id: 'b1', name: 'Camp', start: `${Y}-06-01`, days: 7, playerId: 'p1',
               plan: { 0: { am: [{ type: 'p1', at: '09:00', hrs: 2 }],
                            pm: [{ type: 'p1', at: '09:30', hrs: 2 }] } } }],
    activeBlockId: 'b1', entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  const rows = () => $$(d, '#notes .ckrow');
  const titled = t => rows().find(r => r.querySelector('b').textContent === t);

  ok('a row is its finding and the evidence, not a paragraph',
     titled('Times overlap').querySelector('.gist').textContent === 'Day 1',
     titled('Times overlap').querySelector('.gist').textContent);
  const whyOf = t => d.getElementById(titled(t).getAttribute('aria-controls'));
  ok('the advice is there but not shown',
     whyOf('Times overlap').hidden &&
     whyOf('Times overlap').textContent.includes('the day cannot run as written'),
     whyOf('Times overlap').textContent);
  ok('every row gets its own panel rather than sharing one',
     new Set($$(d, '#notes .ckwhy').map(w => w.id)).size === $$(d, '#notes .ckwhy').length,
     $$(d, '#notes .ckwhy').map(w => w.id).join(' '));
  // hover is no use on the tablet this is read on, so the row opens on a press
  ok('and the row is the button that asks for it',
     titled('Times overlap').getAttribute('aria-expanded') === 'false');
  click(dom, titled('Times overlap'));
  const why = whyOf('Times overlap');
  ok('pressing it shows the advice', !why.hidden &&
     titled('Times overlap').getAttribute('aria-expanded') === 'true');
  click(dom, titled('Times overlap'));
  ok('and pressing again puts it away', why.hidden);
  ok('every row still carries it as a hover, where there is a pointer',
     titled('Times overlap').title.includes('Move one'), titled('Times overlap').title);

  /* Severity is the order to read them in: what stops the fortnight running
     comes before what is merely worth watching. */
  const kinds = () => $$(d, '#notes .note').map(n =>
    n.classList.contains('bad') ? 'bad' : n.classList.contains('warn') ? 'warn' : 'ok');
  const rank = { bad: 0, warn: 1, ok: 2 };
  ok('what stops the plan running is read first',
     kinds().every((k, i, a) => i === 0 || rank[k] >= rank[a[i - 1]]), kinds().join(' '));
}

/* The checks read the hours and nothing else. They cannot know the coach is
   away that week, or which wrist to watch, so the block carries a line of its
   own — and it sits above the judging because it outranks it. */
group('a block carries a note of its own');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' }],
    blocks: [{ id: 'b1', name: 'Camp', start: `${Y}-06-01`, days: 7, playerId: 'p1', plan: {} }],
    activeBlockId: 'b1', entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  const ta = $(d, '.blocknote');

  const FOLLOWS = d.defaultView.Node.DOCUMENT_POSITION_FOLLOWING;
  ok('the box is there, under the plan it explains', !$(d, '#noteboxes').hidden &&
     !!($(d, '#grid').compareDocumentPosition($(d, '#noteboxes')) & FOLLOWS));
  ok('and above the judging, which it outranks',
     !$(d, '.checks').contains($(d, '#noteboxes')) &&
     !!($(d, '#noteboxes').compareDocumentPosition($(d, '.checks')) & FOLLOWS));
  ok('one plan on this tab, so the box needs no name over it',
     $$(d, '.blocknote').length === 1 && !$(d, '.cknotelab .who'),
     $(d, '.cknotelab').textContent);
  ok('and it starts empty rather than pre-filled', ta.value === '');
  ok('an empty one does not read as something somebody said',
     !ta.classList.contains('said'));

  input(dom, ta, 'Coach away 3–5 Oct.\nWatch the left wrist.');
  ok('what is typed is kept on the block',
     saved(dom).blocks[0].note === 'Coach away 3–5 Oct.\nWatch the left wrist.',
     JSON.stringify(saved(dom).blocks[0].note));
  ok('newlines survive — it is a list of points as often as a sentence',
     saved(dom).blocks[0].note.includes('\n'));
  ok('and a box written in says so', ta.classList.contains('said'));

  // it is normalised into the block, never under the cursor of whoever is typing
  input(dom, ta, 'Still typing   ');
  ok('a half-typed point is not tidied out from under the typing',
     ta.value === 'Still typing   ', JSON.stringify(ta.value));
  ok('though what is stored is already tidy',
     saved(dom).blocks[0].note === 'Still typing', JSON.stringify(saved(dom).blocks[0].note));

  input(dom, ta, '   ');
  ok('a box emptied again leaves nothing behind on the block',
     !('note' in saved(dom).blocks[0]), JSON.stringify(saved(dom).blocks[0]));

  input(dom, ta, 'Building to the county.');
  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  ok('a note survives a reload',
     $(dom2.window.document, '.blocknote').value === 'Building to the county.',
     $(dom2.window.document, '.blocknote').value);
}

/* A note is read far more often than it is written, and a box three rows deep
   showed the first three lines of one that ran to six. So it stands as text
   until somebody says they are writing it, and says so again when they are
   done — as often as they like. */
group('a note is read, then written, then read again');
{
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'Camp', start: `${Y}-06-01`, days: 7, playerId: null, plan: {},
               note: 'Coach away 3–5 Oct.\nWatch the left wrist.' }],
    activeBlockId: 'b1', players: [],
    entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  }) });
  const d = dom.window.document;
  const ta = () => $(d, '.blocknote');
  const read = () => $(d, '.noteread');
  const btn = () => $(d, '.noteedit');

  ok('a note that has been written stands as text', !read().hidden && ta().hidden,
     `${read().hidden}/${ta().hidden}`);
  ok('all of it, with the breaks it was given',
     read().textContent === 'Coach away 3–5 Oct.\nWatch the left wrist.',
     JSON.stringify(read().textContent));
  ok('and the way back in says what it is', btn().textContent === 'Edit', btn().textContent);
  ok('with nothing about it reading as empty', !read().classList.contains('empty'));

  click(dom, btn());
  ok('opening it shows the box instead', read().hidden && !ta().hidden,
     `${read().hidden}/${ta().hidden}`);
  ok('with the words in it, ready to be added to', ta().value.includes('left wrist'),
     ta().value);
  ok('the cursor already in it', d.activeElement === ta());
  ok('and the button now offers the way out', btn().textContent === 'Save', btn().textContent);

  input(dom, ta(), 'Coach away 3–5 Oct.\nWatch the left wrist.\nEntry closes Friday.   ');
  ok('what is typed is on the block before it is submitted',
     saved(dom).blocks[0].note.endsWith('Entry closes Friday.'),
     JSON.stringify(saved(dom).blocks[0].note));

  click(dom, btn());
  ok('submitting puts it back to text', !read().hidden && ta().hidden,
     `${read().hidden}/${ta().hidden}`);
  ok('the new line among the old ones',
     read().textContent.endsWith('Entry closes Friday.'), JSON.stringify(read().textContent));
  ok('tidied of the typing that trailed it',
     !read().textContent.endsWith('   ') && ta().value.endsWith('Friday.'),
     JSON.stringify(ta().value));
  ok('and the way in again', btn().textContent === 'Edit', btn().textContent);

  // as often as it wants saying differently
  click(dom, btn());
  input(dom, ta(), 'Rewritten.');
  click(dom, btn());
  ok('a note can be written again and again',
     read().textContent === 'Rewritten.' && saved(dom).blocks[0].note === 'Rewritten.',
     read().textContent);
}

group('a note nobody has written yet');
{
  const Y = new Date().getFullYear();
  const dom = boot({ [KEY]: JSON.stringify({
    version: 2, updatedAt: 1,
    blocks: [{ id: 'b1', name: 'Camp', start: `${Y}-06-01`, days: 7, playerId: null, plan: {} }],
    activeBlockId: 'b1', players: [],
    entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  }) });
  const d = dom.window.document;
  const read = () => $(d, '.noteread');

  ok('an empty note says what it is for', read().classList.contains('empty') &&
     read().textContent.includes('cannot say for itself'), read().textContent.slice(0, 40));
  ok('and asks rather than offers an edit',
     $(d, '.noteedit').textContent === 'Write one', $(d, '.noteedit').textContent);

  // an empty note is all invitation, so the prompt itself is the way in
  click(dom, read());
  ok('the prompt opens the box', !$(d, '.blocknote').hidden && read().hidden,
     `${$(d, '.blocknote').hidden}/${read().hidden}`);
  input(dom, $(d, '.blocknote'), 'Half term the week of the 20th.');
  click(dom, $(d, '.noteedit'));
  ok('and what was written reads back',
     read().textContent === 'Half term the week of the 20th.' &&
     !read().classList.contains('empty'), read().textContent);
  ok('with the way in named for a note that now exists',
     $(d, '.noteedit').textContent === 'Edit', $(d, '.noteedit').textContent);

  // emptied again, and it is an invitation once more
  click(dom, $(d, '.noteedit'));
  input(dom, $(d, '.blocknote'), '   ');
  click(dom, $(d, '.noteedit'));
  ok('emptied, it asks again', read().classList.contains('empty') &&
     $(d, '.noteedit').textContent === 'Write one', read().textContent.slice(0, 30));
  ok('and nothing is left on the block', !('note' in saved(dom).blocks[0]),
     JSON.stringify(saved(dom).blocks[0]));
}

/* Two children stacked was two screens of rows where one was wanted, and the
   second child's list sat below the fold on the very tab that exists to compare
   them. A tab each, and the note box writes on whichever is open. */
group('the season across the children is read a child at a time');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' },
              { id: 'p2', name: 'Olivia', birthYear: Y - 9, colour: '#D6E64B' }],
    blocks: [{ id: 'b1', name: 'His', start: `${Y}-06-01`, days: 7, playerId: 'p1',
               plan: { 0: { am: [{ type: 'p1', at: '09:00', hrs: 2 }],
                            pm: [{ type: 'p1', at: '09:30', hrs: 2 }] } },
               note: 'Building to the county.' },
             { id: 'b2', name: 'Hers', start: `${Y}-06-02`, days: 7, playerId: 'p2',
               note: 'Wrist still sore — light week.',
               plan: { 0: { am: [{ type: 'g2', at: '09:00', hrs: 2, confirmed: true }] },
                       2: { am: [{ type: 'g2', at: '09:00', hrs: 2, confirmed: true }] },
                       4: { am: [{ type: 'g2', at: '09:00', hrs: 2, confirmed: true }] } } }],
    activeBlockId: 'b1', entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  const tabs = () => $$(d, '#cktabs .whotab');
  const tabNamed = n => tabs().find(t => t.textContent.includes(n));
  const rowTitles = () => $$(d, '#notes .ckrow b').map(e => e.textContent);
  click(dom, $$(d, '#trainwho button')[0]);        // Everyone

  ok('a tab for each block being judged', tabs().length === 2,
     tabs().map(t => t.textContent).join('|'));
  ok('labelled by whose block it is',
     !!tabNamed('Ian') && !!tabNamed('Olivia'), tabs().map(t => t.textContent).join('|'));
  ok('each carrying its own colour, so the strip reads like the one above the grid',
     tabNamed('Ian').style.getPropertyValue('--c') === '#5B9BD5',
     tabNamed('Ian').style.getPropertyValue('--c'));
  ok('the count on a tab is what wants doing behind it',
     Number(tabNamed('Ian').querySelector('.ct').textContent) > 0,
     tabNamed('Ian').querySelector('.ct').textContent);
  ok('and a block with nothing to fix says so rather than showing a nought',
     tabNamed('Olivia').querySelector('.ct').classList.contains('clear'),
     tabNamed('Olivia').querySelector('.ct').textContent);

  // the whole point: one child's rows on screen, not both stacked
  ok('the first block is open to begin with', tabNamed('Ian').classList.contains('on'));
  ok('and only its checks are drawn',
     rowTitles().includes('Times overlap'), rowTitles().join('|'));
  /* The boxes belong to the calendar, not to the check tabs: the merged
     calendar is several plans and each has its own story to tell under it. */
  const boxes = () => $$(d, '#noteboxes .blocknote');
  const boxOf = id => boxes().find(t => t.dataset.b === id);
  const sharedBox = () => $(d, '.cknotebox.all .blocknote');
  ok('a shared box first, then one per plan that has something to say',
     boxes().length === 3 && !$(d, '.checks').contains($(d, '#noteboxes')),
     boxes().length);
  ok('the shared one runs the width and belongs to no child',
     !!sharedBox() && !$(d, '.cknotebox.all .who') && !sharedBox().dataset.b,
     $(d, '.cknotebox.all .cknotelab').textContent);
  ok('and comes before the named ones, being about all of it',
     boxes()[0] === sharedBox());
  ok('each named for whose plan it explains',
     $$(d, '.cknotelab .who').map(e => e.textContent).join('|') === 'Ian|Olivia',
     $$(d, '.cknotelab .who').map(e => e.textContent).join('|'));
  ok('and each carrying what was written on its own block',
     boxOf('b1').value === 'Building to the county.' &&
     boxOf('b2').value === 'Wrist still sore — light week.',
     boxes().map(t => t.value).join('|'));

  input(dom, boxOf('b2'), 'Her wrist — lighter week.');
  ok('writing in one lands on that block and not on the other',
     saved(dom).blocks[1].note === 'Her wrist — lighter week.' &&
     saved(dom).blocks[0].note === 'Building to the county.',
     JSON.stringify(saved(dom).blocks.map(b => b.note)));

  /* The shared one is the household's, not either child's: whose lift is
     whose, the week the courts are resurfaced. Filing that under one child
     would be filing it wrong. */
  input(dom, sharedBox(), 'Car in the garage Thursday — no lifts.');
  ok('the shared note is kept on the season and on neither block',
     saved(dom).note === 'Car in the garage Thursday — no lifts.' &&
     saved(dom).blocks[0].note === 'Building to the county.',
     JSON.stringify(saved(dom).note));
  ok('and it survives a reload with the rest',
     $(boot({ [KEY]: dom.window.localStorage.getItem(KEY) }).window.document,
       '#noteboxes .blocknote') !== null);

  // the tabs are the checks' own, and move only those
  click(dom, tabNamed('Olivia'));
  ok('picking the other tab opens it', tabNamed('Olivia').classList.contains('on') &&
     !tabNamed('Ian').classList.contains('on'));
  ok('and swaps the rows for hers',
     !rowTitles().includes('Times overlap') && rowTitles().includes('Balanced'),
     rowTitles().join('|'));
  ok('while the notes stay put \u2014 they are the calendar\u2019s, not the checks\u2019',
     boxes().length === 3 && boxOf('b1').value === 'Building to the county.',
     boxes().map(t => t.value).join('|'));

  // which tab is open is a view preference, not a fact about the season
  const dom2 = boot({ [KEY]: dom.window.localStorage.getItem(KEY) });
  click(dom2, $$(dom2.window.document, '#trainwho button')[0]);
  ok('a reload opens the first block again',
     $$(dom2.window.document, '#cktabs .whotab')[0].classList.contains('on'));
}

/* One block is nobody to tell apart, so there is no strip to pick from and the
   rows stand on their own — the same as a child's own tab. */
group('one block needs no tab to pick it');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1,
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' }],
    blocks: [{ id: 'b1', name: 'His', start: `${Y}-06-01`, days: 7, playerId: 'p1', plan: {} }],
    activeBlockId: 'b1', entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  ok('no strip on a child’s own tab', $(d, '#cktabs').hidden);
  ok('but the box is still there to write in', !$(d, '#noteboxes').hidden);
  ok('and the checks still read', $$(d, '#notes .ckrow').length > 0);
}

/* An empty box for a child with nothing to add is a field asking to be filled
   in, which is not what this is. Everyone shows the notes that exist; the place
   to start one is that child's own tab, where the box always stands because
   writing is what you went there to do. */
group('a child with nothing to say takes up no room saying it');
{
  const Y = new Date().getFullYear();
  const seed = JSON.stringify({
    version: 2, updatedAt: 1, note: 'Half term the week of the 20th.',
    players: [{ id: 'p1', name: 'Ian', birthYear: Y - 9, colour: '#5B9BD5' },
              { id: 'p2', name: 'Olivia', birthYear: Y - 9, colour: '#D6E64B' }],
    blocks: [{ id: 'b1', name: 'His', start: `${Y}-06-01`, days: 7, playerId: 'p1',
               plan: {}, note: 'Building to the county.' },
             { id: 'b2', name: 'Hers', start: `${Y}-06-01`, days: 7, playerId: 'p2', plan: {} }],
    activeBlockId: 'b1', entries: [], trips: [], manualMatches: [], rewards: {}, forKids: {},
  });
  const dom = boot({ [KEY]: seed });
  const d = dom.window.document;
  const named = () => $$(d, '.cknotelab .who').map(e => e.textContent);
  const trainTabs = () => $$(d, '#trainwho button');
  click(dom, trainTabs()[0]);                      // Everyone

  ok('only the child who wrote something gets a box',
     named().join('|') === 'Ian', named().join('|'));
  ok('and the shared one is there whatever either child did',
     $(d, '.cknotebox.all .blocknote').value === 'Half term the week of the 20th.',
     $(d, '.cknotebox.all .blocknote').value);

  // her own tab is where one is started, so the box always stands there
  click(dom, trainTabs()[2]);
  ok('her own tab always offers the box, empty or not',
     $$(d, '#noteboxes .blocknote').length === 1 &&
     $(d, '#noteboxes .blocknote').value === '',
     $$(d, '#noteboxes .blocknote').length);
  ok('and no shared box there — the calendar above is hers alone',
     !$(d, '.cknotebox.all'));

  input(dom, $(d, '#noteboxes .blocknote'), 'Serve practice every session.');
  click(dom, trainTabs()[0]);
  ok('once she has written one it reads on Everyone too',
     named().join('|') === 'Ian|Olivia', named().join('|'));

  /* Clearing one on Everyone must not pull the box out from under the cursor
     doing the clearing. It goes on the next render after the cursor leaves. */
  const hers = $$(d, '#noteboxes .blocknote').find(t => t.dataset.b === 'b2');
  input(dom, hers, '');
  ok('a box emptied under the cursor stays while it is being typed in',
     $$(d, '#noteboxes .blocknote').includes(hers),
     $$(d, '#noteboxes .blocknote').map(t => t.dataset.b).join('|'));
  ok('and nothing is left on her block', !('note' in saved(dom).blocks[1]),
     JSON.stringify(saved(dom).blocks[1]));
  hers.dispatchEvent(new dom.window.Event('focusout', { bubbles: true }));
  ok('and it goes once the cursor leaves', named().join('|') === 'Ian', named().join('|'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) { console.log('failed: ' + failures.join(' | ')); process.exit(1); }
