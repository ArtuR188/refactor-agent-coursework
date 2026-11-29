from .orders import summarize_order
from .pricing import calculate_subtotal


def daily_revenue(orders: list[dict]) -> dict:
    gross = 0.0
    net_total = 0.0
    summaries = []
    for order in orders:
        gross += calculate_subtotal(order["items"])
        net_total += float(order["total"])
        summaries.append(summarize_order(order))
    return {
        "count": len(orders),
        "gross_subtotal": round(gross, 2),
        "net_total": round(net_total, 2),
        "summaries": summaries,
    }


def low_stock_report(catalog: dict[str, int], threshold: int = 3) -> list[str]:
    return sorted(sku for sku, qty in catalog.items() if qty <= threshold)
