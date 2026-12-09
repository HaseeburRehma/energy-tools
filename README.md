# Energy tools

Three free tools that run entirely in the browser. Nothing a user opens is uploaded: there is no server code, and the
Content-Security-Policy (`connect-src 'self'`) stops the page from sending data anywhere except fetching its own example files.

| Tool | What it does | Based on |
|---|---|---|
| **Household** (`/household`) | Daily use from a smart-meter export, the expected value (7-day average), a 90% range learned from the home's own earlier errors, unusual days with a sub-meter explanation, costs if a price is given | [household-energy-forecast @ 99866df](https://github.com/HaseeburRehma/household-energy-forecast/tree/99866df23e8604102bd8e6e0b8b9ff59ad9c9a1e) |
| **Solar + battery** (`/solar`) | For homes in Pakistan under load-shedding: UPS vs solar vs solar + battery on a feeder's IESCO schedule; IESCO A-1 bill, outage cover, payback, 25-year NPV; your own size; English and Urdu | [solar-battery-sizing @ 858cb9a](https://github.com/HaseeburRehma/solar-battery-sizing/tree/858cb9a85b52dc4cedbc4c74e5cf518d220c372d) |
| **Meter check** (`/meter`) | Hourly meter readings: negative, zero runs, frozen values, spikes, hours and days far from the previous 8 weeks; one plain sentence per flagged stretch, what to check first, clock-change hint | [meter-data-quality @ 523c836](https://github.com/HaseeburRehma/meter-data-quality/tree/523c8364b05c9f0a7f1c203903ebb892c183b7d7) |

## How it is built

- Static Next.js pages, served from a CDN: no server code, so many users at once cost nothing extra.
- The calculations (`src/lib/compute.ts`) run in a Web Worker (`src/lib/compute.worker.ts`) so the page stays responsive with large files; `useCompute` drops results that a newer request has replaced, can cancel a running job, and falls back to the main thread if a worker cannot start.
- The solar tool keeps its entries in `localStorage` on the device (`src/lib/solar/saved.ts` checks every stored field); nothing else is stored.
- Example data under `/data` is cached by browsers for an hour and by the CDN for a day.

## Same answers as the studies

`tests/` checks the TypeScript ports against reference results exported from the Python studies (`tests/fixtures/`):

- **Solar:** outage cover, bill, price and days unserved for all 8 set-ups × 4 schedules × 2 weather years, plus a 9-size sizing grid (flat tariff). Exact to the rupee.
- **Household:** the 7-day average and same-day-last-week forecasts on the study's 291 test days, and its average errors (4.36 and 5.91 kWh a day).
- **Meter:** the four rules flag exactly the same hours as the study on three real meters (2017).
- **Worker jobs:** the moved calculations give the same results the site showed before (`tests/compute.test.ts`), and stored solar entries are cleaned field by field (`tests/saved.test.ts`).

Intentional differences, stated on the tool pages:
- Meter: "far from expected" compares each hour with the previous 8 weeks (median of the same weekday-hour, typical miss from the same 8 weeks), not with a fixed profile from the year before, because a building's level can change for good. The rule settings are the study's frozen hybrid ones (zero 1 h, frozen 12 h, spike 8×).
- Meter: when a specific rule fires in a stretch, it names the stretch (the 24-hour check also lights up the hours around a fault).
- Household: the range is recalibrated every day from all earlier days (online split-conformal) instead of once on a calibration year.

## Run

```bash
npm install
npm test          # unit and parity tests (vitest)
npm run dev       # http://localhost:3000
npm run build && npm start
```

The `scripts/export_*.py` files rebuild `public/data/` and `tests/fixtures/` from the three study folders next to this one
(run each with that study's Python environment; see the docstrings).

## Deploy

Static pages plus static JSON, no environment variables. On Vercel: import the GitHub repository, framework Next.js, defaults.

## Data and licences

- Code: MIT (see `LICENSE`).
- `public/data/household_demo.json`: daily totals from the UCI "Individual household electric power consumption" dataset (Hebrail & Berard), CC BY 4.0.
- `public/data/meter_demo.json`: three meters from Building Data Genome 2 (Miller et al., 2020), CC BY 4.0.
- `public/data/solar/pv_*.json`: PVGIS © European Union, 2001–2026 (JRC), ERA5; reuse allowed with attribution.
- `public/data/solar/feeders.json`: IESCO's published load-shedding schedule for Rawalpindi City & Cantt (Nov 2026).
- `public/data/solar/defaults.json`: example household and the study's sourced prices and IESCO A-1 tariff (S.R.O. 279(I)/2026).

## Limits

Decision aids, not advice. Household and meter flags are reasons to look, not proof. Solar prices and tariffs change quickly.
The Urdu text is a first draft; the English text is authoritative.

## Authorship

Haseeb Ur Rehman, with help from an AI assistant (Claude) for code and writing.
