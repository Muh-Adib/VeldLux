# Equipment Sourcing Backlog

Unverified specs, missing public Indonesian IDR store prices, and external tooling notes tracked strictly without fabrication (Spec Section C10).

## Tooling Status
- `nginjen-scrape` (`~/.agents/skills/nginjen-scrape/scripts/nginjen.py`): Requires `NGINJEN_API_KEY` or `~/.config/nginjen/api_key` (both unset at check time). Direct HTTP scraping and live search verification were used where sites responded openly; WAF/timeout/B2B-quote-only storefronts were not bypassed and are recorded below.

## Missing / Unverified Projector Prices & Specs

| Catalog ID / Item | Missing Field | Queries & Candidate URLs Checked | Observed Finding / Blocker |
|---|---|---|---|
| `epson-eb-l210sf` | Verified opened IDR `PriceQuote` | `"EB-L210SF" harga Rp Indonesia`, `anugrahpratama.com/product/epson-eb-l210sf-...`, `proyektorindo.com` | `anugrahpratama.com` returns `IDR 0` (`B2B quote only`); `proyektorindo.com` WC store returns malformed `6690` figure (`currency_minor_unit: 2`, unreliable as retail IDR). Direct Tokopedia/Blibli product page checkout verification needed. |
| `epson-eb-l210sw` | Exact `nativeVOffsetPct` & opened IDR `PriceQuote` | `epson.com/For-Work/.../V11HA76020`, `anugrahpratama.com` | `anugrahpratama.com` shows `IDR 0` (B2B quote). Offset ratio ~61.7% cited on secondary DBs; official PDF offset needed before baking numeric offset. |
| `viewsonic-lsd400hd-st`, `viewsonic-lsc600wu-st`, `viewsonic-lsc601wu` | Opened Indonesian store `PriceQuote` URLs | Comparison PDF (2026-12-08) gave Rp25.3M / Rp75M / Rp66.8M hints | Kept out of `prices[]` because those prices came from an internal Comparison PDF rather than an opened Indonesian retail/distributor URL. |
| `viewsonic-ls711hd`, `benq-lh820st`, `optoma-zh450st` | Public Indonesian retail IDR `PriceQuote` | `bhinneka.com`, `blibli.com`, `dimensidata.com` | Commercial simulation models rarely list public retail checkout prices in ID B2C portals; distributor B2B quotation required. |
| `epson-eb-l630su`, `l630u`, `l770u`, `pu1007b`, `pu1008b`, `pu2010b`, `panasonic-*`, `barco-*`, `christie-*` | Public opened IDR `PriceQuote` | `dimensidata.com`, `dutasarana.id`, `yescom.id` (`timeout`) | High-lumen / interchangeable installation projectors require direct AV distributor quotations (e.g., Blibli/Bhinneka verified merchant checkout pages or PT distributor formal quotes). |
| `christie-captiva-dhd107-gs` | Exact SKU disambiguation (`DHD410S` vs `DHD1075-GS`) | `christiedigital.com` | Legacy `0.36:1` / `4300 lm` entry blends `Captiva DHD410S` (`0.25:1`, `335 W`) with `DHD1075-GS + 0.36:1` (`8800 ANSI lm`, `1070 W`). Preserved as `'estimated'` pending operator SKU choice. |
