// Injected into a Google Maps place tab by popup.js ("This business"). Deep-reads one place: profile, About, reviews.
// Saves to its own keys (place, placeStatus, placeOpts) so it never touches the bulk list.
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const aria = el => el?.getAttribute('aria-label') || '';
  const value = s => s.replace(/^[^:]+:\s*/, '').trim(); // "Phone: (555) 010 1230" -> "(555) 010 1230"
  const save = o => chrome.storage.local.set(o);
  const progress = msg => save({ placeStatus: { state: 'loading', msg } });
  // The place panel is the role=main whose label matches the page title; stale panels from earlier places can linger
  const panel = () => {
    const ms = [...document.querySelectorAll('div[role="main"][aria-label]')];
    return ms.find(m => document.title.startsWith(aria(m))) || ms.pop();
  };
  const waitFor = async (fn, ms = 6000) => {
    for (let t = 0; t < ms; t += 200) { const v = fn(); if (v) return v; await sleep(200); }
    return null;
  };
  // Tabs are role=tab on some places and plain buttons on others (restaurants), so match by text or label
  const openTab = async name => {
    const re = new RegExp(`^${name}( for| of|$)`, 'i');
    const tab = [...(panel()?.querySelectorAll('[role="tab"], button') || [])].find(b => re.test(txt(b)) || re.test(aria(b)));
    if (!tab) return false;
    if (tab.getAttribute('aria-selected') !== 'true') { tab.click(); await sleep(1500); }
    return true;
  };

  try {
    const { placeOpts: opts = {} } = await chrome.storage.local.get('placeOpts');
    const limit = Number(opts.limit) || 10;
    const sort = opts.sort || 'relevant';

    if (!panel()) throw new Error('No business open. Click a business on the map first.');
    await openTab('overview');
    // Maps drops the <h1> after tab switches, so wait on the info rows instead
    const root = await waitFor(() => panel()?.querySelector('[data-item-id], .F7nice') && panel());
    if (!root) throw new Error('Business panel did not load. Try again.');
    const q = s => root.querySelector(s);
    const rows = [...root.querySelectorAll('[data-item-id]')]
      .map(el => ({ id: el.dataset.itemId, label: value(aria(el) || txt(el)), href: el.href || '' }));
    const row = pre => rows.find(r => r.id.startsWith(pre));
    const stars = [...root.querySelectorAll('.F7nice [aria-label]')].map(aria);
    const header = txt(q('.F7nice')?.parentElement?.parentElement);
    const info = root.querySelector('[role="region"][aria-label^="Information"]');
    const JUNK = /^(Your Maps history|Add a label|Suggest an edit|Suggest new hours|Hours might differ|Copy|Send to phone|Claim this business)$/i;
    const DAY = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|^\d{1,2}(:\d\d)?\s?(AM|PM)|^Closed$|^Open 24 hours$/i;
    // Every visible row of the Information block, so fields Google adds later still land in the file
    const details = (info?.innerText || '').split('\n').map(s => s.replace(/\p{Co}/gu, '').trim()) // strip icon-font glyphs
      .filter(s => s && !JUNK.test(s) && !DAY.test(s) && !/^\(.*\)$/.test(s))
      .reduce((out, s) => {
        // "Reported by 16 people" and bare domains ("facebook.com") belong to the line above
        if (out.length && (/^Reported by/i.test(s) || /^[\w-]+(\.[\w-]+)+$/.test(s))) out[out.length - 1] += ` · ${s}`;
        else if (!out.includes(s)) out.push(s);
        return out;
      }, []);
    const coords = location.href.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) || location.href.match(/@(-?[\d.]+),(-?[\d.]+)/);

    const data = {
      name: txt(q('h1')) || aria(root),
      category: txt(q('button.DkEaL')),
      rating: parseFloat(stars.find(s => /star/i.test(s))) || null,
      reviewCount: parseInt((stars.find(s => /review/i.test(s)) || '').replace(/\D/g, '')) || 0,
      address: row('address')?.label || '',
      phone: row('phone')?.label || '',
      website: row('authority')?.href || '',
      plusCode: row('oloc')?.label || '',
      locatedIn: row('locatedin')?.label || '',
      price: header.match(/[₱$€£¥]\s?[\d,]+(?:\s?[–-]\s?[\d,]+)?\+?|\${1,4}(?!\d)/)?.[0] || '',
      pricePerPerson: details.find(s => /per person/i.test(s)) || '',
      openStatus: txt(q('.ZDu9vd')) || details.find(s => /^(Open|Closed|Opens|Closes|Temporarily|Permanently)\b/.test(s)) || '',
      services: txt([...root.querySelectorAll('div')].find(d => /dine-in|takeout|delivery|pickup|drive-through|in-store|onsite|appointment/i.test(txt(d)) && txt(d).length < 120)),
      photos: parseInt((txt(root).match(/([\d,]+) Photos/) || [])[1]?.replace(/,/g, '')) || 0,
      details,
      claimed: !row('merchant'), // "Claim this business" link only shows on unclaimed profiles
      hours: [...root.querySelectorAll('[aria-label$="Copy open hours"]')].map(b => aria(b).replace(/, Copy open hours$/, '')),
      links: rows.filter(r => r.href && !/^(authority|merchant)/.test(r.id)).map(r => `${r.label}: ${r.href}`),
      image: q('button img[src*="googleusercontent"]')?.src || '',
      lat: coords?.[1] || '', lng: coords?.[2] || '',
      url: location.href.replace(/[?&]g_ep=[^&]*/, ''),
      about: [], histogram: [], topics: [], reviews: [], reviewSort: sort, reviewNote: '',
      scrapedAt: new Date().toISOString(),
    };

    progress('Reading About tab…');
    if (await openTab('about')) {
      await waitFor(() => panel().querySelector('h2'), 4000);
      data.about = [...panel().querySelectorAll('h2')]
        .map(h => ({ title: txt(h), items: [...h.parentElement.querySelectorAll('li')].map(li => aria(li.querySelector('[aria-label]')) || txt(li)).filter(Boolean) }))
        .filter(s => s.items.length);
    }

    if (data.reviewCount) {
      progress('Opening reviews…');
      const cards = () => [...(panel()?.querySelectorAll('div.jftiEf[data-review-id]') || [])];
      const scroller = () => {
        let s = cards()[0] || panel()?.querySelector('.m6QErb[class*="DxyBCb"]');
        while (s && !(s.scrollHeight > s.clientHeight && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
        return s;
      };
      const nudge = () => { const s = scroller(); if (s) s.scrollTop = s.scrollHeight; };
      // Reviews tab first; else scroll Overview until its reviews section and "More reviews (N)" button render
      if (!(await openTab('reviews'))) {
        await openTab('overview');
        for (let t = 0; t < 10 && !(await openTab('reviews')); t++) {
          const more = [...(panel()?.querySelectorAll('button') || [])].find(b => /^more reviews/i.test(txt(b)));
          if (more) { more.click(); await sleep(1500); break; }
          nudge();
          await sleep(1000);
        }
      }
      // Maps can take 10-25s to fill the reviews list (tested signed in, 2026-10-27), so wait long
      const waitCards = async test => {
        for (let t = 0; t < 30000; t += 1000) { if (test()) return true; nudge(); await sleep(1000); }
        return false;
      };
      await waitCards(() => cards().length);

      if (cards().length && sort !== 'relevant') {
        progress(`Sorting by ${sort}…`);
        const firstId = cards()[0].dataset.reviewId;
        panel().querySelector('button[aria-label*="Sort" i]')?.click();
        const items = await waitFor(() => { const m = [...document.querySelectorAll('[role="menuitemradio"]')]; return m.length && m; }, 5000);
        const pick = items && (items.find(m => new RegExp(sort, 'i').test(txt(m))) || items[sort === 'newest' ? 1 : 3]);
        if (pick) {
          pick.click();
          // The list empties, then refills; wait for real cards with a new first review
          await sleep(1000);
          await waitCards(() => cards().length && cards()[0].dataset.reviewId !== firstId);
          await sleep(800);
        } else data.reviewNote = 'Sort menu not found, so reviews are in Google\'s default order.';
      }

      const target = Math.min(limit, data.reviewCount);
      for (let stall = 0, n = cards().length; n < target && stall < 8;) {
        nudge();
        await sleep(1000);
        const m = cards().length;
        stall = m === n ? stall + 1 : 0;
        n = m;
        progress(`Loading reviews… ${m} of ${target}`);
      }
      panel()?.querySelectorAll('button.w8nwRe, button[aria-label="See more"]').forEach(b => b.click());
      await sleep(400);

      const p = panel();
      data.histogram = [...p.querySelectorAll('tr[aria-label]')].map(aria);
      data.topics = [...p.querySelectorAll('button[role="radio"][aria-label]')].map(aria).filter(a => !/^all/i.test(a));
      data.reviews = cards().slice(0, limit).map(r => {
        const bodies = [...r.querySelectorAll('.wiI7pd')];
        const reply = r.querySelector('.CDe7pd');
        return {
          author: aria(r) || txt(r.querySelector('.d4r55')),
          authorInfo: txt(r.querySelector('.RfnDt')),
          stars: parseFloat(aria(r.querySelector('[role="img"][aria-label*="star" i]'))) || null,
          date: txt(r.querySelector('.rsqaWe')),
          text: txt(bodies.find(b => !reply?.contains(b))),
          ownerReply: txt(reply?.querySelector('.wiI7pd')),
        };
      });
      if (!data.reviews.length) data.reviewNote = 'Reviews did not load. Make sure you are signed in to Google, open the Reviews tab once, then try again.';
    }

    await openTab('overview');
    await save({ placeStatus: { state: 'done' }, place: data });
  } catch (e) {
    await save({ placeStatus: { state: 'error', msg: e.message } });
  }
})();
