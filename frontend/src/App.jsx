import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChartSpline,
  LayoutDashboard,
  PanelLeft,
  TrendingUp,
  Boxes,
  TriangleAlert,
  Calculator,
  SlidersHorizontal,
  ChartColumn,
  Warehouse,
  CalendarDays,
  Radio,
  Database,
  Bell,
  Settings,
  Layers,
} from "lucide-react";
import { api, Chart, Tiles, Table, Fields, csv, fmt } from "./UI";
import "./style.css";
const pages = [
  "Executive overview",
  "Demand forecasting",
  "Forecast performance",
  "Forecast explainability",
  "Inventory intelligence",
  "Stockout prediction",
  "Replenishment",
  "What-if scenarios",
  "Warehouses",
  "Promotion calendar",
  "Live monitoring",
  "Data management",
  "Alerts & orders",
  "System settings",
];
const icons = [
  LayoutDashboard,
  TrendingUp,
  ChartColumn,
  Layers,
  Boxes,
  TriangleAlert,
  Calculator,
  SlidersHorizontal,
  Warehouse,
  CalendarDays,
  Radio,
  Database,
  Bell,
  Settings,
];
const defaults = {
  product: 0,
  category: "",
  warehouse: 0,
  source: "Synthetic",
  horizon: 30,
  lookback: 90,
  method: "Auto",
  service: 95,
  review: 14,
  delay: 0,
  upper: false,
  demand: 1,
  promotion: 1,
  holiday: 1,
  competitor: 0,
  market: 100,
  web: 100,
  economy: 1,
  availability: 100,
  warning: 4,
  excess: 45,
  error: 35,
  name: "Scenario",
};
const sum = (a, k) => a.reduce((s, r) => s + r[k], 0);
const group = (a, k) =>
  [...new Set(a.map((r) => r[k]))].map((name) => {
    const rows = a.filter((r) => r[k] === name);
    return {
      name,
      available: sum(rows, "available"),
      forecast: Math.round(sum(rows, "forecast")),
      risk: rows.filter((r) => r.days).length,
      SKUs: rows.length,
      value: sum(rows, "value"),
      incoming: sum(rows, "incoming"),
      low: rows.filter((r) => /Low|Critical|Out/.test(r.status)).length,
      excess: rows.filter((r) => r.status === "Overstock").length,
    };
  });
function aggregate(rows, period) {
  if (period === "Daily") return rows;
  let map = {};
  rows.forEach((r) => {
    const d = new Date(r.date);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const key =
      period === "Weekly" ? d.toISOString().slice(0, 10) : r.date.slice(0, 7);
    const a = (map[key] ??= { date: r.date, event: "" });
    for (const k of [
      "actual",
      "sold",
      "forecast",
      "baseline",
      "upper",
      "lower",
    ])
      if (k in r) a[k] = (a[k] || 0) + r[k];
    if (r.event) a.event += r.event;
  });
  return Object.values(map);
}
function App() {
  const [page, P] = useState(0),
    [mini, M] = useState(false),
    [meta, B] = useState(),
    [q, Q] = useState(defaults),
    [d, D] = useState(),
    [busy, H] = useState(false),
    [msg, T] = useState(""),
    [period, G] = useState("Daily"),
    [status, F] = useState(""),
    [item, I] = useState(1),
    [calc, C] = useState({}),
    [result, R] = useState();
  const toast = (m) => {
    T(m);
    clearTimeout(window.tt);
    window.tt = setTimeout(() => T(""), 4800);
  };
  async function run(fn) {
    H(true);
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      H(false);
    }
  }
  async function load(v = q, url = "plan") {
    const data = await api(url, v);
    D({ ...data, q: v });
    Q(v);
    if (url !== "plan") toast("Saved record #" + data.id);
  }
  useEffect(() => {
    run(async () => {
      const [products, warehouses, settings] = await Promise.all(
        ["products", "warehouses", "settings"].map((x) => api(x)),
      );
      B({ products, warehouses });
      await load({ ...defaults, ...settings.defaults });
    });
  }, []);
  const inv = d?.inventory || [],
    r = inv.find((a) => a.id === item) || inv[0];
  useEffect(() => {
    if (r) {
      C({
        stock: r.available,
        incoming: r.incoming,
        backorders: 0,
        lead: r.lead + d.q.delay,
        service: d.q.service,
        review: d.q.review,
        minimum: r.minimum,
        pack: r.pack,
        mean: r.daily,
        std: r.std,
        cost: r.cost,
      });
      R(null);
    }
  }, [r]);
  const select = (k, options) => (
    <label>
      {k}
      <select
        value={q[k]}
        onChange={(e) =>
          Q({
            ...q,
            [k]: typeof q[k] === "number" ? +e.target.value : e.target.value,
            ...(k === "category" ? { product: 0 } : {}),
          })
        }
      >
        {options.map((o) =>
          Array.isArray(o) ? (
            <option key={o[0]} value={o[0]}>
              {o[1]}
            </option>
          ) : (
            <option key={o}>{o}</option>
          ),
        )}
      </select>
    </label>
  );
  function content() {
    const {
      future,
      history,
      test,
      evaluation: e,
      total,
      baseline,
      alerts,
      orders,
    } = d;
    const wh = group(inv, "city"),
      cat = group(inv, "category"),
      risk = inv.filter((a) => a.days).sort((a, b) => a.days - b.days),
      open = alerts.filter((a) => a.status === "Open");
    const hist = aggregate(history, period),
      f = aggregate(future, period);
    const trend = (
      <Chart
        title="Demand history & outlook · units"
        data={[
          ...hist,
          ...f.map((a) => ({ ...a, interval: [a.lower, a.upper] })),
        ]}
        fields={page === 0 ? "actual forecast sold" : "actual forecast"}
        marker={f[0].date}
        height={310}
      />
    );
    const compare = (
      <Table
        title="Method comparison · validation WMAPE and final test"
        data={e.comparison}
        cols="method validation WMAPE MAE RMSE bias MAPE"
      />
    );
    const choose = (
      <select value={r.id} onChange={(a) => I(+a.target.value)}>
        {inv.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {a.city}
          </option>
        ))}
      </select>
    );
    const pct = (v) => (v == null ? "—" : fmt(v) + "%");
    const stock = (
      <Tiles
        values={{
          "On hand": sum(inv, "stock"),
          Available: sum(inv, "available"),
          Reserved: sum(inv, "reserved"),
          "Stock value": "₹" + fmt(sum(inv, "value")),
          "At risk": risk.length,
        }}
      />
    );
    const inventory = (
      <Table
        title="Stock by location"
        data={inv.filter((a) => !status || a.status === status)}
        cols="name city status available stock reserved daily forecast safety reorderPoint lead order days stockout sku value incoming"
        action={(a) => (
          <div className="row">
            <button
              onClick={() => {
                let stock = prompt("New on-hand units", a.stock);
                if (stock?.trim())
                  run(async () => {
                    await api("inventory/" + a.id, { stock: +stock }, "PUT");
                    await load();
                    toast("Stock updated");
                  });
              }}
            >
              Edit
            </button>
            <button
              onClick={() => {
                I(a.id);
                P(6);
              }}
            >
              Plan
            </button>
          </div>
        )}
      />
    );
    const linked = (rows) =>
      rows
        .map((a) => ({
          ...a,
          ...Object.fromEntries(
            ["name", "city", "supplier"].map((k) => [
              k,
              inv.find((i) => i.id === a.item)?.[k],
            ]),
          ),
        }))
        .filter((a) => a.name);
    switch (page) {
      case 0:
        return (
          <>
            <Tiles
              values={{
                "Active SKUs": new Set(inv.map((a) => a.product)).size,
                "Available units": sum(inv, "available"),
                "30-day demand": Math.round(d.next30),
                "At-risk locations": risk.length,
                "Test WMAPE": pct(e.WMAPE),
              }}
            />
            {trend}
            <div className="columns">
              <Chart
                title="Inventory vs demand by centre"
                data={wh}
                x="name"
                fields="available forecast"
                bars
              />
              <Chart
                title="Demand by category"
                data={cat}
                x="name"
                fields="forecast"
                bars
              />
            </div>
            <Tiles
              values={{
                Centres: wh.length,
                Overstock: sum(wh, "excess"),
                "Stock value": "₹" + fmt(sum(inv, "value")),
                "Pending orders": linked(orders).filter(
                  (a) => a.status === "Pending",
                ).length,
                "Open alerts": open.length,
              }}
            />
            <div className="columns">
              <Chart
                title="Risk by centre"
                data={wh}
                x="name"
                fields="risk"
                bars
              />
              <Chart
                title="Held-out absolute error"
                data={test.map((a) => ({ ...a, units: Math.abs(a.error) }))}
                fields="units"
              />
            </div>
            <Table
              data={group(inv, "name")
                .sort((a, b) => b.forecast - a.forecast)
                .slice(0, 10)}
              title="Top demand"
              cols="name forecast available risk"
            />
            <Table
              data={linked(open.slice(0, 8))}
              title="Recent alerts"
              cols="name city message action"
            />
          </>
        );
      case 1:
        return (
          <>
            <Tiles
              values={{
                "Expected units": total,
                "Daily average": total / future.length,
                "Peak day": [...future].sort(
                  (a, b) => b.forecast - a.forecast,
                )[0].date,
                Growth: pct(d.growth),
                Method: e.method,
              }}
            />
            <div className="row">
              <select value={period} onChange={(a) => G(a.target.value)}>
                {["Daily", "Weekly", "Monthly"].map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <button onClick={() => run(() => load(q, "forecast/generate"))}>
                Save forecast
              </button>
              <button onClick={() => P(2)}>Compare methods</button>
              <button onClick={() => window.print()}>Print / PDF</button>
            </div>
            {trend}
            <p>
              Orange dots mark events. Daily bounds use validation residuals by
              lead time. Test coverage {pct(e.coverage)}. Grouped bounds sum
              daily endpoints and have no nominal coverage. Partial periods show
              their first observed date.
            </p>
            <Table
              data={f}
              cols="date forecast baseline lower upper event"
              title="Forecast"
            />
          </>
        );
      case 2:
        return (
          <>
            <Tiles
              values={{
                MAE: e.MAE,
                RMSE: e.RMSE,
                WMAPE: pct(e.WMAPE),
                Bias: e.bias,
                MAPE: pct(e.MAPE),
                Improvement: pct(e.improvement),
              }}
            />
            <p>
              {e.origins} rolling validation origins selected {e.best}. Final
              test uses {e.observations} unseen days. Improvement compares{" "}
              {e.method} with naive. MAPE excludes zeros. Bias is forecast minus
              demand. Interval coverage {pct(e.coverage)}.
            </p>
            {compare}
            <div className="columns">
              <Chart
                data={test}
                title="Held-out demand"
                fields="actual predicted"
              />
              <Chart
                data={test}
                title="Signed error by lead day"
                fields="error"
                bars
              />
            </div>
            <Table
              data={inv}
              cols="name category city WMAPE"
              title="Item test errors"
            />
            <div className="columns">
              <Chart
                data={e.category}
                x="name"
                fields="WMAPE"
                title="Category test WMAPE · %"
                bars
              />
              <Chart
                data={e.city}
                x="name"
                fields="WMAPE"
                title="Centre test WMAPE · %"
                bars
              />
            </div>
            <Table
              data={e.horizons}
              title="Cumulative error from the same test origin"
              cols="days WMAPE MAE RMSE bias"
            />
          </>
        );
      case 3:
        return (
          <>
            <section>
              <h2>Statistical Forecast Explainability</h2>
              <p>
                {e.method} projects {fmt(baseline)} units before adjustments.
                Calendar and scenario assumptions change this by{" "}
                {fmt(total - baseline)} units. Sequential effects depend on
                their order and do not establish causality.
              </p>
            </section>
            <Chart
              title="Sequential adjustments · units"
              fields="units"
              bars
              data={d.components}
              x="name"
            />
            <Chart
              data={history}
              title="Historical demand"
              fields="actual sold"
            />
            <div className="columns">
              <Chart
                title="Mean units by weekday"
                data={d.weekday}
                x="name"
                fields="units"
                bars
              />
              <Chart
                title="Mean units by month"
                data={d.month}
                x="name"
                fields="units"
                bars
              />
            </div>
            <Table
              data={d.components}
              cols="name units"
              title="Contributions"
            />
          </>
        );
      case 4:
        return (
          <>
            {stock}
            <select value={status} onChange={(a) => F(a.target.value)}>
              <option value="">All statuses</option>
              {[...new Set(inv.map((a) => a.status))].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            {inventory}
          </>
        );
      case 5:
        return (
          <>
            <Tiles
              values={{
                "At-risk pairs": risk.length,
                "Earliest depletion": risk[0]?.stockout,
                "Shortage units": sum(risk, "shortage"),
                "Sales at risk": "₹" + fmt(sum(risk, "lostSales")),
              }}
            />
            <div className="columns">
              <Chart
                data={future}
                title="Projected balance · net units"
                fields="stock baseStock"
              />
              <Chart
                data={wh}
                title="At-risk items by warehouse"
                fields="risk"
                x="name"
                bars
              />
            </div>
            <section>
              <h2>First stockout by day · affected pairs</h2>
              <div className="grid grid-cols-7 gap-1">
                {future.map((a) => {
                  const count = risk.filter(
                    (b) => b.stockout === a.date,
                  ).length;
                  return (
                    <div
                      key={a.date}
                      className="text-center rounded p-1"
                      style={{
                        background:
                          "rgba(239,68,68," +
                          (0.04 +
                            0.65 *
                              Math.min(
                                1,
                                count / Math.max(1, risk.length / 8),
                              )) +
                          ")",
                      }}
                    >
                      <small>{a.date.slice(5)}</small>
                      <br />
                      {count}
                    </div>
                  );
                })}
              </div>
            </section>
            <Table
              data={risk}
              title="Stockout timeline"
              cols="name city days stockout shortage lead orderBy order lostSales"
            />
          </>
        );
      case 6:
        return (
          <section>
            <h2>Replenishment calculator</h2>
            {choose}
            <Fields
              obj={calc}
              set={(v) => {
                C(v);
                R(null);
              }}
              keys={Object.keys(calc).join(" ")}
            />
            <p>
              Stock excludes reservations. Mean and standard deviation are daily
              units. Constant lead time and independent daily demand errors
              assumed. Service is a percentage.
            </p>
            <button
              className="primary mt-4"
              onClick={() =>
                run(async () => R(await api("inventory/replenishment", calc)))
              }
            >
              Calculate
            </button>
            {result && (
              <>
                <Tiles values={result} />
                <button
                  disabled={!result.order}
                  onClick={() =>
                    run(async () => {
                      await api("purchase-orders", {
                        item: r.id,
                        quantity: result.order,
                        lead: calc.lead,
                      });
                      await load();
                      P(12);
                    })
                  }
                >
                  Create simulated order
                </button>
              </>
            )}
          </section>
        );
      case 7:
        return (
          <>
            <Tiles
              values={{
                Baseline: baseline,
                Scenario: total,
                Difference: total - baseline,
                "Order change": sum(inv, "order") - sum(inv, "baseOrder"),
                "Revenue Δ": "₹" + fmt(d.revenueChange),
              }}
            />
            <Chart
              title="Scenario estimates · units"
              data={future}
              fields="baseline forecast"
            />
            <Table
              title="Scenario impact"
              data={inv}
              cols="name city baseStockout stockout baseOrder order"
            />
            <Extras
              {...{ page, d, q, Q, run, load, toast, meta, linked, choose, r }}
            />
          </>
        );
      default:
        return (
          <>
            {page === 8 && (
              <>
                <Chart
                  title="Regional comparison"
                  data={wh}
                  x="name"
                  fields="available forecast"
                  bars
                />
                <Table
                  title="Distribution centres"
                  data={wh.map((a) => ({
                    ...a,
                    utilization: pct(a.available / 950),
                  }))}
                  cols="name SKUs available utilization forecast risk value low excess incoming"
                />
              </>
            )}
            <Extras
              {...{ page, d, q, Q, run, load, toast, meta, linked, choose, r }}
            />
          </>
        );
    }
  }
  return (
    <div className={mini ? "mini" : ""}>
      <aside>
        <div className="brand">
          <ChartSpline size={36} />
          <span>DemandCast</span>
        </div>
        {pages.map((p, i) => {
          let Icon = icons[i];
          return (
            <React.Fragment key={p}>
              {[0, 4, 8, 11].includes(i) && (
                <small>
                  {
                    {
                      0: "ANALYTICS",
                      4: "PLANNING",
                      8: "OPERATIONS",
                      11: "WORKSPACE",
                    }[i]
                  }
                </small>
              )}
              <button
                title={p}
                className={page === i ? "active" : ""}
                onClick={() => {
                  P(i);
                  G("Daily");
                  window.scrollTo(0, 0);
                }}
              >
                <Icon size={18} />
                <span>{p}</span>
              </button>
            </React.Fragment>
          );
        })}
      </aside>
      <main>
        <header>
          <button aria-label="Toggle navigation" onClick={() => M(!mini)}>
            <PanelLeft size={17} />
          </button>
          <p>Planning workspace / {pages[page]}</p>
          <span className="ml-auto badge">
            {d?.q.source || "Synthetic"} data
          </span>
          <button onClick={() => P(12)}>
            <Bell size={17} />
            {d?.alerts.filter((a) => a.status === "Open").length}
          </button>
        </header>
        <article>
          <div className="row justify-between">
            <h1>{pages[page]}</h1>
            <button onClick={() => window.print()}>Export report</button>
          </div>
          <p>
            {d && "As of " + d.history.at(-1).date + "  ·  "}Statistical
            forecasting / Simulated market conditions
          </p>
          {meta && (
            <>
              <div className="row filters">
                {select("category", [
                  ["", "All categories"],
                  ...new Set(meta.products.map((a) => a.category)),
                ])}
                {select("product", [
                  [0, "All products"],
                  ...meta.products
                    .filter((a) => !q.category || a.category === q.category)
                    .map((a) => [a.id, a.name + " · " + a.sku]),
                ])}
                {select("warehouse", [
                  [0, "All centres"],
                  ...meta.warehouses.map((a) => [a.id, a.city]),
                ])}
                {select("method", [
                  "Auto",
                  "Naive",
                  "Moving average",
                  "Weighted average",
                  "Exponential smoothing",
                  "Seasonal naive",
                ])}
                {select("horizon", [7, 14, 30, 60, 90])}
                {select("lookback", [28, 60, 90, 180, 365])}
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => run(() => load())}
                >
                  {busy
                    ? "Calculating…"
                    : page === 1
                      ? "Generate forecast"
                      : page === 2
                        ? "Run backtest"
                        : "Apply filters"}
                </button>
              </div>
              {page === 7 && (
                <section>
                  <h2>Scenario assumptions</h2>
                  <p>
                    Demand, promotion, holiday and economy use multipliers.
                    Competitor price uses % change with half pass-through.
                    Market and web indices default to 100. Availability is a
                    percentage. Delay is in days.
                  </p>
                  <Fields
                    obj={q}
                    set={Q}
                    keys="name demand promotion holiday competitor market web economy availability delay"
                  />
                  <button
                    onClick={() => run(() => load(q, "scenarios/simulate"))}
                  >
                    Run & save scenario
                  </button>
                </section>
              )}
              {page === 5 && (
                <div className="row">
                  <label>
                    <input
                      type="checkbox"
                      checked={q.upper}
                      onChange={(a) => Q({ ...q, upper: a.target.checked })}
                    />
                    Use upper demand
                  </label>
                  <Fields obj={q} set={Q} keys="delay" />
                </div>
              )}
              {d && JSON.stringify(q) !== JSON.stringify(d.q) && (
                <p className="warn p-3">
                  Inputs changed. Apply filters to update results.
                </p>
              )}
              {d &&
                Object.keys(defaults).some(
                  (k) =>
                    [
                      "upper",
                      "delay",
                      "availability",
                      "market",
                      "web",
                      "economy",
                      "holiday",
                      "promotion",
                      "competitor",
                      "demand",
                    ].includes(k) && d.q[k] !== defaults[k],
                ) && (
                  <button onClick={() => run(() => load(defaults))}>
                    Scenario active · Reset filters
                  </button>
                )}
            </>
          )}
          {d && content()}
          <footer>
            Forecasting Engine: Statistical Forecasting · Deep Learning
            Integration: Not Connected
            <br />
            Data Source:{" "}
            {d?.q.source === "Uploaded"
              ? "User-Uploaded Dataset"
              : "Synthetic Retail Dataset"}
          </footer>
        </article>
      </main>
      {msg && <div className="toast">{msg}</div>}
    </div>
  );
}
import Extras from "./Extras";
createRoot(document.getElementById("root")).render(<App />);
