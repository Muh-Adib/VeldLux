# Equipment Sourcing Backlog

Unverified specs, missing public Indonesian IDR store prices, and rejected/blocked storefronts tracked strictly without fabrication (Spec Section C10).

## Tooling Status
- `nginjen-scrape` (`~/.agents/skills/nginjen-scrape/scripts/nginjen.py`): Requires `NGINJEN_API_KEY` or `~/.config/nginjen/api_key` (both unset at check time). Direct HTTP scraping and live browser verification were used where sites responded cleanly with HTTP 200; rate-limited (`429`), B2B-0, and malformed storefronts were rejected.

## Rejected / Excluded Price Leads
| Store / URL | Target SKU | Reason Excluded |
|---|---|---|
| `proyektorindo.com` WC JSON | Epson EB-L210SF | Corrupted `currency_minor_unit: 2` (`6690` figure unreliable as IDR retail). |
| `anugrahpratama.com` | Epson EB-L210SF / L210SW | Returns `IDR 0` (`B2B quote only`). |
| `luma.id/products/projector-epson-eb-l210sf` | Epson EB-L210SF | Direct HTTP verification returned `HTTP 429 Too Many Requests`. |
| `dutasarana.id/epson-projector-eb-l630su-3b131f` | Epson EB-L630U | Verified for **`EB-L630SU`** only — NOT applied to `EB-L630U` (different lens throw). |
| Tokopedia Borneo Brother QSC CP12 | QSC CP12 | Listing Rp 27,130,000 is **1 Pasang / 2 Units**; preferred single-unit verified quotes instead (`QSC K12.2`, `Yamaha DBR12/DZR12`, `JBL EON712`, `EV ZLX-12P-G2`). |

## Missing / Unverified Specs & IDR Store Quotes
| Catalog ID / Item | Missing Field | Queries & Candidate URLs Checked | Observed Finding / Blocker |
|---|---|---|---|
| `epson-eb-l210sw` | Exact `nativeVOffsetPct` | `epson.com/For-Work/.../V11HA76020` | Offset ratio ~61.7% cited on secondary DBs; official PDF offset needed before baking numeric offset. |
| `viewsonic-ls711hd`, `benq-lh820st`, `optoma-zh450st` | Public Indonesian retail IDR `PriceQuote` | `bhinneka.com`, `blibli.com`, `dimensidata.com` | Distributor B2B quotation required. |
| `epson-eb-pu1007b-elplu03s`, `panasonic-pt-rq25k`, `barco-*`, `christie-*` | Public opened IDR `PriceQuote` | `dimensidata.com`, `dutasarana.id`, `yescom.id` | High-lumen / interchangeable-lens projector pricing requires formal distributor quote (with lens SKU). |
| `christie-captiva-dhd107-gs` | Exact SKU disambiguation (`DHD410S` vs `DHD1075-GS`) | `christiedigital.com` | Legacy `0.36:1` / `4300 lm` entry blends `Captiva DHD410S` (`0.25:1`, `335 W`) with `DHD1075-GS + 0.36:1` (`8800 ANSI lm`, `1070 W`). Preserved as `'estimated'`. |
| `orbbec-femto-mega`, `stereolabs-zed-2i`, `hokuyo-ust-10lx` | Public opened IDR `PriceQuote` | Tokopedia / robotics distributors | Imported industrial depth/LiDAR sensors rarely carry open IDR retail checkout; `prices: []` until verified PO/distributor quote. |
| `epson-eb-l210sf` (marketplace comparison) | Additional Shopee/Tokopedia verified IDR quotes alongside Mbizmarket Rp 38.192.880 | `shopee.co.id`, `tokopedia.com` | Reported ~Rp 28,9–30,5 jt market listings require opening live merchant pages to verify PPN 11% inclusion and Epson Indonesia 3-year official warranty (`V11HA75080`) vs parallel imports before adding second `PriceQuote`. |
| `epson-eb-pu1008b-elplx01s`, `epson-eb-pu2010b-elplu04` (lens options) | Separate Indonesian distributor IDR quotes for `ELPLX01S` (`V12H004X0A`) and `ELPLU04` (`V12H004U04`) | `dimensidata.com`, `dutasarana.id`, Epson Indonesia SI channels | Body-only chassis quotes verified on Tokopedia (`98.9M` / `295M`), while interchangeable lens SKUs require formal dealer quotation (`prices: []` on `ProjectorLensOption`). |
| Media servers, AVoIP TX/RX, Netgear M4350, Serial Gateways | Public opened IDR `PriceQuote` | Pro-AV SI channels | Sold via project/SI channels (`workstation-4dp-sync-node`, `datapath-fx4-dp`, `zeevee-zyper4k-xs-*`, `lightware-hdmi20-optc-*`, `netgear-m4350-*`, `moxa-nport-5610-16`, `global-cache-ip2sl`); left `prices: []` cleanly without fabrication. |
| `elgato-stream-deck-mk2` | Optional control surface entry | `https://www.tokopedia.com/cockomputer/elgato-stream-deck-mk-2-putih` | Verified Rp 3,234,000 (`inStock: true`); available if control-surface line item is wired in catalog. |
