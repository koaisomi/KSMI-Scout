// Run: node format.test.js
const assert = require('assert');
const { toMarkdown, toPrompt, slug } = require('../format.js');

const d = {
  name: 'Harbor View Veterinary Clinic and Wellness Center', category: 'Veterinarian', rating: 4.5, reviewCount: 104,
  address: '123 Bay Road, Springfield', phone: '(555) 010 1230', website: '',
  plusCode: '', claimed: false, hours: ['Tuesday, 9 AM to 5 PM'], links: [], image: '', lat: '39.78', lng: '-89.65',
  url: 'https://www.google.com/maps/place/x', about: [{ title: 'Accessibility', items: ['Has wheelchair accessible entrance'] }],
  histogram: ['5 stars, 80 reviews'], topics: ['polite doctor, mentioned in 3 reviews'], scrapedAt: '2026-10-27T01:20:39.739Z',
  reviews: [
    { author: 'Sam', authorInfo: 'Local Guide', stars: 5, date: '5 years ago', text: 'Dr. Kim is kind. Clinic is clean.', ownerReply: 'Thank you!' },
    { author: 'Jo', authorInfo: '', stars: 1, date: '3 years ago', text: 'Long wait.', ownerReply: '' },
    { author: 'Lee', authorInfo: '', stars: 4, date: '1 year ago', text: '', ownerReply: '' },
  ],
};

Object.assign(d, { price: '$1–500', pricePerPerson: '$1–500 per person · Reported by 16 people', services: 'Dine-in · Takeout · Delivery',
  locatedIn: 'Springfield Town Center', openStatus: 'Open · Closes 9 PM', photos: 233, details: ['Menu · facebook.com'] });

const md = toMarkdown(d);
assert(md.includes('**Price:** $1–500 · $1–500 per person') && md.includes('**Services:** Dine-in') && md.includes('**Located in:** Springfield Town Center'));
assert(md.includes('## Profile details (as shown on Maps)\n- Menu · facebook.com'));
assert(md.startsWith('# Harbor View Veterinary Clinic'));
assert(md.includes('**Website:** None listed on Google Maps'));
assert(md.includes('Unclaimed'));
assert(md.includes('## Accessibility') && md.includes('## Reviews (3 of 104, sorted by relevant)'));
assert(toMarkdown({ ...d, reviewSort: 'lowest', reviewNote: 'Sort menu not found.' }).includes('sorted by lowest)\n\n_Sort menu not found._'));
assert(md.includes('> **Owner reply:** Thank you!'));
assert(md.includes('_(rating only, no text)_'));

const p = toPrompt(d);
assert(p.includes('"Dr. Kim is kind. Clinic is clean."'));
assert(p.includes('Complaints') && p.includes('Long wait.'));
assert(p.includes('polite doctor (3)'));
assert(p.includes('- Services: Dine-in · Takeout · Delivery') && p.includes('- Profile attributes: Accessibility: Has wheelchair'));
assert(!p.includes('pivot to improving'));
assert(toPrompt({ ...d, website: 'https://x.com', topics: [], reviews: [] }).includes('pivot to improving'));

assert.strictEqual(slug('Harbor View Veterinary Clinic & Wellness!'), 'harbor-view-veterinary-clinic-wellness');
console.log('format.test.js: all passed');

// fromLead: a bulk lead row must turn into a prompt without crashing, and use the website-check facts.
{
  const { fromLead, toPrompt, toMarkdown } = require('../format.js');
  const lead = { 'Company Name': 'Smile ATX', Category: 'Dentist', Rating: '4.8', 'Review Count': '1,204', Phone: '+1 512 555 0100',
    'Website URL': 'http://smileatx.com', 'Website Status': 'No HTTPS', 'Google Analytics': 'No', 'Opening Hours': 'Monday: 9 AM–5 PM; Tuesday: 9 AM–5 PM',
    Facebook: 'https://facebook.com/smileatx', 'Point of Contact': 'Jane Smith', 'Contact Title': 'Owner' };
  const d = fromLead(lead);
  assert.equal(d.reviewCount, 1204);
  assert.deepEqual(d.hours, ['Monday: 9 AM–5 PM', 'Tuesday: 9 AM–5 PM']);
  const p = toPrompt(d);
  for (const s of ['Smile ATX', 'No HTTPS', 'No Google Analytics', 'Jane Smith, Owner', 'Facebook', 'pivot to improving it']) assert.ok(p.includes(s), s);
  assert.ok(!p.includes('Unclaimed'));
  assert.ok(toMarkdown(d).includes('# Smile ATX'));
  const bare = toPrompt(fromLead({ 'Company Name': 'X' })); // empty row: no crash, no-website pitch
  assert.ok(bare.includes('None listed on Google Maps'));
  console.log('fromLead: all passed');
}
