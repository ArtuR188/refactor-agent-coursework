from .validators import normalize_region

TAX_RATES = {
    "UA": 0.20,
    "EU": 0.21,
    "US": 0.07,
}

DISCOUNT_CODES = {
    "WELCOME10": 0.10,
    "VIP20": 0.20,
}


def calculate_subtotal(items: list[dict]) -> float:
    total = 0.0
    for item in items:
        total += float(item["qty"]) * float(item["unit_price"])
    return round(total, 2)


def apply_discount(amount: float, code: str | None) -> float:
    if amount < 0:
        raise ValueError("Amount cannot be negative")
    if not code:
        return round(amount, 2)
    rate = DISCOUNT_CODES.get(code.strip().upper(), 0.0)
    return round(amount * (1.0 - rate), 2)


def calculate_tax(amount: float, region: str) -> float:
    code = normalize_region(region)
    return round(amount * TAX_RATES[code], 2)
