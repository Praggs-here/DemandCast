from statistics import NormalDist
from math import sqrt, ceil
from datetime import timedelta
import numpy as np


def recommend(
    stock, incoming, backorders, lead, service, review, minimum, pack, mean, std, cost
):
    safety = ceil(NormalDist().inv_cdf(service / 100) * std * sqrt(lead))
    point = ceil(mean * lead + safety)
    position = stock + incoming - backorders
    gap = ceil(mean * (lead + review) + safety) - position
    qty = ceil(max(minimum, gap) / pack) * pack if gap > 0 else 0
    return dict(
        safety=safety,
        reorderPoint=point,
        position=position,
        order=qty,
        purchase=round(cost * qty, 2),
        coverage=round((position + qty) / mean, 1) if mean else None,
    )


def depletion(stock, demand, inbound, dates, lead, price):
    path = stock + np.cumsum(inbound - demand)
    failures = np.flatnonzero(path <= 0)
    day = int(failures[0]) + 1 if len(failures) else None
    shortage = max(0, ceil(-path.min()))
    return (
        dict(
            days=day,
            stockout=str(dates[day - 1].date()) if day else None,
            shortage=shortage,
            lostSales=round(shortage * price, 2),
            orderBy=(
                str((dates[day - 1] - timedelta(days=lead)).date()) if day else None
            ),
        ),
        path,
    )
