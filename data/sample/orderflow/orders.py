from .inventory import reserve_items
from .pricing import apply_discount, calculate_subtotal, calculate_tax
from .validators import normalize_region, validate_order_items


def create_order(
    customer_id: str,
    items: list[dict],
    catalog: dict[str, int],
    region: str = "UA",
    discount_code: str | None = None,
) -> dict:
    if not customer_id.strip():
        raise ValueError("customer_id is required")
    validate_order_items(items)
    norm_region = normalize_region(region)
    updated_catalog = reserve_items(items, catalog)
    subtotal = calculate_subtotal(items)
    discounted = apply_discount(subtotal, discount_code)
    tax = calculate_tax(discounted, norm_region)
    total = round(discounted + tax, 2)
    return {
        "customer_id": customer_id,
        "region": norm_region,
        "items": items,
        "subtotal": subtotal,
        "discounted": discounted,
        "tax": tax,
        "total": total,
        "remaining_catalog": updated_catalog,
    }


def summarize_order(order: dict) -> str:
    return f"{order['customer_id']} [{order['region']}]: {order['total']:.2f}"
