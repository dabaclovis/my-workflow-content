(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

  // Grant deadlines are compared with today's date in US Eastern time, so pages stay right between deploys.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  for (const el of $$('[data-closes]')) {
    const days = Math.round((Date.parse(el.dataset.closes) - Date.parse(today)) / 864e5);
    const closed = days < 0, badge = el.querySelector('[data-badge]'), note = el.querySelector('[data-closed-note]');
    if (closed) el.dataset.closed = 'true';
    if (note) note.hidden = !closed;
    if (badge) {
      badge.textContent = closed ? 'Closed' : days === 0 ? 'Closes today' : days <= 30 ? days + (days === 1 ? ' day left' : ' days left') : 'Open';
      badge.classList.add(closed ? 'closed' : days <= 14 ? 'soon' : 'open');
      badge.hidden = false;
    }
  }

  const input = $('#siteSearch'), clear = $('#clearSearch'), count = $('#searchCount'), showClosed = $('#showClosed');
  const items = $$('[data-search-item]'), chips = $$('[data-filter]');
  let category = 'all';
  const norm = x => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function update() {
    const words = norm(input.value).split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const item of items) {
      const hide = (category !== 'all' && item.dataset.category !== category)
        || (item.dataset.closed === 'true' && !(showClosed && showClosed.checked))
        || !words.every(w => norm(item.dataset.searchItem).includes(w));
      item.hidden = hide;
      if (!hide) visible++;
    }
    const filtering = words.length > 0 || category !== 'all';
    for (const section of $$('[data-results-section]')) {
      const any = !!section.querySelector('[data-search-item]:not([hidden])');
      section.querySelector('.empty').hidden = any;
      section.hidden = !any && filtering && visible > 0;
    }
    count.textContent = visible + (visible === 1 ? ' result' : ' results');
    clear.hidden = !input.value;
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.filter === category));
  }
  if (input) {
    input.addEventListener('input', update);
    $('#searchForm').addEventListener('submit', e => { e.preventDefault(); update(); });
    clear.addEventListener('click', () => { input.value = ''; update(); input.focus(); });
    if (showClosed) showClosed.addEventListener('change', update);
    for (const chip of chips) chip.addEventListener('click', () => { category = chip.dataset.filter; update(); });
    update();
  }

  const boxes = $$('.roadmap-list input'), progress = $('#progress');
  for (const box of boxes) box.addEventListener('change', () => {
    const done = boxes.filter(b => b.checked).length;
    progress.value = done;
    $('#progressText').textContent = done + ' of ' + boxes.length + ' steps complete';
  });
})();
