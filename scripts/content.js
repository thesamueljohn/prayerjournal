import { readFile } from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';

const ROOT = path.resolve(import.meta.dirname, '..');
const WEEKDAYS = 'SUNDAY|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY';

function normalise(value) {
  return value
    .replace(/\r/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '–')
    .replace(/\bWEDNSDAY\b/gi, 'WEDNESDAY')
    .replace(/\uFFFD/g, '')
    // Word tables sometimes merge adjacent cells in Mammoth's raw text output.
    .replace(/(Topic:[^\n]*?)(?=Frontier Focus:)/gi, '$1\n')
    .replace(/(Frontier Focus:[^\n]*?)(?=(?:Scripture Reflection|Scripture References|Biblical Examples|Five Reference Scriptures|Testimonies|Strategic Prayers|Personal Prayer|Proclamation|Pray|Prayer|Mission Response|Mission Action|Reflection)\b)/gi, '$1\n')
    .trim();
}

function titleFromLines(lines, dateMatch, definition) {
  const inline = normalise(dateMatch[3] || '');
  if (inline && !/^\d/.test(inline) && !/^DAY\s+\d+$/i.test(inline)) return inline;
  if (definition.titlePrefix) {
    const prefixed = lines.find((line) => line.toLowerCase().startsWith(`${definition.titlePrefix.toLowerCase()}:`));
    if (prefixed) return normalise(prefixed.slice(definition.titlePrefix.length + 1));
  }
  const candidates = lines.filter((line) =>
    line &&
    !/^(Topic|Frontier Focus|Scripture Reflection|Scripture References|Biblical Examples|Five Reference Scriptures|Five Scripture References|Testimonies|Strategic Prayers|Personal Prayer|Proclamation|Pray|Prayer|Mission Response|Mission Action|Reflection|Theme|Daily Topic|Scripture|Main Scripture|Five Scriptures for Meditation|Ancient Testimony|Modern Testimony)\b/i.test(line)
  );
  return normalise(candidates[definition.titleOffset || 0] || 'Daily devotional');
}

function dateMatcher(monthName, year) {
  return new RegExp(
    `^(?:DAY\\s+\\d+\\s*/\\s*)?(?:${WEEKDAYS})?\\s*(?:[,–—-]\\s*)?(?:(?:${monthName}\\s+(\\d{1,2}))|(\\d{1,2})\\s+${monthName})(?:\\s*,?\\s*${year})?\\s*(?:[–—-]\\s*(.*))?$`,
    'i'
  );
}

function moonPhaseContext(definition, day) {
  const phases = (definition.moonPhases || []).slice().sort((left, right) => left.day - right.day);
  return {
    today: phases.find((phase) => phase.day === day) || null,
    current: phases.filter((phase) => phase.day <= day).at(-1) || null,
    next: phases.find((phase) => phase.day > day) || null
  };
}

function isMoonPhaseTableLine(line, monthName) {
  return new RegExp(`^(?:Full Moon and New Moon for ${monthName}\\s+\\d{4}|(?:Last Quarter|New Moon|First Quarter|Full Moon)${monthName})`, 'i').test(line);
}

// Page furniture from the DOCX layout that falls inside a day's text: stray
// glyphs, the repeated moon-phase table and running date headers.
function removePageFurniture(lines, monthName) {
  const furniture = [
    /^[⟨⟩]$/,
    /^(?:Last Quarter|New Moon|First Quarter|Full Moon)$/,
    /^\d{2}:\d{2} UTC$/,
    new RegExp(`^(?:DAY\\s+\\d+\\s*/\\s*)?${monthName}\\s+\\d{1,2}(?:,\\s*\\d{4})?$`, 'i')
  ];
  // A running date can also be glued to the end of a finished sentence.
  const trailingDate = new RegExp(`([.!?])\\s+${monthName}\\s+\\d{1,2},\\s*\\d{4}$`);
  return lines
    .filter((line) => !furniture.some((pattern) => pattern.test(line)))
    .map((line) => line.replace(trailingDate, '$1'));
}

// The documents put each section's title page between two days, so it lands at
// the end of the earlier one. A bare title is dropped; an introduction with
// teaching text moves to the top of the day it introduces.
function relocateSectionPages(days, definition) {
  if (!definition.sectionPage) return;
  const heading = new RegExp(definition.sectionPage.heading, 'i');
  // Lift every page out before placing any, so a moved heading is not matched again.
  const pages = days.map((day) => {
    const at = day.blocks.findIndex((line) => heading.test(line));
    return at < 0 ? [] : day.blocks.splice(at);
  });
  pages.forEach((page, position) => {
    const isIntroduction = page.slice(1).some((line) => line !== line.toUpperCase());
    if (!isIntroduction) return;
    const next = days[position + 1];
    if (!next) throw new Error(`${definition.source}: no day follows the section introduction after day ${days[position].day}.`);
    next.blocks.unshift(...(definition.sectionPage.repeatsMonthTitle ? page.slice(1) : page));
  });
}

function isRangeHeading(line, match) {
  const inline = normalise(match[3] || '');
  const hasWeekday = new RegExp(`^(?:DAY\\s+\\d+\\s*/\\s*)?(?:${WEEKDAYS})`, 'i').test(line);
  return (!hasWeekday && !inline)
    || new RegExp(`^${match[0].split(/\s+/)[0]}\\s+\\d+\\s*[–—-]\\s*\\d+`, 'i').test(line)
    || inline.toLowerCase().includes('september');
}

export function monthSlug(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function dayKey(year, month, day) {
  return `${monthSlug(year, month)}-${String(day).padStart(2, '0')}`;
}

export async function loadJournal() {
  const manifest = JSON.parse(await readFile(path.join(ROOT, 'content', 'months.json'), 'utf8'));
  const months = [];

  for (const definition of manifest) {
    const source = path.join(ROOT, definition.source);
    const { value } = await mammoth.extractRawText({ path: source });
    const rawLines = value.split('\n').map(normalise);
    const endAt = definition.dailyEndAt
      ? rawLines.findIndex((line) => line.toUpperCase() === definition.dailyEndAt.toUpperCase())
      : -1;
    const lines = endAt >= 0 ? rawLines.slice(0, endAt) : rawLines;
    const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
      .format(new Date(Date.UTC(definition.year, definition.month - 1, 1)));
    const matchDate = dateMatcher(monthName, definition.year);
    const starts = [];

    for (let index = 0; index < lines.length; index += 1) {
      const match = lines[index].match(matchDate);
      if (match && !isRangeHeading(lines[index], match)) starts.push({ index, match });
    }

    const expectedDays = new Date(Date.UTC(definition.year, definition.month, 0)).getUTCDate();
    const days = starts.map((start, position) => {
      const end = starts[position + 1]?.index ?? lines.length;
      const segment = lines.slice(start.index, end).filter(Boolean).filter((line) => !isMoonPhaseTableLine(line, monthName));
      const day = Number(start.match[1] || start.match[2]);
      const heading = segment.shift();
      const title = titleFromLines(segment, start.match, definition);
      const titleIndex = segment.findIndex((line) => line === title || line.endsWith(`: ${title}`));
      if (titleIndex >= 0) segment.splice(titleIndex, 1);
      const blocks = removePageFurniture(segment, monthName);
      const date = new Date(Date.UTC(definition.year, definition.month - 1, day));
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(date);
      const displayDate = `${weekday}, ${monthName} ${day}, ${definition.year}`;
      return {
        key: dayKey(definition.year, definition.month, day),
        day,
        date: displayDate,
        title,
        sourceHeading: heading,
        blocks,
        moonPhase: moonPhaseContext(definition, day)
      };
    });

    days.sort((a, b) => a.day - b.day);
    relocateSectionPages(days, definition);
    for (const day of days) {
      day.messageText = [
        `*${definition.title.toUpperCase()}*`,
        '',
        `*${day.date.toUpperCase()}*`,
        '',
        `*${day.title}*`,
        '',
        ...day.blocks
      ].join('\n').trim();
    }

    const seen = new Set(days.map((day) => day.day));
    const expected = Array.from({ length: expectedDays }, (_, index) => index + 1);
    const missing = expected.filter((day) => !seen.has(day));
    const duplicateCount = days.length - seen.size;
    if (missing.length || duplicateCount) {
      throw new Error(`${definition.source}: expected ${expectedDays} unique daily headings; missing ${missing.join(', ') || 'none'}, duplicates ${duplicateCount}.`);
    }

    months.push({
      ...definition,
      slug: monthSlug(definition.year, definition.month),
      monthName,
      intro: lines.slice(0, starts[0].index).filter(Boolean),
      days
    });
  }

  return { months };
}
