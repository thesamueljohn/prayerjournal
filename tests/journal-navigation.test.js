import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { localDateKey, selectJournal, millisecondsToMidnight, watchCalendar } from '../site/journal-navigation.js';

const index = JSON.parse(readFileSync(new URL('../dist/journal-index.json', import.meta.url)));

test('selects the reader’s local day across month and year boundaries', () => {
  for (const [date, route, slug] of [
    [new Date(2026, 10, 30, 23, 59), '/2026-11/30/', '2026-11'],
    [new Date(2026, 11, 1, 0, 0), '/2026-12/01/', '2026-12'],
    [new Date(2026, 11, 31, 23, 59), '/2026-12/31/', '2026-12'],
    [new Date(2027, 0, 1, 0, 0), undefined, undefined],
  ]) {
    const result = selectJournal(index, date);
    assert.equal(result.today?.route, route);
    assert.equal(result.month?.slug, slug);
  }
});

test('unpublished dates only offer an earlier reading, never a future one', () => {
  const before = selectJournal(index, new Date(2026, 7, 31));
  assert.equal(before.today, undefined);
  assert.equal(before.latest, undefined);
  const after = selectJournal(index, new Date(2027, 0, 1));
  assert.equal(after.latest.route, '/2026-12/31/');
  const missing = structuredClone(index);
  missing.months.find((m) => m.slug === '2026-11').days.pop();
  const gap = selectJournal(missing, new Date(2026, 10, 30));
  assert.equal(gap.today, undefined);
  assert.equal(gap.month.route, '/2026-11/');
  assert.equal(gap.latest.route, '/2026-11/29/');
});

test('the same instant selects different calendar dates for visitors in different zones', () => {
  const moduleUrl = new URL('../site/journal-navigation.js', import.meta.url).href;
  for (const [zone, expected] of [['Africa/Lagos', '2026-12-01'], ['America/Los_Angeles', '2026-11-30'], ['Pacific/Kiritimati', '2026-12-01']]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import {localDateKey} from '${moduleUrl}';console.log(localDateKey(new Date('2026-11-30T23:30:00Z')));`], { env: { ...process.env, TZ: zone }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected, zone);
  }
});

test('midnight scheduling handles daylight-saving days without a fixed 24-hour delay', () => {
  const moduleUrl = new URL('../site/journal-navigation.js', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `import {millisecondsToMidnight} from '${moduleUrl}';console.log(millisecondsToMidnight(new Date(2026,2,8)));console.log(millisecondsToMidnight(new Date(2026,10,1)));`], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\s+/).map(Number), [23 * 3600000, 25 * 3600000]);
  assert.equal(millisecondsToMidnight(new Date(2026, 10, 30, 23, 59, 59)), 1000);
});

test('refreshes at midnight and upon returning to a suspended tab', () => {
  let date = new Date(2026, 10, 30, 23, 59, 59);
  let callback, delay, restore, removed = false;
  const dates = [];
  const visibility = {
    visibilityState: 'visible',
    addEventListener(name, listener) { assert.equal(name, 'visibilitychange'); restore = listener; },
    removeEventListener(name, listener) { assert.equal(listener, restore); removed = true; },
  };
  const stop = watchCalendar((now) => dates.push(localDateKey(now)), {
    now: () => date, visibility, schedule: (fn, ms) => { callback = fn; delay = ms; return 1; }, cancel: () => {},
  });
  assert.equal(delay, 1050);
  date = new Date(2026, 11, 1, 0, 0, 0, 50);
  callback();
  visibility.visibilityState = 'hidden';
  restore();
  assert.equal(dates.length, 2);
  date = new Date(2027, 0, 1, 9);
  visibility.visibilityState = 'visible';
  restore();
  assert.deepEqual(dates, ['2026-11-30', '2026-12-01', '2027-01-01']);
  stop();
  assert.equal(removed, true);
});

test('all 122 routes retain reading, moon phases, sharing and sequential links', () => {
  const days = index.months.flatMap((month) => month.days);
  assert.equal(days.length, 122);
  assert.deepEqual(index.months.map((month) => month.days.length), [30, 31, 30, 31]);
  for (const [i, day] of days.entries()) {
    const file = new URL(`../dist${day.route}index.html`, import.meta.url);
    assert.ok(existsSync(file), day.route);
    const html = readFileSync(file, 'utf8');
    assert.match(html, /By Apostle I.D Lawon/);
    assert.match(html, /class="reading"/);
    assert.match(html, /aria-label="Moon phase context"/);
    assert.match(html, /data-copy-whatsapp=/);
    assert.match(html, /data-share-channel="whatsapp"/);
    assert.match(html, /data-copy-url=/);
    const prev = html.match(/href="([^"]+)" rel="prev"/)?.[1];
    const next = html.match(/href="([^"]+)" rel="next"/)?.[1];
    assert.equal(prev, days[i - 1]?.route);
    assert.equal(next, days[i + 1]?.route);
  }
});

test('index excludes devotional text and no-JavaScript archive links remain available', () => {
  assert.ok(readFileSync(new URL('../dist/journal-index.json', import.meta.url)).length < 25000);
  for (const month of index.months) {
    for (const day of month.days) assert.deepEqual(Object.keys(day).sort(), ['date', 'route', 'title']);
  }
  const home = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(home, /<noscript>.*Automatic today selection requires JavaScript/);
  for (const month of index.months) assert.ok(home.includes(`href="${month.route}"`));
  assert.ok(home.indexOf('data-archive-month="2026-12"') < home.indexOf('data-archive-month="2026-11"'));
});
