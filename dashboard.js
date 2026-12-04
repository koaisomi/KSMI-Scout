const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => Number(n || 0).toLocaleString();
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const short = (u) => String(u).replace(/^https?:\/\/(www\.)?/, '');

const URL_COLS = new Set(['Website URL', 'Google Maps URL', 'Facebook', 'Instagram', 'LinkedIn', 'X / Twitter', 'TikTok', 'YouTube', 'Contact LinkedIn']);
const NUM_COLS = new Set(['Lead Score', 'Rating', 'Review Count', 'Same-Website Locations', 'Latitude', 'Longitude']);
const SOCIALS = ['Facebook', 'Instagram', 'LinkedIn', 'X / Twitter', 'TikTok', 'YouTube'];
const DIY = /^(Wix|Squarespace|GoDaddy|Weebly|Duda|Google Sites)$/;

// Opportunity signals: shown in the Report, and clickable to filter the Leads table.
const SIGNALS = {
  noWebsite: { label: 'No website', hint: 'Prime prospects for web design', test: (r) => !r['Website URL'] },
  siteBroken: { label: 'Website down or erroring', hint: 'Site is unreachable or returns an error', test: (r) => /^(Down|Error)/.test(r['Website Status'] || '') },
  noHttps: { label: 'No HTTPS', hint: 'Browsers flag the site as "Not secure"', test: (r) => r['Website Status'] === 'No HTTPS' },
  diy: { label: 'DIY website builder', hint: 'Wix, Squarespace, GoDaddy, Weebly, Duda, Google Sites', test: (r) => DIY.test(r['Site Builder'] || '') },
  noPixel: { label: 'No Facebook Pixel', hint: 'Not tracking or retargeting Facebook/Instagram ads', test: (r) => r['Facebook Pixel'] === 'No' },
  noAds: { label: 'No Google Ads tag', hint: 'Likely not running Google Ads', test: (r) => r['Google Ads Tag'] === 'No' },
  noAnalytics: { label: 'No Google Analytics', hint: 'Not measuring website traffic', test: (r) => r['Google Analytics'] === 'No' },
  noSocial: { label: 'No social profiles found', hint: 'None linked from the website', test: (r) => r['Website URL'] && !SOCIALS.some((c) => r[c]) },
  lowRating: { label: 'Rating below 4.0', hint: 'Reputation-management prospects', test: (r) => r.Rating && Number(r.Rating) < 4 },
  fewReviews: { label: 'Fewer than 20 reviews', hint: 'Review-generation prospects', test: (r) => r['Review Count'] !== undefined && r['Review Count'] !== '' && Number(r['Review Count']) < 20 },
};

let leads = [], settings = {}, run = {}, queue = {}, seen = new Set();
let sort = { col: null, dir: 1 }, page = 1, openId = null;
const socialCount = (r) => SOCIALS.filter((c) => r[c]).length;
const selected = new Set();

const filters = () => ({ ...MLS.DEFAULT_FILTERS, ...settings.filters });
const visibleCols = () => MLS.viewColumns(settings);
const exportCols = () => MLS.exportColumns(settings);
const pageSize = () => Number(settings.pageSize) || 50;
const running = () => ['running', 'finishing'].includes(run.state) && Date.now() - (run.updatedAt || 0) < 20000;
const saveSettings = (patch) => { settings = { ...settings, ...patch }; return store.set({ settings }); };
const setFilters = (patch) => { page = 1; return saveSettings({ filters: { ...filters(), ...patch } }); };

const toast = (msg, action) => {
  const t = $('toast');
  t.textContent = msg;
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { t.classList.add('hidden'); action.run(); }; t.append(b); }
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), action ? 8000 : 2200);
};

const filtered = () => {
  const f = filters();
  const list = MLS.applyFilters(leads, f);
  return list.filter((r) => (!f.signal || !SIGNALS[f.signal] || SIGNALS[f.signal].test(r)) && (!f.notExported || !seen.has(r['Place ID'])));
};
const rows = () => {
  const out = filtered();
  if (!sort.col) return out;
  const num = NUM_COLS.has(sort.col) || sort.col === 'Socials';
  const val = (r) => (sort.col === 'Socials' ? socialCount(r) || '' : r[sort.col] ?? '');
  return out.sort((a, b) => {
    const x = val(a), y = val(b);
    if (num) return ((x === '' ? -Infinity : Number(x)) - (y === '' ? -Infinity : Number(y))) * sort.dir;
    return String(x).localeCompare(String(y)) * sort.dir;
  });
};

// ---- Motion (BrewedOps Motion Library) ----------------------------------------------------------
// `is-entering` plays the card-in stagger once; each item gets --i for its 22 ms step.
const enter = (el, items) => {
  items.forEach((x, i) => x.style.setProperty('--i', i));
  el.classList.remove('is-entering'); void el.offsetWidth; el.classList.add('is-entering');
  clearTimeout(el._enterT);
  el._enterT = setTimeout(() => el.classList.remove('is-entering'), 900);
};
// One indicator bar springs between tabs (BrewedOps side-indicator), measured from the active tab.
const tabInd = Object.assign(document.createElement('i'), { className: 'tab-ind no-anim' });
document.querySelector('.tabs').append(tabInd);
const moveTabInd = () => {
  const on = document.querySelector('.tab.on');
  if (!on) return;
  tabInd.style.width = `${on.offsetWidth}px`;
  tabInd.style.transform = `translateX(${on.offsetLeft}px)`;
};
addEventListener('resize', () => { tabInd.classList.add('no-anim'); moveTabInd(); requestAnimationFrame(() => tabInd.classList.remove('no-anim')); });
// Glass header once content scrolls under it.
const head = document.querySelector('header');
addEventListener('scroll', () => head.classList.toggle('scrolled', scrollY > 4), { passive: true });

// ---- Tabs --------------------------------------------------------------------------------------
const showTab = (tab) => {
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.tab === tab);
  $('leadsView').classList.toggle('hidden', tab !== 'leads');
  $('reportView').classList.toggle('hidden', tab !== 'report');
  history.replaceState(null, '', tab === 'report' ? '#report' : '#');
  if (tab === 'report') { renderReport(); enter($('reportView'), [...$('reportView').querySelectorAll('.kpi, .card')]); }
  else enter($('table'), [...$('table').tBodies[0].rows]);
  moveTabInd();
  requestAnimationFrame(() => tabInd.classList.remove('no-anim')); // first placement jumps, later ones spring
};
for (const b of document.querySelectorAll('.tab')) b.onclick = () => showTab(b.dataset.tab);
const currentTab = () => (location.hash === '#report' ? 'report' : 'leads');

// ---- Bulk search -------------------------------------------------------------------------------
const searches = () => {
  const lines = (id) => $(id).value.split('\n').map((l) => MLS.text(l)).filter(Boolean);
  const types = lines('types'), places = lines('places');
  return places.length ? types.flatMap((t) => places.map((p) => `${t} in ${p}`)) : types;
};
const renderBulk = () => {
  const list = searches();
  $('bulkPreview').textContent = list.length
    ? `${list.length} search${list.length > 1 ? 'es' : ''}: ${list.slice(0, 3).join(', ')}${list.length > 3 ? `, +${list.length - 3} more` : ''}`
    : 'Add business types to build your searches.';
  $('runBulk').disabled = !list.length || queue.active || running();
  $('runBulk').querySelector('span').textContent = list.length > 1 ? `Run ${list.length} searches` : 'Run search';
  $('queueBox').classList.toggle('hidden', !queue.active);
  if (queue.active) {
    $('queueText').textContent = `Search ${queue.index + 1} of ${queue.items.length}: ${queue.items[queue.index]} · ${run.added || 0} new`;
    $('queueBar').style.width = `${(queue.index / queue.items.length) * 100}%`;
  }
};
const toggleBulk = (show) => $('bulkPanel').classList.toggle('hidden', !show);
$('toggleBulk').onclick = () => toggleBulk($('bulkPanel').classList.contains('hidden'));
$('closeBulk').onclick = () => toggleBulk(false);
for (const id of ['types', 'places']) $(id).addEventListener('input', () => { renderBulk(); store.set({ bulk: { types: $('types').value, places: $('places').value } }); });
$('max').addEventListener('change', () => saveSettings({ max: Number($('max').value) || 0 }));
$('runBulk').onclick = async () => {
  if (settings.enrich !== false && !(await MLS.askSiteAccess())) await saveSettings({ enrich: false });
  await saveSettings({ max: Number($('max').value) || 0 });
  const [mapsTab] = await chrome.tabs.query({ url: '*://www.google.com/maps/*' });
  await chrome.runtime.sendMessage({ type: 'startQueue', items: searches(), tabId: mapsTab?.id });
  toggleBulk(false);
  toast('Bulk search started in the Google Maps tab');
};
$('stopBulk').onclick = async () => {
  const { queue: q } = await store.get('queue');
  await store.set({ stopRequested: true, queue: { ...q, active: false } });
  toast('Bulk search stopped');
};

// ---- Filters -----------------------------------------------------------------------------------
const CHIPS = [
  { key: 'hot', label: 'Hot leads', on: (f) => f.minScore >= MLS.HOT_SCORE, set: (on) => ({ minScore: on ? MLS.HOT_SCORE : 0 }), test: (r) => Number(r['Lead Score']) >= MLS.HOT_SCORE },
  { key: 'email', label: 'Has email', on: (f) => f.email, set: (on) => ({ email: on }), test: (r) => r['Business Email'] },
  { key: 'phone', label: 'Has phone', on: (f) => f.phone, set: (on) => ({ phone: on }), test: (r) => r.Phone },
  { key: 'has', label: 'Has website', on: (f) => f.website === 'has', set: (on) => ({ website: on ? 'has' : 'any' }), test: (r) => r['Website URL'] },
  { key: 'none', label: 'No website', on: (f) => f.website === 'none', set: (on) => ({ website: on ? 'none' : 'any' }), test: (r) => !r['Website URL'] },
  { key: 'rated', label: '4.5★ and up', on: (f) => f.minRating >= 4.5, set: (on) => ({ minRating: on ? 4.5 : 0 }), test: (r) => Number(r.Rating) >= 4.5 },
  { key: 'fresh', label: 'Not exported', on: (f) => f.notExported, set: (on) => ({ notExported: on }), test: (r) => !seen.has(r['Place ID']) },
  { key: 'open', label: 'Open only', on: (f) => f.hideClosed, set: (on) => ({ hideClosed: on }), test: (r) => !r['Business Status'] || r['Business Status'] === 'Open' },
];
const renderFilters = () => {
  const f = filters();
  const base = MLS.applyFilters(leads, { search: f.search, query: f.query });
  const anyChip = CHIPS.some((c) => c.on(f));
  $('chips').innerHTML = `<button class="chip${anyChip ? '' : ' on'}" data-chip="all">All <em>${fmt(base.length)}</em></button>` +
    CHIPS.map((c) => `<button class="chip${c.on(f) ? ' on' : ''}" data-chip="${c.key}">${c.label} <em>${fmt(base.filter(c.test).length)}</em></button>`).join('') +
    (f.signal && SIGNALS[f.signal] ? `<button class="chip on" data-chip="signal" title="Remove">${esc(SIGNALS[f.signal].label)} ✕</button>` : '');

  const queries = [...new Set(leads.map((l) => l['Search Query']).filter(Boolean))];
  $('fQuery').innerHTML = `<option value="">All searches (${queries.length})</option>` + queries.map((q) => `<option${q === f.query ? ' selected' : ''}>${esc(q)}</option>`).join('');
  $('fQuery').classList.toggle('hidden', queries.length < 2 && !f.query);
  if (document.activeElement !== $('search')) $('search').value = f.search || '';
  $('fRating').value = String(f.minRating || 0);
  $('fReviews').value = f.minReviews || 0;
  $('fChain').checked = !!f.onePerWebsite;
  const more = (f.minRating && f.minRating < 4.5 ? 1 : 0) + (f.minReviews ? 1 : 0) + (f.onePerWebsite ? 1 : 0);
  $('moreCount').textContent = more ? ` · ${more}` : '';
  $('resetFilters').classList.toggle('hidden', !MLS.filtersActive(f) && !f.signal && !f.notExported);
};
$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-chip]');
  if (!b) return;
  const k = b.dataset.chip, f = filters();
  if (k === 'all') return setFilters({ minScore: 0, email: false, phone: false, website: 'any', minRating: 0, hideClosed: false, notExported: false, signal: '' });
  if (k === 'signal') return setFilters({ signal: '' });
  const chip = CHIPS.find((c) => c.key === k);
  setFilters(chip.set(!chip.on(f)));
});
let searchTimer;
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => setFilters({ search: $('search').value }), 200); });
$('fQuery').addEventListener('change', () => setFilters({ query: $('fQuery').value }));
$('fRating').addEventListener('change', () => setFilters({ minRating: Number($('fRating').value) }));
$('fReviews').addEventListener('change', () => setFilters({ minReviews: Number($('fReviews').value) || 0 }));
$('fChain').addEventListener('change', () => setFilters({ onePerWebsite: $('fChain').checked }));
$('resetFilters').onclick = () => setFilters({ ...MLS.DEFAULT_FILTERS, signal: '', notExported: false });
$('header').addEventListener('change', () => saveSettings({ header: $('header').checked }));

// ---- Columns -----------------------------------------------------------------------------------
const renderColumnPicker = () => {
  const on = new Set(visibleCols());
  $('colsGrid').innerHTML = MLS.VIEW_COLUMNS.map((c) => `<label title="${esc(c)}"><input type="checkbox" value="${esc(c)}"${on.has(c) ? ' checked' : ''}${c === 'Company Name' ? ' disabled' : ''}>${esc(c)}</label>`).join('');
  $('colCount').textContent = `${on.size}`;
  $('compact').checked = !!settings.compact;
  document.body.classList.toggle('compact', !!settings.compact);
  for (const r of document.querySelectorAll('[name=exportCols]')) r.checked = r.value === (settings.exportCols || 'all');
  $('allColsCount').textContent = `(${MLS.exportColumns({ ...settings, exportCols: 'all' }).length})`;
};
$('colsGrid').addEventListener('change', () => saveSettings({ viewColumns: ['Company Name', ...[...$('colsGrid').querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value)] }));
$('colsAll').onclick = () => saveSettings({ viewColumns: [...MLS.VIEW_COLUMNS] });
$('colsDefault').onclick = () => saveSettings({ viewColumns: [...MLS.VIEWS.default] });
$('colsContact').onclick = () => saveSettings({ viewColumns: [...MLS.VIEWS.contact] });
$('colsWeb').onclick = () => saveSettings({ viewColumns: [...MLS.VIEWS.web] });
$('compact').addEventListener('change', () => saveSettings({ compact: $('compact').checked }));
for (const r of document.querySelectorAll('[name=exportCols]')) r.addEventListener('change', () => saveSettings({ exportCols: r.value }));

// ---- Table -------------------------------------------------------------------------------------
const statusPill = (v) => {
  const cls = { Open: 'good', OK: 'good', Won: 'good', Qualified: 'good', Replied: 'info', Contacted: 'info', 'No Website': 'warn', 'No HTTPS': 'warn', 'Temporarily Closed': 'warn', 'Blocks bots': '', New: '' }[v];
  return `<span class="pill ${cls ?? (/^(Down|Error|Permanently|Not Interested)/.test(v) ? 'bad' : '')}">${esc(v)}</span>`;
};
// Hot = brand accent, warm = amber, cold = plain. Number first so it reads in one glance.
const scorePill = (v) => { const n = Number(v) || 0; return `<span class="pill score ${n >= MLS.HOT_SCORE ? 'hot' : n >= 40 ? 'warn' : ''}">${n}</span>`; };
const cellHtml = (col, r) => {
  const v = r[col];
  if (col === 'Company Name') return [`<b>${esc(v)}</b><small>${esc([r.Category, r.City].filter(Boolean).join(' · ')) || '&nbsp;'}</small>`, 'name'];
  if (col === 'Socials') {
    const links = SOCIALS.filter((c) => r[c]).map((c) => `<a href="${esc(r[c])}" target="_blank" rel="noopener" title="${esc(c)}">${{ Facebook: 'f', Instagram: 'ig', LinkedIn: 'in', 'X / Twitter': 'X', TikTok: 'tt', YouTube: 'yt' }[c]}</a>`);
    return [links.length ? `<span class="soc">${links.join('')}</span>` : '<span class="muted">—</span>', ''];
  }
  if (!v) return ['<span class="muted">—</span>', NUM_COLS.has(col) ? 'num' : ''];
  if (col === 'Lead Score') return [scorePill(v), 'num'];
  if (col === 'Rating') return [`<span class="star">★</span> ${esc(v)}`, 'num'];
  if (NUM_COLS.has(col)) return [col === 'Same-Website Locations' && Number(v) > 1 ? `<span class="pill info">×${esc(v)}</span>` : esc(col === 'Review Count' ? fmt(v) : v), 'num'];
  if (col === 'Business Email') { const [first, ...rest] = v.split(', '); return [`<a href="mailto:${esc(first)}">${esc(first)}</a>${rest.length ? ` <span class="muted">+${rest.length}</span>` : ''}`, '']; }
  if (col === 'Phone' || col === 'Contact Phone') return [`<a href="tel:${esc(v.replace(/[^\d+]/g, ''))}">${esc(v)}</a>`, ''];
  if (URL_COLS.has(col)) return [`<a href="${esc(v)}" target="_blank" rel="noopener">${esc(short(v))}</a>`, ''];
  if (['Business Status', 'Website Status', 'Lead Status'].includes(col)) return [statusPill(v), ''];
  if (v === 'Yes') return ['<span class="yes">✓</span>', ''];
  if (v === 'No') return ['<span class="muted">✕</span>', ''];
  return [esc(v), ''];
};

let lastView = '';
const renderTable = () => {
  const cols = visibleCols(), list = rows(), size = pageSize();
  const pages = Math.max(1, Math.ceil(list.length / size));
  page = Math.min(Math.max(1, page), pages);
  const slice = list.slice((page - 1) * size, page * size);
  const ids = new Set(leads.map((l) => l['Place ID']));
  for (const id of selected) if (!ids.has(id)) selected.delete(id);

  const pageSel = slice.length && slice.every((r) => selected.has(r['Place ID']));
  $('table').tHead.innerHTML = `<tr><th class="sel"><input type="checkbox" id="selPage"${pageSel ? ' checked' : ''} aria-label="Select this page"></th>${cols
    .map((c) => `<th data-col="${esc(c)}" class="${c === 'Company Name' ? 'name ' : ''}${sort.col === c ? 'sorted' : ''}">${esc(c)}${sort.col === c ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr>`;
  const view = JSON.stringify([page, size, sort, filters(), cols]);
  $('table').tBodies[0].innerHTML = slice.map((r) => {
    const id = esc(r['Place ID']), on = selected.has(r['Place ID']);
    return `<tr data-id="${id}"${on ? ' class="selected"' : ''}><td class="sel"><input type="checkbox"${on ? ' checked' : ''} aria-label="Select row"></td>${cols.map((c) => {
      const [html, cls] = cellHtml(c, r);
      return `<td${cls ? ` class="${cls}"` : ''}${c === 'Socials' ? '' : ` title="${esc(r[c])}"`}>${html}</td>`;
    }).join('')}</tr>`;
  }).join('');
  if (view !== lastView) { lastView = view; enter($('table'), [...$('table').tBodies[0].rows]); }

  const empty = !list.length;
  $('table').classList.toggle('hidden', empty);
  $('empty').classList.toggle('hidden', !empty);
  $('empty').innerHTML = leads.length
    ? '<b>No leads match these filters</b><span>Try removing a filter or clearing the search.</span>'
    : '<b>No leads yet</b><span>Open a Google Maps search and press <b>Start scraping</b> in the extension, or run a bulk search.</span>';

  $('showing').innerHTML = list.length ? `Showing <b>${fmt((page - 1) * size + 1)}–${fmt((page - 1) * size + slice.length)}</b> of <b>${fmt(list.length)}</b>${list.length !== leads.length ? ` (filtered from ${fmt(leads.length)})` : ''}` : '';
  $('pTotal').textContent = fmt(pages);
  $('pNum').value = page;
  $('pNum').max = pages;
  $('pFirst').disabled = $('pPrev').disabled = page <= 1;
  $('pNext').disabled = $('pLast').disabled = page >= pages;
  $('pageSize').value = String(size);
  $('tabCount').textContent = fmt(leads.length);
  $('exportTitle').textContent = `Export ${fmt(list.length)} lead${list.length === 1 ? '' : 's'}${list.length !== leads.length ? ' (filtered)' : ''} · ${exportCols().length} columns`;
  renderSelbar(list);
};

const goPage = (p) => { page = p; renderTable(); $('tableWrap').scrollTop = 0; };
$('pFirst').onclick = () => goPage(1);
$('pPrev').onclick = () => goPage(page - 1);
$('pNext').onclick = () => goPage(page + 1);
$('pLast').onclick = () => goPage(Infinity);
$('pNum').addEventListener('change', () => goPage(Number($('pNum').value) || 1));
$('pageSize').addEventListener('change', () => { page = 1; saveSettings({ pageSize: Number($('pageSize').value) }); });

$('table').addEventListener('click', (e) => {
  const th = e.target.closest('th[data-col]');
  if (th) { const c = th.dataset.col; sort = { col: c, dir: sort.col === c ? -sort.dir : NUM_COLS.has(c) || c === 'Socials' ? -1 : 1 }; page = 1; saveSettings({ sort }); return renderTable(); }
  if (e.target.id === 'selPage') {
    const size = pageSize(), slice = rows().slice((page - 1) * size, page * size);
    for (const r of slice) e.target.checked ? selected.add(r['Place ID']) : selected.delete(r['Place ID']);
    return renderTable();
  }
  const tr = e.target.closest('tbody tr');
  if (!tr) return;
  if (e.target.closest('td.sel')) {
    if (e.target.type !== 'checkbox') return;
    selected.has(tr.dataset.id) ? selected.delete(tr.dataset.id) : selected.add(tr.dataset.id);
    return renderTable();
  }
  if (e.target.closest('a')) return; // let links open
  openDrawer(tr.dataset.id, true);
});

// ---- Selection bar -----------------------------------------------------------------------------
$('selStatus').innerHTML += MLS.LEAD_STATUSES.map((s) => `<option>${s}</option>`).join('');
const renderSelbar = (list) => {
  $('selbar').classList.toggle('hidden', !selected.size);
  if (!selected.size) return;
  const all = list.length > selected.size ? ` · <a href="#" id="selAll" style="color:inherit">select all ${fmt(list.length)}</a>` : '';
  $('selCount').innerHTML = `${fmt(selected.size)} selected${all}`;
};
$('selbar').addEventListener('click', (e) => { if (e.target.id === 'selAll') { e.preventDefault(); for (const r of rows()) selected.add(r['Place ID']); renderTable(); } });
const selectedRows = () => MLS.withChains(leads).filter((l) => selected.has(l['Place ID']));
$('selClear').onclick = () => { selected.clear(); renderTable(); };
$('selCopy').onclick = () => copyRows(selectedRows());
$('selCsv').onclick = () => downloadRows(selectedRows());
$('selDelete').onclick = () => deleteLeads([...selected]);
$('selStatus').addEventListener('change', async () => {
  if ($('selStatus').value) await setStatus([...selected], $('selStatus').value);
  $('selStatus').value = '';
});

const guard = () => { if (running()) { toast('Wait for scraping to finish before editing leads'); return false; } return true; };
const setStatus = async (ids, status) => {
  if (!guard()) return;
  const set = new Set(ids);
  await store.set({ leads: leads.map((l) => (set.has(l['Place ID']) ? { ...l, 'Lead Status': status } : l)) });
  toast(`${ids.length} lead${ids.length > 1 ? 's' : ''} marked ${status}`);
};
const deleteLeads = async (ids) => {
  if (!guard() || !confirm(`Delete ${ids.length} lead${ids.length > 1 ? 's' : ''}? This can't be undone.`)) return;
  const set = new Set(ids);
  await store.set({ leads: leads.filter((l) => !set.has(l['Place ID'])) });
  for (const id of ids) selected.delete(id);
  if (set.has(openId)) closeDrawer();
  toast(`Deleted ${ids.length} lead${ids.length > 1 ? 's' : ''}`);
};

// ---- Detail drawer -----------------------------------------------------------------------------
const GROUPS = [
  ['Business', ['Lead Score', 'Category', 'Business Status', 'Rating', 'Review Count', 'Opening Hours']],
  ['Contact', ['Phone', 'Business Email', 'Website URL']],
  ['Point of contact', ['Point of Contact', 'Contact Title', 'Contact Email', 'Contact Phone', 'Contact LinkedIn']],
  ['Location', ['Address', 'City', 'State/Region', 'Postal Code', 'Country', 'Latitude', 'Longitude']],
  ['Social profiles', SOCIALS],
  ['Website health', ['Website Status', 'Site Builder', 'Facebook Pixel', 'Google Ads Tag', 'Google Analytics', 'Same-Website Locations']],
  ['Record', ['Record ID', 'Scraped At', 'Search Query', 'Lead Status', 'Place ID', 'Google Maps URL', 'Source']],
];
const COPY_ICON = '<svg viewBox="0 0 24 24" style="width:14px;height:14px"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
const kvValue = (col, v) => {
  if (!v) return '<span class="muted">—</span>';
  if (col === 'Opening Hours') return `<div class="hours">${v.split('; ').map((d) => `<span>${esc(d)}</span>`).join('')}</div>`;
  if (col === 'Business Email' || col === 'Contact Email') return v.split(', ').map((e) => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join('<br>');
  if (col === 'Phone' || col === 'Contact Phone') return `<a href="tel:${esc(v.replace(/[^\d+]/g, ''))}">${esc(v)}</a>`;
  if (URL_COLS.has(col)) return `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(short(v))}</a>`;
  if (col === 'Lead Score') return scorePill(v);
  if (['Business Status', 'Website Status'].includes(col)) return statusPill(v);
  if (col === 'Rating') return `<span class="star">★</span> ${esc(v)}`;
  if (col === 'Review Count') return fmt(v);
  return esc(v);
};
const openDrawer = (id, fresh = false) => {
  const r = MLS.withChains(leads).find((l) => l['Place ID'] === id);
  if (!r) return closeDrawer();
  openId = id;
  const statusOpts = MLS.LEAD_STATUSES.map((s) => `<option${s === (r['Lead Status'] || 'New') ? ' selected' : ''}>${s}</option>`).join('');
  $('drawer').innerHTML = `
    <div class="drawer-head">
      <div class="top"><h2>${esc(r['Company Name'])}</h2><span class="drawer-nav"><button class="ghost" id="dPrev" title="Previous lead (↑)" aria-label="Previous lead"><svg viewBox="0 0 24 24"><path d="m18 15-6-6-6 6"/></svg></button><button class="ghost" id="dNext" title="Next lead (↓)" aria-label="Next lead"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></span><button class="ghost icon" id="dClose" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="sub">${[r.Category && esc(r.Category), r.Rating && `<span><span class="star">★</span> ${esc(r.Rating)}${r['Review Count'] ? ` · ${fmt(r['Review Count'])} reviews` : ''}</span>`, r.City && esc(r.City), r['Business Status'] && statusPill(r['Business Status'])].filter(Boolean).join('<span class="muted">·</span>')}</div>
      <div class="drawer-actions">
        <select id="dStatus" aria-label="Lead status">${statusOpts}</select>
        ${r['Google Maps URL'] ? `<a class="btn" href="${esc(r['Google Maps URL'])}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>Maps</a>` : ''}
        ${r['Website URL'] ? `<a class="btn" href="${esc(r['Website URL'])}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>Website</a>` : ''}
        <button id="dCopy">${COPY_ICON}Copy row</button>
        <button id="dPrompt">${COPY_ICON}Email prompt</button>
        <span class="spacer"></span>
        <button class="ghost" id="dDelete" style="color:var(--danger)">Delete</button>
      </div>
    </div>
    <div class="drawer-body">${GROUPS.map(([title, cols]) => `<div class="group"><h3>${title}</h3>${cols.map((c) => `
      <div class="kv"><span>${esc(c)}</span><div>${kvValue(c, r[c])}</div>${r[c] ? `<button class="copy" data-copy="${esc(r[c])}" title="Copy" aria-label="Copy ${esc(c)}">${COPY_ICON}</button>` : '<i></i>'}</div>`).join('')}</div>`).join('')}
    </div>`;
  const wasClosed = $('drawer').classList.contains('hidden') || $('drawer').classList.contains('closing');
  $('drawer').classList.remove('closing'); $('backdrop').classList.remove('closing'); // grabbing it mid-close reopens it
  $('drawer').style.animation = wasClosed ? '' : 'none'; // the sheet slides in only when first opened
  if (fresh || wasClosed) { $('drawer').classList.remove('fresh'); void $('drawer').offsetWidth; $('drawer').classList.add('fresh'); }
  else $('drawer').classList.remove('fresh');
  $('drawer').classList.remove('hidden');
  $('backdrop').classList.remove('hidden');
  $('dClose').onclick = closeDrawer;
  const order = rows().map((x) => x['Place ID']), at = order.indexOf(id);
  $('dPrev').disabled = at <= 0;
  $('dNext').disabled = at < 0 || at >= order.length - 1;
  $('dPrev').onclick = () => stepDrawer(-1);
  $('dNext').onclick = () => stepDrawer(1);
  $('dStatus').onchange = () => setStatus([id], $('dStatus').value);
  $('dCopy').onclick = () => copyRows([r]);
  $('dPrompt').onclick = async () => { await navigator.clipboard.writeText(FMT.toPrompt(FMT.fromLead(r))); toast('Email prompt copied, paste into any AI'); };
  $('dDelete').onclick = () => deleteLeads([id]);
};
// Move to the previous/next lead in the current sort/filter order, following it across pages.
const stepDrawer = (d) => {
  const order = rows().map((x) => x['Place ID']), at = order.indexOf(openId);
  const next = order[at + d];
  if (!next) return;
  page = Math.floor((at + d) / pageSize()) + 1;
  renderTable();
  openDrawer(next, true);
};
const closeDrawer = () => {
  openId = null;
  const d = $('drawer'), b = $('backdrop');
  if (d.classList.contains('hidden')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { d.classList.add('hidden'); b.classList.add('hidden'); return; }
  // openDrawer sets an inline `animation: none` on refreshes; clear it or the exit can never play (and never ends).
  d.style.animation = '';
  d.classList.add('closing'); b.classList.add('closing'); // leave the way it came in: back out to the right
  const done = () => {
    clearTimeout(d._closeT);
    if (!d.classList.contains('closing')) return; // reopened mid-close
    d.classList.remove('closing'); b.classList.remove('closing'); d.classList.add('hidden'); b.classList.add('hidden');
  };
  d.onanimationend = (e) => { if (e.target === d) done(); }; // ignore animations bubbling up from inside the drawer
  clearTimeout(d._closeT);
  d._closeT = setTimeout(done, 500); // backup if the browser skips the animation
};
$('backdrop').onclick = closeDrawer;
$('drawer').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (b) { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); }
});

// ---- Export ------------------------------------------------------------------------------------
const markExported = async (list) => {
  const { seen: prev = [] } = await store.get('seen');
  await store.set({ seen: [...new Set([...prev, ...list.map((l) => l['Place ID'])])] });
};

// ---- New list ----------------------------------------------------------------------------------
// Searches add to the current list (duplicates skipped). "New list" starts over, with one Undo.
const clearList = async () => {
  const n = await MLS.newList(store);
  selected.clear(); closeDrawer();
  toast(`Started a new list · ${fmt(n)} leads cleared`, { label: 'Undo', run: async () => {
    if (!(await MLS.undoNewList(store))) toast("Can't undo — new leads were added to the list");
  } });
};
$('newList').onclick = () => {
  if (!guard()) return;
  const unexported = leads.filter((l) => !seen.has(l['Place ID'])).length;
  $('newListText').textContent = !leads.length ? 'Your list is already empty.'
    : unexported ? `${fmt(unexported)} of ${fmt(leads.length)} leads haven't been exported yet. Download them before clearing?`
    : `All ${fmt(leads.length)} leads have been exported. You can undo this for a few seconds.`;
  $('newListDialog').querySelector('[value=export]').classList.toggle('hidden', !unexported);
  $('newListDialog').querySelector('[value=discard]').textContent = unexported ? 'Discard & start new' : 'Start new list';
  $('newListDialog').querySelector('[value=discard]').disabled = !leads.length;
  $('newListDialog').querySelector('[value=forget]').disabled = !seen.size;
  $('newListDialog').showModal();
};
$('newListDialog').addEventListener('close', async () => {
  const v = $('newListDialog').returnValue;
  if (v === 'export') { const all = MLS.withChains(leads); await downloadRows(all); await clearList(); }
  else if (v === 'discard') await clearList();
  else if (v === 'forget' && confirm(`Forget ${fmt(seen.size)} exported leads? Future runs will scrape them again.`)) { await store.set({ seen: [] }); toast('Export history cleared'); }
});
const slug = () => (filters().query || leads[0]?.['Search Query'] || 'leads').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const downloadRows = async (list) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([MLS.toCSV(list, exportCols())], { type: 'text/csv;charset=utf-8' }));
  a.download = `gmaps-leads_${slug()}_${new Date().toLocaleDateString('en-CA')}.csv`;
  a.click();
  await markExported(list);
  toast(`Downloaded ${fmt(list.length)} leads`);
};
const copyRows = async (list) => {
  await navigator.clipboard.writeText(MLS.toTSV(list, settings.header !== false, exportCols()));
  await markExported(list);
  toast(`Copied ${fmt(list.length)} leads — paste into Google Sheets`);
};
$('csv').onclick = () => { $('exportPop').open = false; downloadRows(rows()); };
$('copy').onclick = () => { $('exportPop').open = false; copyRows(rows()); };

// ---- Report ------------------------------------------------------------------------------------
const bar = (label, n, total, cls = '', click = '') => `
  <div class="bar-row"${click ? ` data-go='${click}' style="cursor:pointer"` : ''}><span title="${esc(label)}">${esc(label)}</span>
    <span class="track"><i class="${cls}" style="width:${pct(n, total)}%"></i></span><span>${fmt(n)}<em>${pct(n, total)}%</em></span></div>`;
const count = (list, test) => list.filter(test).length;
const groupBy = (list, key) => {
  const m = new Map();
  for (const r of list) { const k = r[key] || '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
};
const avg = (list, key) => { const v = list.map((r) => Number(r[key])).filter((n) => n > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
const hist = (buckets) => {
  const max = Math.max(1, ...buckets.map((b) => b[1]));
  return `<div class="hist">${buckets.map(([label, n]) => `<div><b>${fmt(n)}</b><i style="height:${Math.round((n / max) * 90)}px"></i><span>${label}</span></div>`).join('')}</div>`;
};

const renderReport = () => {
  const scoped = settings.reportFiltered ? filtered() : leads;
  const list = MLS.withChains(scoped), n = list.length;
  const queries = groupBy(list, 'Search Query');
  const dates = [...new Set(list.map((r) => r['Scraped At']).filter(Boolean))].sort();
  const withSite = list.filter((r) => r['Website URL']);
  const checked = withSite.filter((r) => r['Website Status'] && r['Website Status'] !== 'No Website');
  const anySocial = count(list, (r) => SOCIALS.some((c) => r[c]));
  const totalReviews = list.reduce((s, r) => s + (Number(r['Review Count']) || 0), 0);

  const kpi = (label, value, sub) => `<div class="kpi"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
  const signals = Object.entries(SIGNALS).map(([key, s]) => [key, s, count(list, s.test)]).filter(([, , c]) => c > 0).sort((a, b) => b[2] - a[2]);
  const table = (head, body) => `<table class="mini"><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;

  $('reportView').innerHTML = !leads.length ? `<div class="empty"><b>No leads yet</b><span>Scrape a Google Maps search to see your report.</span></div>` : `
    <div class="report-head">
      <div><h2>Lead report</h2><span class="muted">${fmt(n)} leads · ${queries.length} search${queries.length === 1 ? '' : 'es'}${dates.length ? ` · ${dates[0]}${dates.length > 1 ? ` – ${dates[dates.length - 1]}` : ''}` : ''}</span></div>
      <span class="spacer"></span>
      <label><input type="checkbox" id="reportFiltered"${settings.reportFiltered ? ' checked' : ''}> Only leads matching current filters</label>
      <button id="printReport"><svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>Print / Save PDF</button>
    </div>

    <section class="kpis">
      ${kpi('Total leads', fmt(n), `${queries.length} search${queries.length === 1 ? '' : 'es'}`)}
      ${kpi('With email', fmt(count(list, (r) => r['Business Email'])), `${pct(count(list, (r) => r['Business Email']), n)}% of leads`)}
      ${kpi('With phone', fmt(count(list, (r) => r.Phone)), `${pct(count(list, (r) => r.Phone), n)}% of leads`)}
      ${kpi('With website', fmt(withSite.length), `${fmt(n - withSite.length)} without`)}
      ${kpi('On social media', fmt(anySocial), `${pct(anySocial, n)}% have a profile`)}
      ${kpi('Average rating', avg(list, 'Rating') ? `★ ${avg(list, 'Rating').toFixed(1)}` : '—', `${fmt(totalReviews)} reviews total`)}
    </section>

    <div class="grid2">
      <div class="panel"><h3>Contact coverage<small>share of all leads</small></h3><div class="bars">
        ${bar('Phone', count(list, (r) => r.Phone), n)}
        ${bar('Website', withSite.length, n)}
        ${bar('Business email', count(list, (r) => r['Business Email']), n, '', '{"chip":"email"}')}
        ${bar('Point of contact', count(list, (r) => r['Point of Contact']), n)}
        ${bar('Any social profile', anySocial, n)}
        ${bar('Opening hours', count(list, (r) => r['Opening Hours']), n)}
      </div></div>
      <div class="panel"><h3>Social profiles<small>found on business websites</small></h3><div class="bars">
        ${SOCIALS.map((c) => bar(c, count(list, (r) => r[c]), n, 'info')).join('')}
      </div></div>
    </div>

    <div class="panel"><h3>Opportunities<small>click one to see those leads</small></h3>
      ${signals.length ? `<div class="grid2" style="gap:8px">${signals.map(([key, s, c]) => `
        <button class="signal" data-signal="${key}"><b>${fmt(c)}</b><div><span>${esc(s.label)}</span><small>${esc(s.hint)} · ${pct(c, n)}%</small></div><span class="go">→</span></button>`).join('')}</div>`
        : '<span class="muted">No opportunity signals in these leads.</span>'}
      ${withSite.length && !checked.length ? '<span class="muted">Turn on "Find emails &amp; socials" in the extension to check websites for these signals.</span>' : ''}
    </div>

    <div class="grid3">
      <div class="panel"><h3>Ratings</h3>${hist([
        ['None', count(list, (r) => !r.Rating)], ['< 3', count(list, (r) => r.Rating && r.Rating < 3)], ['3–3.9', count(list, (r) => r.Rating >= 3 && r.Rating < 4)],
        ['4–4.4', count(list, (r) => r.Rating >= 4 && r.Rating < 4.5)], ['4.5–4.7', count(list, (r) => r.Rating >= 4.5 && r.Rating < 4.8)], ['4.8–5', count(list, (r) => r.Rating >= 4.8)]])}</div>
      <div class="panel"><h3>Review counts</h3>${hist([
        ['0', count(list, (r) => !Number(r['Review Count']))], ['1–9', count(list, (r) => r['Review Count'] >= 1 && r['Review Count'] < 10)], ['10–49', count(list, (r) => r['Review Count'] >= 10 && r['Review Count'] < 50)],
        ['50–199', count(list, (r) => r['Review Count'] >= 50 && r['Review Count'] < 200)], ['200–999', count(list, (r) => r['Review Count'] >= 200 && r['Review Count'] < 1000)], ['1k+', count(list, (r) => r['Review Count'] >= 1000)]])}</div>
      <div class="panel"><h3>Business status</h3><div class="bars">
        ${groupBy(list, 'Business Status').map(([k, v]) => bar(k, v.length, n, k === 'Open' ? '' : k === '—' ? 'info' : 'bad')).join('')}
      </div><h3 style="margin-top:6px">Lead status</h3><div class="bars">
        ${MLS.LEAD_STATUSES.map((s) => [s, count(list, (r) => (r['Lead Status'] || 'New') === s)]).filter(([, c]) => c).map(([s, c]) => bar(s, c, n, s === 'Not Interested' ? 'bad' : s === 'New' ? 'info' : '')).join('')}
      </div></div>
    </div>

    <div class="grid2">
      <div class="panel"><h3>Top categories<small>${groupBy(list, 'Category').length} total</small></h3>${table(['Category', 'Leads', 'Email', 'Avg ★'],
        groupBy(list, 'Category').slice(0, 10).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${fmt(v.length)}</td><td class="num">${pct(count(v, (r) => r['Business Email']), v.length)}%</td><td class="num">${avg(v, 'Rating') ? avg(v, 'Rating').toFixed(1) : '—'}</td></tr>`).join(''))}</div>
      <div class="panel"><h3>Top cities<small>${groupBy(list, 'City').length} total</small></h3>${table(['City', 'Leads', 'Email', 'No website'],
        groupBy(list, 'City').slice(0, 10).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${fmt(v.length)}</td><td class="num">${pct(count(v, (r) => r['Business Email']), v.length)}%</td><td class="num">${fmt(count(v, (r) => !r['Website URL']))}</td></tr>`).join(''))}</div>
    </div>

    <div class="grid2">
      <div class="panel"><h3>By search<small>click a row to filter</small></h3>${table(['Search', 'Leads', 'Email', 'Phone', 'No site'],
        queries.map(([k, v]) => `<tr class="rowlink" data-query="${esc(k)}"><td>${esc(k)}</td><td class="num">${fmt(v.length)}</td><td class="num">${fmt(count(v, (r) => r['Business Email']))}</td><td class="num">${fmt(count(v, (r) => r.Phone))}</td><td class="num">${fmt(count(v, (r) => !r['Website URL']))}</td></tr>`).join(''))}</div>
      <div class="panel"><h3>Website builders<small>${fmt(checked.length)} sites checked</small></h3><div class="bars">
        ${checked.length ? groupBy(checked, 'Site Builder').slice(0, 10).map(([k, v]) => bar(k, v.length, checked.length, DIY.test(k) ? 'warn' : '')).join('') : '<span class="muted">No websites checked yet.</span>'}
      </div></div>
    </div>

    <div class="grid2">
      <div class="panel"><h3>Most reviewed<small>click to open</small></h3>${table(['Business', '★', 'Reviews'],
        [...list].filter((r) => Number(r['Review Count'])).sort((a, b) => b['Review Count'] - a['Review Count']).slice(0, 8)
          .map((r) => `<tr class="rowlink" data-open="${esc(r['Place ID'])}"><td>${esc(r['Company Name'])}</td><td class="num">${esc(r.Rating)}</td><td class="num">${fmt(r['Review Count'])}</td></tr>`).join('') || '<tr><td class="muted" colspan="3">No review counts (sign in to Google for these).</td></tr>')}</div>
      <div class="panel"><h3>Multi-location businesses<small>same website</small></h3>${table(['Website', 'Locations'],
        groupBy(list.filter((r) => Number(r['Same-Website Locations']) > 1), 'Domain').slice(0, 8)
          .map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${fmt(v.length)}</td></tr>`).join('') || '<tr><td class="muted" colspan="2">None — every lead has its own website.</td></tr>')}</div>
    </div>`;
};
$('reportView').addEventListener('click', (e) => {
  if (e.target.id === 'printReport') return window.print();
  const sig = e.target.closest('[data-signal]');
  if (sig) { setFilters({ signal: sig.dataset.signal }); return showTab('leads'); }
  const q = e.target.closest('[data-query]');
  if (q) { setFilters({ query: q.dataset.query }); return showTab('leads'); }
  const o = e.target.closest('[data-open]');
  if (o) return openDrawer(o.dataset.open, true);
  const go = e.target.closest('[data-go]');
  if (go) { const { chip } = JSON.parse(go.dataset.go); setFilters(CHIPS.find((c) => c.key === chip).set(true)); showTab('leads'); }
});
$('reportView').addEventListener('change', (e) => { if (e.target.id === 'reportFiltered') saveSettings({ reportFiltered: e.target.checked }); });

// ---- Global UI ---------------------------------------------------------------------------------
document.addEventListener('click', (e) => { for (const d of document.querySelectorAll('details.pop[open]')) if (!d.contains(e.target)) d.open = false; });
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (openId && !typing && (e.key === 'ArrowDown' || e.key === 'j')) { e.preventDefault(); return stepDrawer(1); }
  if (openId && !typing && (e.key === 'ArrowUp' || e.key === 'k')) { e.preventDefault(); return stepDrawer(-1); }
  if (e.key === 'Escape') { closeDrawer(); for (const d of document.querySelectorAll('details.pop[open]')) d.open = false; }
  else if (e.key === '/' && !typing) { e.preventDefault(); showTab('leads'); $('search').focus(); }
  else if (!typing && currentTab() === 'leads' && e.key === 'ArrowRight' && !$('pNext').disabled) goPage(page + 1);
  else if (!typing && currentTab() === 'leads' && e.key === 'ArrowLeft' && !$('pPrev').disabled) goPage(page - 1);
});

// ---- Sync with storage -------------------------------------------------------------------------
const render = () => {
  const unexported = leads.filter((l) => !seen.has(l['Place ID'])).length;
  $('listInfo').textContent = leads.length ? (unexported ? `${fmt(unexported)} not exported` : 'All exported') : '';
  $('seenCount').textContent = fmt(seen.size);
  $('newList').disabled = running();
  renderColumnPicker();
  renderBulk();
  renderFilters();
  renderTable();
  if (currentTab() === 'report') renderReport();
  if (openId) openDrawer(openId);
};
let renderTimer;
const load = async () => {
  let s;
  ({ leads = [], settings = {}, run = {}, queue = {}, seen: s = [] } = await store.get(['leads', 'settings', 'run', 'queue', 'seen']));
  if (!MLS.queueActive(queue, run)) queue = {};
  seen = new Set(s);
  render();
};
chrome.storage.onChanged.addListener(() => { clearTimeout(renderTimer); renderTimer = setTimeout(load, 250); });
(async () => {
  const { settings: s = {}, bulk = {}, leads: l = [] } = await store.get(['settings', 'bulk', 'leads']);
  $('max').value = s.max || 0;
  if (s.sort?.col) sort = s.sort;
  $('header').checked = s.header !== false;
  $('types').value = bulk.types || '';
  $('places').value = bulk.places || '';
  toggleBulk(!l.length);
  await load();
  showTab(currentTab());
  setInterval(renderBulk, 5000);
})();
