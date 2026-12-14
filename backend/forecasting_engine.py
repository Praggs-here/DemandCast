import numpy as np

methods = [
    "Naive",
    "Moving average",
    "Weighted average",
    "Exponential smoothing",
    "Seasonal naive",
]


def predict(x, h, method):
    if method == "Seasonal naive":
        return x[..., -7:][..., np.arange(h) % 7]
    window = x[..., -min(28, x.shape[-1]) :]
    if method == "Naive":
        level = x[..., -1]
    elif method == "Moving average":
        level = window.mean(axis=-1)
    elif method == "Weighted average":
        level = np.average(window, axis=-1, weights=np.arange(1, window.shape[-1] + 1))
    else:
        weights = 0.8 ** np.arange(x.shape[-1] - 1, -1, -1) * 0.2
        weights[0] /= 0.2
        level = (x * weights).sum(axis=-1)
    return np.repeat(level[..., None], h, axis=-1)


def pct(a, b):
    return round(float(a / b * 100), 3) if b else None


def metrics(y, p):
    e = p - y
    ok = y != 0
    return dict(
        MAE=round(float(abs(e).mean()), 3),
        RMSE=round(float(np.sqrt((e**2).mean())), 3),
        WMAPE=pct(abs(e).sum(), abs(y).sum()),
        bias=round(float(e.mean()), 3),
        MAPE=round(float(abs(e[ok] / y[ok]).mean() * 100), 3) if ok.any() else None,
    )


def evaluate(x, h, n, method):
    # Every validation target precedes the final test block.
    y = x.sum(axis=0)
    origins = range(max(7, len(y) - 2 * h - 41), len(y) - 2 * h + 1)
    if len(origins) < 14:
        raise ValueError(
            f"Need at least {2*h+20} consecutive observations for this horizon"
        )
    valid = np.array([y[i : i + h] for i in origins])
    test = y[-h:]
    scores = []
    residual = {}
    for m in methods:
        v = np.array([predict(y[max(0, i - n) : i], h, m) for i in origins])
        residual[m] = valid - v
        scores.append(
            dict(
                method=m,
                validation=metrics(valid, v)["WMAPE"],
                **metrics(test, predict(y[-h - n : -h], h, m)),
            )
        )
    best = min(methods, key=lambda m: abs(residual[m]).mean())
    m = best if method == "Auto" else method
    base = predict(x[:, -n:], max(h, 30), m)
    pred = predict(x[:, -h - n : -h], h, m)
    p = pred.sum(axis=0)
    low, high = np.quantile(residual[m], [0.05, 0.95], axis=0)
    low = np.minimum(low, 0)
    high = np.maximum(high, 0)
    coverage = pct(((test >= p + low) & (test <= p + high)).sum(), h)
    naive = abs(test - predict(y[-h - n : -h], h, "Naive")).sum()
    return (
        base,
        pred,
        low,
        high,
        dict(
            method=m,
            best=best,
            comparison=scores,
            coverage=coverage,
            improvement=pct(naive - abs(test - p).sum(), naive),
            origins=len(origins),
            observations=h,
            **metrics(test, p),
        ),
    )
