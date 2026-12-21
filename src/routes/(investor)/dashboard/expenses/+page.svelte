<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import Pagination from "$lib/components/investor/Pagination.svelte";
  import DeleteConfirmModal from "$lib/components/investor/DeleteConfirmModal.svelte";
  import ExpenseFormModal from "$lib/components/investor/ExpenseFormModal.svelte";
  import { getAuthClient } from "$lib/graphql/client";
  import EXPENSES_QUERY from "$graphql/queries/expenses/list.gql";
  import UPDATE_EXPENSE from "$graphql/mutation/expenses/update.gql";
  import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_TYPES, fmtDate, fmtMoney, recordedBy, toAmount } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  type TypeFilter = "all" | "operation" | "major";

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let search = $state("");
  let debouncedSearch = $state("");
  let typeFilter = $state<TypeFilter>("all");
  let archived = $state(false);
  let currentPage = $state(1);
  let rowsPerPage = $state(10);

  let expenses = $state<any[]>([]);
  let totalCount = $state(0);
  let totals = $state({ operation: 0, major: 0 });
  let loading = $state(true);
  let fetchError = $state<string | null>(null);
  let refetch = $state(0);

  let formOpen = $state(false);
  let editing = $state<any>(null);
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

  function baseFilter(): Record<string, unknown>[] {
    const conditions: Record<string, unknown>[] = [{ is_deleted: { _eq: archived } }];
    if (debouncedSearch) {
      const like = { _ilike: `%${debouncedSearch}%` };
      conditions.push({ _or: [{ sent_to: like }, { from_person: like }, { category: like }, { note: like }, { payment_type: like }] });
    }
    return conditions;
  }

  $effect(() => {
    void refetch;
    void currentPage;
    void rowsPerPage;
    const base = baseFilter();
    const filter = { _and: [...base, ...(typeFilter === "all" ? [] : [{ expense_type: { _eq: typeFilter } }])] };
    loading = true;
    fetchError = null;
    const timer = setTimeout(async () => {
      try {
        const res = await getAuthClient("investor").query({
          query: EXPENSES_QUERY,
          fetchPolicy: "network-only",
          variables: {
            limit: rowsPerPage,
            offset: (currentPage - 1) * rowsPerPage,
            filter,
            operation: { _and: [...base, { expense_type: { _eq: "operation" } }] },
            major: { _and: [...base, { expense_type: { _eq: "major" } }] },
          },
        });
        const data = res.data as any;
        expenses = data?.expenses ?? [];
        totalCount = data?.total?.aggregate?.count ?? 0;
        totals = { operation: toAmount(data?.operation?.aggregate?.sum?.amount), major: toAmount(data?.major?.aggregate?.sum?.amount) };
      } catch (err) {
        fetchError = formatErrorForToast(err);
        expenses = [];
        totalCount = 0;
      } finally {
        loading = false;
      }
    }, 200);
    return () => clearTimeout(timer);
  });

  function label(options: readonly { value: string; label: string }[], value: string | null) {
    const option = options.find((item) => item.value === value);
    return option ? $_(option.label) : value ?? "-";
  }

  function openForm(expense: any = null) {
    if (subscriptionLocked) return toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
    editing = expense;
    formOpen = true;
  }

  function askArchive(expense: any) {
    if (subscriptionLocked) return toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
    archiving = expense;
    archiveOpen = true;
  }

  async function confirmArchive() {
    if (!archiving) return;
    try {
      await getAuthClient("investor").mutate({ mutation: UPDATE_EXPENSE, variables: { id: archiving.id, set: { is_deleted: !archiving.is_deleted } } });
      toast.success($_(archiving.is_deleted ? "expenseRestored" : "expenseArchived"));
      refetch++;
    } catch (err) {
      toast.error(formatErrorForToast(err));
    } finally {
      archiveOpen = false;
      archiving = null;
    }
  }
</script>

<div class="flex-1 p-6 space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      <h1 class="text-2xl font-semibold text-foreground">{$_("navExpenses")}</h1>
      <p class="text-sm text-muted-foreground">{$_("expensesSubtitle")}</p>
    </div>
    <Button class="bg-[var(--primary-blue)] text-white hover:opacity-90" onclick={() => openForm()} disabled={subscriptionLocked}>
      <Icon iconName="icon/plus" size={16} class="mr-2" />
      {$_("expenseAddTitle")}
    </Button>
  </div>

  <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
    {#each [
      { label: $_("expenseTypeOperation"), value: totals.operation, icon: "icon/receipt", color: "bg-blue-50 dark:bg-blue-900/40" },
      { label: $_("expenseTypeMajor"), value: totals.major, icon: "icon/wallet", color: "bg-amber-50 dark:bg-amber-900/40" },
      { label: $_("expenseTotal"), value: totals.operation + totals.major, icon: "icon/dollar-sign", color: "bg-green-50 dark:bg-green-900/40" },
    ] as card}
      <div class="bg-card border border-border rounded-lg p-5">
        <div class="flex items-center justify-between mb-3">
          <span class="text-sm text-muted-foreground">{card.label}</span>
          <div class="{card.color} w-10 h-10 rounded-lg flex items-center justify-center">
            <Icon iconName={card.icon as any} size={20} class="text-foreground" />
          </div>
        </div>
        <div class="text-2xl font-semibold text-foreground">{loading ? "…" : fmtMoney(card.value)}</div>
      </div>
    {/each}
  </div>

  <div class="bg-card border border-border rounded-lg overflow-hidden">
    <div class="px-4 py-3 border-b border-border flex flex-wrap items-center gap-3">
      <div class="relative w-72 max-w-full">
        <Icon iconName="icon/search" size={16} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          placeholder={$_("search")}
          class="w-full pl-9 pr-4 py-2 bg-muted/20 border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          bind:value={search}
        />
      </div>
      <div class="flex gap-1 rounded-md bg-muted/40 p-1">
        {#each [["all", "all"], ["operation", "expenseTypeOperation"], ["major", "expenseTypeMajor"]] as [value, key]}
          <button
            type="button"
            class="px-3 py-1 rounded text-sm {typeFilter === value ? 'bg-card shadow-sm text-[#4DA0E6] font-semibold' : 'text-muted-foreground'}"
            onclick={() => { typeFilter = value as TypeFilter; currentPage = 1; }}
          >
            {$_(key)}
          </button>
        {/each}
      </div>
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
    {:else if !loading && expenses.length === 0}
      <div class="flex flex-col items-center justify-center py-16">
        <Icon iconName="icon/receipt" size={40} class="text-muted-foreground mb-3" />
        <p class="text-foreground font-medium">{$_(archived ? "expenseNoArchived" : "expenseEmpty")}</p>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-muted/30 border-b border-border">
            <tr class="text-left text-xs text-muted-foreground uppercase">
              <th class="px-4 py-3 font-medium">{$_("expenseSentTo")}</th>
              <th class="px-4 py-3 font-medium">{$_("expenseCategory")}</th>
              <th class="px-4 py-3 font-medium">{$_("expenseBranch")}</th>
              <th class="px-4 py-3 font-medium">{$_("expensePaymentType")}</th>
              <th class="px-4 py-3 font-medium">{$_("expenseRecordedBy")}</th>
              <th class="px-4 py-3 font-medium">{$_("date")}</th>
              <th class="px-4 py-3 font-medium text-right">{$_("expenseAmount")}</th>
              <th class="px-4 py-3 font-medium text-right">{$_("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {#each expenses as expense (expense.id)}
              <tr class="border-b border-border last:border-0 hover:bg-muted/20 {loading ? 'opacity-60' : ''}">
                <td class="px-4 py-3">
                  <div class="font-medium text-foreground">{expense.sent_to}</div>
                  <div class="text-xs text-muted-foreground">
                    {$_(expense.expense_type === "major" ? "expenseTypeMajor" : "expenseTypeOperation")}{expense.note ? ` · ${expense.note}` : ""}
                  </div>
                </td>
                <td class="px-4 py-3 text-foreground">{label(EXPENSE_CATEGORIES, expense.category)}</td>
                <td class="px-4 py-3 text-foreground">{expense.branch?.name ?? "-"}</td>
                <td class="px-4 py-3 text-foreground">{label(EXPENSE_PAYMENT_TYPES, expense.payment_type)}</td>
                <td class="px-4 py-3 text-foreground">{recordedBy(expense)}</td>
                <td class="px-4 py-3 text-muted-foreground">{fmtDate(expense.created_at)}</td>
                <td class="px-4 py-3 text-right font-semibold text-foreground">{fmtMoney(expense.amount)}</td>
                <td class="px-4 py-3">
                  <div class="flex items-center justify-end gap-1">
                    {#if !expense.is_deleted}
                      <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("expenseEditTitle")} onclick={() => openForm(expense)}>
                        <Icon iconName="icon/edit" size={16} class="text-foreground" />
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="p-2 rounded-md hover:bg-muted"
                      title={$_(expense.is_deleted ? "expenseRestore" : "expenseArchive")}
                      onclick={() => askArchive(expense)}
                    >
                      <Icon iconName={expense.is_deleted ? "icon/rotate-ccw" : "icon/archive"} size={16} class={expense.is_deleted ? "text-foreground" : "text-destructive"} />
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

<ExpenseFormModal bind:isOpen={formOpen} expense={editing} onSuccess={() => refetch++} />

<DeleteConfirmModal
  bind:isOpen={archiveOpen}
  title={$_(archiving?.is_deleted ? "expenseRestoreTitle" : "expenseArchiveTitle")}
  message={$_(archiving?.is_deleted ? "expenseRestoreMessage" : "expenseArchiveMessage", { values: { amount: fmtMoney(archiving?.amount) } })}
  confirmButtonText={$_(archiving?.is_deleted ? "expenseRestore" : "expenseArchive")}
  onConfirm={confirmArchive}
  onClose={() => (archiving = null)}
/>
