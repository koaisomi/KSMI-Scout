<div align="center">

<img src="icons/icon-128.png" width="96" height="96" alt="KSMI Scout icon">

# KSMI Scout

**A free Chrome extension that turns Google Maps searches into a clean, scored lead list. It finds emails, social profiles and the owner on each business website, checks the website's health, scores every lead from 0 to 100, and writes a ready cold-email prompt you can paste into any AI.**

[![License: MIT](https://img.shields.io/badge/License-MIT-FFB162.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/koaisomi/KSMI-Scout?color=FFB162)](https://github.com/koaisomi/KSMI-Scout/releases/latest)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-2C3B4D)

<img src="docs/screenshots/popup.gif" width="300" alt="KSMI Scout popup opening, each block rising in turn">

</div>

## Why I built it

I sell websites to local businesses. The slow part was never the pitch. It was finding out who needs a site, who can pay for one, and how to reach them. KSMI Scout does that research for me: it scrapes a Maps search, visits each business website, and ranks the list so I call the best leads first.

No account, no sign-in, no server. Everything stays in your browser until you export it.

## Features

| | |
|---|---|
| **Lead Score** | Every lead gets a score from 0 to 100: does it need a website, can it pay, can you reach it. **Hot leads** (70+) are one click away |
| **Cold-email prompt** | One click copies a prompt with the business facts, its website problems and its best reviews. Paste it into ChatGPT, Claude or Gemini |
| **This business** | Open one business on Maps and read it in depth: profile, About tab and up to 20 reviews, saved as a Markdown lead file |
| **Auto-scroll** | Scrolls the Maps results and opens every listing, with human-like pacing |
| **Bulk search** | Business types × locations (3 × 4 = 12 searches) run one after another |
| **Emails & socials** | Visits each website, its contact page and its structured data for emails, Facebook, Instagram, LinkedIn, X, TikTok and YouTube |
| **Point of contact** | Finds the owner, founder or doctor from structured data and about/team pages |
| **Website health** | Site down, no HTTPS, blocks bots, site builder (WordPress, Wix…), Facebook Pixel, Google Ads tag, Google Analytics |
| **Clean data** | Trimmed names, international phone numbers, tracking-free URLs, split addresses, no duplicates (by Google Place ID) |
| **Dashboard & report** | Search, quick filters with counts, sortable table, lead details, lead status, and a printable report |
| **Export** | UTF-8 CSV or one-click copy for Google Sheets. Formula-safe: values starting with `=`, `+`, `-` or `@` can't run as formulas |

## Install

**From a release (recommended)**

1. Download `ksmi-scout-v*.zip` from the [latest release](https://github.com/koaisomi/KSMI-Scout/releases/latest) and unzip it. You get a `ksmi-scout` folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `ksmi-scout` folder.
4. Pin the extension from the puzzle-piece menu.

Updating? Replace the folder with the new one, then click reload on the extension's card. Your leads stay.

**From source**

```bash
git clone https://github.com/koaisomi/KSMI-Scout.git
```

Then load the cloned folder with **Load unpacked**.

Works in Chrome, Edge, Brave and other Chromium browsers.

**Permissions.** At install, KSMI Scout can only touch `google.com/maps`. Finding emails means visiting each business website, so the first time you start a scrape with **Find emails & socials** on, Chrome asks for access to all websites. Say no and it still scrapes Maps, just without emails, socials and website checks.

## How to use

**One search**

1. Go to [google.com/maps](https://www.google.com/maps) and search for a business type and place, e.g. `dentist in austin tx`.
2. Click the extension icon and press **Start scraping**. Keep the Maps tab open. You can close the popup.
3. When it says **Done**, press **Download CSV** or **Copy for Sheets**.

**Many searches.** Open the **Dashboard → Bulk search**, list business types and locations (one per line), and press **Run search**.

**One business in depth.** Open a business on Maps, click the extension icon, and use **This business → Get info + reviews**. Then **Save lead file** or **Copy email prompt**.

**Before you send emails,** open `format.js` and fill in `SENDER` (your name, your offer, one result or portfolio link), then reload the extension. The prompt keeps anything in `[BRACKETS]` as a placeholder.

Tips:

- Be signed in to Google. Signed-out visitors get Maps' limited view, which hides review counts, and review counts are part of the score.
- Maps shows about 120 results per search. For more, use bulk search with smaller areas (neighbourhoods, ZIP codes).

### Dashboard

<img src="docs/screenshots/dashboard.png" alt="Dashboard with Lead Score column">

Click a row for every detail, set the lead status, copy any field, or copy an email prompt for that lead. The panel slides in from the right, ↑ / ↓ step through leads, and it slides back out when you close it.

<img src="docs/screenshots/drawer.gif" alt="Lead details sliding in, stepping to the next lead, and sliding out">

### Hot leads

<img src="docs/screenshots/hot-leads.png" alt="Hot leads filter">

### Report

<img src="docs/screenshots/report.gif" alt="Switching to the Report tab: the tab bar slides over and the cards rise in">

Motion is built on the [BrewedOps Motion Library](https://brewedops.cloud/motionlibrary/): one spring curve, cards that rise in 22 ms apart, and sheets that leave the way they came in. If your system asks for less motion, it all becomes short fades.

## How the Lead Score works

The score answers one question: how likely is this business to buy a website from me? It's the sum of four parts, kept between 0 and 100.

| Part | Points | Rule |
|---|---|---|
| Need | 0–40 | No website 40 · site down or erroring 35 · no HTTPS 25 · blocks bots 10 · working site 5 |
| Can pay | 0–30 | 4.5★ and up 10 (4★ and up 6), plus up to 20 for reviews (counts up to 200) |
| Can reach | 0–25 | Email found 15 (only a phone: 10), plus 10 for a named contact person |
| Minus | | Runs 2+ of Ads tag, Pixel, Analytics −15 (one: −5) · chain with shared website −20 · temporarily closed −20 · permanently closed = 0 |

70 and up is **hot**. The score is calculated each time the list is shown, never stored, so if you change the weights in `leadScore()` in `clean.js`, every lead you already have is re-scored. Sell something other than websites? Change the **Need** part to match your offer.

## Columns

Each lead has: Record ID, Scraped At, Search Query, Category, Company Name, **Lead Score**, Business Status, Rating, Review Count, Phone, Business Email, Website URL, Domain, Address, City, State/Region, Postal Code, Country, Latitude, Longitude, Opening Hours, Facebook, Instagram, LinkedIn, X / Twitter, TikTok, YouTube, Website Status, Site Builder, Facebook Pixel, Google Ads Tag, Google Analytics, Same-Website Locations, Point of Contact, Contact Title, Contact Email, Contact Phone, Contact LinkedIn, Google Maps URL, Place ID, Lead Status and Source.

Latitude, Longitude and Opening Hours are left out of exports until you tick them under **Columns**.

## How it works

| File | Role |
|---|---|
| `manifest.json` | Manifest V3 config and permissions |
| `popup.html` / `popup.js` | Toolbar popup: status, start/stop, This business, quick export, options |
| `dashboard.html` / `dashboard.js` | Dashboard: bulk search, leads table, lead details, report |
| `content.js` | Runs in the Maps tab: scrolls the list, opens each place, reads its details |
| `place.js` | Runs in the Maps tab for **This business**: profile, About tab and reviews |
| `background.js` | Service worker: website lookups, bulk-search queue, toolbar badge |
| `clean.js` | Cleaning, Lead Score, filters, columns and CSV export (unit-tested) |
| `format.js` | Lead file and cold-email prompt (unit-tested) |

Leads and settings are kept in `chrome.storage.local`.

## Development

Plain JavaScript, no build step, no dependencies. You need [Node.js](https://nodejs.org/) 22+ for the tests and Google Chrome for the live test.

```bash
node test/clean.test.js                      # cleaning rules and Lead Score
node test/format.test.js                     # lead file and email prompt
node test/e2e.js "dentist in austin tx" 6    # live run in a throwaway headless Chrome
node package.js                              # builds dist/ksmi-scout-v<version>.zip from the last commit
```

The live test finds Chrome in its usual place on Windows and macOS. Set `CHROME` to use another path, and `SHOTS=<folder>` to save screenshots. After editing, click reload on `chrome://extensions`.

Pull requests are welcome, especially when Google Maps changes its page and something stops working. Please keep changes small and dependency-free, add a test for any new rule, and don't add remote code, analytics, or anything that sends scraped data to a server.

## Privacy

No accounts, no analytics, no server. Leads and settings stay in Chrome's local extension storage until you export or clear them. The only outside requests go to the business websites in your results (up to three pages each), without your cookies.

## Responsible use

This tool reads publicly visible listing data. Google's Terms of Service restrict automated access to Google Maps, and email outreach is regulated (CAN-SPAM, GDPR, CASL and others). You are responsible for how you use it and the data it collects.

## Credits

KSMI Scout is built on [Google Maps Lead Scraper](https://github.com/renthelautomations/google-maps-lead-scraper) by Renthel Automations (MIT), which provides the bulk scraper, website lookups, dashboard and report. I added the Lead Score, the cold-email prompt, the one-business reader, optional site access, and the Koaisomi look.

Made by [Koaisomi](https://www.linkedin.com/in/jollyluna-automation/). Released under the [MIT License](LICENSE).
