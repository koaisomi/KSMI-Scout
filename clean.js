// Cleaning and export helpers shared by content.js, background.js, popup.js and the Node tests.
// `var` + guard so injecting the file twice into the same page doesn't throw.
var MLS = MLS || (() => {
  const COLUMNS = [
    'Record ID', 'Scraped At', 'Search Query', 'Category', 'Company Name', 'Lead Score', 'Business Status', 'Rating',
    'Review Count', 'Phone', 'Business Email', 'Website URL', 'Domain', 'Address', 'City', 'State/Region',
    'Postal Code', 'Country', 'Latitude', 'Longitude', 'Opening Hours',
    'Facebook', 'Instagram', 'LinkedIn', 'X / Twitter', 'TikTok', 'YouTube',
    'Website Status', 'Site Builder', 'Facebook Pixel', 'Google Ads Tag', 'Google Analytics', 'Same-Website Locations',
    'Point of Contact', 'Contact Title', 'Contact Email', 'Contact Phone', 'Contact LinkedIn',
    'Google Maps URL', 'Place ID', 'Lead Status', 'Source',
  ];
  // Extra columns that are scraped but left out of exports until switched on in the column picker.
  const OPTIONAL = ['Latitude', 'Longitude', 'Opening Hours'];
  const DEFAULT_COLUMNS = COLUMNS.filter((c) => !OPTIONAL.includes(c));
  // Table views (what the dashboard shows). "Socials" is a display-only column of profile icons.
  const SOCIAL_COLS = ['Facebook', 'Instagram', 'LinkedIn', 'X / Twitter', 'TikTok', 'YouTube'];
  const VIEW_COLUMNS = COLUMNS.flatMap((c) => (c === 'Website URL' ? [c, 'Socials'] : [c]));
  const VIEWS = {
    default: ['Company Name', 'Lead Score', 'Rating', 'Review Count', 'Phone', 'Business Email', 'Website URL', 'Socials', 'Website Status', 'Lead Status'],
    contact: ['Company Name', 'Phone', 'Business Email', 'Point of Contact', 'Contact Title', 'Website URL', 'Socials', 'City', 'Lead Status'],
    web: ['Company Name', 'Website URL', 'Website Status', 'Site Builder', 'Facebook Pixel', 'Google Ads Tag', 'Google Analytics', 'Socials', 'Same-Website Locations'],
  };
  const viewColumns = (settings = {}) => {
    const v = settings.viewColumns?.length ? VIEW_COLUMNS.filter((c) => settings.viewColumns.includes(c)) : VIEWS.default;
    return ['Company Name', ...v.filter((c) => c !== 'Company Name')];
  };
  // Export: every column (minus the optional extras unless picked), or just what the table shows.
  const exportColumns = (settings = {}) => settings.exportCols === 'view'
    ? viewColumns(settings).flatMap((c) => (c === 'Socials' ? SOCIAL_COLS : [c]))
    : settings.columns?.length ? COLUMNS.filter((c) => settings.columns.includes(c)) : DEFAULT_COLUMNS;

  // "Permanently closed" / "Temporarily closed" as Google Maps writes them in common languages.
  const CLOSED_PERMANENTLY = /permanently closed|cerrado permanentemente|fechado permanentemente|permanentemente fechado|définitivement fermé|fermé définitivement|dauerhaft geschlossen|chiuso definitivamente|chiuso permanentemente|permanent gesloten|permanenteng sarado|zamknięte na stałe|kalıcı olarak kapandı|đóng cửa vĩnh viễn|ditutup permanen|永久停業|閉業/i;
  const CLOSED_TEMPORARILY = /temporarily closed|cerrado temporalmente|temporariamente fechado|fechado temporariamente|fermé temporairement|temporairement fermé|vorübergehend geschlossen|chiuso temporaneamente|tijdelijk gesloten|pansamantalang sarado|tymczasowo zamknięte|geçici olarak kapalı|tạm thời đóng cửa|tutup sementara|暫停營業|臨時休業/i;
  const LEAD_STATUSES = ['New', 'Contacted', 'Replied', 'Qualified', 'Won', 'Not Interested'];
  const status = (pageText) => (CLOSED_PERMANENTLY.test(pageText) ? 'Permanently Closed' : CLOSED_TEMPORARILY.test(pageText) ? 'Temporarily Closed' : 'Open');

  const text = (s) => String(s ?? '').replace(/[ ​-‏-]/g, ' ').replace(/\s+/g, ' ').trim();

  // "Joe's Dental 🦷 | Best Dentist in Austin" -> "Joe's Dental"
  const name = (s) => text(String(s ?? '').replace(/\p{Extended_Pictographic}|️/gu, '').split(/\s[|•·]\s/)[0]);

  const titleCase = (s) => text(s).toLowerCase().replace(/(^|[\s/&(-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());

  const int = (s) => { const d = String(s ?? '').replace(/[^\d]/g, ''); return d ? String(Number(d)) : ''; };

  const rating = (s) => { const m = String(s ?? '').match(/\d+[.,]\d|\d/); return m ? Number(m[0].replace(',', '.')).toFixed(1) : ''; };

  // Prefer the international number Maps shows ("+1 512-832-6395"); fall back to the tel: link, then the display.
  const phone = (display, tel) => {
    const d = text(display), t = String(tel ?? '').replace(/[^\d+]/g, '');
    if (d.startsWith('+')) return d;
    if (t.startsWith('+')) return t;
    return d;
  };

  const TRACKING = /^(utm_|fbclid$|gclid$|gbraid$|wbraid$|msclkid$|mc_|yclid$|_ga$|ref$|y_source$)/i;
  const url = (s) => {
    let raw = text(s);
    if (!raw) return '';
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
    try {
      let u = new URL(raw);
      if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') u = new URL(u.searchParams.get('q') || u.searchParams.get('url'));
      for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
      u.hash = '';
      u.hostname = u.hostname.toLowerCase();
      return u.toString().replace(/\/(?=$|\?)/, '').replace(/\?$/, '');
    } catch { return ''; }
  };

  const domain = (s) => { try { return new URL(url(s)).hostname.replace(/^www\./, ''); } catch { return ''; } };

  // ---- Address ---------------------------------------------------------------------------------
  let countries;
  const countryMap = () => {
    if (countries) return countries;
    countries = new Map([['usa', 'United States'], ['us', 'United States'], ['u.s.a.', 'United States'], ['uk', 'United Kingdom'], ['uae', 'United Arab Emirates']]);
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    for (let i = 0; i < 26 * 26; i++) {
      const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
      try { const n = dn.of(code); if (n && n !== code) countries.set(n.toLowerCase(), n); } catch {}
    }
    return countries;
  };
  const countryFromLocale = (lang) => {
    const region = String(lang ?? '').split(/[-_]/)[1];
    if (!region || !/^[A-Z]{2}$/i.test(region)) return '';
    try { const n = new Intl.DisplayNames(['en'], { type: 'region' }).of(region.toUpperCase()); return n && n !== region.toUpperCase() ? n : ''; } catch { return ''; }
  };

  const POSTAL = /\b([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\d{4,6}(?:-\d{4})?)\b/;

  // ponytail: comma-split heuristic, right for US/UK/CA/AU/PH/most of EU; a geocoder if exact parts ever matter.
  const address = (full, locale) => {
    const out = { Address: text(full).replace(/^[^,]*?:\s*/, ''), City: '', 'State/Region': '', 'Postal Code': '', Country: '' };
    const parts = out.Address.split(/\s*,\s*/).filter(Boolean);
    const last = parts[parts.length - 1]?.toLowerCase();
    if (parts.length > 1 && countryMap().has(last)) out.Country = countryMap().get(last), parts.pop();
    else out.Country = countryFromLocale(locale); // Maps leaves the country off when it matches the viewer's.
    if (parts.length < 2) return out;

    let idx = -1, m;
    for (let i = parts.length - 1; i >= 1; i--) if ((m = parts[i].match(POSTAL))) { idx = i; break; }
    if (idx === -1) { out.City = parts[parts.length - 1]; return out; }

    out['Postal Code'] = m[1];
    const rest = text(parts[idx].replace(m[0], ''));
    const prev = idx - 1 >= 1 ? parts[idx - 1] : '';
    let s;
    if (/^[A-Z]{2,3}$/.test(rest)) { out['State/Region'] = rest; out.City = prev; }        // Austin, TX 78753
    else if ((s = rest.match(/^(.+?)\s+([A-Z]{2,3})$/))) { out.City = s[1]; out['State/Region'] = s[2]; } // Sydney NSW 2000
    else if (rest && prev) { out['State/Region'] = rest; out.City = prev; }                // Makati, 1200 Metro Manila
    else out.City = rest || prev;                                                           // 10115 Berlin / London SW1A 2AA
    return out;
  };

  // ---- Website enrichment ----------------------------------------------------------------------
  const JUNK_EMAIL = /(^|\.)(example\.(com|org)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|sentry\.io|sentry[\w.-]*\.(io|com)|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|mysite\.com|test\.com|sentry-next\.wixpress\.com)$/i;
  const PREFERRED = /^(info|contact|hello|office|admin|enquiries|inquiries|support|sales|reception|appointments?)@/;

  const emails = (html, siteDomain) => {
    let src = String(html ?? '');
    src = src.replace(/mailto:([^"'?>\s]+)/gi, (m0, e) => { try { return ' ' + decodeURIComponent(e) + ' '; } catch { return ' ' + e + ' '; } });
    src = src.replace(/&#64;|&#x40;|\s?\[at\]\s?|\s\(at\)\s/gi, '@');
    const found = new Set();
    for (const [e] of src.matchAll(/[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi)) {
      const v = e.toLowerCase().replace(/^u00[0-9a-f]{2}/, ''); // JSON-escaped ">info@..." in inline scripts
      const host = v.split('@')[1];
      if (/\.(png|jpe?g|gif|svg|webp|avif|css|js|ico|woff2?)$/.test(host)) continue;
      if (JUNK_EMAIL.test(host) || /^[0-9a-f]{20,}@/.test(v)) continue;
      found.add(v);
    }
    const d = String(siteDomain ?? '').replace(/^www\./, '');
    const score = (e) => (d && e.endsWith('@' + d) ? 0 : 2) + (PREFERRED.test(e) ? 0 : 1);
    return [...found].sort((a, b) => score(a) - score(b)).slice(0, 3);
  };

  const SOCIAL = [
    ['Facebook', /^(?:[\w-]+\.)?(?:facebook|fb)\.com$/, 'facebook.com', /^\/(sharer|share|plugins|dialog|tr|login|groups\/?$|events|watch|hashtag|policies|privacy|help)/i],
    ['Instagram', /^(?:www\.)?instagram\.com$/, 'instagram.com', /^\/(p|reel|reels|explore|stories|accounts|tv)\//i],
    ['LinkedIn', /^(?:[\w-]+\.)?linkedin\.com$/, 'linkedin.com', /^(?!\/company\/)/i],
    ['X / Twitter', /^(?:www\.|mobile\.)?(?:twitter|x)\.com$/, 'x.com', /^\/(intent|share|home|search|hashtag|i)(\/|$)/i],
    ['TikTok', /^(?:www\.)?tiktok\.com$/, 'tiktok.com', /^(?!\/@)/],
    ['YouTube', /^(?:www\.|m\.)?youtube\.com$/, 'youtube.com', /^\/(watch|embed|results|shorts|playlist|redirect|iframe_api)/i],
  ];
  const socials = (html) => {
    const out = {};
    for (const [href] of String(html ?? '').matchAll(/https?:\/\/[^\s"'<>()\\]+/gi)) {
      let u;
      try { u = new URL(href.replace(/&amp;/g, '&')); } catch { continue; }
      const host = u.hostname.toLowerCase();
      for (const [col, re, canon, bad] of SOCIAL) {
        if (out[col] || !re.test(host)) continue;
        const path = u.pathname.replace(/\/+$/, '');
        if (!path || path === '/' || bad.test(path + '/')) continue;
        if (col === 'Facebook' && path === '/profile.php') { const id = u.searchParams.get('id'); if (id) out[col] = `https://facebook.com/profile.php?id=${id}`; continue; }
        out[col] = `https://${canon}${path}`;
      }
    }
    return out;
  };

  // ---- Structured data (JSON-LD) -----------------------------------------------------------------
  // Many sites embed schema.org data for search engines: business email, phone, social profiles, owner.
  const jsonLd = (html) => {
    const out = { emails: [], sameAs: [], people: [] };
    const walk = (node, role) => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n, role));
      if (!node || typeof node !== 'object') return;
      const type = [].concat(node['@type'] || []).join(' ');
      if (typeof node.email === 'string') out.emails.push(node.email.replace(/^mailto:/i, ''));
      for (const u of [].concat(node.sameAs || [])) if (typeof u === 'string') out.sameAs.push(u);
      if (/\bPerson\b/.test(type) && typeof node.name === 'string') out.people.push({ name: text(node.name), title: text(node.jobTitle || role || '') });
      for (const [k, v] of Object.entries(node)) {
        if (k === 'founder' || k === 'founders') walk(v, 'Founder');
        else if (k === 'employee' || k === 'employees' || k === 'member' || k === 'author' || k === 'owns' || k === '@graph' || k === 'mainEntity') walk(v, role);
      }
    };
    for (const [, body] of String(html ?? '').matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try { walk(JSON.parse(body.trim())); } catch {}
    }
    return out;
  };

  // ---- Point of contact from page text ---------------------------------------------------------
  const NAME = String.raw`([A-Z][a-z'’-]+(?:\s[A-Z]\.)?\s[A-Z][a-z'’-]+)`; // First [M.] Last
  const ROLES = 'Owner|Co-Owner|Founder|Co-Founder|CEO|President|Principal|Managing Director|Director|General Manager|Managing Partner|Broker|Proprietor';
  const NOT_NAME = /^(Our|The|About|Meet|Contact|Home|Read|Learn|Call|Book|Schedule|Dental|Family|Office|Team|Services|Privacy|Terms|Welcome|View|More|New|Best|Free)\b/;
  const BUSINESS_WORD = /\b(Practice|Dental|Dentistry|Clinic|Office|Group|Center|Centre|Services?|Team|Company|Inc|Llc|Ltd|Doctors|Family|Care|Health|Law|Legal|Plumbing|Works|Studio|Salon|Spa|Shop|Store|Restaurant|Cafe|Bar|Grill|Kitchen|Agency|Solutions|Associates|Partners|Realty|Properties|Auto|Repair|Medical|Hospital|Pharmacy|Insurance|Academy|School|Church|Hotel|Fitness|Gym|Bakery|Pizza|Construction|Roofing|Electric|Hvac|Cleaning|Landscaping)\b/i;
  const tidyName = (n) => text(n).replace(/(,?\s(Dr|Mr|Mrs|Ms|Dds|Dmd|Md|Phd)\.?)+$/i, '');
  const NAV_WORD = /\s(Skip|Read|Learn|More|Menu|Call|Book|Home|Contact|Click|View|Get|Our|And|The|Is|Has|Was)$/;
  const isPerson = (n) => n.split(' ').length >= 2 && !BUSINESS_WORD.test(n) && !NOT_NAME.test(n) && !NAV_WORD.test(n);
  // ponytail: regex over page text, conservative on purpose; a missed name beats a wrong one.
  const contactPerson = (html) => {
    const ld = jsonLd(html).people.map((p) => ({ ...p, name: tidyName(p.name) })).find((p) => isPerson(p.name.replace(/^Dr\.?\s/, '').replace(/,.*$/, '')));
    if (ld) return ld;
    const body = text(String(html ?? '').replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
      .replace(/&amp;/g, '&')).replace(/\s+([,:])/g, '$1');
    const tries = [
      [new RegExp(`${NAME},?\\s(?:is\\s(?:the|our)\\s)?(${ROLES})\\b`), 1, 2],
      [new RegExp(`\\b(${ROLES})(?:\\s(?:&|and)\\s\\w+)?\\s?[:,–—-]\\s?${NAME}`), 2, 1],
      [new RegExp(`\\bDr\\.\\s${NAME}`), 1, null],
    ];
    for (const [re, n, t] of tries) {
      for (const m of body.matchAll(new RegExp(re.source, 'g'))) {
        let who = m[n].split(' ');
        while (who.length > 2 && NOT_NAME.test(who[0])) who.shift(); // "Meet Maria Lopez" -> "Maria Lopez"
        who = tidyName(who.join(' '));
        if (isPerson(who)) return { name: (t === null ? 'Dr. ' : '') + who, title: t === null ? 'Doctor' : titleCase(m[t]) };
      }
    }
    return null;
  };

  // ---- Website health --------------------------------------------------------------------------
  const BUILDERS = [
    ['WordPress', /wp-content|wp-includes|wordpress/i], ['Wix', /wixstatic\.com|wix\.com|_wixCIDX/i], ['Squarespace', /squarespace/i],
    ['Shopify', /cdn\.shopify|shopify\.com/i], ['Webflow', /webflow/i], ['GoDaddy', /img1\.wsimg\.com|godaddy|secureserver/i],
    ['Weebly', /weebly/i], ['Duda', /dudaone|multiscreensite|duda\.co/i], ['Framer', /framerusercontent|framer\.com/i],
    ['Joomla', /joomla/i], ['Drupal', /drupal/i], ['HubSpot', /hs-scripts|hubspot/i], ['Google Sites', /sites\.google\.com/i],
  ];
  // ponytail: reads the raw HTML only; tags loaded later through Google Tag Manager show as "No".
  const health = ({ html = '', url: finalUrl = '', status: code = 0 } = {}) => ({
    'Website Status': !code ? 'Down' : [401, 403, 429].includes(code) ? 'Blocks bots' : code >= 400 ? `Error ${code}` : /^http:/i.test(finalUrl) ? 'No HTTPS' : 'OK',
    'Site Builder': html ? (BUILDERS.find(([, re]) => re.test(html))?.[0] || 'Custom/Other') : '',
    'Facebook Pixel': html ? (/fbq\(|connect\.facebook\.net\/[\w_]+\/fbevents\.js/.test(html) ? 'Yes' : 'No') : '',
    'Google Ads Tag': html ? (/googleadservices\.com|['"]AW-\d{6,}/.test(html) ? 'Yes' : 'No') : '',
    'Google Analytics': html ? (/['"]G-[A-Z0-9]{6,}['"]|['"]UA-\d{4,}-\d+|google-analytics\.com\/(analytics|ga)\.js/.test(html) ? 'Yes' : 'No') : '',
  });

  // ---- Filters & chains ------------------------------------------------------------------------
  // ---- Lead score --------------------------------------------------------------------------------
  // 0-100: how likely this business is to buy a website. Computed, never stored, so new weights
  // apply to old leads at once. Gets the row with 'Same-Website Locations' already filled in.
  const HOT_SCORE = 70;
  const leadScore = (r) => {
    const num = (k) => Number(String(r[k] ?? '').replace(/[^\d.]/g, '')) || 0;
    const rating = num('Rating'), reviews = num('Review Count'), chain = num('Same-Website Locations');
    const site = r['Website URL'] ? (r['Website Status'] || 'OK') : 'No Website'; // OK, No Website, No HTTPS, Down, Error 404, Blocks bots
    const reachable = !!(r['Business Email'] || r['Contact Email']), named = !!r['Point of Contact'];
    const marketed = ['Google Ads Tag', 'Facebook Pixel', 'Google Analytics'].filter((k) => r[k] === 'Yes').length; // 0-3
    if (/permanently/i.test(r['Business Status'] || '')) return 0;
    // Need (0-40): no site is the best pitch; a broken or insecure one is close behind.
    const need = { 'No Website': 40, Down: 35, 'No HTTPS': 25, 'Blocks bots': 10, OK: 5 }[site] ?? (/^Error/.test(site) ? 35 : 5);
    // Can pay (0-30): a busy, well-liked business. Reviews flatten out at 200 so big names don't dominate.
    const pay = (rating >= 4.5 ? 10 : rating >= 4 ? 6 : 0) + Math.round((Math.min(reviews, 200) / 200) * 20);
    // Can reach (0-25): an email beats a phone; a named owner makes the first line personal.
    const reach = (reachable ? 15 : r.Phone ? 10 : 0) + (named ? 10 : 0);
    // Penalties: already paying for marketing (likely has an agency), a chain (head office decides), closed for now.
    const penalty = (marketed >= 2 ? 15 : marketed * 5) + (chain > 1 ? 20 : 0) + (/temporarily/i.test(r['Business Status'] || '') ? 20 : 0);
    return need + pay + reach - penalty;
  };
  const withChains = (rows) => {
    const count = {};
    for (const r of rows) if (r.Domain) count[r.Domain] = (count[r.Domain] || 0) + 1;
    return rows.map((r) => {
      const row = { ...r, 'Same-Website Locations': r.Domain ? String(count[r.Domain]) : '' };
      row['Lead Score'] = String(Math.max(0, Math.min(100, Math.round(leadScore(row)))));
      return row;
    });
  };
  const DEFAULT_FILTERS = { search: '', query: '', minRating: 0, minReviews: 0, website: 'any', email: false, phone: false, hideClosed: false, onePerWebsite: false, minScore: 0 };
  const filtersActive = (f = {}) => Object.entries(DEFAULT_FILTERS).some(([k, v]) => (f[k] ?? v) !== v);
  const applyFilters = (rows, f = {}) => {
    f = { ...DEFAULT_FILTERS, ...f };
    const q = text(f.search).toLowerCase();
    const seenDomain = new Set();
    return withChains(rows).filter((r) => {
      if (f.query && r['Search Query'] !== f.query) return false;
      if (f.minScore && !(Number(r['Lead Score']) >= f.minScore)) return false;
      if (f.minRating && !(Number(r.Rating) >= f.minRating)) return false;
      if (f.minReviews && !(Number(r['Review Count']) >= f.minReviews)) return false;
      if (f.website === 'has' && !r['Website URL']) return false;
      if (f.website === 'none' && r['Website URL']) return false;
      if (f.email && !r['Business Email']) return false;
      if (f.phone && !r.Phone) return false;
      if (f.hideClosed && r['Business Status'] && r['Business Status'] !== 'Open') return false;
      if (q && !['Company Name', 'Category', 'City', 'Address', 'Business Email', 'Domain', 'Search Query'].some((c) => String(r[c] || '').toLowerCase().includes(q))) return false;
      if (f.onePerWebsite && r.Domain) { if (seenDomain.has(r.Domain)) return false; seenDomain.add(r.Domain); }
      return true;
    });
  };

  // ---- Lists (chrome.storage) ------------------------------------------------------------------
  // New list clears the leads and restarts Record IDs at GM-000001; the old list and counter are
  // kept for one Undo. Undo is refused once new leads exist, so Record IDs can never collide.
  const newList = async (store) => {
    const { leads = [], nextId = 1 } = await store.get(['leads', 'nextId']);
    const at = Date.now();
    await store.set({ undo: { leads, nextId, at }, leads: [], nextId: 1, run: { state: 'cleared', count: leads.length, at } });
    return leads.length;
  };
  const undoNewList = async (store) => {
    const { undo, leads = [] } = await store.get(['undo', 'leads']);
    if (!undo || leads.length) return false;
    await store.set({ leads: undo.leads, nextId: undo.nextId, undo: null, run: {} });
    return true;
  };
  // A queue whose scraper went quiet (Maps tab closed, browser restarted) no longer counts as running.
  const queueActive = (queue = {}, run = {}) => !!queue.active && Date.now() - Math.max(run.updatedAt || 0, queue.startedAt || 0) < 90000;

  // ---- Website access ----------------------------------------------------------------------------
  // Email lookup fetches each business site, which needs any-site access. It is optional in the manifest,
  // so ask only when the user wants emails. Call it straight from a click (Chrome needs a user gesture).
  const SITE_ACCESS = { origins: ['<all_urls>'] };
  const askSiteAccess = () => chrome.permissions.request(SITE_ACCESS).catch(() => false);
  const hasSiteAccess = () => chrome.permissions.contains(SITE_ACCESS);

  // ---- Export ----------------------------------------------------------------------------------
  // Leading = + - @ would run as a formula in Sheets/Excel; a leading ' forces plain text.
  const safe = (v) => { const s = text(v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
  const csvCell = (v) => { const s = safe(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const toCSV = (rows, cols = COLUMNS) => '﻿' + [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const toTSV = (rows, header = true, cols = COLUMNS) => [...(header ? [cols] : []), ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.map(safe).join('\t')).join('\n');

  return {
    COLUMNS, OPTIONAL, DEFAULT_COLUMNS, DEFAULT_FILTERS, LEAD_STATUSES, SOCIAL_COLS, VIEW_COLUMNS, VIEWS, viewColumns, exportColumns, text, name, titleCase, int, rating, phone, url, domain, address,
    newList, undoNewList, queueActive, countryFromLocale, status, emails, socials, jsonLd, contactPerson, health, withChains, filtersActive, applyFilters, toCSV, toTSV, askSiteAccess, hasSiteAccess, leadScore, HOT_SCORE,
  };
})();
if (typeof module !== 'undefined') module.exports = MLS;
