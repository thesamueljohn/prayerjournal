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


// Small, local SVG icons; decorative because each control has a visible label.
function icon(name) {
  const paths = {
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
    link: '<path d="m10 13 4-2m-5 5-2 2a4.24 4.24 0 0 1-6-6l4-4a4.24 4.24 0 0 1 6 0m2 0 2-2a4.24 4.24 0 0 1 6 6l-4 4a4.24 4.24 0 0 1-6 0"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    'arrow-up': '<path d="M6 18 18 6M6 6h12v12"/>',
    moon: '<path d="M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z"/>',
  };
  return `<svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;
}

function page({ title, description, canonicalPath, body }) {
  const url = canonical(canonicalPath);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${url}"><meta property="og:type" content="website"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="/assets/site.css"></head><body><a class="skip-link" href="#main">Skip to content</a><header class="site-header"><div class="header-inner"><a class="brand" href="/"><img src="/assets/fmi-logo.png" alt="FMI" width="22" height="44"><span>Strategic Level Prayer<br>Journal</span></a><nav class="primary-nav" aria-label="Main navigation"><a href="/"${canonicalPath === '/' ? ' aria-current="page"' : ''}>Home</a><a class="today-nav" href="/#today" data-today-link>Today</a><a href="/#all-journals">All journals</a></nav></div></header><main id="main">${body}<noscript><p class="notice">Automatic today selection requires JavaScript. Choose a date from the <a href="/#all-journals">journal archive</a>.</p></noscript></main><footer class="site-footer"><p class="footer-credit">by Apostle I.D Lawon <span>(Fullstature Missions International)</span></p><a href="/#all-journals">Browse all journals</a></footer><script src="/assets/share.js" defer></script><script type="module" src="/assets/journal-navigation.js"></script></body></html>`;
}

function nav(month, currentDay) {
  return `<nav class="breadcrumbs" aria-label="Journal navigation"><a href="/#all-journals">Journals</a><span aria-hidden="true">/</span><a href="/${month.slug}/">${escapeHtml(month.monthName)} ${month.year}</a>${currentDay ? `<span aria-hidden="true">/</span><span>Day ${currentDay.day}</span>` : ''}</nav>`;
}

function todayCard(month = '') {
  return `<section id="today" class="today-card" data-today-card${month ? ` data-month="${month}" hidden` : ''} aria-labelledby="today-heading"><p class="eyebrow">Your daily time in prayer</p><p class="today-date" data-today-date></p><h${month ? '2' : '1'} id="today-heading" data-today-title>Read today’s journal</h${month ? '2' : '1'}><p class="byline" data-today-byline>By Apostle I.D Lawon</p><div class="today-actions" data-today-actions><a class="button" href="#all-journals">Choose a journal</a></div><p class="small" data-today-note>Find a moment to read, pray, and share.</p></section>`;
}

function blockHtml(value) {
  const heading = value.length < 80 && (/^[A-Z][A-Za-z ]+:?$/.test(value) || /^[A-Z][A-Z &–-]+$/.test(value));
  return heading ? `<h2>${escapeHtml(value.replace(/:$/, ''))}</h2>` : `<p>${escapeHtml(value)}</p>`;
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
  return `<section class="moon-phase" aria-label="Moon phase context"><h2>${icon("moon")}Moon phase</h2>${moonPhaseLines(month, day).map((line) => `<p>${escapeHtml(line.replace(/^🌙 /, ""))}</p>`).join('')}</section>`;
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

const journal = await loadJournal();
if (CHECK_ONLY) {
  console.log(`Content check passed: ${journal.months.map((month) => `${month.slug} (${month.days.length} days)`).join(', ')}`);
  process.exit(0);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(path.join(OUT, 'assets'), { recursive: true });
await copyFile(path.join(ROOT, 'site', 'site.css'), path.join(OUT, 'assets', 'site.css'));
await copyFile(path.join(ROOT, 'site', 'share.js'), path.join(OUT, 'assets', 'share.js'));
await copyFile(path.join(ROOT, 'site', 'journal-navigation.js'), path.join(OUT, 'assets', 'journal-navigation.js'));
await copyFile(path.join(ROOT, 'site', 'fmi-logo.png'), path.join(OUT, 'assets', 'fmi-logo.png'));
await writeFile(path.join(OUT, 'data.json'), JSON.stringify(journal, null, 2));

const index = { months: journal.months.map((month) => ({ slug: month.slug, label: `${month.monthName} ${month.year}`, theme: month.subtitle, route: `/${month.slug}/`, days: month.days.map((day) => ({ date: day.key, title: day.title, route: pagePath(month.slug, day.day) })) })) };
await writeSiteFile('journal-index.json', JSON.stringify(index));
const allDays = index.months.flatMap((month) => month.days).sort((a, b) => a.date.localeCompare(b.date));
const monthCards = [...journal.months].sort((a, b) => b.slug.localeCompare(a.slug)).map((month) => `<article class="card" data-archive-month="${month.slug}"><div class="card-meta"><p class="eyebrow">${month.days.length}-day journal</p><span class="badge" data-month-status hidden></span></div><h3>${escapeHtml(month.monthName)} ${month.year}</h3><p>${escapeHtml(month.subtitle)}</p><a class="text-link" href="/${month.slug}/">Explore ${escapeHtml(month.monthName)} ${icon("arrow")}</a></article>`).join('');
await writeSiteFile('index.html', page({ title: 'Strategic Level Prayer Journal | Fullstature Missions International', description: 'Daily prayer journals by Apostle I.D Lawon, Fullstature Missions International.', canonicalPath: '/', body: `${todayCard()}<section class="current-month" data-current-month hidden aria-labelledby="current-month-heading"><div><p class="eyebrow">This month</p><h2 id="current-month-heading" data-current-month-title></h2><p data-current-month-theme></p></div><a class="button secondary" data-current-month-link>Explore this month ${icon("arrow")}</a></section><section class="home-intro"><p class="eyebrow">Prayer. Obedience. Mission.</p><h2>A daily rhythm of prayer</h2><p>Read, pray, and share with Fullstature Missions International. These journals are authored by Apostle I.D Lawon.</p></section><section id="all-journals" aria-labelledby="archive-heading"><div class="section-heading"><h2 id="archive-heading">All journals</h2><p>Return to a reading. Explore a new month.</p></div><div class="cards">${monthCards}</div></section>` }));

for (const month of journal.months) {
  const dayCards = month.days.map((day) => `<li><a data-day-date="${day.key}" href="${pagePath(month.slug, day.day)}"><span class="day-number">${String(day.day).padStart(2, '0')}</span><span class="day-description"><strong>${escapeHtml(day.title)}</strong><small>${escapeHtml(day.date)}</small></span><span class="badge" data-day-status hidden>Today</span><span class="day-arrow" aria-hidden="true">→</span></a></li>`).join('');
  const intro = month.intro.slice(0, 5).map((line) => `<p>${escapeHtml(line)}</p>`).join('');
  const phaseSummary = `<section class="moon-phase" aria-label="Moon phases this month"><h2>Moon phases this month</h2><ul>${(month.moonPhases || []).map((phase) => `<li>${escapeHtml(phaseLabel(month, phase))}</li>`).join('')}</ul></section>`;
  const monthBody = `${nav(month)}${todayCard(month.slug)}<section class="month-hero"><p class="eyebrow">${month.days.length}-day journey · ${escapeHtml(month.title)}</p><h1>${escapeHtml(month.monthName)} ${month.year}</h1><p class="theme">${escapeHtml(month.subtitle)}</p><p class="byline">Authored by Apostle I.D Lawon</p><div class="share-row"><a class="button" href="#daily-readings">Browse daily readings</a><button class="share button secondary" data-share-title="${escapeHtml(month.title)} — ${escapeHtml(month.monthName)} ${month.year}" data-share-url="${canonical(`/${month.slug}/`)}">Share this month</button></div></section><details class="intro"><summary>About this month &amp; original journal</summary>${intro}<a class="text-link" href="/${escapeHtml(month.source)}" download>Download the original monthly journal (DOCX)</a></details>${phaseSummary}<section id="daily-readings"><div class="section-heading"><h2>Daily readings</h2><p>Choose a day to read and share.</p></div><ol class="day-list">${dayCards}</ol></section>`;
  await writeSiteFile(`${month.slug}/index.html`, page({ title: `${month.monthName} ${month.year} | ${month.title}`, description: month.subtitle, canonicalPath: `/${month.slug}/`, body: monthBody }));
  await mkdir(path.dirname(path.join(OUT, month.source)), { recursive: true });
  await copyFile(path.join(ROOT, month.source), path.join(OUT, month.source));

  for (const day of month.days) {
    const dailyUrl = canonical(pagePath(month.slug, day.day));
    const shareText = whatsappMessage(month, day, dailyUrl);
    const position = allDays.findIndex((entry) => entry.date === day.key);
    const previous = allDays[position - 1];
    const next = allDays[position + 1];
    const dayNavigation = `<nav class="day-navigation" aria-label="Daily reading navigation">${previous ? `<a href="${previous.route}" rel="prev"><span>← Previous devotional</span><small>${escapeHtml(previous.title)}</small></a>` : '<span></span>'}${next ? `<a href="${next.route}" rel="next"><span>Next devotional →</span><small>${escapeHtml(next.title)}</small></a>` : '<span></span>'}</nav>`;
    const body = `<div class="reading-layout">${nav(month, day)}<article class="devotional"><p class="eyebrow">Day ${day.day} · ${escapeHtml(month.monthName)} ${month.year}</p><h1>${escapeHtml(day.title)}</h1><p class="date">${escapeHtml(day.date)}</p><p class="byline">By Apostle I.D Lawon</p><a class="text-link today-shortcut" href="/#today" data-today-link>Read today ${icon("arrow-up")}</a>${moonPhaseHtml(month, day)}<div class="share-row" aria-label="Share this devotional"><button class="copy-whatsapp button" data-copy-whatsapp="${escapeHtml(shareText)}">${icon("copy")}Copy WhatsApp message</button><button class="share button secondary" data-share-channel="whatsapp" data-share-title="${escapeHtml(day.title)}" data-share-text="${escapeHtml(shareText)}" data-share-url="${dailyUrl}">${icon("share")}Share on WhatsApp</button><button class="copy-link button secondary" data-copy-url="${dailyUrl}">${icon("link")}Copy link</button></div><section class="reading">${day.blocks.map(blockHtml).join('')}</section></article>${dayNavigation}<p class="back-to-month"><a href="/${month.slug}/">All ${escapeHtml(month.monthName)} readings</a></p></div>`;
    await writeSiteFile(`${month.slug}/${String(day.day).padStart(2, '0')}/index.html`, page({ title: `${day.title} | ${month.title}`, description: `${day.date}: ${day.title}`, canonicalPath: pagePath(month.slug, day.day), body }));
  }
}
console.log(`Built ${journal.months.length} month(s) into dist/.`);
