import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('WhatsApp, clipboard message, and link controls preserve their full payloads', async () => {
  const html = readFileSync(new URL('../dist/2026-10/01/index.html', import.meta.url), 'utf8');
  const decode = (value) => value.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const text = decode(html.match(/data-copy-whatsapp="([\s\S]*?)"/)[1]);
  assert.match(text, /\*🔰 STRATEGIC LEVEL PRAYER WARFARE, OCTOBER 2026\*/);
  assert.match(text, /\*CROWNED TO BEAR WITNESS\*/);
  assert.match(text, /_Thursday, October 1, 2026_/);
  assert.match(text, /\*Five Scripture References:\*/);
  assert.doesNotMatch(text, /Apostle I.D Lawon/);
  assert.equal(decode(html.match(/data-share-text="([\s\S]*?)"/)[1]), text);
  let click;
  const copied = [];
  const opened = [];
  const context = {
    URL, setTimeout: () => {},
    window: { location: { origin: 'https://fmijournal.netlify.app' }, open: (...args) => opened.push(args) },
    navigator: { clipboard: { writeText: async (value) => copied.push(value) } },
    document: {
      addEventListener: (name, listener) => { assert.equal(name, 'click'); click = listener; },
      createElement: () => ({ setAttribute() {} }), body: { append() {} },
    },
  };
  vm.runInNewContext(readFileSync(new URL('../site/share.js', import.meta.url), 'utf8'), context);
  const trigger = (selector, dataset) => click({ target: { closest: (value) => value === selector ? { dataset } : null } });
  await trigger('.share', { shareChannel: 'whatsapp', shareTitle: 'CROWNED TO BEAR WITNESS', shareText: text, shareUrl: '/2026-10/01/' });
  assert.equal(new URL(opened[0][0]).searchParams.get('text'), text);
  assert.equal(new URL(opened[0][0]).origin, 'https://wa.me');
  assert.equal(opened[0][2], 'noopener,noreferrer');
  await trigger('.copy-whatsapp', { copyWhatsapp: text });
  assert.equal(copied[0], text);
  await trigger('.copy-link', { copyUrl: '/2026-10/01/' });
  assert.equal(copied[1], 'https://fmijournal.netlify.app/2026-10/01/');
});

test('daily messages carry no page furniture from the source documents', () => {
  const { months } = JSON.parse(readFileSync(new URL('../dist/data.json', import.meta.url), 'utf8'));
  for (const month of months) {
    const furniture = new RegExp(`[⟨⟩]|^\d{2}:\d{2} UTC$|^(?:Last Quarter|New Moon|First Quarter|Full Moon)$|^(?:DAY\s+\d+\s*/\s*)?${month.monthName}\s+\d{1,2}(?:,\s*\d{4})?$`, 'i');
    for (const day of month.days) {
      for (const line of day.blocks) assert.doesNotMatch(line, furniture, day.key);
      assert.ok(day.messageText.endsWith(day.blocks.at(-1)), day.key);
    }
  }
});

test('section title pages never trail a day; introductions open the day they introduce', () => {
  const { months } = JSON.parse(readFileSync(new URL('../dist/data.json', import.meta.url), 'utf8'));
  const day = (slug, number) => months.find((month) => month.slug === slug).days[number - 1];
  const title = new RegExp('^(?:DAYS|SEPTEMBER) [0-9]+–[0-9]+ – |^[A-Z]+ – DAYS [0-9]+–[0-9]+$|^FINAL DAY – |^WHEN BLOOD CRIES OUT', 'i');
  for (const month of months) {
    for (const entry of month.days) assert.doesNotMatch(entry.blocks.at(-1), title, entry.key);
  }
  assert.equal(day('2026-09', 19).blocks[0], 'SEPTEMBER 19–24 – ENGAGE');
  assert.equal(day('2026-11', 11).blocks[0], 'DAYS 11–15');
  for (const number of [16, 21, 26]) assert.ok(day('2026-11', number).blocks[0].startsWith('Focus: '), String(number));
});
