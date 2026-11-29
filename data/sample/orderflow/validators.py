SUPPORTED_REGIONS = {"UA", "EU", "US"}


def normalize_region(region: str) -> str:
    cleaned = region.strip().upper()
    if cleaned not in SUPPORTED_REGIONS:
        raise ValueError(f"Unsupported region: {region}")
    return cleaned


def validate_order_items(items: list[dict]) -> None:
    if not items:
        raise ValueError("Order must contain at least one item")
    for item in items:
        if "sku" not in item or not str(item["sku"]).strip():
            raise ValueError("Item sku is required")
        if item.get("qty", 0) <= 0:
            raise ValueError(f"Invalid qty for {item['sku']}")
        if item.get("unit_price", -1) < 0:
            raise ValueError(f"Invalid unit_price for {item['sku']}")
