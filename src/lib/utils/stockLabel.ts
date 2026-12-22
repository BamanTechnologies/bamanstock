import { formatCoffeeCapacityWithUnit, formatProductTypeLabel } from "$lib/inventory/product-labels";

/**
 * Display labels for stock rows that have no catalog product (legacy rows with
 * `product_id` NULL). Ported from the merchant portal's `buildStockLabel`, e.g.
 * brake_lining `{ model_number: "19094 + 2MM", country: "EUROPART AZIZ" }`
 * → `19094 + 2MM EUROPART AZIZ (Brake lining)`.
 */
export type StockLabelInput = {
  type?: string | null;
  /** FK to product_types on newer rows (a uuid), a type key on some older ones. */
  product_type?: string | null;
  productTypeByProductType?: { name?: string | null } | null;
  attributes?: Record<string, unknown> | null;
  model_number?: string | null;
  country?: string | null;
  thickness?: number | string | null;
  color?: string | null;
  figure?: string | null;
  product?: { name?: string | null } | null;
};

const BRAKE_TYPES = new Set(["brake_lining", "brake_pad", "break_pad"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  if (value == null || typeof value === "object") return "";
  return String(value).trim();
}

/** Lower-cased type key (`glass`, `brake_lining`, …), or "" when unknown. */
export function stockTypeKey(stock: StockLabelInput): string {
  const fromType = text(stock.type) || text(stock.productTypeByProductType?.name);
  if (fromType) return fromType.toLowerCase();
  const legacy = text(stock.product_type);
  return legacy && !UUID_RE.test(legacy) ? legacy.toLowerCase() : "";
}

/** Identity part of the label, without the " (Type)" suffix. */
export function buildStockDescriptor(stock: StockLabelInput): string {
  const attrs = stock.attributes ?? {};
  const typeKey = stockTypeKey(stock);
  // Attribute value first, then the legacy column.
  const pick = (key: "thickness" | "color" | "figure" | "model_number" | "country") =>
    text(attrs[key]) || text(stock[key]);

  if (typeKey === "coffee_tools") {
    return [text(attrs.name), formatCoffeeCapacityWithUnit(attrs)].filter(Boolean).join(" ") || "Stock";
  }

  const model = pick("model_number");
  const country = pick("country");
  const modelCountry = [model, country].filter(Boolean).join(" ");

  if (BRAKE_TYPES.has(typeKey)) return modelCountry || "Stock";

  const thickness = pick("thickness");
  const glassBits = [thickness ? `${thickness}mm` : "", pick("color"), pick("figure")].filter(Boolean);
  if (typeKey === "glass") return glassBits.join(" ") || modelCountry || "Stock";

  // Custom product types: whatever attributes were entered, in order.
  const values = Object.values(attrs).map(text).filter(Boolean);
  if (typeKey && values.length > 0) return values.join(" ");

  return glassBits.join(" ") || modelCountry || "Stock";
}

export function buildStockLabel(stock: StockLabelInput): string {
  const typeKey = stockTypeKey(stock);
  const descriptor = buildStockDescriptor(stock);
  return typeKey ? `${descriptor} (${formatProductTypeLabel(typeKey)})` : descriptor;
}

/** The catalog product name when there is one, else a label built from the stock. */
export function stockDisplayName(stock: StockLabelInput | null | undefined): string {
  if (!stock) return "-";
  return text(stock.product?.name) || buildStockLabel(stock);
}
