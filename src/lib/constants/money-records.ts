/**
 * Shared by the investor's Expenses and Credits pages: option lists (stored values are the same as the
 * merchant portal and the mobile app use; labels are i18n keys) and money/date formatting.
 */

export const EXPENSE_TYPES = [
  { value: "operation", label: "expenseTypeOperation" },
  { value: "major", label: "expenseTypeMajor" },
] as const;

export const EXPENSE_CATEGORIES = [
  { value: "transportation", label: "expenseCatTransportation" },
  { value: "delivery cost", label: "expenseCatDelivery" },
  { value: "rent", label: "expenseCatRent" },
  { value: "utility", label: "expenseCatUtility" },
  { value: "office supply", label: "expenseCatOfficeSupply" },
  { value: "repair and maintenance", label: "expenseCatRepair" },
  { value: "salary", label: "expenseCatSalary" },
  { value: "staff and payroll", label: "expenseCatStaff" },
  { value: "marketing and sales", label: "expenseCatMarketing" },
  { value: "lc", label: "expenseCatLc" },
  { value: "collector", label: "expenseCatCollector" },
  { value: "other", label: "expenseCatOther" },
] as const;

export const EXPENSE_PAYMENT_TYPES = [
  { value: "cash", label: "expensePayCash" },
  { value: "telebirr", label: "expensePayTelebirr" },
  { value: "bank transfer", label: "expensePayBank" },
] as const;

/** How a credit was paid back: cash and Telebirr first, then banks (as on the mobile app). */
export const CREDIT_PAYMENT_METHODS = [
  "Cash",
  "Telebirr",
  "Commercial Bank of Ethiopia (CBE)",
  "Awash International Bank",
  "Dashen Bank",
  "Bank of Abyssinia",
  "Wegagen Bank",
  "Nib International Bank",
  "Cooperative Bank of Oromia",
  "Zemen Bank",
  "Bunna International Bank",
  "Berhan International Bank",
  "Enat Bank",
  "Oromia International Bank",
  "Hibret Bank",
  "Abay Bank",
  "Addis International Bank",
  "Amhara Bank",
  "Siinqee Bank",
] as const;

export const CREDIT_STATUSES: Record<string, { label: string; class: string }> = {
  unpaid: { label: "creditStatusUnpaid", class: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700" },
  partially_paid: { label: "creditStatusPartlyPaid", class: "bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-900/40 dark:text-violet-300 dark:border-violet-700" },
  deadline_passed: { label: "creditStatusDeadlinePassed", class: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700" },
  critical: { label: "creditStatusCritical", class: "bg-red-100 text-red-700 border-red-200 dark:bg-red-900/40 dark:text-red-300 dark:border-red-700" },
  paid: { label: "creditStatusPaid", class: "bg-green-100 text-green-700 border-green-200 dark:bg-green-900/40 dark:text-green-300 dark:border-green-700" },
  cancelled: { label: "creditStatusCancelled", class: "bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-900/40 dark:text-gray-300 dark:border-gray-700" },
};

/** Hasura money/numeric (number or "$1,234.50") as a number. */
export function toAmount(value: unknown): number {
  if (value == null) return 0;
  const amount = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(amount) ? amount : 0;
}

export function fmtMoney(value: unknown): string {
  return `ETB ${toAmount(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function personName(person: { first_name?: string | null; last_name?: string | null } | null | undefined): string {
  return [person?.first_name, person?.last_name].filter(Boolean).join(" ");
}

/** Who recorded a row: the merchant, or the investor when an investor did. */
export const recordedBy = (row: { merchant?: any; investor?: any }) => personName(row.merchant ?? row.investor) || "-";
