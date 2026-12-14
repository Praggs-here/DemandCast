import React, { useState, useEffect } from "react";
import { api, Table, Fields, Tiles, csv, fmt } from "./UI";
const blank = {
  name: "Campaign",
  kind: "Promotion",
  product: 0,
  start: "2026-12-18",
  end: "2026-12-20",
  discount: 10,
  multiplier: 1.2,
};
export default function Extras({
  page,
  d,
  q,
  Q,
  run,
  load,
  toast,
  meta,
  linked,
  choose,
  r,
}) {
  const [rows, A] = useState([]),
    [transfer, U] = useState({ destination: 2, quantity: 12 }),
    [e, E] = useState(blank),
    [id, J] = useState(0),
    [speed, S] = useState(5),
    [state, B] = useState("stop"),
    [file, F] = useState(),
    [fill, Z] = useState(false),
    [preview, V] = useState(),
    [monitor, M] = useState({}),
    [severity, Y] = useState("");
  const refresh = async () => {
    if (page === 7) A(await api("scenarios"));
    if (page === 10) {
      A(await api("simulation/feed"));
      B((await api("simulation/status")).status);
    }
    if (page === 13) M(await api("monitoring"));
  };
  useEffect(() => {
    refresh().catch((a) => toast(a.message));
  }, [d, page]);
  useEffect(() => {
    if (page === 10 && ["start", "resume"].includes(state)) {
      let timer = setTimeout(
        () =>
          run(async () => {
            await api("simulation/tick", {});
            await load(d.q);
          }),
        Math.max(2, speed) * 1000,
      );
      return () => clearTimeout(timer);
    }
  }, [page, state, speed, d]);
  const mutate = (url, obj, method) =>
    run(async () => {
      await api(url, obj, method);
      await load(d.q);
      toast("Changes saved");
    });
  const upload = (check) =>
    run(async () => {
      if (!file) throw Error("Choose a CSV file");
      const form = new FormData();
      form.append("file", file);
      const a = await api(
        "data/upload?fill=" + fill + "&preview=" + check,
        form,
      );
      V(a);
      toast(
        check
          ? "Preview ready"
          : "Import complete. Select Uploaded and apply filters.",
      );
    });
  const all = meta.products.slice().reverse();
  switch (page) {
    case 7:
      return (
        <Table
          title="Saved scenarios"
          cols="id name time total horizon method"
          data={rows
            .filter((a) => a.params)
            .map((a) => ({ ...a, ...JSON.parse(a.params) }))}
          action={(a) => (
            <button onClick={() => run(() => load(JSON.parse(a.params)))}>
              Reapply
            </button>
          )}
        />
      );
    case 8:
      return (
        <section>
          <h2>Simulate a transfer</h2>
          <div className="row">
            {choose} →{" "}
            <select
              value={transfer.destination}
              onChange={(a) => U({ ...transfer, destination: +a.target.value })}
            >
              {meta.warehouses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.city}
                </option>
              ))}
            </select>
            <Fields obj={transfer} set={U} keys="quantity" />
          </div>
          <p>
            Source available {r.available} → {r.available - transfer.quantity} ·
            Destination +{transfer.quantity}
          </p>
          <button
            className="primary mt-3"
            onClick={() => {
              if (confirm("Commit this simulated transfer?"))
                mutate("inventory/transfer", { ...transfer, item: r.id });
            }}
          >
            Confirm transfer
          </button>
        </section>
      );
    case 9:
      return (
        <>
          <section>
            <h2>Demonstration calendar · {d.future[0].date} onwards</h2>
            <div className="grid grid-cols-7 gap-1">
              {d.future.map((a) => (
                <button
                  key={a.date}
                  className={"flex-col !px-0 " + (a.event ? "warn" : "")}
                  title={a.event || "Schedule event"}
                  onClick={() => {
                    J(0);
                    E({ ...blank, start: a.date, end: a.date });
                  }}
                >
                  {a.date.slice(5)}
                  <small>{fmt(Math.round(a.forecast))}</small>
                </button>
              ))}
            </div>
            <p>
              Select a day to schedule an event. Highlighted days include
              adjustments. Numbers show expected units.
            </p>
          </section>
          <section>
            <h2>{id ? "Edit" : "New"} event</h2>
            <div className="row">
              <select
                value={e.kind}
                onChange={(a) => E({ ...e, kind: a.target.value })}
              >
                {[
                  "Promotion",
                  "Festival",
                  "Holiday",
                  "Flash sale",
                  "Seasonal",
                  "Campaign",
                ].map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <select
                value={e.product}
                onChange={(a) => E({ ...e, product: +a.target.value })}
              >
                <option value={0}>All products</option>
                {all.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <Fields obj={e} set={E} keys="name start end discount multiplier" />
            <div className="row">
              <button
                className="primary"
                onClick={() =>
                  run(async () => {
                    await api(
                      "promotions" + (id ? "/" + id : ""),
                      e,
                      id ? "PUT" : "POST",
                    );
                    J(0);
                    E(blank);
                    await load(d.q);
                  })
                }
              >
                Save event
              </button>
              <button
                onClick={() => {
                  J(0);
                  E(blank);
                }}
              >
                Clear
              </button>
            </div>
          </section>
          <Table
            data={d.events}
            title="Scheduled events"
            cols="name kind product start end multiplier discount"
            action={(a) => (
              <div className="row">
                <button
                  onClick={() => {
                    const { id, ...rest } = a;
                    J(id);
                    E(rest);
                  }}
                >
                  Edit
                </button>
                <button
                  onClick={() => {
                    if (confirm("Delete event?"))
                      mutate("promotions/" + a.id, undefined, "DELETE");
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          />
          <Table
            title="Calendar impact"
            data={d.future.filter((a) => a.event)}
            cols="date event baseline forecast stock"
          />
        </>
      );
    case 10:
      return (
        <>
          <section>
            <h2>Live simulation · {state}</h2>
            <div className="row">
              {["start", "pause", "resume", "stop"].map((a) => (
                <button
                  key={a}
                  onClick={() =>
                    run(async () =>
                      B((await api("simulation/" + a, {})).status),
                    )
                  }
                >
                  {a}
                </button>
              ))}
              <label>
                Seconds per tick
                <input
                  type="number"
                  min={2}
                  value={speed}
                  onChange={(a) => S(+a.target.value)}
                />
              </label>
            </div>
            <p>
              Runs while this screen is open. Transactions change demo stock and
              scheduled receipts. Historical demand stays fixed. A spike adds
              30% for three forecast days until the next tick.
            </p>
          </section>
          <Tiles
            values={{
              Available: d.inventory.reduce((a, b) => a + b.available, 0),
              "At risk": d.inventory.filter((a) => a.days).length,
              Alerts: d.alerts.length,
            }}
          />
          <Table
            data={linked(rows.filter((a) => a.kind))}
            title="Simulation feed"
            cols="id time kind name city impact"
          />
        </>
      );
    case 11:
      return (
        <>
          <section>
            <h2>Data source</h2>
            <div className="row">
              <select
                value={q.source}
                onChange={(a) => Q({ ...q, source: a.target.value })}
              >
                <option>Synthetic</option>
                <option>Uploaded</option>
              </select>
              <button onClick={() => run(() => load())}>Switch dataset</button>
              <button
                onClick={() =>
                  (location.href =
                    "/api/data/export?source=" +
                    q.source +
                    "&product=" +
                    q.product +
                    "&warehouse=" +
                    q.warehouse)
                }
              >
                Export sales CSV
              </button>
            </div>
            <p>
              Demo includes 450 days × 500 series. Exports filter by product and
              centre. Upload uses recorded sales as a demand proxy and retains
              the demo stock ledger.
            </p>
          </section>
          <section>
            <h2>Import historical sales</h2>
            <p>
              Use product IDs 1–100 and exact centre names. Dates must follow
              YYYY-MM-DD. Last duplicate wins. Import replaces the previous
              upload. A 7-day forecast needs at least 34 consecutive days.
            </p>
            <div className="row my-4">
              <button
                onClick={() =>
                  csv(
                    Array.from({ length: 90 }, (_, i) => ({
                      date: new Date(Date.UTC(2026, 8, 16 + i))
                        .toISOString()
                        .slice(0, 10),
                      product_id: 1,
                      distribution_centre: "Chennai",
                      units_sold: 10 + (i % 7),
                    })),
                    "Template",
                  )
                }
              >
                Template CSV
              </button>
              <input
                type="file"
                accept=".csv"
                onChange={(a) => {
                  F(a.target.files[0]);
                  V(null);
                }}
              />
            </div>
            <div className="row">
              <input
                type="checkbox"
                checked={fill}
                onChange={(a) => {
                  Z(a.target.checked);
                  V(null);
                }}
              />
              Fill missing days with zero
              <button onClick={() => upload(true)}>Validate & preview</button>
              <button
                disabled={!preview}
                className="primary"
                onClick={() => upload(false)}
              >
                Import
              </button>
            </div>
          </section>
          {preview && (
            <>
              <Tiles
                values={{
                  Rows: preview.records,
                  Duplicates: preview.duplicates,
                  Gaps: preview.gaps,
                }}
              />
              <Table
                data={preview.sample}
                cols={Object.keys(preview.sample[0]).join(" ")}
                title="Preview"
              />
            </>
          )}
          <Table
            data={d.history}
            cols="date actual sold"
            title="Selected history"
          />
        </>
      );
    case 12:
      return (
        <>
          <Table
            title="Purchase orders"
            data={linked(d.orders).map((a) => ({
              ...a,
              cost: d.inventory.find((i) => i.id === a.item).cost * a.quantity,
            }))}
            cols="id name supplier city quantity arrival cost status"
            action={(a) => (
              <div className="row">
                {(
                  {
                    Pending: ["Approved", "Cancelled"],
                    Approved: ["Received", "Cancelled"],
                  }[a.status] || []
                ).map((status) => (
                  <button
                    key={status}
                    onClick={() =>
                      mutate("purchase-orders/" + a.id, { status }, "PATCH")
                    }
                  >
                    {status === "Received"
                      ? "Receive"
                      : status === "Approved"
                        ? "Approve"
                        : "Cancel"}
                  </button>
                ))}
              </div>
            )}
          />
          <p>
            Create orders in Replenishment. Only approved orders enter stock
            projections.
          </p>
          <select value={severity} onChange={(a) => Y(a.target.value)}>
            <option value="">All severities</option>
            <option>High</option>
            <option>Medium</option>
          </select>
          <Table
            title="Current alerts"
            data={linked(
              d.alerts.filter((a) => !severity || a.severity === severity),
            )}
            cols="name city severity message action status time id"
            action={(a) => (
              <div className="row">
                {["Acknowledged", "Resolved", "Open"]
                  .filter((s) => s !== a.status)
                  .map((status) => (
                    <button
                      key={status}
                      onClick={() =>
                        mutate(
                          "alerts/" + encodeURIComponent(a.id),
                          { status },
                          "PATCH",
                        )
                      }
                    >
                      {status}
                    </button>
                  ))}
              </div>
            )}
          />
        </>
      );
    case 13:
      return (
        <>
          <Tiles values={monitor} />
          <section>
            <h2>Planning defaults</h2>
            <p>
              Mean shift compares 28 recent synthetic days with 56 reference
              days in reference standard deviations. Latency measures explicitly
              saved forecasts. Service and forecast error thresholds use
              percentages. Review, critical stock warning and excess cover use
              days.
            </p>
            <Fields
              obj={q}
              set={Q}
              keys="service review warning excess error"
            />
            <button
              onClick={() =>
                mutate(
                  "settings",
                  {
                    ...defaults,
                    method: q.method,
                    horizon: q.horizon,
                    service: q.service,
                    review: q.review,
                    warning: q.warning,
                    excess: q.excess,
                    error: q.error,
                  },
                  "PUT",
                )
              }
            >
              Save as startup defaults
            </button>
          </section>
        </>
      );
  }
}
