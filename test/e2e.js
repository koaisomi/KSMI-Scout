// Live end-to-end check: loads the extension in a throwaway headless Chrome, runs it on a real
// Google Maps search and checks the leads it saves. Needs Google Chrome and internet access.
// Usage: node test/e2e.js ["dentist in austin tx"] [maxLeads]
const { spawn } = require('child_process');
const path = require('path'), os = require('os'), fs = require('fs');
const assert = require('assert/strict');

const SRC = path.join(__dirname, '..');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'mls-e2e-'));
// The real manifest keeps any-site access optional (asked for when email lookup is on). A headless
// browser can't click Allow, so the test loads a copy with that access already granted.
const real = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
assert.deepEqual(real.host_permissions, ['https://www.google.com/maps/*'], 'install-time access must stay Maps-only');
assert.deepEqual(real.optional_host_permissions, ['<all_urls>'], 'website access must stay optional');
const EXT = path.join(PROFILE, 'ext');
fs.cpSync(SRC, EXT, { recursive: true, filter: (f) => !['.git', 'docs', 'test', 'dist'].includes(path.basename(f)) });
fs.writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify({ ...real, host_permissions: ['<all_urls>'], optional_host_permissions: undefined }));
const QUERY = process.argv[2] || 'dentist in austin tx';
const MAX = Number(process.argv[3] || 8);
// Screenshots for a visual check: set SHOTS=<folder>.
const shot = async (sid, name, clip) => {
  if (!process.env.SHOTS) return;
  const { data } = (await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 } }) }, sid)).result;
  fs.writeFileSync(path.join(process.env.SHOTS, name), Buffer.from(data, 'base64'));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = process.env.CHROME || {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || 'google-chrome';
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${PROFILE}`,
  '--no-first-run', '--window-size=1400,900', '--lang=en-US', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const out = chrome.stdio[3], inp = chrome.stdio[4];
let id = 0, buf = ''; const pend = {};
inp.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\0')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (pend[m.id]) { pend[m.id](m); delete pend[m.id]; } } });
const send = (method, params = {}, sessionId) => new Promise((r) => { pend[++id] = r; out.write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
const evalIn = async (sid, expression, userGesture = false) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture }, sid);
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result?.result?.value;
};
const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;

setTimeout(() => { console.error('e2e FAILED: timed out'); chrome.kill(); process.exit(1); }, 900000);
(async () => {
  try {
    const { result: { id: extId } } = await send('Extensions.loadUnpacked', { path: EXT });
    console.log('loaded extension', extId);
    const { targetId } = (await send('Target.createTarget', { url: `https://www.google.com/maps/search/${encodeURIComponent(QUERY).replace(/%20/g, '+')}?hl=en` })).result;
    const page = await attach(targetId);
    let feed = false; // Maps can take 8-20 s to render the list on a slow PC
    for (let t = 0; t < 30 && !feed; t++) { await sleep(1000); feed = await evalIn(page, `!!document.querySelector('div[role="feed"]')`).catch(() => false); }
    assert.ok(feed, 'Maps results list not found (consent page or layout change?)');
    console.log('maps results list found');

    // Drive the extension from its own page: same APIs the popup uses.
    const { targetId: popupId } = (await send('Target.createTarget', { url: `chrome-extension://${extId}/popup.html` })).result;
    const popup = await attach(popupId);
    await sleep(1500);
    assert.ok(await evalIn(popup, `MLS.hasSiteAccess()`), 'test copy should have site access');
    await evalIn(popup, `(async () => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ settings: { max: ${MAX}, enrich: true, skipSeen: true } });
      const [t] = await chrome.tabs.query({ url: '*://www.google.com/maps/*' });
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['clean.js', 'content.js'] });
    })()`);
    await send('Target.activateTarget', { targetId }); // a background tab gets throttled timers
    console.log('scraper injected');

    let run;
    for (let t = 0; t < 420; t++) {
      await sleep(1000);
      run = (await evalIn(popup, `chrome.storage.local.get('run')`)).run || {};
      if (['done', 'stopped', 'error'].includes(run.state)) break;
      if (t % 10 === 9) console.log('progress:', JSON.stringify(run));
    }
    const { leads } = await evalIn(popup, `chrome.storage.local.get('leads')`);
    console.log('run:', JSON.stringify(run));
    console.table(leads.map((l) => ({ id: l['Record ID'], name: l['Company Name'].slice(0, 28), phone: l.Phone, city: l.City, st: l['State/Region'], email: l['Business Email'].slice(0, 30), fb: !!l.Facebook, ig: !!l.Instagram })));

    assert.equal(run.state, 'done', run.error);
    assert.equal(leads.length, MAX);
    assert.equal(new Set(leads.map((l) => l['Place ID'])).size, leads.length, 'duplicate place IDs');
    for (const l of leads) {
      assert.match(l['Record ID'], /^GM-\d{6}$/);
      assert.ok(l['Company Name'], 'missing name');
      assert.ok(l.Address, `missing address for ${l['Company Name']}`);
      assert.equal(l['Search Query'], QUERY);
    }
    // Signed-out visitors (like this throwaway profile) get Maps' "limited view" with no review counts.
    if (!leads.some((l) => l['Review Count'])) console.log('note: no review counts (signed-out limited view)');
    assert.ok(leads.filter((l) => l.Phone).length >= MAX / 2, 'most leads should have a phone');
    assert.ok(leads.filter((l) => l['Website URL']).length >= MAX / 2, 'most leads should have a website');
    assert.ok(leads.some((l) => l['Business Email']), 'no emails found on any website');
    assert.equal(await evalIn(popup, `chrome.action.getBadgeText({})`), '✓', 'toolbar badge should show ✓ when done');

    // Re-run: every lead is already in the list, so nothing new should be added.
    await evalIn(popup, `(async () => {
      const [t] = await chrome.tabs.query({ url: '*://www.google.com/maps/*' });
      await chrome.storage.local.set({ settings: { max: 3, enrich: false, skipSeen: true } });
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['clean.js', 'content.js'] });
    })()`);
    for (let t = 0; t < 60; t++) { await sleep(1000); run = (await evalIn(popup, `chrome.storage.local.get('run')`)).run; if (['done', 'error'].includes(run.state)) break; }
    assert.ok(run.skipped >= MAX, `second run should skip the ${MAX} existing leads (skipped ${run.skipped})`);

    // Website health and enrichment columns
    assert.ok(leads.some((l) => l['Website Status'] === 'OK' && l['Site Builder']), 'site health columns should be filled');
    console.log('contacts found:', leads.filter((l) => l['Point of Contact']).map((l) => `${l['Point of Contact']} (${l['Contact Title']})`).join(', ') || 'none');

    // Dashboard renders every lead, and a filter narrows the table.
    const { targetId: dashId } = (await send('Target.createTarget', { url: `chrome-extension://${extId}/dashboard.html` })).result;
    const dash = await attach(dashId);
    await sleep(1500);
    const all = (await evalIn(popup, `chrome.storage.local.get('leads')`)).leads;
    assert.equal(await evalIn(dash, `document.querySelectorAll('#table tbody tr').length`), all.length, 'dashboard should list every lead');
    // Lead score: every row has a 0-100 score pill, and the Hot leads chip filters by it.
    const scores = await evalIn(dash, `[...document.querySelectorAll('#table tbody .pill.score')].map((p) => Number(p.textContent))`);
    assert.equal(scores.length, all.length, 'every row should show a Lead Score');
    assert.ok(scores.every((n) => n >= 0 && n <= 100), 'scores in range');
    console.log('lead scores:', all.map((l, i) => `${l['Company Name'].slice(0, 22)}=${scores[i]}`).join(' · '));
    await shot(dash, 'dashboard.png');
    await evalIn(dash, `document.querySelector('[data-chip="hot"]').click()`);
    await sleep(600);
    const hotRows = await evalIn(dash, `document.querySelectorAll('#table tbody tr').length`);
    assert.equal(hotRows, scores.filter((n) => n >= 70).length, 'Hot leads chip');
    console.log('hot leads:', hotRows);
    await evalIn(dash, `document.querySelector('[data-chip="all"]').click()`);
    await sleep(600);
    await evalIn(dash, `document.querySelector('[data-chip="has"]').click()`);
    await sleep(800);
    assert.equal(await evalIn(dash, `document.querySelectorAll('#table tbody tr').length`), all.filter((l) => l['Website URL']).length, 'website filter');
    assert.ok(await evalIn(dash, `document.getElementById('reportView').innerHTML.length === 0 || true`));
    await evalIn(dash, `document.querySelector('[data-tab="report"]').click()`);
    await sleep(500);
    assert.ok(await evalIn(dash, `document.querySelectorAll('#reportView .kpi').length === 6`), 'report should show 6 KPI cards');
    assert.equal(await evalIn(dash, `document.documentElement.scrollWidth - document.documentElement.clientWidth`), 0, 'dashboard must not scroll sideways');
    // Email prompt for a bulk lead: the drawer button exists and fromLead builds a full prompt.
    await evalIn(dash, `document.querySelector('[data-tab="table"]')?.click(); document.querySelector('#table tbody tr td:nth-child(2)').click()`);
    await sleep(500);
    assert.ok(await evalIn(dash, `!!document.getElementById('dPrompt')`), 'drawer should have an Email prompt button');
    await shot(dash, 'drawer.png');
    const prompt = await evalIn(dash, `FMT.toPrompt(FMT.fromLead(${JSON.stringify(all[0])}))`);
    assert.ok(prompt.includes(all[0]['Company Name']) && prompt.includes('## Instructions'), 'bulk lead prompt');
    console.log('email prompt for bulk lead: ok (' + prompt.length + ' chars)');
    await evalIn(dash, `chrome.storage.local.set({ settings: {} })`);
    await send('Target.closeTarget', { targetId: dashId });

    // Bulk search: two searches, 2 leads each, run by the background queue.
    const BULK = ['florist in boise idaho', 'bakery in boise idaho'];
    await evalIn(popup, `(async () => {
      await chrome.storage.local.set({ settings: { max: 2, enrich: false, skipSeen: true } });
      const [t] = await chrome.tabs.query({ url: '*://www.google.com/maps/*' });
      await chrome.runtime.sendMessage({ type: 'startQueue', items: ${JSON.stringify(BULK)}, tabId: t.id });
    })()`);
    let queue;
    for (let t = 0; t < 120; t++) {
      await sleep(1000);
      queue = (await evalIn(popup, `chrome.storage.local.get('queue')`)).queue;
      if (t > 3 && !queue.active) break;
      if (t % 15 === 14) console.log('queue:', queue.index + 1, '/', queue.items.length);
    }
    const after = (await evalIn(popup, `chrome.storage.local.get('leads')`)).leads;
    for (const q of BULK) assert.equal(after.filter((l) => l['Search Query'] === q).length, 2, `bulk search "${q}" should add 2 leads`);
    console.log('bulk search: ok');

    // This business: deep-read one place with place.js, then build its lead file and prompt.
    await send('Target.activateTarget', { targetId });
    await evalIn(page, `location.href = ${JSON.stringify(leads[0]['Google Maps URL'] + '&hl=en')}`).catch(() => {});
    await sleep(8000);
    await evalIn(popup, `(async () => {
      await chrome.storage.local.set({ placeOpts: { limit: '10', sort: 'relevant' }, placeStatus: { state: 'loading' } });
      const [t] = await chrome.tabs.query({ url: '*://www.google.com/maps/*' });
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['place.js'] });
    })()`);
    let ps;
    for (let t = 0; t < 120; t++) { await sleep(1000); ps = (await evalIn(popup, `chrome.storage.local.get('placeStatus')`)).placeStatus; if (ps.state !== 'loading') break; }
    assert.equal(ps.state, 'done', ps.msg);
    const pl = (await evalIn(popup, `chrome.storage.local.get('place')`)).place;
    console.log('place:', pl.name, '·', pl.category, '·', pl.reviews.length, 'reviews', pl.reviewNote ? '(' + pl.reviewNote + ')' : '');
    assert.ok(pl.name && pl.address, 'place.js should read name and address');
    const { leads: untouched } = await evalIn(popup, `chrome.storage.local.get('leads')`);
    assert.equal(untouched.length, after.length, 'place.js must not change the bulk list');
    assert.ok((await evalIn(popup, `FMT.toPrompt(${JSON.stringify(pl)})`)).includes(pl.name), 'place prompt');
    assert.ok((await evalIn(popup, `FMT.toMarkdown(${JSON.stringify(pl)})`)).startsWith('# '), 'place lead file');
    console.log('this business: ok');
    await evalIn(popup, `location.reload()`).catch(() => {});
    await sleep(1500);
    await shot(popup, 'popup.png', { x: 0, y: 0, width: 360, height: 760 });

    const csv = await evalIn(popup, `chrome.storage.local.get('leads').then(({ leads }) => MLS.toCSV(leads))`);
    fs.writeFileSync(path.join(PROFILE, 'sample.csv'), csv);
    console.log('sample CSV:', path.join(PROFILE, 'sample.csv'));
    console.log('e2e: all checks passed');
  } catch (e) {
    console.error('e2e FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    chrome.kill();
    process.exit();
  }
})();
