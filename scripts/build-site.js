import { mkdir, rm, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { loadJournal } from './content.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'dist');
const CHECK_ONLY = process.argv.includes('--check');
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || process.env.URL || '').replace(/\/$/, '');

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
const pagePath = (slug, day) => `/${slug}/${String(day).padStart(2, '0')}/`;
const canonical = (pathname) => `${PUBLIC_BASE_URL}${pathname}`;


// Icons from Lucide (ISC); the WhatsApp mark is from Bootstrap Icons (MIT).
// All are decorative: every control also carries a text label.
const ICONS = {
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98"/><path d="m15.41 6.51-6.82 3.98"/>',
};
const WHATSAPP_PATH = 'M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232';

function icon(name, extra = '') {
  const attributes = 'class="icon' + (extra ? ' ' + extra : '') + '" aria-hidden="true" focusable="false"';
  if (name === 'whatsapp') return '<svg ' + attributes + ' viewBox="0 0 16 16" fill="currentColor"><path d="' + WHATSAPP_PATH + '"/></svg>';
  return '<svg ' + attributes + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
}

// An idle icon that turns into a tick once the copy succeeds.
const swapIcon = (name) => '<span class="swap">' + icon(name, 'idle') + icon('check', 'done') + '</span>';

// The lit part of each moon is drawn in orange, as seen from the northern hemisphere.
function moonGlyph(phase) {
  const lit = {
    'New Moon': '',
    'First Quarter': '<path d="M12 3a9 9 0 0 1 0 18Z"/>',
    'Full Moon': '<path d="M12 3a9 9 0 0 1 0 18a9 9 0 0 1 0-18Z"/>',
    'Last Quarter': '<path d="M12 3a9 9 0 0 0 0 18Z"/>',
  }[phase] || '';
  const ring = '<circle cx="12" cy="12" r="9"/>';
  return '<svg class="phase" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ring + lit + '<circle cx="12" cy="12" r="9" style="fill:none"/></svg>';
}

function page({ title, description, canonicalPath, body, reading = false }) {
  const url = canonical(canonicalPath);
  const current = canonicalPath === '/' ? '' : ' data-page-path="' + canonicalPath + '"';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="theme-color" content="#ffffff"><link rel="canonical" href="${url}"><link rel="icon" type="image/png" href="/assets/favicon.png"><link rel="apple-touch-icon" href="/assets/favicon.png"><meta property="og:type" content="website"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary"><script>document.documentElement.classList.add('js')</script><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400..900&family=Source+Serif+4:ital,opsz,wght@0,8..60,400..700;1,8..60,400..700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/assets/site.css"></head><body${current}><a class="skip-link" href="#main">Skip to content</a><header class="site-header"><div class="header-inner"><a class="brand" href="/"><img src="/assets/fmi-mark.png" alt="FMI" width="21" height="48"><span>Strategic Level Prayer Journal</span></a><nav class="primary-nav" aria-label="Main navigation"><a href="/#today" data-today-link>${icon('calendar')}Today</a><a href="/#all-journals">${icon('book-open')}Journals</a></nav></div>${reading ? '<div class="reading-progress" aria-hidden="true"></div>' : ''}</header><main id="main">${body}<noscript><p class="notice">Automatic today selection requires JavaScript. Choose a date from the <a href="/#all-journals">journal archive</a>.</p></noscript></main><footer class="site-footer">by Apostle I.D Lawon <span>(Fullstature Missions International)</span></footer><script src="/assets/share.js" defer></script><script type="module" src="/assets/journal-navigation.js"></script></body></html>`;
}

const backLink = (href, label) => '<a class="back" href="' + href + '">' + icon('chevron-left') + escapeHtml(label) + '</a>';

function todayCard(month = '') {
  const level = month ? 'h2' : 'h1';
  return '<section id="today" class="today' + (month ? ' compact' : '') + '" data-today-card' + (month ? ' data-month="' + month + '" hidden' : '') + ' aria-labelledby="today-heading">'
    + '<p class="today-date"><span class="today-day" data-today-day></span><span class="today-when"><span class="today-weekday" data-today-weekday></span><span data-today-month></span></span></p>'
    + '<div class="today-body"><' + level + ' id="today-heading" data-today-title>Read today’s journal</' + level + '>'
    + '<p class="byline" data-today-byline>By Apostle I.D Lawon</p>'
    + '<div class="actions" data-today-actions><a class="button forward" href="/#all-journals">Choose a journal</a></div>'
    + '<p class="today-note" data-today-note></p></div></section>';
}

// Reading layout. This shapes the web page only; shared messages use the source blocks.
const SECTION = /^(Scripture Reflection|Biblical Examples and Ancient Literature|Biblical Examples|Five Reference Scriptures|Five Scripture References|Scripture References|Five Scriptures for Meditation|Main Scripture|Biblical Reflection|Reflection|Ancient Examples|Testimonies|Ancient and Modern Testimonies|(?:Ancient|Modern) Testimony(?:\s*–[^:]*)?|Five Strategic Prayers|Strategic Prayers?|Personal Prayer Journal|Personal Prayers?|Proclamations?|Prayer of Dedication|Our Declaration|Mission Response|Mission Action|Prayer|Pray|Act)(?::\s*(.*))?$/i;
const REFERENCE = /^((?:[1-3] )?(?:[A-Z][a-z]+\.? )+\d+(?::\d+(?:[–,-]\s?\d+)*)?(?:[–-]\d+)?)(\s+–\s+|\s{2,}|\t)(.+)$/;
const LEAD = /^(For [^:.]{2,48}:|Biblical account(?=\s)|Modern illustration(?=\s))(\s*)(.+)$/;
const NUMBERED = /^(\d{1,2})\.\s+(.+)$/;

// Page furniture carried over from the DOCX layout (moon tables, running dates, stray glyphs).
function isLayoutDebris(line, monthName) {
  return /^[⟨⟩]$/.test(line)
    || /^(Last Quarter|New Moon|First Quarter|Full Moon)$/.test(line)
    || /^\d{2}:\d{2} UTC$/.test(line)
    || new RegExp('^(DAY\\s+\\d+\\s*/\\s*)?' + monthName + '\\s+\\d{1,2}(,\\s*\\d{4})?$', 'i').test(line);
}

function inline(value) {
  const match = value.match(REFERENCE) || value.match(LEAD);
  if (!match) return escapeHtml(value);
  return '<strong>' + escapeHtml(match[1]) + '</strong>' + escapeHtml(match[2] + match[3]);
}

function readingHtml(blocks, monthName) {
  const lines = blocks.filter((line) => !isLayoutDebris(line, monthName));
  const html = [];
  let quoteNext = false;
  let items = [];
  const flush = () => {
    if (items.length) html.push('<ol>' + items.join('') + '</ol>');
    items = [];
  };
  const quote = (value) => '<blockquote><p>' + escapeHtml(value) + '</p></blockquote>';
  lines.forEach((line, position) => {
    const numbered = line.match(NUMBERED);
    if (numbered) {
      items.push('<li><span>' + numbered[1] + '</span><span>' + inline(numbered[2]) + '</span></li>');
      return;
    }
    flush();
    if (quoteNext) {
      quoteNext = false;
      html.push(quote(line));
      return;
    }
    const meta = line.match(/^(Topic|Theme|Frontier Focus):\s*(.+)$/i);
    const scripture = line.match(/^Scripture:\s*(.+)$/i);
    const section = line.match(SECTION);
    if (meta) html.push('<p class="meta"><strong>' + escapeHtml(meta[1]) + ':</strong> ' + escapeHtml(meta[2]) + '</p>');
    else if (scripture) html.push(quote(scripture[1]));
    else if (section) {
      html.push('<h2>' + escapeHtml(section[1]) + '</h2>');
      if (section[2]) html.push('<p>' + inline(section[2]) + '</p>');
      else if (/^Main Scripture$/i.test(section[1])) quoteNext = true;
    } else if (line.length < 70 && (/^[A-Z][A-Za-z' ]+$/.test(line) || /^[A-Z][A-Z0-9 :&'–-]+$/.test(line))) {
      const isOpening = position === 0 && SECTION.test(lines[1] || '');
      html.push(isOpening ? '<p class="meta">' + escapeHtml(line) + '</p>' : '<h3>' + escapeHtml(line) + '</h3>');
    } else html.push('<p>' + inline(line) + '</p>');
  });
  flush();
  return html.join('');
}

function whatsappBlock(value) {
  const match = value.match(/^(Five Scripture References|Scripture References|Biblical Reflection|Ancient Examples|Strategic Prayer|Strategic Prayers|Proclamations|Personal Prayer|Prayer|Pray|Mission Action|Reflection):\s*(.*)$/i);
  return match ? `*${match[1]}:*${match[2] ? ` ${match[2]}` : ''}` : value;
}

function phaseLabel(month, phase) {
  return `${phase.phase} — ${month.monthName} ${phase.day}, ${phase.time}`;
}

function moonPhaseLines(month, day) {
  const lines = [];
  if (day.moonPhase.today) lines.push(`🌙 Today's moon phase: ${phaseLabel(month, day.moonPhase.today)}`);
  else if (day.moonPhase.current) lines.push(`🌙 Current moon phase: ${phaseLabel(month, day.moonPhase.current)}`);
  if (day.moonPhase.next) lines.push(`🌙 Next moon phase: ${phaseLabel(month, day.moonPhase.next)}`);
  return lines;
}

function moonPhaseHtml(month, day) {
  const shown = day.moonPhase.today || day.moonPhase.current || day.moonPhase.next;
  const lines = moonPhaseLines(month, day).map((line) => '<p>' + escapeHtml(line.replace(/^🌙 /, '')) + '</p>').join('');
  return '<section class="moon-phase" aria-label="Moon phase context">' + moonGlyph(shown?.phase) + '<h2>Moon phase</h2><div>' + lines + '</div></section>';
}

function whatsappMoonPhaseLines(month, day) {
  return moonPhaseLines(month, day).map((line) => line.replace(/^🌙 ([^:]+):/, '🌙 *$1:*'));
}

function whatsappMessage(month, day, dailyUrl) {
  return [
    dailyUrl,
    '',
    `*🔰 STRATEGIC LEVEL PRAYER WARFARE, ${month.monthName.toUpperCase()} ${month.year}*`,
    '',
    `*${day.title}*`,
    '',
    `_${day.date}_`,
    '',
    ...whatsappMoonPhaseLines(month, day),
    '',
    day.blocks.map(whatsappBlock).join('\n\n')
  ].join('\n').trim();
}

async function writeSiteFile(relativePath, content) {
  const target = path.join(OUT, relativePath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, 'utf8');
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function calendarHtml(month) {
  const offset = new Date(Date.UTC(month.year, month.month - 1, 1)).getUTCDay();
  const cells = month.days.map((day) => {
    const phase = (month.moonPhases || []).find((entry) => entry.day === day.day);
    const label = month.monthName + ' ' + day.day + ': ' + day.title + (phase ? ' (' + phase.phase + ')' : '');
    const start = day.day === 1 ? ' style="grid-column-start:' + (offset + 1) + '"' : '';
    return '<li' + start + '><a data-day-date="' + day.key + '" href="' + pagePath(month.slug, day.day) + '" aria-label="' + escapeHtml(label) + '" title="' + escapeHtml(day.title) + '">' + day.day + (phase ? moonGlyph(phase.phase) : '') + '</a></li>';
  }).join('');
  const key = ['New Moon', 'First Quarter', 'Full Moon', 'Last Quarter'].map((phase) => '<li>' + moonGlyph(phase) + phase + '</li>').join('');
  return '<div data-calendar="' + month.slug + '" hidden><div class="calendar weekdays" aria-hidden="true">' + WEEKDAY_NAMES.map((name) => '<span>' + name + '</span>').join('') + '</div><ol class="calendar" aria-label="' + month.monthName + ' ' + month.year + ' readings">' + cells + '</ol><ul class="calendar-key" aria-label="Moon phase key">' + key + '</ul></div>';
}

const journal = await loadJournal();
if (CHECK_ONLY) {
  console.log('Content check passed: ' + journal.months.map((month) => month.slug + ' (' + month.days.length + ' days)').join(', '));
  process.exit(0);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, 'assets'), { recursive: true });
for (const asset of ['site.css', 'share.js', 'journal-navigation.js', 'fmi-mark.png', 'favicon.png']) {
  await copyFile(path.join(ROOT, 'site', asset), path.join(OUT, 'assets', asset));
}
await writeFile(path.join(OUT, 'data.json'), JSON.stringify(journal, null, 2));

const index = { months: journal.months.map((month) => ({ slug: month.slug, label: `${month.monthName} ${month.year}`, theme: month.subtitle, route: `/${month.slug}/`, days: month.days.map((day) => ({ date: day.key, title: day.title, route: pagePath(month.slug, day.day) })) })) };
await writeSiteFile('journal-index.json', JSON.stringify(index));
const allDays = index.months.flatMap((month) => month.days).sort((a, b) => a.date.localeCompare(b.date));

const newestFirst = [...journal.months].sort((a, b) => b.slug.localeCompare(a.slug));
const journalRows = newestFirst.map((month) => '<li class="journal" data-archive-month="' + month.slug + '"><a href="/' + month.slug + '/"><h3>' + escapeHtml(month.monthName) + ' ' + month.year + '</h3><p class="journal-theme">' + escapeHtml(month.subtitle) + '</p><span class="journal-meta"><span class="badge" data-month-status hidden></span><span class="days">' + month.days.length + ' days</span><span class="round">' + icon('arrow-right') + '</span></span></a></li>').join('');
const currentMonth = '<section class="current-month" data-current-month hidden aria-labelledby="current-month-heading"><div><h2 id="current-month-heading" data-current-month-title></h2><p class="current-theme" data-current-month-theme></p><a class="button forward" data-current-month-link>Explore this month</a></div><div class="calendar-wrap">' + journal.months.map(calendarHtml).join('') + '</div></section>';
const archive = '<section id="all-journals" class="archive" aria-labelledby="archive-heading"><div class="section-head"><h2 id="archive-heading">All journals</h2></div><ul class="journals">' + journalRows + '</ul></section>';
await writeSiteFile('index.html', page({ title: 'Strategic Level Prayer Journal | Fullstature Missions International', description: 'Daily prayer journals by Apostle I.D Lawon, Fullstature Missions International.', canonicalPath: '/', body: todayCard() + currentMonth + archive }));

for (const month of journal.months) {
  const label = month.monthName + ' ' + month.year;
  const dayRows = month.days.map((day) => '<li><a data-day-date="' + day.key + '" href="' + pagePath(month.slug, day.day) + '"><span class="day-number">' + String(day.day).padStart(2, '0') + '</span><span class="day-description"><strong>' + escapeHtml(day.title) + '</strong><small>' + escapeHtml(day.date) + '</small></span><span class="badge" data-day-status hidden>Today</span><span class="day-arrow">' + icon('arrow-right') + '</span></a></li>').join('');
  const phases = (month.moonPhases || []).map((phase) => '<li>' + moonGlyph(phase.phase) + '<span><strong>' + escapeHtml(phase.phase) + '</strong>' + escapeHtml(month.monthName + ' ' + phase.day + ', ' + phase.time) + '</span></li>').join('');
  const hero = '<section class="month-hero"><h1>' + escapeHtml(label) + '</h1><p class="theme">' + escapeHtml(month.subtitle) + '</p><p class="byline">Authored by Apostle I.D Lawon</p><div class="actions"><a class="button" href="#daily-readings">Browse daily readings</a><button class="share button secondary" data-share-title="' + escapeHtml(month.title + ' — ' + label) + '" data-share-url="' + canonical('/' + month.slug + '/') + '">' + icon('share') + 'Share this month</button><a class="text-link" href="/' + escapeHtml(month.source) + '" download>' + icon('download') + 'Download journal (DOCX)</a></div></section>';
  const monthBody = backLink('/#all-journals', 'All journals') + todayCard(month.slug) + hero + '<ul class="moon-month" aria-label="Moon phases this month">' + phases + '</ul><section id="daily-readings" aria-labelledby="readings-heading"><div class="section-head"><h2 id="readings-heading">Daily readings</h2><p>' + month.days.length + ' days</p></div><ol class="day-list">' + dayRows + '</ol></section>';
  await writeSiteFile(month.slug + '/index.html', page({ title: label + ' | ' + month.title, description: month.subtitle, canonicalPath: '/' + month.slug + '/', body: monthBody }));
  await mkdir(path.dirname(path.join(OUT, month.source)), { recursive: true });
  await copyFile(path.join(ROOT, month.source), path.join(OUT, month.source));

  for (const day of month.days) {
    const dailyUrl = canonical(pagePath(month.slug, day.day));
    const shareText = whatsappMessage(month, day, dailyUrl);
    const position = allDays.findIndex((entry) => entry.date === day.key);
    const previous = allDays[position - 1];
    const next = allDays[position + 1];
    const dayNavigation = '<nav class="day-navigation" aria-label="Daily reading navigation">'
      + (previous ? '<a href="' + previous.route + '" rel="prev"><span class="direction">' + icon('arrow-left') + 'Previous day</span><strong>' + escapeHtml(previous.title) + '</strong></a>' : '')
      + (next ? '<a href="' + next.route + '" rel="next"><span class="direction">Next day' + icon('arrow-right') + '</span><strong>' + escapeHtml(next.title) + '</strong></a>' : '')
      + '</nav>';
    const dock = '<div class="share-dock" role="group" aria-label="Share this devotional">'
      + '<button type="button" class="copy-whatsapp" data-copy-whatsapp="' + escapeHtml(shareText) + '">' + swapIcon('copy') + 'Copy WhatsApp message</button>'
      + '<button type="button" class="share" title="Share on WhatsApp" data-share-channel="whatsapp" data-share-title="' + escapeHtml(day.title) + '" data-share-text="' + escapeHtml(shareText) + '" data-share-url="' + dailyUrl + '">' + icon('whatsapp') + '<span class="compact-label">Share on WhatsApp</span></button>'
      + '<button type="button" class="copy-link" title="Copy link" data-copy-url="' + dailyUrl + '">' + swapIcon('link') + '<span class="compact-label">Copy link</span></button></div>';
    const body = '<div class="reading-layout">' + backLink('/' + month.slug + '/', label)
      + '<article class="devotional"><header class="devotional-head"><p class="date">' + escapeHtml(day.date) + '</p><h1>' + escapeHtml(day.title) + '</h1><div class="head-meta"><p class="byline">By Apostle I.D Lawon</p><a class="text-link forward today-shortcut" href="/#today" data-today-link>Read today</a></div></header>'
      + moonPhaseHtml(month, day)
      + '<div class="reading">' + readingHtml(day.blocks, month.monthName) + '</div>' + dock + '</article>'
      + dayNavigation + '<p class="back-to-month"><a class="text-link" href="/' + month.slug + '/">All ' + escapeHtml(month.monthName) + ' readings</a></p></div>';
    await writeSiteFile(month.slug + '/' + String(day.day).padStart(2, '0') + '/index.html', page({ title: day.title + ' | ' + month.title, description: day.date + ': ' + day.title, canonicalPath: pagePath(month.slug, day.day), body, reading: true }));
  }
}
console.log('Built ' + journal.months.length + ' month(s) into dist/.');
