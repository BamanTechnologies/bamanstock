<script lang="ts">
  import Icon from "$lib/components/ui/Icon/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import { formatErrorForToast } from "$lib/utils/error";
  import { fmtMoney } from "$lib/constants/money-records";
  import MERCHANT_REPORTS_QUERY from "$graphql/queries/reports/merchant_reports/merchant_reports.gql";
  import MERCHANT_REPORTS_BASIC_QUERY from "$graphql/queries/reports/merchant_reports/merchant_reports_basic.gql";
  import MerchantReportModal from "./MerchantReportModal.svelte";
  import { reportMeta, reportMerchantName, reportOrdersTotal, reportPaymentsTotal } from "./merchantReport";
  import { _ } from "svelte-i18n";

  // Reports merchants generated for this investor. Hasura limits `reports` to the investor's own rows.
  let searchQuery = $state("");
  let debouncedSearch = $state("");
  let currentPage = $state(1);
  let rowsPerPage = $state(10);

  let reports = $state<any[]>([]);
  let totalCount = $state(0);
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  /** Flipped off when the investor role can't select `reports.meta` yet; the list then loads without it. */
  let metaAvailable = $state(true);

  let selectedReport = $state<any>(null);
  let isReportOpen = $state(false);

  const totalPages = $derived(Math.max(1, Math.ceil(totalCount / rowsPerPage)));

  $effect(() => {
    const value = searchQuery;
    if (value === debouncedSearch) return;
    const timer = setTimeout(() => {
      debouncedSearch = value;
      currentPage = 1;
    }, 400);
    return () => clearTimeout(timer);
  });

  function buildFilter(): Record<string, unknown> {
    const search = debouncedSearch.trim();
    if (!search) return {};
    return {
      _or: [
        { merchant: { first_name: { _ilike: `%${search}%` } } },
        { merchant: { last_name: { _ilike: `%${search}%` } } },
        { message: { _ilike: `%${search}%` } },
        { sms_status: { _ilike: `%${search}%` } },
      ],
    };
  }

  function isMissingMetaError(err: unknown): boolean {
    return /field ['"]?meta['"]? not found/i.test(String((err as any)?.message ?? err));
  }

  $effect(() => {
    void debouncedSearch;
    void currentPage;
    void rowsPerPage;

    loading = true;
    const timer = setTimeout(async () => {
      const variables = {
        limit: rowsPerPage,
        offset: (currentPage - 1) * rowsPerPage,
        filter: buildFilter(),
        order: [{ created_at: "desc" }],
      };
      const client = getAuthClient("investor");
      try {
        let data: any;
        try {
          const result = await client.query({
            query: metaAvailable ? MERCHANT_REPORTS_QUERY : MERCHANT_REPORTS_BASIC_QUERY,
            variables,
            fetchPolicy: "network-only",
          });
          data = result.data;
        } catch (err) {
          if (!metaAvailable || !isMissingMetaError(err)) throw err;
          metaAvailable = false;
          const result = await client.query({ query: MERCHANT_REPORTS_BASIC_QUERY, variables, fetchPolicy: "network-only" });
          data = result.data;
        }
        reports = data?.reports ?? [];
        totalCount = data?.reports_aggregate?.aggregate?.count ?? 0;
        loadError = null;
      } catch (err) {
        reports = [];
        totalCount = 0;
        loadError = formatErrorForToast(err);
      } finally {
        loading = false;
      }
    }, 300);

    return () => clearTimeout(timer);
  });

  function openReport(report: any) {
    selectedReport = report;
    isReportOpen = true;
  }

  function fmtTotal(value: number | null): string {
    return value == null ? "-" : fmtMoney(value);
  }

  function fmtDateTime(value: string | null | undefined): string {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  }

  function smsBadge(status: string | null | undefined): string {
    if (status === "sent") return "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300";
    if (status === "pending") return "bg-yellow-100 dark:bg-yellow-900/40 text-yellow-700 dark:text-yellow-300";
    return "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300";
  }

  function getVisiblePages(current: number, total: number): (number | string)[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    if (current <= 3) return [1, 2, 3, 4, 5, "...", total];
    if (current >= total - 2) return [1, "...", total - 4, total - 3, total - 2, total - 1, total];
    return [1, "...", current - 1, current, current + 1, "...", total];
  }
</script>

<div class="space-y-6">
  <div class="bg-card border border-border rounded-lg overflow-hidden">
    <div class="px-4 py-3 border-b border-border">
      <h3 class="text-lg font-semibold text-foreground">{$_('mreportTitle')}</h3>
    </div>
    <div class="px-4 py-3 border-b border-border flex items-center gap-3 flex-wrap">
      <div class="relative w-full sm:w-72 shrink-0">
        <Icon
          iconName="icon/search"
          size={16}
          class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
        />
        <input
          type="text"
          placeholder={$_('mreportSearch')}
          class="w-full pl-9 pr-4 py-2 bg-muted/20 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-0 focus:border-border"
          bind:value={searchQuery}
        />
      </div>
    </div>

    {#if loading}
      <div class="h-1 bg-muted/30 w-full overflow-hidden">
        <div class="h-full w-full bg-[#4DA0E6] loading-slide"></div>
      </div>
    {/if}

    {#if loadError}
      <div class="mx-4 mt-3 p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
        <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
        <p class="text-sm text-destructive">{$_('mreportLoadError')}: {loadError}</p>
      </div>
    {/if}

    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="uppercase bg-muted/30 border-b border-border">
          <tr class="text-left text-xs text-muted-foreground uppercase">
            <th class="px-4 py-3 font-medium">{$_('merchant')}</th>
            <th class="px-4 py-3 font-medium">{$_('date')}</th>
            <th class="px-4 py-3 font-medium">{$_('mreportSmsStatus')}</th>
            <th class="px-4 py-3 font-medium">{$_('mreportOrdersTotal')}</th>
            <th class="px-4 py-3 font-medium">{$_('mreportPaymentsTotal')}</th>
            <th class="px-4 py-3 font-medium">{$_('actions')}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border">
          {#if reports.length === 0 && !loading}
            <tr>
              <td colspan="6" class="px-4 py-12 text-center text-muted-foreground">
                <div class="flex flex-col items-center gap-2">
                  <Icon iconName="icon/file-text" size={32} class="text-muted-foreground" />
                  <p>{$_('mreportNone')}</p>
                </div>
              </td>
            </tr>
          {:else}
            {#each reports as report (report.id)}
              {@const meta = reportMeta(report)}
              <tr class="hover:bg-muted/20 transition-colors">
                <td class="px-4 py-3 text-foreground font-medium">{reportMerchantName(report)}</td>
                <td class="px-4 py-3 text-muted-foreground text-xs">{fmtDateTime(report.created_at)}</td>
                <td class="px-4 py-3">
                  <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium {smsBadge(report.sms_status)}">
                    {report.sms_status ?? "-"}
                  </span>
                </td>
                <td class="px-4 py-3 text-foreground">{fmtTotal(reportOrdersTotal(meta))}</td>
                <td class="px-4 py-3 text-foreground">{fmtTotal(reportPaymentsTotal(meta))}</td>
                <td class="px-4 py-3">
                  <button
                    type="button"
                    class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#4DA0E6] text-[#4DA0E6] hover:bg-[#4DA0E6]/10 transition-colors"
                    onclick={() => openReport(report)}
                  >
                    <Icon iconName="icon/eye" size={14} />
                    {$_('view')}
                  </button>
                </td>
              </tr>
            {/each}
          {/if}
        </tbody>
      </table>
    </div>

    <div class="p-4 border-t border-border flex flex-col sm:flex-row gap-2 items-center justify-between">
      <div class="flex items-center gap-2">
        <span class="text-sm text-muted-foreground">Row Per Page</span>
        <select
          class="px-2 py-1 border border-border rounded bg-background text-foreground text-sm"
          bind:value={rowsPerPage}
          onchange={() => { currentPage = 1; }}
        >
          <option value={10}>10</option>
          <option value={20}>20</option>
          <option value={50}>50</option>
        </select>
        <span class="text-sm text-muted-foreground">Entries</span>
      </div>
      <div class="flex items-center gap-1">
        <button
          class="w-8 h-8 flex items-center justify-center rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-80"
          style="background-color:#4DA0E620; color:#4DA0E6;"
          disabled={currentPage === 1}
          onclick={() => currentPage = currentPage - 1}
          aria-label="Previous page"
        >
          <Icon iconName="icon/chevron-left" size={16} />
        </button>
        {#each getVisiblePages(currentPage, totalPages) as p}
          {#if typeof p === "number"}
            <button
              class="w-8 h-8 flex items-center justify-center rounded-full text-sm font-medium transition-colors {p === currentPage ? 'text-white' : 'text-foreground border border-border hover:bg-muted'}"
              style={p === currentPage ? 'background-color:#4DA0E6;' : ''}
              onclick={() => currentPage = p}
            >
              {p}
            </button>
          {:else}
            <span class="w-8 h-8 flex items-center justify-center text-muted-foreground text-sm">…</span>
          {/if}
        {/each}
        <button
          class="w-8 h-8 flex items-center justify-center rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-80"
          style="background-color:#4DA0E620; color:#4DA0E6;"
          disabled={currentPage === totalPages}
          onclick={() => currentPage = currentPage + 1}
          aria-label="Next page"
        >
          <Icon iconName="icon/chevron-right" size={16} />
        </button>
      </div>
    </div>
  </div>
</div>

<MerchantReportModal bind:isOpen={isReportOpen} report={selectedReport} {metaAvailable} />
