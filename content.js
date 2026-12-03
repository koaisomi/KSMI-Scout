// Injected into a Google Maps search tab by popup.js or the bulk-search queue in background.js (after clean.js).
// Scrolls the results list, opens each place, reads its details and saves leads to chrome.storage.local.
void (async () => {
  if (window.__mlsRunning) return;
  window.__mlsRunning = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = (min, max) => sleep(min + Math.random() * (max - min)); // human-like pacing
  const store = chrome.storage.local;
  const { settings = {}, leads = [], seen = [], nextId = 1 } = await store.get(['settings', 'leads', 'seen', 'nextId']);
  const max = Number(settings.max) || 0;
  const skipSeen = settings.skipSeen !== false;
  const enrich = settings.enrich !== false;

  const seenSet = new Set(seen);
  const have = new Set(leads.map((l) => l['Place ID']));
  let id = nextId, added = 0, skipped = 0, stop = false;
  const pending = new Set();

  const run = (patch) => store.set({ run: { state: 'running', query, added, skipped, total: leads.length, enriching: pending.size, updatedAt: Date.now(), ...patch } });
  const onChange = (c) => { if (c.stopRequested?.newValue) stop = true; };
  chrome.storage.onChanged.addListener(onChange);
  await store.set({ stopRequested: false });

  let saveTimer;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { store.set({ leads, nextId: id }); run(); }, 300); };

  const finish = async (state, error) => {
    await Promise.allSettled([...pending]);
    clearTimeout(saveTimer);
    await store.set({ leads, nextId: id, run: { state, error, query, added, skipped, total: leads.length, enriching: 0, updatedAt: Date.now() } });
    chrome.storage.onChanged.removeListener(onChange);
    window.__mlsRunning = false;
  };

  let query = '';
  let feed;
  for (let t = 0; t < 30 && !(feed = document.querySelector('div[role="feed"]')); t++) await sleep(500); // page may still be loading
  if (!feed) return finish('error', 'No results list found. Search for something on Google Maps first (e.g. "dentist in austin tx").');

  const pathQuery = location.pathname.match(/\/maps\/search\/([^/@]+)/)?.[1];
  query = MLS.text(decodeURIComponent((pathQuery || '').replace(/\+/g, ' ')) || document.querySelector('input[name="q"], #searchboxinput')?.value);
  const locale = document.documentElement.lang || navigator.language;
  const placeId = (href) => href.match(/!19s(ChIJ[\w-]+)/)?.[1] || href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/)?.[1] || href;
  const norm = (s) => MLS.text(s).toLowerCase();

  // Click a result and wait for its detail panel (its <h1> shows the same name as the card).
  const openPlace = async (card) => {
    const want = norm(card.getAttribute('aria-label'));
    card.scrollIntoView({ block: 'center' });
    card.click();
    // Up to 20 s: on a slow PC the place panel can take 8-16 s to render (seen 2026-12-04). Exits as soon as it shows.
    for (let t = 0; t < 100; t++) {
      await sleep(200);
      const h1 = [...document.querySelectorAll('h1.DUwDvf')].find((h) => norm(h.textContent) === want);
      const pane = h1?.closest('[role="main"]');
      if (pane && pane.querySelector('[data-item-id]')) {
        // The review count renders a beat after the rest; places with no reviews never get one.
        for (let r = 0; r < 8 && !/\(/.test(pane.querySelector('div.F7nice')?.innerText || ''); r++) await sleep(200);
        return pane;
      }
    }
    return null;
  };

  const read = (pane, card) => {
    const item = (sel) => pane.querySelector(`[data-item-id${sel}]`);
    const label = (el) => MLS.text(el?.getAttribute('aria-label')).replace(/^[^:]{1,30}:\s*/, '');
    const phoneEl = item('^="phone:tel:"');
    const site = item('="authority"')?.href || '';
    const top = pane.innerText.slice(0, 1500);
    const ratingBox = pane.querySelector('div.F7nice');
    const pid = placeId(card.href);
    return {
      'Record ID': `GM-${String(id++).padStart(6, '0')}`,
      'Scraped At': new Date().toLocaleDateString('en-CA'),
      'Search Query': query,
      Category: MLS.titleCase(pane.querySelector('button.DkEaL')?.textContent),
      'Company Name': MLS.name(pane.querySelector('h1.DUwDvf')?.textContent || card.getAttribute('aria-label')),
      'Business Status': MLS.status(top),
      Rating: MLS.rating(ratingBox?.querySelector('span[aria-hidden="true"]')?.textContent),
      'Review Count': MLS.int([...(ratingBox?.querySelectorAll('[aria-label]') || [])].map((e) => e.getAttribute('aria-label')).find((l) => /review/i.test(l)) || ratingBox?.innerText.match(/\(([\d,.\s]+)\)/)?.[1] || card.parentElement?.innerText.match(/\d[.,]\d\s*\(([\d,.\s]+)\)/)?.[1]),
      Phone: MLS.phone(label(phoneEl), phoneEl?.getAttribute('data-item-id').replace('phone:tel:', '')),
      'Business Email': '',
      'Website URL': MLS.url(site),
      Domain: MLS.domain(site),
      ...MLS.address(label(item('="address"')), locale),
      Latitude: card.href.match(/!3d(-?[\d.]+)/)?.[1] || '',
      Longitude: card.href.match(/!4d(-?[\d.]+)/)?.[1] || '',
      'Opening Hours': [...pane.querySelectorAll('table.eK4R0e tr')].map((tr) => [...tr.cells].map((c) => MLS.text(c.textContent)).filter(Boolean).join(': ')).filter(Boolean).join('; '),
      'Website Status': site ? '' : 'No Website',
      'Google Maps URL': pid.startsWith('ChIJ') ? `https://www.google.com/maps/place/?q=place_id:${pid}` : card.href.split('?')[0],
      'Place ID': pid,
      'Lead Status': 'New',
      Source: 'Google Maps',
    };
  };

  const enrichLead = (lead) => {
    const p = chrome.runtime.sendMessage({ type: 'enrich', url: lead['Website URL'] })
      .then((r) => {
        if (!r) return;
        lead['Business Email'] = r.emails.join(', ');
        Object.assign(lead, r.socials, r.health);
        if (r.contact) { lead['Point of Contact'] = r.contact.name; lead['Contact Title'] = r.contact.title; }
        save();
      })
      .catch(() => {})
      .finally(() => pending.delete(p));
    pending.add(p);
  };

  const done = new Set();
  let stalls = 0;
  try {
    run();
    while (!stop && (!max || added < max)) {
      const cards = [...feed.querySelectorAll('a.hfpxzc')].filter((a) => !done.has(a.href));
      if (!cards.length) {
        if (/reached the end of the list/i.test(feed.innerText.slice(-400))) break;
        const before = feed.querySelectorAll('a.hfpxzc').length;
        feed.scrollTop = feed.scrollHeight;
        await jitter(1500, 3000);
        // Maps sometimes stops loading with the spinner still showing, so give up after a few empty scrolls.
        if (feed.querySelectorAll('a.hfpxzc').length === before && ++stalls >= 4) break;
        continue;
      }
      stalls = 0;
      for (const card of cards) {
        if (stop || (max && added >= max)) break;
        done.add(card.href);
        const pid = placeId(card.href);
        if (have.has(pid) || (skipSeen && seenSet.has(pid))) { skipped++; run(); continue; }
        const pane = await openPlace(card);
        if (!pane) continue;
        const lead = read(pane, card);
        have.add(pid);
        leads.push(lead);
        added++;
        save();
        while (pending.size >= 4) await Promise.race(pending); // cap parallel website fetches
        if (enrich && lead['Website URL']) enrichLead(lead);
        await jitter(400, 1400);
        if (added % 20 === 0) await jitter(3000, 6000); // a longer break now and then
      }
    }
    run({ state: 'finishing' });
    await finish(stop ? 'stopped' : 'done');
  } catch (e) {
    await finish('error', String(e?.message || e));
  }
})();
