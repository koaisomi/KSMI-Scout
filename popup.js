const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const MAPS = /^https:\/\/(www\.)?google\.[a-z.]+\/maps/;
const ICON = {
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  web: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
};
let tab, leads = [], settings = {}, lastState = '', lastTopId = null;
const CHECK = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>';

// Count up/down to a new number instead of jumping.
const setCount = (el, to) => {
  const from = Number(el.dataset.v ?? to);
  el.dataset.v = to;
  if (from === to) return (el.textContent = to);
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  const t0 = performance.now(), dur = 400;
  const step = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
};
// Briefly turn a button into a green confirmation, then restore it.
const flash = (btn, html, ms = 1800) => {
  if (!btn.dataset.html) btn.dataset.html = btn.innerHTML;
  btn.innerHTML = CHECK + html;
  btn.classList.add('success');
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.innerHTML = btn.dataset.html; delete btn.dataset.html; btn.classList.remove('success'); }, ms);
};
const busy = (btn, label) => { btn.dataset.html ||= btn.innerHTML; btn.innerHTML = `<span class="spinner"></span>${label}`; btn.disabled = true; };
const unbusy = (btn) => { if (btn.dataset.html && btn.querySelector('.spinner')) { btn.innerHTML = btn.dataset.html; delete btn.dataset.html; btn.disabled = false; } };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const tag = (on, icon, title) => `<span class="tag${on ? ' on' : ''}" title="${on ? title : 'No ' + title.toLowerCase()}">${ICON[icon]}</span>`;

const render = ({ leads: l = [], run = {}, seen = [], settings: st = {}, queue: rawQueue = {} }) => {
  const queue = MLS.queueActive(rawQueue, run) ? rawQueue : {};
  leads = l;
  settings = st;
  const seenSet = new Set(seen);
  const unexported = leads.filter((x) => !seenSet.has(x['Place ID'])).length;
  const allExported = leads.length > 0 && !unexported;
  const alive = ['running', 'finishing'].includes(run.state) && Date.now() - (run.updatedAt || 0) < 20000;
  const onMaps = MAPS.test(tab?.url || '');
  const max = Number(settings.max) || 0;

  setCount($('total'), leads.length);
  setCount($('withEmail'), leads.filter((x) => x['Business Email']).length);
  setCount($('withPhone'), leads.filter((x) => x.Phone).length);
  const empty = !leads.length;
  $('stats').classList.toggle('hidden', empty);
  $('exportBox').classList.toggle('hidden', empty);
  $('emptyGuide').classList.toggle('hidden', !empty || alive || (run.state === 'cleared' && Date.now() - (run.at || 0) < UNDO_MS));
  if (alive) unbusy($('start')); else unbusy($('stop'));
  $('seenCount').textContent = seen.length;

  const box = $('statusBox');
  box.className = 'status ' + (alive ? 'running' : run.state === 'done' ? 'done' : run.state === 'error' ? 'error' : '');
  const [state, detail] =
    alive && run.state === 'finishing' ? ['Finishing up', `Checking ${run.enriching || 0} more websites for emails…`]
    : alive ? [queue.active ? `Bulk search ${queue.index + 1}/${queue.items.length}` : 'Scraping', `${run.added || 0} new${run.skipped ? ` · ${run.skipped} skipped` : ''}${run.enriching ? ` · checking ${run.enriching} websites` : ''}. Keep the Maps tab open.`]
    : run.state === 'error' ? ['Something went wrong', run.error]
    : run.state === 'done' ? ['Done', `Added ${run.added} new leads${run.skipped ? `, skipped ${run.skipped} you already have` : ''}. Export them below.`]
    : run.state === 'stopped' ? ['Stopped', `Added ${run.added} new leads.`]
    : onMaps && allExported ? ['Ready', `All ${leads.length} leads are exported. Start a new list, or keep adding to this one.`]
    : onMaps && leads.length ? ['Ready', `Results are added to your list of ${leads.length} — duplicates are skipped.`]
    : onMaps ? ['Ready', 'Press Start to scroll this search and collect every result.']
    : ['Open a Google Maps search', 'Search for a business type and place, e.g. "dentist in austin tx".'];
  if (state !== lastState) { box.classList.remove('changed'); void box.offsetWidth; box.classList.add('changed'); lastState = state; }
  $('state').textContent = state;
  $('detail').textContent = detail || '';

  const q = run.query || leads[leads.length - 1]?.['Search Query'];
  $('query').textContent = q || '';
  $('query').title = q || '';
  $('query').classList.toggle('hidden', !q);

  $('bar').classList.toggle('hidden', !alive);
  $('bar').classList.toggle('indeterminate', alive && !queue.active && (!max || run.state === 'finishing'));
  $('barFill').style.width = queue.active ? `${((queue.index + (max ? Math.min(1, (run.added || 0) / max) : 0.5)) / queue.items.length) * 100}%`
    : alive && max && run.state !== 'finishing' ? `${Math.min(100, ((run.added || 0) / max) * 100)}%` : '';

  $('start').classList.toggle('hidden', alive || !onMaps);
  $('openMaps').classList.toggle('hidden', alive || onMaps);
  $('stop').classList.toggle('hidden', !alive);
  $('options').disabled = alive;
  $('resetSeen').disabled = alive || !seen.length;

  // List bar: what's in the list, how much is unexported, and New list / Undo.
  const confirming = !$('confirmBox').classList.contains('hidden') && leads.length && !alive;
  if (!confirming) $('confirmBox').classList.add('hidden');
  $('statusBox').classList.toggle('confirming', !!confirming);
  // Undo is offered for UNDO_MS after clearing, then the popup goes back to normal.
  const undoLeft = run.state === 'cleared' && !leads.length ? Math.ceil((UNDO_MS - (Date.now() - (run.at || 0))) / 1000) : 0;
  $('undoBar').classList.toggle('hidden', alive || undoLeft <= 0);
  $('undoText').textContent = `Cleared ${run.count} lead${run.count === 1 ? '' : 's'}`;
  $('undoCount').textContent = `${undoLeft}s`;
  if (undoLeft > 0 && !undoTimer) undoTimer = setInterval(refresh, 1000);
  if (undoLeft <= 0 && undoTimer) { clearInterval(undoTimer); undoTimer = null; }
  $('listbar').classList.toggle('hidden', alive || confirming || !leads.length);
  $('listInfo').innerHTML = `<b>${leads.length}</b> in list · ${unexported ? `<span class="warn">${unexported} not exported</span>` : 'all exported'}`;
  $('newList').classList.toggle('suggest', allExported);
  $('newList').dataset.mode = unexported ? 'confirm' : 'clear';
  $('confirmText').innerHTML = `<b>${unexported}</b> of ${leads.length} leads ${unexported === 1 ? "hasn't" : "haven't"} been exported. Save them as a CSV before clearing?`;

  const out = exportRows();
  const canExport = out.length && !alive;
  $('exportNote').textContent = MLS.filtersActive(settings.filters) ? `${out.length} of ${leads.length} match filters` : '';
  $('csv').disabled = $('copy').disabled = !canExport;
  $('csv').classList.toggle('primary', !!canExport);
  $('start').classList.toggle('primary', !canExport); // one green button at a time: Export once there are leads

  $('latest').classList.toggle('hidden', !leads.length);
  $('more').textContent = leads.length > 3 ? `+${leads.length - 3} more` : '';
  const top = leads[leads.length - 1]?.['Place ID'];
  const fresh = lastTopId !== null && top !== lastTopId ? new Set(leads.slice(-3).map((x) => x['Place ID']).filter((id) => !$('leadList').querySelector(`[data-id="${CSS.escape(id)}"]`))) : new Set();
  lastTopId = top ?? null;
  $('leadList').innerHTML = leads.slice(-3).reverse().map((x) => `
    <div class="lead${fresh.has(x['Place ID']) ? ' enter' : ''}" data-id="${esc(x['Place ID'])}"><div><b>${esc(x['Company Name'])}</b><small>${esc([x.Category, x.City].filter(Boolean).join(' · '))}</small></div>
      ${tag(x['Business Email'], 'mail', 'Email')}${tag(x.Phone, 'phone', 'Phone')}${tag(x['Website URL'], 'web', 'Website')}</div>`).join('');

  $('optSummary').textContent = [max ? `max ${max}` : 'no limit', settings.enrich === false ? 'no emails' : 'emails on', settings.skipSeen === false ? '' : 'skip exported'].filter(Boolean).join(' · ');
};

const refresh = async () => render(await store.get(['leads', 'run', 'seen', 'settings', 'queue']));

// Exports use the filters and columns chosen in the dashboard.
const exportRows = () => MLS.applyFilters(leads, settings.filters);
const exportCols = () => MLS.exportColumns(settings);

const saveSettings = async () => {
  const { settings: cur = {} } = await store.get('settings'); // keep dashboard filters/columns
  await store.set({ settings: { ...cur, max: Number($('max').value) || 0, enrich: $('enrich').checked, skipSeen: $('skipSeen').checked } });
};
for (const id of ['max', 'skipSeen']) $(id).addEventListener('change', saveSettings);
const confirmSiteAccess = async () => { if ($('enrich').checked && !(await MLS.askSiteAccess())) $('enrich').checked = false; };
$('enrich').addEventListener('change', async () => { await confirmSiteAccess(); await saveSettings(); });

$('start').onclick = async () => {
  await confirmSiteAccess();
  busy($('start'), 'Starting…');
  await saveSettings();
  await store.set({ undo: null });
  await store.set({ run: { state: 'running', added: 0, skipped: 0, updatedAt: Date.now() } });
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['clean.js', 'content.js'] });
  } catch (e) {
    await store.set({ run: { state: 'error', error: e.message } });
  }
};
$('stop').onclick = async () => {
  busy($('stop'), 'Stopping…');
  const { queue } = await store.get('queue');
  await store.set({ stopRequested: true, ...(queue?.active && { queue: { ...queue, active: false } }) });
};
$('openMaps').onclick = () => chrome.tabs.create({ url: 'https://www.google.com/maps' });
$('dashboard').onclick = () => chrome.tabs.create({ url: 'dashboard.html' });

// Exported place IDs are remembered so "Skip already exported" can leave them out of later runs.
const markExported = async () => {
  const { seen = [] } = await store.get('seen');
  await store.set({ seen: [...new Set([...seen, ...exportRows().map((l) => l['Place ID'])])] });
};
const slug = () => (leads[0]?.['Search Query'] || 'leads').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

$('csv').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([MLS.toCSV(exportRows(), exportCols())], { type: 'text/csv;charset=utf-8' }));
  a.download = `gmaps-leads_${slug()}_${new Date().toLocaleDateString('en-CA')}.csv`;
  a.click();
  flash($('csv'), `Saved ${exportRows().length}`);
  await markExported();
};
$('copy').onclick = async () => {
  await navigator.clipboard.writeText(MLS.toTSV(exportRows(), settings.header !== false, exportCols()));
  flash($("copy"), `Copied ${exportRows().length}`, 2400);
  await markExported();
};
$('resetSeen').onclick = () => confirm('Forget every exported lead? Future runs will scrape them again.') && store.set({ seen: [] });

// ---- New list ----------------------------------------------------------------------------------
// Searches add to the current list (duplicates skipped), so category and area runs build one list.
// "New list" starts over; the previous list is kept for one Undo.
const UNDO_MS = 30000;
let undoTimer = null;
const clearList = () => MLS.newList(store);
const showConfirm = (on) => { $('confirmBox').classList.toggle('hidden', !on); refresh(); };
$('newList').onclick = async () => ($('newList').dataset.mode === 'confirm' ? showConfirm(true) : clearList());
$('undoBtn').onclick = () => MLS.undoNewList(store);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('confirmBox').classList.contains('hidden')) { e.preventDefault(); showConfirm(false); } });
$('exportNew').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([MLS.toCSV(leads, exportCols())], { type: 'text/csv;charset=utf-8' }));
  a.download = `gmaps-leads_${slug()}_${new Date().toLocaleDateString('en-CA')}.csv`;
  a.click();
  const { seen = [] } = await store.get('seen');
  await store.set({ seen: [...new Set([...seen, ...leads.map((l) => l['Place ID'])])] });
  await clearList();
  showConfirm(false);
};
$('discardNew').onclick = async () => { await clearList(); showConfirm(false); };
$('cancelNew').onclick = () => showConfirm(false);

// ---- This business (single-place deep read: profile, About, reviews) ------------------------------
// place.js runs in the Maps tab and writes to storage, so it keeps going if this popup closes.
const PLACE_URL = /\/maps\/place\//;
let place = null;
const renderPlace = async () => {
  const { place: p, placeStatus: st = {}, placeOpts: o = {} } = await store.get(['place', 'placeStatus', 'placeOpts']);
  place = p || null;
  const onPlace = PLACE_URL.test(tab?.url || '');
  $('placeBox').classList.toggle('hidden', !onPlace && !place);
  $('placeLimit').value = o.limit || '10';
  $('placeSort').value = o.sort || 'relevant';
  const loading = st.state === 'loading';
  $('placeGet').disabled = loading || !onPlace;
  $('placeGet').textContent = loading ? 'Reading…' : place ? 'Get info again' : 'Get info + reviews';
  $('placeStatus').textContent = loading || st.state === 'error' ? st.msg : place ? `${place.reviews.length} reviews read · ${place.website ? 'has website' : 'no website'}` : '';
  $('placeStatus').className = `place-status ${st.state || ''}`;
  $('placeName').textContent = place?.name || '';
  $('placeActions').classList.toggle('hidden', !place || loading);
};
const savePlaceOpts = () => store.set({ placeOpts: { limit: $('placeLimit').value, sort: $('placeSort').value } });
$('placeLimit').onchange = $('placeSort').onchange = savePlaceOpts;
$('placeGet').onclick = async () => {
  await savePlaceOpts();
  await store.set({ placeStatus: { state: 'loading', msg: 'Reading profile…' } });
  chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['place.js'] })
    .catch((e) => store.set({ placeStatus: { state: 'error', msg: e.message } }));
};
$('placeSave').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([FMT.toMarkdown(place)], { type: 'text/markdown;charset=utf-8' }));
  a.download = `${FMT.slug(place.name)}.md`;
  a.click();
  flash($('placeSave'), 'Saved');
};
$('placeCopy').onclick = async () => {
  await navigator.clipboard.writeText(FMT.toPrompt(place));
  flash($('placeCopy'), 'Copied');
};

chrome.storage.onChanged.addListener(refresh);
chrome.storage.onChanged.addListener((c) => (c.place || c.placeStatus) && renderPlace());
(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { settings = {} } = await store.get('settings');
  $('max').value = settings.max || 0;
  $('enrich').checked = settings.enrich !== false;
  $('skipSeen').checked = settings.skipSeen !== false;
  refresh();
  renderPlace();
  setInterval(refresh, 5000); // notices a run whose tab was closed or navigated away
})();
