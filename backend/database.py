import sqlite3, os
from pathlib import Path
import numpy as np
import pandas as pd

root = Path(__file__).resolve().parents[1]
(root / "data").mkdir(exist_ok=True)
path = os.getenv("DEMAND_DB", str(root / "data/demand.db"))


def db():
    c = sqlite3.connect(path, timeout=20)
    c.row_factory = sqlite3.Row
    return c


def rows(c, q, *args):
    return [dict(x) for x in c.execute(q, args)]


def seed():
    with db() as c:
        if c.execute("select 1 from sqlite_master where name='sales'").fetchone():
            return
        c.executescript("""
        create table products(id integer primary key,sku,name,category,supplier,cost,price,lead,minimum,pack,storage,shelf);
        create table warehouses(id integer primary key,city,capacity);
        create table inventory(id integer primary key,product,warehouse,stock,reserved);
        create table orders(id integer primary key,item,quantity,arrival,status);
        create table transfers(id integer primary key,item,destination,quantity,time default current_timestamp);
        create table events(id integer primary key,name,kind,product,start,end,multiplier,discount);
        create table forecasts(id integer primary key,params,result,ms,time default current_timestamp);
        create table scenarios(id integer primary key,params,result,time default current_timestamp);
        create table alerts(id text primary key,item,severity,message,action,status default 'Open',time default current_timestamp);
        create table simulation(id integer primary key,item,kind,impact,time default current_timestamp);
        create table settings(key primary key,value);
        """)
        rng = np.random.default_rng(42)
        cities = "Chennai Bengaluru Mumbai Delhi Hyderabad".split()
        cats = "Groceries|Electronics|Personal care|Household products|Fashion|Beverages|Health and wellness|Stationery".split(
            "|"
        )
        names = [
            "Basmati Rice|Toor Dal|Wheat Flour|Coconut Oil|Sea Salt",
            "USB Cable|Travel Adapter|Earbuds|Power Bank|Desk Lamp",
            "Face Wash|Hand Cream|Shampoo|Body Wash|Sunscreen",
            "Dish Soap|Floor Cleaner|Laundry Powder|Kitchen Towels|Sponges",
            "Cotton Tee|Sport Socks|Linen Shirt|Cap|Tote Bag",
            "Green Tea|Filter Coffee|Mango Juice|Soda Water|Lemon Tea",
            "Yoga Mat|Protein Bar|Oat Mix|Herbal Tea|Gym Towel",
            "Gel Pen|Notebook|Marker|File Folder|Sticky Notes",
        ]
        for w, city in enumerate(cities, 1):
            c.execute("insert into warehouses values(?,?,?)", (w, city, 95000))
        dates = pd.date_range(end="2026-12-14", periods=450)
        t = np.arange(len(dates))
        holiday = np.isin(dates.strftime("%m-%d"), ["12-25", "01-01", "08-15", "11-08"])
        frames = []
        for i in range(100):
            k = i % 8
            name = (
                ["Aura", "Terra", "Nova"][i // 40]
                + " "
                + names[k].split("|")[i // 8 % 5]
            )
            price = int(rng.integers(70, 500)) * (4 if k == 1 else 1)
            base = int(rng.integers(6, 42))
            c.execute(
                "insert into products values(?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    i + 1,
                    f"DC-{1001+i}",
                    name,
                    cats[k],
                    cities[k % 5] + " Trading",
                    round(price * 0.65, 2),
                    price,
                    int(rng.integers(3, 15)),
                    24,
                    6,
                    price * 0.12,
                    180 if k in [0, 5] else None,
                ),
            )
            for w in range(5):
                j = i * 5 + w + 1
                promo = (t + j) % 41 < 4
                seasonal = np.sin(t / 58 + k)
                market = 100 + 10 * np.sin(t / 30) + rng.normal(0, 3, len(t))
                rate = (
                    base
                    * (0.8 + w * 0.1)
                    * (
                        1
                        + t / 2400
                        + 0.15 * seasonal
                        + 0.25 * (dates.weekday >= 5)
                        + 0.5 * holiday
                        + 0.38 * promo
                        + 0.07 * np.cos(t / 4.8)
                    )
                    * market
                    / 100
                )
                demand = rng.poisson(rate * np.where(rng.random(len(t)) < 0.01, 2, 1))
                stock = rng.integers(base * 3, base * 35, len(t))
                stock[rng.random(len(t)) < 0.025] = 0
                on = int(stock[-1])
                c.execute(
                    "insert into inventory values(?,?,?,?,?)",
                    (j, i + 1, w + 1, on, on // 12),
                )
                frames.append(
                    pd.DataFrame(
                        dict(
                            date=dates.strftime("%Y-%m-%d"),
                            item=j,
                            demand=demand,
                            sold=np.minimum(stock, demand),
                            inventory=stock,
                            price=price * (1 - 0.15 * promo),
                            competitor=price * rng.uniform(0.9, 1.1, len(t)),
                            promotion=promo,
                            discount=15 * promo,
                            holiday=holiday,
                            season=seasonal,
                            web=market + rng.normal(0, 5, len(t)),
                            market=market,
                            macro=100 + t / 100,
                            source="Synthetic",
                        )
                    )
                )
        c.execute(
            "insert into events values(1,'Christmas','Holiday',0,'2026-12-25','2026-12-25',1.22,0)"
        )
        c.execute(
            "insert into events values(2,'Year end sale','Promotion',0,'2026-12-28','2026-12-31',1.18,10)"
        )
        pd.concat(frames).to_sql("sales", c, index=False)
        c.execute("create unique index daily on sales(item,date)")


if __name__ == "__main__":
    seed()
