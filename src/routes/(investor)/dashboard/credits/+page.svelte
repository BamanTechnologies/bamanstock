<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { goto } from "$app/navigation";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import Pagination from "$lib/components/investor/Pagination.svelte";
  import DeleteConfirmModal from "$lib/components/investor/DeleteConfirmModal.svelte";
  import CreditFormModal from "$lib/components/investor/CreditFormModal.svelte";
  import CreditPaymentsModal from "$lib/components/investor/CreditPaymentsModal.svelte";
  import { getAuthClient } from "$lib/graphql/client";
  import CREDITS_QUERY from "$graphql/queries/credits/list.gql";
  import UPDATE_CREDIT from "$graphql/mutation/credits/update.gql";
  import { CREDIT_STATUSES, fmtDate, fmtMoney, personName, recordedBy, toAmount } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  type Filter = "open" | "late" | "paid" | "all";

  const FILTERS: { value: Filter; label: string; where: Record<string, unknown> }[] = [
    { value: "open", label: "creditFilterOpen", where: { outstanding_amount: { _gt: 0 } } },
    { value: "late", label: "creditFilterLate", where: { status: { _in: ["deadline_passed", "critical"] } } },
    { value: "paid", label: "creditFilterPaid", where: { status: { _eq: "paid" } } },
    { value: "all", label: "all", where: {} },
  ];

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let search = $state("");
  let debouncedSearch = $state("");
  let filter = $state<Filter>("open");
  let archived = $state(false);
  let currentPage = $state(1);
  let rowsPerPage = $state(10);

  let credits = $state<any[]>([]);
  let totalCount = $state(0);
  let summary = $state({ count: 0, given: 0, collected: 0, left: 0, lateCount: 0, lateAmount: 0 });
  let loading = $state(true);
  let fetchError = $state<string | null>(null);
  let refetch = $state(0);

  let formOpen = $state(false);
  let editing = $state<any>(null);
  let paymentsOpen = $state(false);
  let viewing = $state<any>(null);
  let archiveOpen = $state(false);
  let archiving = $state<any>(null);

  const totalPages = $derived(Math.max(1, Math.ceil(totalCount / rowsPerPage)));

  $effect(() => {
    const value = search;
    const timer = setTimeout(() => {
      debouncedSearch = value.trim();
      currentPage = 1;
    }, 400);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    void refetch;
    void currentPage;
    void rowsPerPage;
    const conditions: Record<string, unknown>[] = [{ is_deleted: { _eq: archived } }];
    const chosen = FILTERS.find((item) => item.value === filter)!;
    if (!archived && Object.keys(chosen.where).length > 0) conditions.push(chosen.where);
    if (debouncedSearch) {
      const like = { _ilike: `%${debouncedSearch}%` };
      conditions.push({ _or: [{ note: like }, { customer: { _or: [{ first_name: like }, { last_name: like }, { phone_number: like }] } }] });
    }
    loading = true;
    fetchError = null;
    const timer = setTimeout(async () => {
      try {
        const res = await getAuthClient("investor").query({
          query: CREDITS_QUERY,
          fetchPolicy: "network-only",
          variables: {
            limit: rowsPerPage,
            offset: (currentPage - 1) * rowsPerPage,
            filter: { _and: conditions },
            active: { is_deleted: { _eq: false } },
          },
        });
        const data = res.data as any;
        credits = data?.credits ?? [];
        totalCount = data?.total?.aggregate?.count ?? 0;
        const sum = data?.summary?.aggregate?.sum ?? {};
        summary = {
          count: data?.summary?.aggregate?.count ?? 0,
          given: toAmount(sum.amount),
          collected: toAmount(sum.paid_amount),
          left: toAmount(sum.outstanding_amount),
          lateCount: data?.late?.aggregate?.count ?? 0,
          lateAmount: toAmount(data?.late?.aggregate?.sum?.outstanding_amount),
        };
      } catch (err) {
        fetchError = formatErrorForToast(err);
        credits = [];
        totalCount = 0;
      } finally {
        loading = false;
      }
    }, 200);
    return () => clearTimeout(timer);
  });

  function guard() {
    if (subscriptionLocked) {
      toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
      return false;
    }
    return true;
  }

  function openForm(credit: any = null) {
    if (!guard()) return;
    editing = credit;
    formOpen = true;
  }

  function openPayments(credit: any) {
    viewing = credit;
    paymentsOpen = true;
  }

  function askArchive(credit: any) {
    if (!guard()) return;
    archiving = credit;
    archiveOpen = true;
  }

  async function confirmArchive() {
    if (!archiving) return;
    try {
      await getAuthClient("investor").mutate({ mutation: UPDATE_CREDIT, variables: { id: archiving.id, set: { is_deleted: !archiving.is_deleted } } });
      toast.success($_(archiving.is_deleted ? "creditRestored" : "creditArchived"));
      refetch++;
    } catch (err) {
      toast.error(formatErrorForToast(err));
    } finally {
      archiveOpen = false;
      archiving = null;
    }
  }

  /** "Due in 5 days", "3 days late" or "Paid". */
  function deadline(credit: any) {
    if (credit.status === "paid") return $_("creditStatusPaid");
    const due = new Date(`${credit.due_date}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
    if (days >= 0) return $_("creditDueIn", { values: { days } });
    return $_("creditDaysLate", { values: { days: -days } });
  }

  const cards = $derived([
    { label: $_("creditLeftToCollect"), value: fmtMoney(summary.left), hint: $_("creditCount", { values: { count: summary.count } }), icon: "icon/hand-coins", color: "bg-blue-50 dark:bg-blue-900/40" },
    { label: $_("creditGiven"), value: fmtMoney(summary.given), hint: "", icon: "icon/credit-card", color: "bg-amber-50 dark:bg-amber-900/40" },
    {
      label: $_("creditCollected"),
      value: fmtMoney(summary.collected),
      hint: summary.given > 0 ? $_("creditOfGiven", { values: { percent: Math.round((summary.collected / summary.given) * 100) } }) : "",
      icon: "icon/wallet",
      color: "bg-green-50 dark:bg-green-900/40",
    },
    { label: $_("creditOverdue"), value: fmtMoney(summary.lateAmount), hint: $_("creditLateCount", { values: { count: summary.lateCount } }), icon: "icon/alert-triangle", color: "bg-red-50 dark:bg-red-900/40" },
  ]);
</script>

<div class="flex-1 p-6 space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-foreground">{$_("navCredits")}</h1>
      <p class="text-sm text-muted-foreground">{$_("creditsSubtitle")}</p>
    </div>
    <Button class="bg-[var(--primary-blue)] text-white hover:opacity-90" onclick={() => openForm()} disabled={subscriptionLocked}>
      <Icon iconName="icon/plus" size={16} class="mr-2" />
      {$_("creditAddTitle")}
    </Button>
  </div>

  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
    {#each cards as card}
      <div class="bg-card border border-border rounded-lg p-5">
        <div class="flex items-center justify-between mb-3">
          <span class="text-sm text-muted-foreground">{card.label}</span>
          <div class="{card.color} w-10 h-10 rounded-lg flex items-center justify-center">
            <Icon iconName={card.icon as any} size={20} class="text-foreground" />
          </div>
        </div>
        <div class="text-2xl font-semibold text-foreground">{loading && summary.count === 0 ? "…" : card.value}</div>
        {#if card.hint}<div class="text-xs text-muted-foreground mt-1">{card.hint}</div>{/if}
      </div>
    {/each}
  </div>

  <div class="bg-card border border-border rounded-lg overflow-hidden">
    <div class="px-4 py-3 border-b border-border flex flex-wrap items-center gap-3">
      <div class="relative w-72 max-w-full">
        <Icon iconName="icon/search" size={16} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          placeholder={$_("creditSearch")}
          class="w-full pl-9 pr-4 py-2 bg-muted/20 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          bind:value={search}
        />
      </div>
      {#if !archived}
        <div class="flex gap-1 rounded-md bg-muted/40 p-1">
          {#each FILTERS as option}
            <button
              type="button"
              class="px-3 py-1 rounded text-sm {filter === option.value ? 'bg-card shadow-sm text-[#4DA0E6] font-semibold' : 'text-muted-foreground'}"
              onclick={() => { filter = option.value; currentPage = 1; }}
            >
              {$_(option.label)}
            </button>
          {/each}
        </div>
      {/if}
      <div class="flex gap-1 rounded-md bg-muted/40 p-1 ml-auto">
        {#each [[false, "expenseActive"], [true, "expenseArchivedTab"]] as [value, key]}
          <button
            type="button"
            class="px-3 py-1 rounded text-sm {archived === value ? 'bg-card shadow-sm text-[#4DA0E6] font-semibold' : 'text-muted-foreground'}"
            onclick={() => { archived = value as boolean; currentPage = 1; }}
          >
            {$_(key as string)}
          </button>
        {/each}
      </div>
    </div>

    {#if fetchError}
      <div class="flex flex-col items-center justify-center py-16">
        <Icon iconName="icon/alert-circle" size={40} class="text-destructive mb-3" />
        <p class="text-destructive font-medium">{$_("somethingWentWrong")}</p>
        <p class="text-muted-foreground text-sm mt-1">{fetchError}</p>
      </div>
    {:else if !loading && credits.length === 0}
      <div class="flex flex-col items-center justify-center py-16">
        <Icon iconName="icon/hand-coins" size={40} class="text-muted-foreground mb-3" />
        <p class="text-foreground font-medium">{$_(archived ? "creditNoArchived" : "creditEmpty")}</p>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-muted/30 border-b border-border">
            <tr class="text-left text-xs text-muted-foreground uppercase">
              <th class="px-4 py-3 font-medium">{$_("navCustomers")}</th>
              <th class="px-4 py-3 font-medium">{$_("creditReason")}</th>
              <th class="px-4 py-3 font-medium">{$_("status")}</th>
              <th class="px-4 py-3 font-medium">{$_("creditDeadline")}</th>
              <th class="px-4 py-3 font-medium">{$_("expenseRecordedBy")}</th>
              <th class="px-4 py-3 font-medium text-right">{$_("creditLeftToPay")}</th>
              <th class="px-4 py-3 font-medium text-right">{$_("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {#each credits as credit (credit.id)}
              {@const status = CREDIT_STATUSES[credit.status] ?? CREDIT_STATUSES.unpaid}
              {@const total = toAmount(credit.amount)}
              {@const paid = toAmount(credit.paid_amount)}
              <tr class="border-b border-border last:border-0 hover:bg-muted/20 {loading ? 'opacity-60' : ''}">
                <td class="px-4 py-3">
                  <button type="button" class="text-left" onclick={() => goto(`/dashboard/customers/${credit.customer_id}`)}>
                    <div class="font-medium text-[#4DA0E6] hover:underline">{personName(credit.customer) || "-"}</div>
                    <div class="text-xs text-muted-foreground">{credit.customer?.phone_number ?? ""}</div>
                  </button>
                </td>
                <td class="px-4 py-3 text-foreground max-w-[220px] truncate" title={credit.note ?? ""}>{credit.note || "-"}</td>
                <td class="px-4 py-3">
                  <span class="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border {status.class}">{$_(status.label)}</span>
                </td>
                <td class="px-4 py-3">
                  <div class="text-foreground">{fmtDate(credit.due_date)}</div>
                  <div class="text-xs {credit.status === 'critical' || credit.status === 'deadline_passed' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}">{deadline(credit)}</div>
                </td>
                <td class="px-4 py-3 text-foreground">{recordedBy(credit)}</td>
                <td class="px-4 py-3 text-right">
                  <div class="font-semibold text-foreground">{fmtMoney(credit.outstanding_amount)}</div>
                  <div class="text-xs text-muted-foreground">{$_("creditPaidOf", { values: { paid: fmtMoney(paid), amount: fmtMoney(total) } })}</div>
                  <div class="mt-1 h-1.5 w-28 ml-auto rounded-full bg-muted overflow-hidden">
                    <div class="h-full bg-green-500" style="width: {total > 0 ? Math.min(100, (paid / total) * 100) : 0}%"></div>
                  </div>
                </td>
                <td class="px-4 py-3">
                  <div class="flex items-center justify-end gap-1">
                    <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("creditPayments")} onclick={() => openPayments(credit)}>
                      <Icon iconName="icon/wallet" size={16} class="text-green-600" />
                    </button>
                    {#if !credit.is_deleted}
                      <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("creditEditTitle")} onclick={() => openForm(credit)}>
                        <Icon iconName="icon/edit" size={16} class="text-foreground" />
                      </button>
                    {/if}
                    <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_(credit.is_deleted ? "creditRestore" : "creditArchive")} onclick={() => askArchive(credit)}>
                      <Icon iconName={credit.is_deleted ? "icon/rotate-ccw" : "icon/archive"} size={16} class={credit.is_deleted ? "text-foreground" : "text-destructive"} />
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="px-4 py-3 border-t border-border">
        <Pagination bind:currentPage bind:rowsPerPage {totalPages} totalEntries={totalCount} onPageChange={(page) => (currentPage = page)} onRowsPerPageChange={() => (currentPage = 1)} />
      </div>
    {/if}
  </div>
</div>

<CreditFormModal bind:isOpen={formOpen} credit={editing} onSuccess={() => refetch++} />
<CreditPaymentsModal bind:isOpen={paymentsOpen} credit={viewing} onChange={() => refetch++} />

<DeleteConfirmModal
  bind:isOpen={archiveOpen}
  title={$_(archiving?.is_deleted ? "creditRestoreTitle" : "creditArchiveTitle")}
  message={$_(archiving?.is_deleted ? "creditRestoreMessage" : "creditArchiveMessage", { values: { amount: fmtMoney(archiving?.amount) } })}
  confirmButtonText={$_(archiving?.is_deleted ? "creditRestore" : "creditArchive")}
  onConfirm={confirmArchive}
  onClose={() => (archiving = null)}
/>
