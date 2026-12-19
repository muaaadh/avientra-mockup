# Avientra: demo website

Pitch demo for Avientra (@avientra_maldives), built by Dheemi. Static site: plain HTML, CSS and JS, no build step.

## Run it

```bash
python3 -m http.server 4321
# open http://127.0.0.1:4321
```

Any static host works (Vercel, Netlify, Cloudflare Pages). Upload the folder as-is.

## Pages

| Page | What it is |
| --- | --- |
| `index.html` | Marketing site: hero with the hanging container, services, routes board, live tracking showcase, process, FAQ, quote form |
| `track.html` | Customer tracking page. Deep link: `track.html?id=AVT-240117` |
| `console.html` | Staff console: create shipments, post status updates, copy customer links |

## Demo tracking numbers

`AVT-240117` (in transit) · `AVT-240092` (customs) · `AVT-240108` (out for delivery) · `AVT-240066` (delivered) · `AVT-240125` (departed) · `AVT-240131` (booked)

Seed dates are relative to today, so the demo always looks current.

## How the tracking demo works

`assets/js/store.js` keeps shipments in the browser's localStorage. Post an update in the console and the tracking page (even in another tab) refreshes on its own. Nothing leaves the browser. "Reset demo data" in the console restores the seed shipments.

For production, only `store.js` changes: back it with a database (e.g. Supabase `shipments` + `shipment_events` tables), add staff login to the console, and keep the public page read-only by tracking number.

## Needs the client's confirmation before going live

- Logo: `assets/img/logo-mark.svg` is a vector redraw from their Instagram avatar. Swap in the original file.
- Email: not on the site. The one in their posts was too small to read.
- Phone `+960 786 2534` is used for calls; check it is also their WhatsApp before labelling it so.
- Copy claims to confirm:
  - The hero line "On time. Every time." (the about headline and "can't afford delays" come from their Instagram posts)
  - "& beyond" and "cargo from other origins on request"
  - Shared containers (LCL), and FCL + LCL from all ten ports on the routes board
  - Collection from the supplier and packing-list checks at origin
  - "One team" for freight, customs and delivery (vs partner brokers or truckers)
  - Customs scope: lodging declarations, coordinating inspections, paying duties on the client's behalf
  - Delivery area: Malé only, or also Hulhumalé, Villimalé, Thilafushi and other islands
  - Discharge port: Malé Commercial Harbour, or the newer Thilafushi port
  - "24/7 online tracking"
- Demo customers in the console (Coral Build, Reef Mart, etc.) are made up. Check none match a real Maldivian business before showing the console widely.
- `index.html` and `track.html` carry `noindex` so search engines skip the demo. Remove it at launch.
- Photos are Unsplash (free licence), hotlinked. Replace with their own where possible.
- Quote form shows a thank-you state only. Connect it to email/WhatsApp/CRM before launch.

## Files

```
assets/css/base.css    tokens, type, buttons, nav, footer, motion (shared)
assets/css/home.css    homepage
assets/css/track.css   tracking page
assets/css/console.css staff console
assets/js/store.js     shipment data + formatting helpers (shared)
assets/js/common.js    nav, footer, icons, reveal, toast (shared)
assets/js/home.js      homepage scenes and widgets
assets/js/track.js     tracking page
assets/js/console.js   staff console
assets/img/            logo mark, favicon, container illustration
```
