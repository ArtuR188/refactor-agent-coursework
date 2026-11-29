def check_stock(sku: str, qty: int, catalog: dict[str, int]) -> bool:
    if qty <= 0:
        raise ValueError("Requested qty must be positive")
    return catalog.get(sku, 0) >= qty


def reserve_items(items: list[dict], catalog: dict[str, int]) -> dict[str, int]:
    updated = dict(catalog)
    for item in items:
        sku = item["sku"]
        qty = int(item["qty"])
        if not check_stock(sku, qty, updated):
            raise ValueError(f"Insufficient stock for {sku}")
        updated[sku] = updated[sku] - qty
    return updated
