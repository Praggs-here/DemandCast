# DemandCast

Local demand forecasting and inventory planning for a fictional Indian retail network. All bundled data, events, market signals and monetary estimates are synthetic. No trained models or remote services are used.

## Start here

Extract the ZIP before running. Use Python 3.11 or 3.12 with pip. The first setup needs internet for Python dependencies. The built React dashboard and SQLite demo are included.

**Windows** — double-click `start.bat`. Wait for Uvicorn to start, then open http://127.0.0.1:8000 . Press Ctrl+C to stop. Run `start.bat` again to restart.

**macOS or Linux** — from the extracted DemandCast directory run

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Restart with the last command. API documentation is at http://127.0.0.1:8000/docs . Keep the server local. This single-user demo has no account or access controls.

## Walkthrough

1. Open Demand forecasting, choose an SKU, centre, method, horizon and lookback. Generate to refresh, then Save forecast to persist the run. CSV exports the selected aggregation. Print / PDF uses your browser. Inspect saved runs at /api/forecast/history and retrieve details through /api/forecast/explain/{id}.
2. Forecast performance compares five methods. Auto chooses the lowest validation absolute error. Forecast explainability shows sequential adjustments and historical patterns.
3. In Inventory intelligence, sort days ascending, then use Plan. Calculate and create a pending order. Approve it under Alerts & orders to include scheduled stock. Receive it to post units exactly once. Stock edits must cover reservations. Warehouse transfers move unreserved units.
4. In What-if scenarios, try a 1.2 demand multiplier and 3 days of delay. Run & save records parameters and totals. Reapply recalculates with the current ledger. Filters and assumptions carry across pages. Reset filters to clear scenarios. Stockout upper demand is a stress case, not a probability.
5. Data management provides a sample CSV. Use exact demo city names and product IDs 1–100. Preview before replacing the upload. Switch to Uploaded and apply a compatible horizon. Dates must be consecutive within the selected panel unless you explicitly choose zero fill. Sales proxy demand in uploads. Optional columns are retained for export. Inventory, costs, holidays and order dates still use the shared demo ledger and calendar.
6. Live monitoring advances on browser ticks while open. Sales, spikes, deliveries and supplier delays are simulated. The last spike temporarily adds 30% to three days for that pair. Stop before leaving. History is immutable.

## Calculations and scope

- Seed 42 generates 450 days through 14 December 2026 for 100 products across five centres. Stored customer demand is independent of stock constraints. The ledger starts from final synthetic stock. Historical daily inventory is sampled, not a reconciled ledger.
- The forecasting module accepts series by day. Naive repeats the last observation, seasonal naive repeats the last week, averages use up to 28 days with equal or linearly increasing weights, and exponential smoothing uses alpha 0.2. Lookback caps training history per origin. No advanced AI integration.
- Up to 42 overlapping rolling validation origins precede a separate final horizon-length test. At least 14 origins are required. The service rejects histories shorter than twice the horizon plus 20 days. Overall method selection uses summed demand, then applies the chosen linear method per item. Forecasts refit through the last day. Evaluation excludes future event assumptions.
- WMAPE divides total absolute error by total absolute demand. MAPE omits zero actuals. Undefined percentages show a dash. Bias is predicted minus actual. Improvement is relative to naive absolute error. A 15–20% improvement is a research target only.
- Daily bounds use empirical validation residual 5th and 95th percentiles by lead, widened to contain the point forecast and scaled by scenario ratios. They are uncertain with overlapping windows. In the default 30-day synthetic run, seasonal naive had 9.496% test WMAPE versus 16.903% naive. Only 36.667% of test days fell inside the nominal 90% band. Do not use these intervals as calibrated guarantees. Upper stress demand allocates aggregate uplift proportionally across items. Grouped bounds sum daily endpoints.
- Scenario factors multiply in sequence. Competitor price change has half pass-through, web and market indices divide by 100. Event discounts affect gross revenue estimates. Calendar dates are configurable examples. Baseline excludes future events.
- Projected balances subtract cumulative demand after approved receipts. Shortage uses peak net deficit. Lost sales are an exposure estimate. Replenishment uses mean projected daily demand over lead plus review, rounded safety stock using the normal service quantile and sample daily standard deviation, constant lead time and independent errors. Position uses unreserved stock plus approved orders minus backorders. Positive gaps respect minimums and pack sizes. Capacity is illustrative.
- SQLite stores results and metrics as JSON within forecast records. Events and market indicators are stored in events and sales. Alerts are keyed by source, item and condition. Their status persists across runs. The UI shows current matching alerts. The full ledger is available at /api/alerts.
- This is a local prototype. Monitoring covers mean shift and saved-run latency. No background scheduler, advanced drift detection, automatic allocation solver, EOQ, dark mode, ARIMA or Holt-Winters. Report printing may clip long tables. Use CSV for all rows. Some requested views are consolidated. To reset, stop the server and move data/demand.db to a backup location before restarting. This resets uploads and all ledger activity too.

## Development and checks

Backend source lives in backend/. To rebuild the included frontend use Node 20 or 22 and run `cd frontend`, `npm ci`, then `npm run build`. For development, `npm run dev` proxies /api to port 8000. The Python server serves frontend/dist directly.

From the project root with dependencies active, run `python -m unittest discover tests -v`. Tests use a temporary SQLite database. Six test groups passed on Python 3.12 in Linux. Chromium smoke checks covered all 14 screens and the calculator. Windows batch execution was not tested on Windows.
