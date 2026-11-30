// Calendar dates belong to the reader, not to the build server or UTC.
export function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function selectJournal(index, date = new Date()) {
  const key = localDateKey(date);
  const monthKey = key.slice(0, 7);
  const month = index.months.find((entry) => entry.slug === monthKey);
  const days = index.months.flatMap((entry) => entry.days).sort((a, b) => a.date.localeCompare(b.date));
  return { key, monthKey, month, today: days.find((day) => day.date === key), latest: days.filter((day) => day.date <= key).at(-1) };
}

const longDate = (key) => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' });
};

export function millisecondsToMidnight(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() - date.getTime();
}

// Inject the clock and scheduler to verify rollover and suspended-tab behaviour.
export function watchCalendar(refresh, { now = () => new Date(), schedule = setTimeout, cancel = clearTimeout, visibility = document } = {}) {
  let timer;
  const update = () => {
    cancel(timer);
    const date = now();
    refresh(date);
    timer = schedule(update, millisecondsToMidnight(date) + 50);
  };
  const restore = () => { if (visibility.visibilityState === 'visible') update(); };
  visibility.addEventListener('visibilitychange', restore);
  update();
  return () => { cancel(timer); visibility.removeEventListener('visibilitychange', restore); };
}

function link(label, route, className = 'button secondary') {
  const anchor = document.createElement('a');
  anchor.textContent = label;
  anchor.href = route;
  anchor.className = className;
  return anchor;
}

export function renderCalendar(index, date, root = document) {
  const state = selectJournal(index, date);
  const path = root.body?.dataset.pagePath;
  root.querySelectorAll('[data-today-link]').forEach((anchor) => {
    anchor.href = state.today?.route || '/#today';
    const isHere = Boolean(path) && state.today?.route === path;
    if (anchor.classList.contains('today-shortcut')) anchor.hidden = isHere;
    else if (isHere) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  });
  root.querySelectorAll('[data-today-card]').forEach((card) => {
    const visible = !card.dataset.month || card.dataset.month === state.monthKey;
    card.hidden = !visible;
    if (!visible || card.dataset.renderedDate === state.key) return;
    // Keep focused controls intact when returning to the tab on the same day.
    card.dataset.renderedDate = state.key;
    card.querySelector('[data-today-day]').textContent = date.getDate();
    card.querySelector('[data-today-weekday]').textContent = date.toLocaleDateString('en', { weekday: 'long' });
    card.querySelector('[data-today-month]').textContent = date.toLocaleDateString('en', { month: 'long', year: 'numeric' });
    card.querySelector('[data-today-title]').textContent = state.today?.title || 'Today’s journal is not available yet';
    card.querySelector('[data-today-byline]').hidden = !state.today;
    const actions = card.querySelector('[data-today-actions]');
    actions.replaceChildren();
    if (state.today) actions.append(link('Read today’s journal', state.today.route, 'button forward'));
    else {
      if (state.month) actions.append(link('Explore this month', state.month.route, 'button forward'));
      if (state.latest) actions.append(link('Read the latest available devotional', state.latest.route));
      actions.append(link('Browse all journals', '/#all-journals', 'text-link'));
    }
    card.querySelector('[data-today-note]').textContent = state.today
      ? ''
      : state.latest ? `Latest available reading: ${longDate(state.latest.date)}. Today follows your device’s local date.` : 'Explore the published journals below. Today follows your device’s local date.';
    card.classList.add('is-ready');
  });
  root.querySelectorAll('[data-calendar]').forEach((calendar) => { calendar.hidden = calendar.dataset.calendar !== state.monthKey; });
  const current = root.querySelector('[data-current-month]');
  if (current) {
    current.hidden = !state.month;
    if (state.month) {
      current.querySelector('[data-current-month-title]').textContent = state.month.label;
      current.querySelector('[data-current-month-theme]').textContent = state.month.theme;
      current.querySelector('[data-current-month-link]').href = state.month.route;
    }
  }
  root.querySelectorAll('[data-archive-month]').forEach((card) => {
    card.hidden = Boolean(current && card.dataset.archiveMonth === state.monthKey);
    const status = card.querySelector('[data-month-status]');
    status.hidden = card.dataset.archiveMonth <= state.monthKey;
    status.textContent = status.hidden ? '' : 'Upcoming';
  });
  root.querySelectorAll('[data-day-date]').forEach((anchor) => {
    const isToday = anchor.dataset.dayDate === state.key;
    anchor.classList.toggle('is-today', isToday);
    if (isToday) anchor.setAttribute('aria-current', 'date');
    else anchor.removeAttribute('aria-current');
    const status = anchor.querySelector('[data-day-status]');
    if (status) status.hidden = !isToday;
  });
}

if (typeof document !== 'undefined') {
  fetch('/journal-index.json')
    .then((response) => { if (!response.ok) throw new Error('Journal index unavailable'); return response.json(); })
    .then((index) => watchCalendar((date) => renderCalendar(index, date)))
    .catch(() => {
      document.querySelectorAll('[data-today-note]').forEach((note) => {
        note.textContent = 'Automatic today selection is unavailable. Please choose a date from the journal archive.';
        note.closest('[data-today-card]').classList.add('is-ready');
      });
    });
}
