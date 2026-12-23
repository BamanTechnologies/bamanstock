import { personName, toAmount } from "$lib/constants/money-records";
import { stockDisplayName } from "$lib/utils/stockLabel";

/**
 * Helpers for `reports.meta`, the snapshot a merchant generates for an investor.
 * Older reports miss fields (no `product` on stocks, no `stock_name` on orders, …), so every read is defensive.
 */
export type ReportMeta = {
  stocks?: any[] | null;
  orders?: any[] | null;
  payments?: any[] | null;
  orders_aggregate?: { aggregate?: { sum?: { total_amount?: unknown } | null } | null } | null;
  payments_aggregate?: { aggregate?: { sum?: { amount?: unknown } | null } | null } | null;
  merchant_by_pk?: { first_name?: string | null; last_name?: string | null } | null;
};

export function reportMeta(report: any): ReportMeta | null {
  const meta = report?.meta;
  if (!meta) return null;
  if (typeof meta === "string") {
    try {
      return JSON.parse(meta);
    } catch {
      return null;
    }
  }
  return typeof meta === "object" ? meta : null;
}

/** Merchant name: the relationship, else the snapshot, else the "Report from Merchant: …" line of the SMS. */
export function reportMerchantName(report: any): string {
  const fromRel = personName(report?.merchant);
  if (fromRel) return fromRel;
  const fromMeta = personName(reportMeta(report)?.merchant_by_pk);
  if (fromMeta) return fromMeta;
  const match = String(report?.message ?? "").match(/Report from Merchant:\s*(.+)/);
  return match?.[1]?.trim() || "-";
}

/** `null` when the report doesn't carry the total. */
export function reportOrdersTotal(meta: ReportMeta | null): number | null {
  const value = meta?.orders_aggregate?.aggregate?.sum?.total_amount;
  return value == null ? null : toAmount(value);
}

export function reportPaymentsTotal(meta: ReportMeta | null): number | null {
  const value = meta?.payments_aggregate?.aggregate?.sum?.amount;
  return value == null ? null : toAmount(value);
}

export function reportRows(meta: ReportMeta | null, key: "stocks" | "orders" | "payments"): any[] {
  const rows = meta?.[key];
  return Array.isArray(rows) ? rows.filter((row) => row && typeof row === "object") : [];
}

/** Product name for an order line: built from its stock in the snapshot, else the name stored when the report was made. */
export function reportOrderProduct(order: any, stocksById: Map<string, any>): string {
  const stock = stocksById.get(order?.stock_id);
  const built = stock ? stockDisplayName(stock) : "";
  if (built && built !== "Stock") return built;
  const stored = String(order?.stock_name ?? "").trim();
  // Older reports stored a placeholder like "Stock (—)" for stocks without a type.
  if (stored && !/^Stock \(/.test(stored)) return stored;
  return stored || built || "-";
}
