import unittest, tempfile, os

temp = tempfile.TemporaryDirectory()
os.environ["DEMAND_DB"] = temp.name + "/test.db"
from backend.main import *
from fastapi.testclient import TestClient

client = TestClient(app)


class TestApp(unittest.TestCase):
    def test_core(self):
        self.assertEqual(history("Synthetic").shape, (450, 1000))
        for h in [7, 14, 30, 60, 90]:
            a = client.post(
                "/api/forecast/generate", json={"horizon": h, "product": 1}
            ).json()
            self.assertEqual(len(a["future"]), h)
            self.assertEqual(len(a["evaluation"]["comparison"]), 5)
            self.assertTrue(
                all(0 <= r["lower"] <= r["forecast"] <= r["upper"] for r in a["future"])
            )
            self.assertLess(a["test"][-1]["date"], a["future"][0]["date"])
        self.assertEqual(len(rows(db(), "select * from forecasts")), 5)
        self.assertEqual(
            metrics(np.array([0, 2]), np.array([1, 3])),
            dict(MAE=1, RMSE=1, WMAPE=100, bias=1, MAPE=50),
        )
        self.assertIsNone(metrics(np.zeros(2), np.ones(2))["WMAPE"])
        self.assertTrue(client.get("/api/health").is_success)

    def test_inventory(self):
        self.assertEqual(
            client.put("/api/inventory/1", json={"stock": -1}).status_code, 422
        )
        self.assertTrue(client.put("/api/inventory/1", json={"stock": 123}).is_success)
        self.assertEqual(one(db(), "inventory", 1)["stock"], 123)
        a = recommend(10, 0, 0, 4, 95, 7, 12, 6, 10, 2, 5)
        self.assertEqual((a["safety"], a["reorderPoint"], a["order"]), (7, 47, 108))
        self.assertEqual(
            depletion(
                5,
                np.ones(7),
                np.zeros(7),
                pd.date_range("2026-01-01", periods=7),
                2,
                10,
            )[0]["days"],
            5,
        )
        v = plan(Query(horizon=7, demand=2))
        self.assertAlmostEqual(v["total"], v["baseline"] * 2, delta=0.02)
        self.assertTrue(v["alerts"])

    def test_orders(self):
        start = one(db(), "inventory", 2)["stock"]
        url = "/api/purchase-orders"
        a = client.post(url, json={"item": 2, "quantity": 30, "lead": 3}).json()
        url += "/" + str(a["id"])
        for state in ["Approved", "Received", "Received"]:
            res = client.patch(url, json={"status": state})
            if state == "Approved":
                self.assertTrue(res.is_success)
        self.assertEqual(res.status_code, 422)
        self.assertEqual(one(db(), "inventory", 2)["stock"], start + 30)
        t = {"item": 2, "destination": 3, "quantity": 10}
        self.assertTrue(client.post("/api/inventory/transfer", json=t).is_success)
        self.assertEqual(one(db(), "inventory", 2)["stock"], start + 20)
        t["quantity"] = 99999
        self.assertEqual(
            client.post("/api/inventory/transfer", json=t).status_code, 422
        )

    def test_upload(self):
        def send(data):
            return client.post("/api/data/upload", files={"file": ("a.csv", data)})

        header = "date,product_id,distribution_centre,units_sold\n"
        for s in ["", "bad,1,Chennai,2", "2026-01-01,1,Chennai,-1"]:
            self.assertEqual(send(header + s).status_code, 422)
        raw = header + "".join(
            str(d.date()) + ",1,Chennai,10\n"
            for d in pd.date_range("2026-01-01", periods=90)
        )
        self.assertEqual(send(raw).json()["records"], 90)
        self.assertIn("Chennai", client.get("/api/data/export?source=Uploaded").text)
        self.assertEqual(plan(Query(source="Uploaded"))["total"], 300)

    def test_events(self):
        a = client.post(
            "/api/promotions",
            json=dict(
                name="Sale",
                kind="Promotion",
                product=1,
                start="2026-12-15",
                end="2026-12-16",
                multiplier=2,
                discount=10,
            ),
        )
        self.assertTrue(a.is_success)
        v = plan(Query(product=1, horizon=7))
        self.assertGreater(v["total"], v["baseline"])
        self.assertTrue(
            client.delete("/api/promotions/" + str(a.json()["id"])).is_success
        )
        for command in ["start", "tick", "pause", "resume", "stop"]:
            self.assertTrue(client.post("/api/simulation/" + command).is_success)
        self.assertEqual(len(client.get("/api/simulation/feed").json()), 1)
        self.assertTrue(
            client.post(
                "/api/scenarios/simulate", json={"market": 120, "warehouse": 1}
            ).is_success
        )
        self.assertEqual(len(client.get("/api/scenarios").json()), 1)

    def test_invalid(self):
        for q in [
            dict(service=100),
            dict(method="invalid"),
            dict(product=200),
            dict(horizon=1),
        ]:
            self.assertEqual(client.post("/api/plan", json=q).status_code, 422)
        with self.assertRaises(ValueError):
            evaluate(np.ones((1, 10)), 7, 28, "Auto")
