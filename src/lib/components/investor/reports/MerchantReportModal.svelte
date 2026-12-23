<script lang="ts">
  import Icon from "$lib/components/ui/Icon/index.js";
  import { fmtMoney } from "$lib/constants/money-records";
  import { stockDisplayName } from "$lib/utils/stockLabel";
  import {
    reportMeta,
    reportMerchantName,
    reportOrderProduct,
    reportOrdersTotal,
    reportPaymentsTotal,
    reportRows,
  } from "./merchantReport";
  import { _ } from "svelte-i18n";

  interface MerchantReportModalProps {
    isOpen?: boolean;
    report?: Record<string, any> | null;
    /** False when this Hasura doesn't expose `reports.meta` to investors yet. */
    metaAvailable?: boolean;
  }

  let { isOpen = $bindable(false), report = null, metaAvailable = true }: MerchantReportModalProps = $props();

  const meta = $derived(reportMeta(report));
  const stocks = $derived(reportRows(meta, "stocks"));
  const orders = $derived(reportRows(meta, "orders"));
  const payments = $derived(reportRows(meta, "payments"));
  const stocksById = $derived(new Map(stocks.map((stock) => [stock.id, stock])));
  const ordersTotal = $derived(reportOrdersTotal(meta));
  const paymentsTotal = $derived(reportPaymentsTotal(meta));

  function close() {
    isOpen = false;
  }

  function fmtDateTime(value: unknown): string {
    if (!value) return "-";
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  }

  function fmtQty(value: unknown): string {
    if (value == null || value === "") return "-";
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString() : String(value);
  }

  function smsBadge(status: string | null | undefined): string {
    if (status === "sent") return "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300";
    if (status === "pending") return "bg-yellow-100 dark:bg-yellow-900/40 text-yellow-700 dark:text-yellow-300";
    return "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300";
  }
</script>

{#if isOpen && report}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="merchant-report-title"
    tabindex="-1"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="bg-card rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] overflow-y-auto"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="document"
    >
      <div class="flex items-start justify-between gap-4 p-6 border-b border-border">
        <div class="min-w-0">
          <h2 id="merchant-report-title" class="text-xl font-bold text-foreground">{reportMerchantName(report)}</h2>
          <div class="flex flex-wrap items-center gap-2 mt-1 text-sm text-muted-foreground">
            <span>{fmtDateTime(report.created_at)}</span>
            <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium {smsBadge(report.sms_status)}">
              {report.sms_status ?? "-"}
            </span>
          </div>
        </div>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors" onclick={close} aria-label={$_('close')}>
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <div class="p-6 space-y-6">
        {#if !meta}
          {#if !metaAvailable}
            <p class="text-sm text-muted-foreground">{$_('mreportDetailsUnavailable')}</p>
          {/if}
          {#if report.message}
            <pre class="whitespace-pre-wrap break-words text-sm text-foreground bg-muted/30 rounded-lg p-4 font-sans">{report.message}</pre>
          {:else}
            <p class="text-sm text-muted-foreground">{$_('mreportNoRows')}</p>
          {/if}
        {:else}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="rounded-lg border border-border p-4">
              <p class="text-sm text-muted-foreground">{$_('mreportOrdersTotal')}</p>
              <p class="text-2xl font-bold text-foreground mt-1">{ordersTotal == null ? "-" : fmtMoney(ordersTotal)}</p>
            </div>
            <div class="rounded-lg border border-border p-4">
              <p class="text-sm text-muted-foreground">{$_('mreportPaymentsTotal')}</p>
              <p class="text-2xl font-bold text-foreground mt-1">{paymentsTotal == null ? "-" : fmtMoney(paymentsTotal)}</p>
            </div>
          </div>

          <!-- Stocks -->
          <section class="space-y-2">
            <h3 class="text-sm font-semibold text-foreground">{$_('mreportStocks')} ({stocks.length})</h3>
            <div class="border border-border rounded-lg overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-muted/30 border-b border-border">
                  <tr class="text-left text-xs text-muted-foreground uppercase">
                    <th class="px-4 py-2 font-medium">{$_('mreportProduct')}</th>
                    <th class="px-4 py-2 font-medium">{$_('quantity')}</th>
                    <th class="px-4 py-2 font-medium">{$_('mreportSellingPrice')}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  {#each stocks as stock}
                    <tr>
                      <td class="px-4 py-2 text-foreground">{stockDisplayName(stock)}</td>
                      <td class="px-4 py-2 text-foreground">{fmtQty(stock.quantity)}</td>
                      <td class="px-4 py-2 text-foreground">{stock.selling_price == null ? "-" : fmtMoney(stock.selling_price)}</td>
                    </tr>
                  {:else}
                    <tr><td colspan="3" class="px-4 py-4 text-center text-muted-foreground">{$_('mreportNoRows')}</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </section>

          <!-- Orders -->
          <section class="space-y-2">
            <h3 class="text-sm font-semibold text-foreground">{$_('mreportOrders')} ({orders.length})</h3>
            <div class="border border-border rounded-lg overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-muted/30 border-b border-border">
                  <tr class="text-left text-xs text-muted-foreground uppercase">
                    <th class="px-4 py-2 font-medium">{$_('mreportProduct')}</th>
                    <th class="px-4 py-2 font-medium">{$_('mreportCustomer')}</th>
                    <th class="px-4 py-2 font-medium">{$_('quantity')}</th>
                    <th class="px-4 py-2 font-medium">{$_('totalAmount')}</th>
                    <th class="px-4 py-2 font-medium">{$_('status')}</th>
                    <th class="px-4 py-2 font-medium">{$_('date')}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  {#each orders as order}
                    <tr>
                      <td class="px-4 py-2 text-foreground">{reportOrderProduct(order, stocksById)}</td>
                      <td class="px-4 py-2 text-foreground">{order.customer_name || "-"}</td>
                      <td class="px-4 py-2 text-foreground">{fmtQty(order.order_quantity)}</td>
                      <td class="px-4 py-2 text-foreground">{order.total_amount == null ? "-" : fmtMoney(order.total_amount)}</td>
                      <td class="px-4 py-2 text-foreground">{order.status ?? "-"}</td>
                      <td class="px-4 py-2 text-muted-foreground text-xs">{fmtDateTime(order.created_at)}</td>
                    </tr>
                  {:else}
                    <tr><td colspan="6" class="px-4 py-4 text-center text-muted-foreground">{$_('mreportNoRows')}</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </section>

          <!-- Payments -->
          <section class="space-y-2">
            <h3 class="text-sm font-semibold text-foreground">{$_('mreportPayments')} ({payments.length})</h3>
            <div class="border border-border rounded-lg overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="bg-muted/30 border-b border-border">
                  <tr class="text-left text-xs text-muted-foreground uppercase">
                    <th class="px-4 py-2 font-medium">{$_('mreportCustomer')}</th>
                    <th class="px-4 py-2 font-medium">{$_('paymentMethod')}</th>
                    <th class="px-4 py-2 font-medium">{$_('amount')}</th>
                    <th class="px-4 py-2 font-medium">{$_('date')}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border">
                  {#each payments as payment}
                    <tr>
                      <td class="px-4 py-2 text-foreground">{payment.customer_name || "-"}</td>
                      <td class="px-4 py-2 text-foreground">{payment.payment_method || "-"}</td>
                      <td class="px-4 py-2 text-foreground">{payment.amount == null ? "-" : fmtMoney(payment.amount)}</td>
                      <td class="px-4 py-2 text-muted-foreground text-xs">{fmtDateTime(payment.created_at)}</td>
                    </tr>
                  {:else}
                    <tr><td colspan="4" class="px-4 py-4 text-center text-muted-foreground">{$_('mreportNoRows')}</td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          </section>
        {/if}
      </div>
    </div>
  </div>
{/if}
