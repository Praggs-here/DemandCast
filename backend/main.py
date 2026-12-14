from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import Response, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ConfigDict
from typing import Literal
from functools import lru_cache
from datetime import date, timedelta
import json, time, io
from .database import *
from .forecasting_engine import evaluate, methods, metrics, pct
from .inventory_optimizer import recommend, depletion

seed()
app = FastAPI(title="DemandCast", version="1.0")


@app.exception_handler(ValueError)
async def invalid(request, exc):
    return JSONResponse({"detail": str(exc)}, 422)


class Model(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")


class Query(Model):
    product: int = 0
    warehouse: int = 0
    category: str = ""
    source: Literal["Synthetic", "Uploaded"] = "Synthetic"
    method: str = "Auto"
    horizon: Literal[7, 14, 30, 60, 90] = 30
    lookback: int = Field(90, ge=7, le=365)
    service: float = Field(95, gt=50, lt=100)
    review: int = Field(14, ge=0, le=365)
    delay: int = Field(0, ge=0, le=365)
    upper: bool = False
    demand: float = Field(1, ge=0, le=5)
    promotion: float = Field(1, ge=0, le=5)
    holiday: float = Field(1, ge=0, le=5)
    competitor: float = Field(0, ge=-100, le=100)
    market: float = Field(100, ge=0, le=300)
    web: float = Field(100, ge=0, le=300)
    economy: float = Field(1, ge=0, le=3)
    availability: float = Field(100, ge=0, le=100)
    warning: int = Field(4, ge=1, le=90)
    excess: int = Field(45, ge=1, le=365)
    error: int = Field(35, ge=1)
    name: str = "Scenario"


def one(c, table, id):
    r = c.execute(f"select * from {table} where id=?", (id,)).fetchone()
    if not r:
        raise HTTPException(404, "Record not found")
    return dict(r)


@lru_cache(2)
def history(source):
    with db() as c:
        table = "sales" if source == "Synthetic" else "uploads"
        if not rows(c, "select name from sqlite_master where name=?", table):
            raise ValueError("Import a CSV first")
        a = pd.read_sql(f"select date,item,demand,sold from {table}", c)
        return a.pivot(
            index="date", columns="item", values=["demand", "sold"]
        ).sort_index()


join = "select i.*,p.sku,p.name,p.category,p.cost,p.price,p.lead,p.minimum,p.pack,p.supplier,w.city from inventory i join products p on p.id=i.product join warehouses w on w.id=i.warehouse"


def records(c):
    return rows(c, join + " order by i.id")


def series(dates, **cols):
    return [
        dict(date=str(d.date()), **{k: round(float(v[i]), 2) for k, v in cols.items()})
        for i, d in enumerate(dates)
    ]


def plan(q, save=""):
    start = time.perf_counter()
    if q.method not in methods + ["Auto"]:
        raise ValueError("Unknown method")
    h, n = q.horizon, q.lookback
    data = history(q.source)
    with db() as c:
        items = [
            r
            for r in records(c)
            if r["id"] in data.demand
            and (not q.product or r["product"] == q.product)
            and (not q.warehouse or r["warehouse"] == q.warehouse)
            and (not q.category or r["category"] == q.category)
        ]
        if not items:
            raise ValueError(
                "No matching records. Clear filters or choose another dataset."
            )
        ids = [r["id"] for r in items]
        frame = data.demand[ids].dropna(how="all")
        dates = pd.to_datetime(frame.index)
        if frame.isna().any().any() or (dates[-1] - dates[0]).days + 1 != len(dates):
            raise ValueError(
                "Missing observations. Select one complete series or import with explicit zero fill."
            )
        x = frame.to_numpy(dtype=float).T
        base, pred, lo, hi, score = evaluate(x, h, n, q.method)
        future = pd.date_range(dates[-1] + timedelta(days=1), periods=max(30, h))
        events = rows(c, "select * from events")
        orders = rows(c, "select * from orders where status='Approved'")
        adjusted = base.copy()
        prices = np.array([r["price"] for r in items], dtype=float)[:, None]
        promo_prices = np.repeat(prices, len(future), axis=1)
        signal = rows(c, "select * from simulation order by id desc limit 1")
        if (
            signal
            and q.source == "Synthetic"
            and signal[0]["item"] in ids
            and signal[0]["kind"] == "Demand spike"
        ):
            i = ids.index(signal[0]["item"])
            adjusted[i, :3] *= 1.3

        factors = [
            dict(name="Live spike", units=round(float((adjusted - base).sum()), 2))
        ]
        labels = [""] * len(future)
        for e in events:
            mask = np.array(
                [not e["product"] or r["product"] == e["product"] for r in items]
            )
            idx = (future >= e["start"]) & (future <= e["end"])
            if mask.any() and idx[:h].any():
                prior = adjusted[:, :h].sum()
                promo_prices[np.ix_(mask, idx)] *= 1 - e["discount"] / 100
                adjusted[np.ix_(mask, idx)] *= e["multiplier"]
                factors.append(
                    dict(
                        name=e["name"],
                        units=round(float(adjusted[:, :h].sum() - prior), 2),
                    )
                )
                for j in np.flatnonzero(idx):
                    labels[j] += e["name"] + " "
        for name, m in [
            ("Demand", q.demand),
            ("Promotion", q.promotion),
            ("Holiday", q.holiday),
            ("Competitor", 1 + q.competitor / 200),
            ("Market", q.market / 100),
            ("Web", q.web / 100),
            ("Economy", q.economy),
        ]:
            factors.append(
                dict(name=name, units=round(float(adjusted[:, :h].sum() * (m - 1)), 2))
            )
            adjusted *= m
        y = adjusted[:, :h].sum(axis=0)
        b = base[:, :h].sum(axis=0)
        scale = np.divide(y, b, out=np.ones(h), where=b > 0)
        lower = np.maximum(0, y + lo * scale)
        upper = y + hi * scale
        projections = np.zeros(h)
        baselineStock = np.zeros(h)
        alerts = []
        for i, r in enumerate(items):
            incoming = np.zeros(h)
            normal = np.zeros(h)
            count = 0
            for o in orders:
                if o["item"] != r["id"]:
                    continue
                count += o["quantity"]
                j = max(0, (date.fromisoformat(o["arrival"]) - future[0].date()).days)
                if j < h:
                    normal[j] += o["quantity"]
                if j + q.delay < h:
                    incoming[j + q.delay] += o["quantity"]
            stock = r["stock"] - r["reserved"]
            available = int(stock * q.availability / 100)
            demand = adjusted[i, :h].copy()
            if q.upper:
                demand += np.divide(
                    demand, y, out=np.full(h, 1 / len(items)), where=y > 0
                ) * (upper - y)
            lead = r["lead"] + q.delay
            risk, path = depletion(
                available, demand, incoming, future, lead, r["price"]
            )
            before, old = depletion(
                stock, base[i, :h], normal, future, r["lead"], r["price"]
            )
            projections += path
            baselineStock += old
            mean = float(demand.mean())
            std = float(x[i, -n:].std(ddof=1))

            def rec(s, l, m):
                return recommend(
                    s,
                    count,
                    0,
                    l,
                    q.service,
                    q.review,
                    r["minimum"],
                    r["pack"],
                    m,
                    std,
                    r["cost"],
                )

            calc = rec(available, lead, mean)
            status = (
                "Out of stock"
                if not available
                else (
                    "Critical stock"
                    if risk["days"] and risk["days"] <= q.warning
                    else (
                        "Low stock"
                        if available <= calc["reorderPoint"]
                        else "Overstock" if available > q.excess * mean else "Healthy"
                    )
                )
            )
            r.update(
                available=available,
                daily=round(mean, 2),
                std=round(std, 3),
                forecast=round(float(demand.sum()), 2),
                incoming=count,
                status=status,
                value=round(r["cost"] * available, 2),
                baseOrder=rec(stock, r["lead"], base[i, :h].mean())["order"],
                baseStockout=before["stockout"],
                WMAPE=metrics(x[i, -h:], pred[i])["WMAPE"],
                **risk,
                **calc,
            )

            def alert(msg, severity, action):
                key = f"{q.source}-{r['id']}-{msg}"
                alerts.append((key, r["id"], severity, msg, action))

            if status != "Healthy":
                alert(
                    status,
                    (
                        "High"
                        if status in ["Critical stock", "Out of stock"]
                        else "Medium"
                    ),
                    "Transfer excess" if status == "Overstock" else "Review order",
                )
            if (
                risk["days"]
                and not before["days"]
                and adjusted[i, :h].sum() > base[i, :h].sum()
            ):
                alert("Scenario shortage", "High", "Review event stock")
            if q.delay and count:
                alert("Delivery delay", "Medium", "Contact supplier")
            if risk["days"]:
                alert("Projected stockout", "High", "Check delivery date")
            if (r["WMAPE"] or 0) > q.error:
                alert("High forecast error", "Medium", "Compare methods")
            if x[i, -1] > x[i, -29:-1].mean() + 3 * x[i, -29:-1].std():
                alert("Demand spike", "High", "Check demand")
        for field in ["category", "city"]:
            groups = []
            for label in sorted(set(r[field] for r in items)):
                mask = [r[field] == label for r in items]
                groups.append(
                    dict(
                        name=label,
                        **metrics(x[mask, -h:].sum(axis=0), pred[mask].sum(axis=0)),
                    )
                )
            score[field] = groups
        score["horizons"] = [
            dict(
                days=j, **metrics(x[:, -h:][:, :j].sum(axis=0), pred[:, :j].sum(axis=0))
            )
            for j in [7, 14, 30, 60, 90]
            if j <= h
        ]
        hist = x.sum(axis=0)
        out = dict(
            inventory=items,
            evaluation=score,
            components=factors,
            history=series(
                dates[-n:],
                actual=hist[-n:],
                sold=data.sold.loc[frame.index, ids].sum(axis=1).values[-n:],
            ),
            test=series(
                dates[-h:],
                actual=hist[-h:],
                predicted=pred.sum(axis=0),
                error=pred.sum(axis=0) - hist[-h:],
            ),
            future=series(
                future[:h],
                forecast=y,
                baseline=b,
                lower=lower,
                upper=upper,
                stock=projections,
                baseStock=baselineStock,
            ),
            total=round(float(y.sum()), 2),
            baseline=round(float(b.sum()), 2),
            next30=round(float(adjusted[:, :30].sum()), 2),
            growth=pct(y.mean() - hist[-min(h, n) :].mean(), hist[-min(h, n) :].mean()),
            revenueChange=round(
                float(
                    (adjusted[:, :h] * promo_prices[:, :h] - base[:, :h] * prices).sum()
                ),
                2,
            ),
            orders=rows(c, "select * from orders order by id desc"),
            events=events,
        )
        for label, keys in [
            ("weekday", dates[-n:].day_name()),
            ("month", dates[-n:].strftime("%b")),
        ]:
            pattern = (
                pd.Series(hist[-n:], index=keys).groupby(level=0, sort=False).mean()
            )
            out[label] = [
                dict(name=k, units=round(float(v), 2)) for k, v in pattern.items()
            ]
        for j, a in enumerate(out["future"]):
            a["event"] = labels[j]
        if items:
            c.executemany(
                "insert or ignore into alerts(id,item,severity,message,action) values(?,?,?,?,?)",
                alerts,
            )
            keys = {a[0] for a in alerts}
            out["alerts"] = [
                a
                for a in rows(c, "select * from alerts order by time desc")
                if a["id"] in keys
            ]
        if save:
            params = q.model_dump_json()
            result = json.dumps(
                {
                    k: v
                    for k, v in out.items()
                    if k not in ["inventory", "orders", "events"]
                }
            )
            ms = round((time.perf_counter() - start) * 1000, 2)
            if save == "forecasts":
                out["id"] = c.execute(
                    "insert into forecasts(params,result,ms) values(?,?,?)",
                    (params, result, ms),
                ).lastrowid
            else:
                out["id"] = c.execute(
                    "insert into scenarios(params,result) values(?,?)", (params, result)
                ).lastrowid
        return out


@app.post("/api/plan")
def compute(q: Query):
    return plan(q)


@app.get("/api/dashboard")
def dashboard():
    return plan(Query())


@app.post("/api/forecast/generate")
def generate(q: Query):
    return plan(q, "forecasts")


@app.post("/api/scenarios/simulate")
def simulate(q: Query):
    return plan(q, "scenarios")


@app.post("/api/forecast/backtest")
@app.post("/api/forecast/compare")
def compare(q: Query):
    return plan(q)["evaluation"]


@app.get("/api/forecast/explain/{id}")
def explain(id: int):
    return json.loads(one(db(), "forecasts", id)["result"])


@app.get("/api/inventory")
@app.get("/api/inventory/stockout-risk")
def inventory():
    return dashboard()["inventory"]


@app.get("/api/products/{id}")
def product(id: int):
    return one(db(), "products", id)


@app.get("/api/warehouses/{id}")
def warehouse(id: int):
    return one(db(), "warehouses", id)


def listing(table):
    def get():
        fields = (
            'id,time,params,json_extract(result,"$.total") as total'
            if table in ["forecasts", "scenarios"]
            else "*"
        )
        return rows(db(), f"select {fields} from {table} order by id desc")

    return get


for route, table in zip(
    [
        "products",
        "warehouses",
        "promotions",
        "scenarios",
        "alerts",
        "purchase-orders",
        "forecast/history",
        "simulation/feed",
    ],
    [
        "products",
        "warehouses",
        "events",
        "scenarios",
        "alerts",
        "orders",
        "forecasts",
        "simulation",
    ],
):
    app.get("/api/" + route, name=table)(listing(table))


class Stock(Model):
    stock: int = Field(ge=0, le=10**9)


@app.put("/api/inventory/{id}")
def update(id: int, a: Stock):
    with db() as c:
        c.execute("begin immediate")
        r = one(c, "inventory", id)
        if a.stock < r["reserved"]:
            raise ValueError("Stock must cover reservations")
        c.execute("update inventory set stock=? where id=?", (a.stock, id))
        return one(c, "inventory", id)


class Calc(Stock):
    incoming: int = Field(ge=0)
    backorders: int = Field(ge=0)
    lead: int = Field(gt=0, le=730)
    service: float = Field(gt=50, lt=100)
    review: int = Field(ge=0)
    minimum: int = Field(gt=0)
    pack: int = Field(gt=0)
    mean: float = Field(ge=0)
    std: float = Field(ge=0)
    cost: float = Field(ge=0)


@app.post("/api/inventory/replenishment")
def replenish(a: Calc):
    return recommend(**a.model_dump())


@app.get("/api/health")
def health():
    return dict(
        database=db().execute("pragma quick_check").fetchone()[0],
        engine="Statistical Forecasting",
        version="1.0",
    )


@app.get("/api/settings")
def settings():
    return {
        r["key"]: json.loads(r["value"]) for r in rows(db(), "select * from settings")
    }


@app.put("/api/settings")
def configure(q: Query):
    with db() as c:
        c.execute(
            "insert or replace into settings values('defaults',?)",
            (q.model_dump_json(),),
        )
    return settings()


class Transfer(Model):
    item: int
    destination: int
    quantity: int = Field(gt=0, le=10**8)


@app.post("/api/inventory/transfer")
def transfer(a: Transfer):
    with db() as c:
        c.execute("begin immediate")
        r = one(c, "inventory", a.item)
        one(c, "warehouses", a.destination)
        if r["warehouse"] == a.destination or r["stock"] - r["reserved"] < a.quantity:
            raise ValueError("Choose a different centre and sufficient available stock")
        c.execute("update inventory set stock=stock-? where id=?", (a.quantity, a.item))
        c.execute(
            "update inventory set stock=stock+? where product=? and warehouse=?",
            (a.quantity, r["product"], a.destination),
        )
        c.execute(
            "insert into transfers(item,destination,quantity) values(?,?,?)",
            (a.item, a.destination, a.quantity),
        )
        return {"moved": a.quantity}


class Order(Model):
    item: int
    quantity: int = Field(gt=0, le=10**8)
    lead: int = Field(gt=0, le=730)


@app.post("/api/purchase-orders")
def order(a: Order):
    with db() as c:
        one(c, "inventory", a.item)
        arrival = date(2026, 12, 14) + timedelta(days=a.lead)
        id = c.execute(
            "insert into orders(item,quantity,arrival,status) values(?,?,?,'Pending')",
            (a.item, a.quantity, arrival.isoformat()),
        ).lastrowid
        return one(c, "orders", id)


class Status(Model):
    status: str


@app.patch("/api/purchase-orders/{id}")
def transition(id: int, a: Status):
    with db() as c:
        c.execute("begin immediate")
        r = one(c, "orders", id)
        if a.status not in {
            "Pending": ["Approved", "Cancelled"],
            "Approved": ["Received", "Cancelled"],
        }.get(r["status"], []):
            raise ValueError("Order cannot make this transition")
        if a.status == "Received":
            c.execute(
                "update inventory set stock=stock+? where id=?",
                (r["quantity"], r["item"]),
            )
        c.execute("update orders set status=? where id=?", (a.status, id))
        return one(c, "orders", id)


@app.patch("/api/alerts/{id}")
def update_alert(id: str, a: Status):
    if a.status not in ["Acknowledged", "Resolved", "Open"]:
        raise ValueError("Invalid status")
    with db() as c:
        c.execute("update alerts set status=? where id=?", (a.status, id))
        return one(c, "alerts", id)


class Event(Model):
    name: str = Field(min_length=1, max_length=64)
    kind: str
    product: int = Field(ge=0, le=100)
    start: date
    end: date
    multiplier: float = Field(ge=0, le=5)
    discount: float = Field(ge=0, le=100)


@app.post("/api/promotions")
@app.put("/api/promotions/{id}")
def event(a: Event, id: int | None = None):
    if a.start <= date(2026, 12, 14) or a.start > a.end:
        raise ValueError("Use a future date range after 2026-12-14")
    with db() as c:
        if id:
            one(c, "events", id)
        cur = c.execute(
            "insert or replace into events values(?,?,?,?,?,?,?,?)",
            (id, *a.model_dump(mode="json").values()),
        )
        return one(c, "events", cur.lastrowid)


@app.delete("/api/promotions/{id}")
def remove(id: int):
    with db() as c:
        c.execute("delete from events where id=?", (id,))
    return {"deleted": id}


@app.post("/api/data/upload")
def upload(file: UploadFile, fill: bool = False, preview: bool = False):
    raw = file.file.read(10_000_001)
    if len(raw) > 10_000_000:
        raise ValueError("10 MB limit")
    a = pd.read_csv(io.BytesIO(raw))
    a.columns = a.columns.str.strip().str.lower().str.replace(" ", "_")
    if a.empty or not {
        "date",
        "product_id",
        "distribution_centre",
        "units_sold",
    } <= set(a):
        raise ValueError("Use the template and include at least one row")
    a["date"] = pd.to_datetime(a.date, format="%Y-%m-%d")
    cities = {r["city"]: r["id"] for r in rows(db(), "select * from warehouses")}
    a["warehouse"] = a.distribution_centre.map(cities)
    for key in [
        "product_id",
        "units_sold",
        "inventory",
        "price",
        "competitor_price",
        "promotion",
        "holiday",
        "market_demand_index",
        "web_trend_index",
    ]:
        if key in a:
            a[key] = pd.to_numeric(a[key], errors="raise")
            v = a[key].dropna()
            if not np.isfinite(v).all() or (v < 0).any() or (v > 1e9).any():
                raise ValueError("Invalid number in " + key)
    if (
        a[["date", "product_id", "warehouse", "units_sold"]].isna().any().any()
        or not a.product_id.isin(range(1, 101)).all()
    ):
        raise ValueError("Check required fields, product IDs and city names")
    a["item"] = ((a.product_id - 1) * 5 + a.warehouse).astype(int)
    size = len(a)
    a = a.drop_duplicates(["item", "date"], keep="last").copy()
    dup = size - len(a)
    span = (a.date.max() - a.date.min()).days + 1
    if span > 3650 or span * a.item.nunique() > 1000000:
        raise ValueError("Date span too large")
    gaps = span * a.item.nunique() - len(a)
    if fill:
        idx = pd.MultiIndex.from_product(
            [a.item.unique(), pd.date_range(a.date.min(), a.date.max())],
            names=["item", "date"],
        )
        a = a.set_index(["item", "date"]).reindex(idx).reset_index()
        a["units_sold"] = a.units_sold.fillna(0)
    a["date"] = a.date.dt.strftime("%Y-%m-%d")
    a["sold"] = a["demand"] = a.units_sold
    a["source"] = "Uploaded"
    a = a[
        [
            k
            for k in [
                "item",
                "date",
                "sold",
                "demand",
                "source",
                "inventory",
                "price",
                "competitor_price",
                "promotion",
                "holiday",
                "market_demand_index",
                "web_trend_index",
            ]
            if k in a
        ]
    ]
    if not preview:
        with db() as c:
            a.to_sql("uploads", c, index=False, if_exists="replace")
        history.cache_clear()
    return dict(
        records=len(a),
        duplicates=dup,
        gaps=gaps,
        missing=a.isna().sum().to_dict(),
        sample=json.loads(a.head().to_json(orient="records")),
    )


@app.get("/api/sales/history")
def sales(source: str = "Synthetic", item: int = 1):
    a = history(source)
    if item not in a.demand:
        raise ValueError("No history")
    return a.xs(item, level=1, axis=1).dropna().reset_index().to_dict("records")


@app.get("/api/data/export")
def export(source: str = "Synthetic", product: int = 0, warehouse: int = 0):
    history(source)
    table = "sales" if source == "Synthetic" else "uploads"
    q = f"select s.date,i.product as product_id,w.city as distribution_centre,s.sold as units_sold,s.* from {table} s join inventory i on s.item=i.id join warehouses w on i.warehouse=w.id where (?=0 or i.product=?) and (?=0 or i.warehouse=?)"
    a = pd.read_sql(q, db(), params=[product, product, warehouse, warehouse])
    return Response(
        a.loc[:, ~a.columns.duplicated()].to_csv(index=False),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=sales.csv"},
    )


@app.get("/api/simulation/status")
def state():
    return {"status": settings().get("simulation", "stop")}


@app.post("/api/simulation/{command}")
def live(command: Literal["start", "pause", "resume", "stop", "tick"]):
    with db() as c:
        c.execute("begin immediate")
        if command != "tick":
            c.execute(
                "insert or replace into settings values('simulation',?)",
                (json.dumps(command),),
            )
        elif state()["status"] in ["start", "resume"]:
            i = c.execute("select count(*) from simulation").fetchone()[0]
            item = i * 37 % 500 + 1
            r = one(c, "inventory", item)
            kind = ["Sale", "Demand spike", "Delivery", "Supplier delay"][i % 4]
            units = [-5, -45, 90, 0][i % 4]
            units = max(units, r["reserved"] - r["stock"])
            c.execute("update inventory set stock=stock+? where id=?", (units, item))
            if kind == "Supplier delay":
                c.execute(
                    "update orders set arrival=date(arrival,'+2 days') where item=? and status='Approved'",
                    (item,),
                )
            c.execute(
                "insert into simulation(item,kind,impact) values(?,?,?)",
                (
                    item,
                    kind,
                    (
                        f"{units:+d} units"
                        if units
                        else (
                            "Approved receipts +2 days"
                            if i % 4 == 3
                            else "No available stock"
                        )
                    ),
                ),
            )
    return state()


@app.get("/api/monitoring")
def monitor():
    y = history("Synthetic").demand.sum(axis=1).values
    ref = y[-84:-28]
    shift = abs(y[-28:].mean() - ref.mean()) / ref.std() if ref.std() else None
    return {
        **health(),
        **rows(
            db(),
            "select count(*) as saved,round(avg(ms),1) as latencyMS,max(time) as lastSaved from forecasts",
        )[0],
        "meanShiftSD": shift,
        "simulation": state()["status"],
    }


app.mount(
    "/", StaticFiles(directory=root / "frontend/dist", html=True, check_dir=False)
)
