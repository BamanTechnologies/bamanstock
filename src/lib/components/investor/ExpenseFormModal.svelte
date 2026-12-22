<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import INSERT_EXPENSE from "$graphql/mutation/expenses/insert.gql";
  import UPDATE_EXPENSE from "$graphql/mutation/expenses/update.gql";
  import COMPANIES_QUERY from "$graphql/queries/customers/companies_with_branches.gql";
  import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_TYPES, EXPENSE_TYPES } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  interface ExpenseFormModalProps {
    isOpen?: boolean;
    /** The expense to edit; empty to record a new one. */
    expense?: Record<string, any> | null;
    onSuccess?: () => void;
  }

  let { isOpen = $bindable(false), expense = null, onSuccess }: ExpenseFormModalProps = $props();

  const subscriptionLocked = $derived($subscriptionBlocksMutations);
  const editing = $derived(!!expense);

  let branches = $state<{ id: string; label: string }[]>([]);
  let branchId = $state("");
  let expenseType = $state("operation");
  let fromPerson = $state("");
  let fromAccount = $state("");
  let toAccount = $state("");
  let sentTo = $state("");
  let category = $state("other");
  let paymentType = $state("cash");
  let amount = $state("");
  let note = $state("");
  let loading = $state(false);
  let error = $state<string | null>(null);
  let fieldErrors = $state<Record<string, string>>({});

  const major = $derived(expenseType === "major");

  $effect(() => {
    if (!isOpen) return;
    expenseType = expense?.expense_type ?? "operation";
    fromPerson = expense?.from_person ?? "";
    fromAccount = expense?.from_account ?? "";
    toAccount = expense?.to_account ?? "";
    sentTo = expense?.sent_to ?? "";
    category = expense?.category ?? "other";
    paymentType = expense?.payment_type ?? "cash";
    amount = expense ? String(expense.amount ?? "") : "";
    note = expense?.note ?? "";
    error = null;
    fieldErrors = {};
    if (!expense) loadBranches();
  });

  // Every branch of every company the investor owns ("Company · Branch" when there are several companies).
  async function loadBranches() {
    try {
      const res = await getAuthClient("investor").query({ query: COMPANIES_QUERY, fetchPolicy: "network-only" });
      const companies = ((res.data as any)?.companies ?? []) as { name: string; branches: { id: string; name: string | null }[] }[];
      branches = companies.flatMap((company) =>
        company.branches.map((branch) => ({ id: branch.id, label: companies.length > 1 ? `${company.name} · ${branch.name ?? ""}` : branch.name ?? branch.id }))
      );
      if (!branches.some((item) => item.id === branchId)) branchId = branches[0]?.id ?? "";
    } catch (err) {
      error = formatErrorForToast(err);
    }
  }

  function close() {
    if (loading) return;
    isOpen = false;
  }

  /** The merchant portal's rules. */
  function validate() {
    const errors: Record<string, string> = {};
    if (!editing && !branchId) errors.branch = $_("expenseChooseBranch");
    if (!fromPerson.trim()) errors.fromPerson = $_("expenseErrorPaidBy");
    if (major && !fromAccount.trim()) errors.fromAccount = $_("expenseErrorFromAccount");
    if (major && !toAccount.trim()) errors.toAccount = $_("expenseErrorToAccount");
    if (!sentTo.trim()) errors.sentTo = $_("expenseErrorSentTo");
    const value = Number(amount.replace(/,/g, ""));
    if (!Number.isFinite(value) || value <= 0) errors.amount = $_("expenseErrorAmount");
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  async function submit() {
    if (subscriptionLocked) {
      error = SUBSCRIPTION_BLOCKED_MESSAGE;
      toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
      return;
    }
    if (!validate()) return;
    loading = true;
    error = null;
    // Accounts only for major expenses; empty optionals as null, as the portal saves them.
    const fields = {
      expense_type: expenseType,
      from_person: fromPerson.trim(),
      from_account: major ? fromAccount.trim() || null : null,
      to_account: major ? toAccount.trim() || null : null,
      sent_to: sentTo.trim(),
      category,
      payment_type: paymentType,
      amount: Number(amount.replace(/,/g, "")),
      note: note.trim() || null,
    };
    try {
      const client = getAuthClient("investor");
      if (expense) {
        await client.mutate({ mutation: UPDATE_EXPENSE, variables: { id: expense.id, set: fields } });
        toast.success($_("expenseUpdated"));
      } else {
        await client.mutate({
          mutation: INSERT_EXPENSE,
          variables: { object: { ...fields, branch_id: branchId, request_hash: `web-${crypto.randomUUID()}` } },
        });
        toast.success($_("expenseCreated"));
      }
      isOpen = false;
      onSuccess?.();
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      loading = false;
    }
  }

  const selectClass = "w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground disabled:opacity-50";
</script>

{#if isOpen}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="expense-form-title"
    tabindex="-1"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="bg-card rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="document"
    >
      <div class="flex items-center justify-between p-6 border-b border-border">
        <h2 id="expense-form-title" class="text-xl font-bold text-foreground">
          {editing ? $_("expenseEditTitle") : $_("expenseAddTitle")}
        </h2>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors disabled:opacity-30" onclick={close} disabled={loading} aria-label="Close modal">
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <form class="p-6 space-y-6" onsubmit={(e) => { e.preventDefault(); submit(); }}>
        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive">{error}</p>
          </div>
        {/if}

        <div class="flex gap-2">
          {#each EXPENSE_TYPES as option}
            <button
              type="button"
              class="flex-1 px-3 py-2 rounded-md text-sm font-medium border transition-colors {expenseType === option.value
                ? 'bg-[var(--primary-blue)] text-white border-[var(--primary-blue)]'
                : 'border-border text-foreground hover:bg-muted'}"
              onclick={() => (expenseType = option.value)}
              aria-pressed={expenseType === option.value}
              disabled={loading}
            >
              {$_(option.label)}
            </button>
          {/each}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          {#if !editing}
            <div class="space-y-2 md:col-span-2">
              <label for="expense-branch" class="text-sm font-medium text-foreground">{$_("expenseBranch")}</label>
              <select id="expense-branch" class={selectClass} bind:value={branchId} disabled={loading}>
                {#each branches as branch}
                  <option value={branch.id}>{branch.label}</option>
                {/each}
              </select>
              {#if fieldErrors.branch}<p class="text-xs text-destructive">{fieldErrors.branch}</p>{/if}
            </div>
          {/if}

          <div class="space-y-2">
            <label for="expense-paid-by" class="text-sm font-medium text-foreground">{$_("expensePaidBy")}</label>
            <Input id="expense-paid-by" bind:value={fromPerson} disabled={loading} />
            {#if fieldErrors.fromPerson}<p class="text-xs text-destructive">{fieldErrors.fromPerson}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="expense-sent-to" class="text-sm font-medium text-foreground">{$_("expenseSentTo")}</label>
            <Input id="expense-sent-to" bind:value={sentTo} disabled={loading} />
            {#if fieldErrors.sentTo}<p class="text-xs text-destructive">{fieldErrors.sentTo}</p>{/if}
          </div>

          {#if major}
            <div class="space-y-2">
              <label for="expense-from-account" class="text-sm font-medium text-foreground">{$_("expenseFromAccount")}</label>
              <Input id="expense-from-account" bind:value={fromAccount} disabled={loading} />
              {#if fieldErrors.fromAccount}<p class="text-xs text-destructive">{fieldErrors.fromAccount}</p>{/if}
            </div>
            <div class="space-y-2">
              <label for="expense-to-account" class="text-sm font-medium text-foreground">{$_("expenseToAccount")}</label>
              <Input id="expense-to-account" bind:value={toAccount} disabled={loading} />
              {#if fieldErrors.toAccount}<p class="text-xs text-destructive">{fieldErrors.toAccount}</p>{/if}
            </div>
          {/if}

          <div class="space-y-2">
            <label for="expense-category" class="text-sm font-medium text-foreground">{$_("expenseCategory")}</label>
            <select id="expense-category" class={selectClass} bind:value={category} disabled={loading}>
              {#each EXPENSE_CATEGORIES as option}
                <option value={option.value}>{$_(option.label)}</option>
              {/each}
            </select>
          </div>

          <div class="space-y-2">
            <label for="expense-payment" class="text-sm font-medium text-foreground">{$_("expensePaymentType")}</label>
            <select id="expense-payment" class={selectClass} bind:value={paymentType} disabled={loading}>
              {#each EXPENSE_PAYMENT_TYPES as option}
                <option value={option.value}>{$_(option.label)}</option>
              {/each}
            </select>
          </div>

          <div class="space-y-2">
            <label for="expense-amount" class="text-sm font-medium text-foreground">{$_("expenseAmount")}</label>
            <Input id="expense-amount" inputmode="decimal" placeholder="0.00" bind:value={amount} disabled={loading} />
            {#if fieldErrors.amount}<p class="text-xs text-destructive">{fieldErrors.amount}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="expense-note" class="text-sm font-medium text-foreground">{$_("expenseNote")}</label>
            <Input id="expense-note" bind:value={note} disabled={loading} />
          </div>
        </div>

        <div class="flex items-center justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onclick={close} disabled={loading} class="border-border text-foreground">{$_("cancel")}</Button>
          <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={loading || subscriptionLocked}>
            {#if loading}
              <svg class="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
            {/if}
            {editing ? $_("customerFormSave") : $_("expenseSave")}
          </Button>
        </div>
      </form>
    </div>
  </div>
{/if}
