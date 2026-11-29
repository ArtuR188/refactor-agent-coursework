import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from orderflow.inventory import check_stock, reserve_items
from orderflow.orders import create_order, summarize_order
from orderflow.pricing import apply_discount, calculate_subtotal, calculate_tax
from orderflow.reporting import daily_revenue, low_stock_report
from orderflow.validators import normalize_region, validate_order_items


class TestOrderflow(unittest.TestCase):
    def test_pricing_subtotal_and_discount(self):
        items = [{"sku": "A1", "qty": 2, "unit_price": 50.0}]
        subtotal = calculate_subtotal(items)
        self.assertEqual(subtotal, 100.0)
        self.assertEqual(apply_discount(subtotal, "WELCOME10"), 90.0)
        self.assertEqual(apply_discount(subtotal, None), 100.0)

    def test_tax_by_region(self):
        self.assertEqual(calculate_tax(100.0, "ua"), 20.0)
        self.assertEqual(calculate_tax(100.0, "EU"), 21.0)
        with self.assertRaises(ValueError):
            normalize_region("XX")

    def test_inventory_reservation(self):
        catalog = {"A1": 5, "B2": 1}
        self.assertTrue(check_stock("A1", 3, catalog))
        updated = reserve_items([{"sku": "A1", "qty": 2}], catalog)
        self.assertEqual(updated["A1"], 3)
        with self.assertRaises(ValueError):
            reserve_items([{"sku": "B2", "qty": 2}], catalog)

    def test_create_order_end_to_end(self):
        catalog = {"A1": 4}
        items = [{"sku": "A1", "qty": 2, "unit_price": 100.0}]
        order = create_order("cust-1", items, catalog, region="UA", discount_code="VIP20")
        self.assertEqual(order["subtotal"], 200.0)
        self.assertEqual(order["discounted"], 160.0)
        self.assertEqual(order["tax"], 32.0)
        self.assertEqual(order["total"], 192.0)
        self.assertEqual(order["remaining_catalog"]["A1"], 2)
        self.assertEqual(summarize_order(order), "cust-1 [UA]: 192.00")

    def test_daily_revenue_and_low_stock(self):
        order = create_order("cust-2", [{"sku": "A1", "qty": 1, "unit_price": 50.0}], {"A1": 2}, region="US")
        report = daily_revenue([order])
        self.assertEqual(report["count"], 1)
        self.assertEqual(report["gross_subtotal"], 50.0)
        self.assertEqual(report["net_total"], 53.5)
        self.assertEqual(low_stock_report({"A1": 1, "B2": 5, "C3": 3}, threshold=3), ["A1", "C3"])

    def test_validate_items_rejects_empty(self):
        with self.assertRaises(ValueError):
            validate_order_items([])


if __name__ == "__main__":
    unittest.main()
