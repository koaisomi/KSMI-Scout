// Builds the lead file (Markdown) and the cold-email prompt. Shared by popup.js, dashboard.js and test/format.test.js.
// Wrapped in FMT so its helpers don't clash with popup.js/dashboard.js globals (classic scripts share one scope).
const FMT = (() => {

// Edit once: who is sending the email. Brackets stay as placeholders the AI must keep.
const SENDER = {
  name: '[YOUR NAME]',
  offer: '[YOUR OFFER, e.g. a mobile-friendly website with online booking, live in 7 days]',
  proof: '[ONE RESULT OR PORTFOLIO LINK]',
};

const line = (k, v) => (v ? `- **${k}:** ${v}\n` : '');
const stars = n => (n ? '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n)) : '');
const slug = s => (s || 'business').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const websiteText = d => d.website || 'None listed on Google Maps';
const claimText = d => (d.claimed ? 'Claimed' : 'Unclaimed (shows "Claim this business")');

function toMarkdown(d) {
  let md = `# ${d.name}\n\n`;
  md += `> Scraped from Google Maps on ${new Date(d.scrapedAt).toLocaleString()}\n\n## Business\n`;
  md += line('Category', d.category) + line('Rating', d.rating && `${d.rating} ${stars(d.rating)} (${d.reviewCount} reviews)`);
  md += line('Status', d.openStatus) + line('Price', [d.price, d.pricePerPerson].filter(Boolean).join(' · ')) + line('Services', d.services);
  md += line('Address', d.address) + line('Located in', d.locatedIn) + line('Phone', d.phone) + line('Website', websiteText(d)) + line('Google profile', claimText(d));
  md += line('Plus code', d.plusCode) + line('Photos on profile', d.photos) + line('Coordinates', d.lat && `${d.lat}, ${d.lng}`) + line('Maps link', d.url) + line('Cover photo', d.image);
  if (d.links.length) md += `\n## Other links\n${d.links.map(l => `- ${l}`).join('\n')}\n`;
  if (d.details?.length) md += `\n## Profile details (as shown on Maps)\n${d.details.map(l => `- ${l}`).join('\n')}\n`;
  if (d.hours.length) md += `\n## Hours\n${d.hours.map(h => `- ${h}`).join('\n')}\n`;
  for (const s of d.about) md += `\n## ${s.title}\n${s.items.map(i => `- ${i}`).join('\n')}\n`;
  if (d.histogram.length) md += `\n## Rating breakdown\n${d.histogram.map(h => `- ${h}`).join('\n')}\n`;
  if (d.topics.length) md += `\n## Review topics\n${d.topics.map(t => `- ${t}`).join('\n')}\n`;
  md += `\n## Reviews (${d.reviews.length} of ${d.reviewCount}, sorted by ${d.reviewSort || 'relevant'})\n`;
  if (d.reviewNote) md += `\n_${d.reviewNote}_\n`;
  for (const r of d.reviews) {
    md += `\n### ${r.author} · ${stars(r.stars)} · ${r.date}\n`;
    if (r.authorInfo) md += `_${r.authorInfo}_\n\n`;
    md += `${r.text || '_(rating only, no text)_'}\n`;
    if (r.ownerReply) md += `\n> **Owner reply:** ${r.ownerReply}\n`;
  }
  return md;
}

function toPrompt(d) {
  const cut = s => (s.length > 300 ? s.slice(0, 300) + '…' : s);
  const withText = d.reviews.filter(r => r.text);
  const praise = withText.filter(r => r.stars >= 4).sort((a, b) => b.text.length - a.text.length).slice(0, 6);
  const pain = withText.filter(r => r.stars && r.stars <= 3).slice(0, 2);
  const quote = r => `- (${r.stars}★, ${r.date}) "${cut(r.text)}"`;

  return `You are an expert cold-email copywriter for local businesses. Write a cold outreach email to the business below. I sell websites to local businesses that do not have one.

## Sender (me)
- Name: ${SENDER.name}
- Offer: ${SENDER.offer}
- Proof: ${SENDER.proof}

## Target business (from its Google Maps profile)
- Name: ${d.name}
- Category: ${d.category || 'unknown'}
- Location: ${d.address || 'unknown'}
- Phone: ${d.phone || 'unknown'}
- Rating: ${d.rating ? `${d.rating}/5 from ${d.reviewCount} reviews` : 'no reviews yet'}
- Website: ${websiteText(d)}
- Google profile: ${claimText(d)}
- Hours: ${d.hours.join('; ') || 'not listed'}
${d.price || d.pricePerPerson ? `- Price: ${[d.price, d.pricePerPerson].filter(Boolean).join(' · ')}\n` : ''}${d.services ? `- Services: ${d.services}\n` : ''}${d.locatedIn ? `- Located in: ${d.locatedIn}\n` : ''}${d.photos ? `- Photos on profile: ${d.photos}\n` : ''}${d.about?.length ? `- Profile attributes: ${d.about.map(s => `${s.title}: ${s.items.join(', ')}`).join(' | ')}\n` : ''}${d.topics.length ? `- What reviewers mention most: ${d.topics.map(t => t.replace(/, mentioned in (\d+) reviews?/, ' ($1)')).join(', ')}\n` : ''}
## What customers say
${praise.map(quote).join('\n') || '- (no written praise found)'}
${pain.length ? `\nComplaints (do not quote these in the email; use them only to understand the business):\n${pain.map(quote).join('\n')}\n` : ''}
## Instructions
1. Open with one specific, true detail from the reviews or profile, so the owner sees I looked.
2. Name the gap: people find and rate them on Google Maps, but there is no website to show services, prices and booking. ${d.website ? 'They already list a website, so pivot to improving it instead.' : ''}
3. Give one clear benefit that fits a ${d.category || 'local business'}.
4. End with a soft yes/no question, e.g. offer a free mock-up homepage.
5. Under 120 words. Plain text. No hype, no emojis, no "I hope this email finds you well".
6. Use only the facts above. Do not invent numbers, names or results. Keep any [BRACKETS] as placeholders.
7. Greet the owner by name only if a name clearly belongs to the owner or doctor in the reviews (e.g. "Dr. ..."). Otherwise use a neutral greeting.
8. Match the local tone of the address's country; keep the English simple.

## Output
- 3 subject lines (max 6 words each)
- The email
- 1 follow-up email for day 3 (under 60 words)`;
}

// A bulk-scraped lead (dashboard row, keys like 'Company Name') has no reviews or About data.
// Map it into the shape toPrompt() reads so the dashboard can copy a prompt for any lead.
function fromLead(r) {
  const v = k => String(r[k] ?? '').trim();
  const list = k => v(k).split(/;\s*/).filter(Boolean);
  // Site facts the bulk lookup found: real pitch angles the one-business reader never had.
  const site = [
    v('Website Status') && v('Website Status') !== 'OK' && `Website status: ${v('Website Status')}`,
    v('Site Builder') && `Built with: ${v('Site Builder')}`,
    v('Google Analytics') === 'No' && 'No Google Analytics',
    v('Google Ads Tag') === 'No' && 'No Google Ads tag',
    v('Facebook Pixel') === 'No' && 'No Facebook Pixel',
  ].filter(Boolean);
  const socials = ['Facebook', 'Instagram', 'LinkedIn', 'X / Twitter', 'TikTok', 'YouTube'].filter(k => v(k));
  const contact = [v('Point of Contact'), v('Contact Title')].filter(Boolean).join(', ');
  const about = [
    site.length && { title: 'Website check', items: site },
    { title: 'Social profiles', items: socials.length ? socials : ['None found'] },
    contact && { title: 'Point of contact (from their website)', items: [contact] },
    v('Business Email') && { title: 'Email found', items: [v('Business Email')] },
  ].filter(Boolean);
  return {
    name: v('Company Name'), category: v('Category'), address: v('Address'), phone: v('Phone'),
    rating: Number(v('Rating')) || null, reviewCount: Number(v('Review Count').replace(/\D/g, '')) || 0,
    website: v('Website URL'),
    claimed: true, // unknown for bulk leads; true so the prompt never pitches a false "unclaimed profile"
    hours: list('Opening Hours'), openStatus: v('Business Status'),
    about, reviews: [], topics: [], histogram: [], links: [], details: [],
    url: v('Google Maps URL'), lat: v('Latitude'), lng: v('Longitude'),
    scrapedAt: v('Scraped At') || new Date().toISOString(),
  };
}

return { SENDER, toMarkdown, toPrompt, fromLead, slug };
})();
if (typeof module !== 'undefined') module.exports = FMT;
