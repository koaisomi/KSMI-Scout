// Unit checks for clean.js. Usage: node test/clean.test.js
const assert = require('assert/strict');
const M = require('../clean.js');

// Names, categories, numbers
assert.equal(M.name("Joe's Dental 🦷 | Best Dentist in Austin"), "Joe's Dental");
assert.equal(M.name('  Smith  -  Jones Law '), 'Smith - Jones Law');
assert.equal(M.titleCase('pediatric dentist'), 'Pediatric Dentist');
assert.equal(M.int('(1,234)'), '1234');
assert.equal(M.int(''), '');
assert.equal(M.rating('4,8'), '4.8');
assert.equal(M.rating('5.0 stars'), '5.0');

// Phone
assert.equal(M.phone('Phone: +1 512-832-6395'.replace(/^Phone:\s*/, ''), 'phone:tel:+15128326395'), '+1 512-832-6395');
assert.equal(M.phone('(512) 832-6395', 'phone:tel:+15128326395'), '+15128326395');
assert.equal(M.phone('0917 123 4567', 'phone:tel:09171234567'), '0917 123 4567');

// Website
assert.equal(M.url('definedentistry.com/'), 'https://definedentistry.com');
assert.equal(M.url('https://WWW.Site.com/?utm_source=gmb&utm_medium=x'), 'https://www.site.com');
assert.equal(M.url('https://site.com/page/?id=2&fbclid=abc#top'), 'https://site.com/page?id=2');
assert.equal(M.url('https://www.google.com/url?q=https://site.com/%3Futm_source%3Dg'), 'https://site.com');
assert.equal(M.domain('https://www.site.co.uk/contact'), 'site.co.uk');
assert.equal(M.url(''), '');

// Address
const a = (s, loc) => { const o = M.address(s, loc); return [o.City, o['State/Region'], o['Postal Code'], o.Country].join('|'); };
assert.equal(a('Address: 8745 N Lamar Blvd, Austin, TX 78753, United States'), 'Austin|TX|78753|United States');
assert.equal(M.address('Address: 8745 N Lamar Blvd, Austin, TX 78753, United States').Address, '8745 N Lamar Blvd, Austin, TX 78753, United States');
assert.equal(a('10 Downing St, London SW1A 2AA, United Kingdom'), 'London||SW1A 2AA|United Kingdom');
assert.equal(a('100 Queen St W, Toronto, ON M5H 2N2, Canada'), 'Toronto|ON|M5H 2N2|Canada');
assert.equal(a('1 George St, Sydney NSW 2000, Australia'), 'Sydney|NSW|2000|Australia');
assert.equal(a('123 Rizal St, Makati City, 1200 Metro Manila, Philippines'), 'Makati City|Metro Manila|1200|Philippines');
assert.equal(a('Hauptstr. 1, 10115 Berlin, Germany'), 'Berlin||10115|Germany');
assert.equal(a('8745 N Lamar Blvd, Austin, TX 78753', 'en-US'), 'Austin|TX|78753|United States');
assert.equal(a('8745 N Lamar Blvd, Austin, TX 78753, USA'), 'Austin|TX|78753|United States');

// Emails
const html = `<a href="mailto:Info@DefineDentistry.com?subject=hi">Email</a> john@gmail.com
  <img src="logo@2x.png"> bob@example.com 1a2b3c4d5e6f7a8b9c0d1e2f@sentry.wixpress.com
  "\\u003eoffice@definedentistry.com" sales&#64;definedentistry.com`;
assert.deepEqual(M.emails(html, 'definedentistry.com'), ['info@definedentistry.com', 'office@definedentistry.com', 'sales@definedentistry.com']);
assert.deepEqual(M.emails('no emails here', 'x.com'), []);

// Socials
const s = M.socials(`
  <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
  <a href="https://www.facebook.com/DefineDentistry/">fb</a>
  <a href="https://instagram.com/definedentistry?igsh=1">ig</a>
  <a href="https://www.linkedin.com/in/someone">person</a>
  <a href="https://www.linkedin.com/company/define-dentistry/">li</a>
  <a href="https://twitter.com/intent/tweet?text=x">tweet</a>
  <a href="https://twitter.com/definedent">tw</a>
  <a href="https://www.tiktok.com/@definedent">tt</a>
  <a href="https://www.youtube.com/watch?v=abc">video</a>
  <a href="https://www.youtube.com/@definedent">yt</a>`);
assert.deepEqual(s, {
  Facebook: 'https://facebook.com/DefineDentistry',
  Instagram: 'https://instagram.com/definedentistry',
  LinkedIn: 'https://linkedin.com/company/define-dentistry',
  'X / Twitter': 'https://x.com/definedent',
  TikTok: 'https://tiktok.com/@definedent',
  YouTube: 'https://youtube.com/@definedent',
});

// Export
const row = { 'Company Name': 'Acme, "Best" Co', Phone: '+1 512-832-6395', 'Point of Contact': '=HYPERLINK("x")' };
const csv = M.toCSV([row]);
assert.ok(csv.startsWith('﻿Record ID,'));
assert.ok(csv.includes(`"Acme, ""Best"" Co"`));
assert.ok(csv.includes(`'+1 512-832-6395`));
assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
assert.equal(M.toCSV([row]).split('\r\n')[0].split(',').length, M.COLUMNS.length);
const tsv = M.toTSV([row], false);
assert.equal(tsv.split('\t').length, M.COLUMNS.length);
assert.ok(!tsv.startsWith('Record ID'));


// Business status in several languages
assert.equal(M.status('Joe Dental\nPermanently closed'), 'Permanently Closed');
assert.equal(M.status('Cerrado temporalmente'), 'Temporarily Closed');
assert.equal(M.status('Dauerhaft geschlossen'), 'Permanently Closed');
assert.equal(M.status('Abierto · Cierra a las 17:00'), 'Open');

// JSON-LD
const ld = M.jsonLd(`<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Dentist","email":"mailto:hello@smile.com",
  "sameAs":["https://www.facebook.com/smileatx","https://www.instagram.com/smileatx/"],"founder":{"@type":"Person","name":"Jane Smith"}},
  {"@type":"Person","name":"Bob Lee","jobTitle":"Office Manager"}]}</script><script type="application/ld+json">{bad json</script>`);
assert.deepEqual(ld.emails, ['hello@smile.com']);
assert.equal(ld.sameAs.length, 2);
assert.deepEqual(ld.people[0], { name: 'Jane Smith', title: 'Founder' });
assert.deepEqual(M.socials(ld.sameAs.join(' ')), { Facebook: 'https://facebook.com/smileatx', Instagram: 'https://instagram.com/smileatx' });

// Point of contact
assert.deepEqual(M.contactPerson('<p>Meet <b>Maria Lopez</b>, Owner of Lopez Plumbing</p>'), { name: 'Maria Lopez', title: 'Owner' });
assert.deepEqual(M.contactPerson('<h3>Founder &amp; CEO: David Chen</h3>'), { name: 'David Chen', title: 'Founder' });
assert.deepEqual(M.contactPerson('<h2>Dr. Sarah Kim</h2><p>is a general dentist</p>'), { name: 'Dr. Sarah Kim', title: 'Doctor' });
assert.equal(M.contactPerson('<p>Our Team, Owner operated since 1990</p>'), null);
assert.equal(M.contactPerson('<p>Call us today</p>'), null);
assert.equal(M.contactPerson('<p>Dr. Jaros Skip to content</p>'), null);
assert.deepEqual(M.contactPerson('<p>Dr. Tarek Sirage Nova Dental</p>'), { name: 'Dr. Tarek Sirage', title: 'Doctor' });
assert.equal(M.contactPerson('<p>Doctors Practice, Owner since 2001</p>'), null);
assert.deepEqual(M.contactPerson('<h2>Dr. James Song Dr. Song is a dentist</h2>'), { name: 'Dr. James Song', title: 'Doctor' });
assert.equal(M.contactPerson('<script type="application/ld+json">{"@type":"Person","name":"Austin Dental Works"}</script>'), null);
assert.deepEqual(M.contactPerson('<script type="application/ld+json">{"@type":"Person","name":"Dr. Sumit Kumar, DMD","jobTitle":"Dentist"}</script>'), { name: 'Dr. Sumit Kumar', title: 'Dentist' });

// Website health
const h = M.health({ html: '<link href="/wp-content/x.css"><script>fbq("init","1")</script><script>gtag("config","AW-123456789");gtag("config","G-ABC1234")</script>', url: 'https://x.com/', status: 200 });
assert.deepEqual(h, { 'Website Status': 'OK', 'Site Builder': 'WordPress', 'Facebook Pixel': 'Yes', 'Google Ads Tag': 'Yes', 'Google Analytics': 'Yes' });
assert.equal(M.health({ html: '<p>hi</p>', url: 'http://x.com/', status: 200 })['Website Status'], 'No HTTPS');
assert.equal(M.health({ html: '<p>hi</p>', url: 'http://x.com/', status: 200 })['Site Builder'], 'Custom/Other');
assert.equal(M.health({ status: 404, url: 'https://x.com' })['Website Status'], 'Error 404');
assert.equal(M.health({})['Website Status'], 'Down');
assert.equal(M.health({ status: 403, url: 'https://x.com' })['Website Status'], 'Blocks bots');

// Filters and chains
const L = [
  { 'Company Name': 'A', Domain: 'chain.com', 'Website URL': 'https://chain.com', Rating: '4.8', 'Review Count': '120', 'Business Email': 'a@chain.com', Phone: '+1', 'Business Status': 'Open' },
  { 'Company Name': 'B', Domain: 'chain.com', 'Website URL': 'https://chain.com', Rating: '4.2', 'Review Count': '30', 'Business Email': '', Phone: '+1', 'Business Status': 'Open' },
  { 'Company Name': 'C', Domain: '', 'Website URL': '', Rating: '3.9', 'Review Count': '5', 'Business Email': '', Phone: '', 'Business Status': 'Permanently Closed' },
];
assert.deepEqual(M.withChains(L).map((r) => r['Same-Website Locations']), ['2', '2', '']);
const names = (f) => M.applyFilters(L, f).map((r) => r['Company Name']).join('');
assert.equal(names({}), 'ABC');
assert.equal(names({ website: 'none' }), 'C');
assert.equal(names({ website: 'has', onePerWebsite: true }), 'A');
assert.equal(names({ minRating: 4.5 }), 'A');
assert.equal(names({ minReviews: 20, email: true }), 'A');
assert.equal(names({ hideClosed: true, phone: true }), 'AB');
assert.equal(names({ search: 'chain' }), 'AB');
assert.equal(M.applyFilters([{ 'Search Query': 'a' }, { 'Search Query': 'b' }], { query: 'b' }).length, 1);
assert.equal(M.filtersActive({}), false);
assert.equal(M.filtersActive({ website: 'none' }), true);
assert.equal(M.toCSV(L, ['Company Name', 'Rating']).split('\r\n')[0], '﻿Company Name,Rating');
assert.ok(!M.DEFAULT_COLUMNS.includes('Latitude') && M.COLUMNS.includes('Latitude'));

// Table views vs export columns
assert.deepEqual(M.viewColumns({}), M.VIEWS.default);
assert.equal(M.viewColumns({ viewColumns: ['Phone'] })[0], 'Company Name');
assert.deepEqual(M.exportColumns({}), M.DEFAULT_COLUMNS);
assert.deepEqual(M.exportColumns({ exportCols: 'view', viewColumns: ['Company Name', 'Socials'] }), ['Company Name', ...M.SOCIAL_COLS]);
// New list / Undo / queue (with an in-memory stand-in for chrome.storage.local)
(async () => {
  const mem = { leads: [{ 'Place ID': 'a' }, { 'Place ID': 'b' }], nextId: 152 };
  const store = { get: async (keys) => Object.fromEntries([].concat(keys).map((k) => [k, mem[k]])), set: async (o) => Object.assign(mem, o) };
  assert.equal(await M.newList(store), 2);
  assert.equal(mem.leads.length, 0);
  assert.equal(mem.nextId, 1, 'new list restarts Record IDs at GM-000001');
  assert.equal(await M.undoNewList(store), true);
  assert.equal(mem.leads.length, 2);
  assert.equal(mem.nextId, 152, 'undo restores the old counter');
  await M.newList(store);
  mem.leads = [{ 'Place ID': 'c', 'Record ID': 'GM-000001' }];
  assert.equal(await M.undoNewList(store), false, 'no undo once new leads exist');
  assert.equal(M.queueActive({ active: true, startedAt: Date.now() }, {}), true);
  assert.equal(M.queueActive({ active: true, startedAt: Date.now() - 600000 }, { updatedAt: Date.now() - 600000 }), false, 'stale queue');
  assert.equal(M.queueActive({ active: false }, { updatedAt: Date.now() }), false);
  console.log('clean.js: all checks passed');
})();

// Lead score: computed in withChains, 0-100, hot only when need + can pay + can reach line up.
{
  const score = (rows) => M.withChains(rows).map((r) => Number(r['Lead Score']));
  const busy = { Rating: '4.7', 'Review Count': '240', Phone: '+1 512 555 0100' };
  const [noSite, goodSite, closed] = score([
    { ...busy },                                                                   // no website, busy, phone
    { ...busy, Domain: 'b.com', 'Website URL': 'https://b.com', 'Website Status': 'OK', 'Business Email': 'a@b.com',
      'Google Ads Tag': 'Yes', 'Facebook Pixel': 'Yes', 'Google Analytics': 'Yes' }, // modern, marketed site
    { ...busy, 'Business Status': 'Permanently Closed' },
  ]);
  assert.ok(noSite >= M.HOT_SCORE, `busy business with no website should be hot (got ${noSite})`);
  assert.ok(goodSite < 40, `marketed modern site should be cold (got ${goodSite})`);
  assert.equal(closed, 0);
  const [a, b] = score([{ Domain: 'c.com', 'Website URL': 'https://c.com', 'Website Status': 'No HTTPS' }, { Domain: 'c.com', 'Website URL': 'https://c.com', 'Website Status': 'No HTTPS' }]);
  assert.ok(a < 25 && a === b, `chain locations get the chain penalty (got ${a})`);
  for (const s of score([{}, { Rating: '5', 'Review Count': '9999', 'Business Email': 'x@y.z', 'Point of Contact': 'Jo Ann' }])) assert.ok(s >= 0 && s <= 100);
  assert.equal(M.applyFilters([{ ...busy }, { ...busy, 'Business Status': 'Permanently Closed' }], { minScore: M.HOT_SCORE }).length, 1);
  console.log('lead score: all passed', { noSite, goodSite });
}
