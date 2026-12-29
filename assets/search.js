// Searches search.json, which the build writes from every page, for the words in ?q=.
(async () => {
  const query = (new URLSearchParams(location.search).get('q') || '').trim();
  const status = document.getElementById('status'), results = document.getElementById('results');
  document.querySelector('header input').value = query;
  const fold = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u2019/g, "'");
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) { status.textContent = 'Type a word in the search bar above.'; return; }
  status.textContent = 'Searching…';
  let pages;
  try {
    const response = await fetch('/search.json');
    if (!response.ok) throw new Error(response.status);
    pages = await response.json();
  } catch {
    status.textContent = 'Search could not load. Reload the page to try again.';
    return;
  }
  const count = (text, word) => fold(text).split(word).length - 1;
  const found = pages.map(page => {
    const scores = words.map(w => count(page.title, w) * 20 + count(page.summary, w) * 5 + count(page.text, w));
    return { page, score: scores.every(Boolean) ? scores.reduce((a, b) => a + b) : 0 };
  }).filter(r => r.score).sort((a, b) => b.score - a.score);
  status.textContent = found.length
    ? `${found.length} ${found.length === 1 ? 'page' : 'pages'} found for “${query}”.`
    : `No pages found for “${query}”. Try fewer or different words.`;
  for (const { page } of found) {
    const item = document.createElement('li'), link = document.createElement('a'), title = document.createElement('strong'), summary = document.createElement('span');
    link.href = page.url;
    title.textContent = page.title;
    summary.textContent = page.summary;
    link.append(title, summary);
    item.append(link);
    results.append(item);
  }
})();
