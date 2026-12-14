import React, { useState } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Bar,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import {
  Activity,
  Boxes,
  ChartNoAxesCombined,
  TriangleAlert,
  Wallet,
  Target,
} from "lucide-react";
export const fmt = (v) =>
  v == null
    ? "—"
    : typeof v === "number"
      ? v.toLocaleString("en-IN", { maximumFractionDigits: 2 })
      : String(v);
export async function api(url, data, method = data ? "POST" : "GET") {
  const r = await fetch("/api/" + url, {
    method,
    headers:
      data instanceof FormData ? {} : { "Content-Type": "application/json" },
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
  const x = await r.json();
  if (!r.ok)
    throw Error(
      typeof x.detail === "string"
        ? x.detail
        : x.detail?.[0]?.msg || "Request failed",
    );
  return x;
}
export function csv(rows, name) {
  if (!rows.length) return;
  const quote = (x) => '"' + String(x ?? "").replaceAll('"', '""') + '"';
  const keys = Object.keys(rows[0]),
    a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        [keys, ...rows.map((r) => keys.map((k) => r[k]))]
          .map((r) => r.map(quote).join(","))
          .join("\n"),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Tiles({ values }) {
  return (
    <div className="tiles">
      {Object.entries(values).map(([k, v], i) => {
        const Icon = [
          Boxes,
          Activity,
          ChartNoAxesCombined,
          TriangleAlert,
          Wallet,
          Target,
        ][i % 6];
        return (
          <div className="tile" key={k}>
            <p className="row justify-between">
              {k}
              <Icon size={18} />
            </p>
            <strong>{fmt(v)}</strong>
          </div>
        );
      })}
    </div>
  );
}
export function Table({ data, cols, action, title = "Records" }) {
  const [s, S] = useState(""),
    [sort, Sort] = useState([]),
    [limit, L] = useState(50);
  const keys = cols.split(" "),
    rows = data.filter((r) =>
      keys.some((k) => String(r[k]).toLowerCase().includes(s.toLowerCase())),
    );
  const [key, dir] = sort;
  if (key)
    rows.sort(
      (a, b) =>
        dir *
        String(a[key] ?? "zz").localeCompare(
          String(b[key] ?? "zz"),
          undefined,
          { numeric: true },
        ),
    );
  return (
    <section>
      <div className="row justify-between">
        <b>
          {title} · {rows.length}
        </b>
        <input
          placeholder="Search records"
          value={s}
          onChange={(e) => S(e.target.value)}
        />
        <button onClick={() => csv(rows, title)}>Export CSV</button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {action && <th>Action</th>}
              {keys.map((k) => (
                <th key={k} onClick={() => Sort([k, k === key ? -dir : 1])}>
                  {k.replace(/([A-Z][a-z])/g, " $1")}
                  {k === key ? (dir === 1 ? " ↑" : " ↓") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r, i) => (
              <tr key={i}>
                {action && <td>{action(r)}</td>}
                {keys.map((k) => (
                  <td key={k}>
                    {["status", "severity"].includes(k) ? (
                      <span
                        className={
                          "badge " +
                          (["Healthy", "Received", "Resolved"].includes(r[k])
                            ? ""
                            : "warn")
                        }
                      >
                        {r[k]}
                      </span>
                    ) : (
                      fmt(r[k])
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-5">No matching records</p>}
        {rows.length > limit && (
          <button onClick={() => L(limit + 100)}>Show more</button>
        )}
      </div>
    </section>
  );
}
const colors = ["#0d9488", "#8b5cf6", "#2563eb", "#f59e0b"];
export function Chart({
  title,
  data,
  fields,
  x = "date",
  bars = false,
  marker,
  height = 270,
}) {
  return (
    <section className="chart">
      <h2>{title}</h2>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={data}
          margin={{ top: 8, left: 2, right: 16, bottom: 4 }}
        >
          <CartesianGrid
            vertical={false}
            stroke="#e2e8f0"
            strokeDasharray="4 4"
          />
          <XAxis
            dataKey={x}
            tickFormatter={(v) => (x === "date" ? v.slice(5) : v)}
            tickLine={false}
            axisLine={false}
            minTickGap={25}
          />
          <YAxis
            width={58}
            tickFormatter={(v) =>
              Math.abs(v) > 999 ? (v / 1000).toFixed(1) + "k" : v
            }
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            labelFormatter={(v, p) => v + " " + (p?.[0]?.payload?.event || "")}
          />
          <Legend />
          {marker && (
            <Area
              dataKey="interval"
              stroke="none"
              fill="#c4b5fd"
              fillOpacity={0.5}
              isAnimationActive={false}
            />
          )}
          {fields
            .split(" ")
            .map((k, i) =>
              bars ? (
                <Bar
                  key={k}
                  dataKey={k}
                  fill={colors[i]}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              ) : (
                <Line
                  key={k}
                  dataKey={k}
                  stroke={colors[i]}
                  strokeWidth={2.3}
                  dot={data.length < 5}
                  isAnimationActive={false}
                />
              ),
            )}
          {marker && (
            <ReferenceLine x={marker} stroke="#7c3aed" strokeDasharray="4 4" />
          )}
          {data
            .filter((r) => r.event)
            .map((r) => (
              <ReferenceDot
                key={r.date}
                x={r.date}
                y={r.forecast}
                r={4}
                fill="#f59e0b"
              />
            ))}
        </ComposedChart>
      </ResponsiveContainer>
    </section>
  );
}
export function Fields({ obj, set, keys }) {
  return (
    <div className="row filters">
      {keys.split(" ").map((k) => (
        <label key={k}>
          {k.replace(/([A-Z])/g, " $1")}
          <input
            type={typeof obj[k] === "number" ? "number" : "text"}
            step="any"
            value={obj[k]}
            onChange={(e) =>
              set({
                ...obj,
                [k]:
                  typeof obj[k] === "number" ? +e.target.value : e.target.value,
              })
            }
          />
        </label>
      ))}
    </div>
  );
}
