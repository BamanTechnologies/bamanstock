<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import INSERT_CREDIT from "$graphql/mutation/credits/insert.gql";
  import UPDATE_CREDIT from "$graphql/mutation/credits/update.gql";
  import COMPANIES_QUERY from "$graphql/queries/customers/companies_with_branches.gql";
  import CUSTOMER_OPTIONS from "$graphql/queries/customers/options.gql";
  import { fmtMoney, personName, toAmount } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  type CustomerOption = { id: string; first_name: string | null; last_name: string | null; phone_number: string | null };

  interface CreditFormModalProps {
    isOpen?: boolean;
    /** The credit to edit; empty to record a new one. */
    credit?: Record<string, any> | null;
    /** Records the credit for this customer without asking (e.g. from the customer's page). */
    customer?: CustomerOption | null;
    onSuccess?: () => void;
  }

  let { isOpen = $bindable(false), credit = null, customer = null, onSuccess }: CreditFormModalProps = $props();

  const subscriptionLocked = $derived($subscriptionBlocksMutations);
  const editing = $derived(!!credit);
  const paid = $derived(credit ? toAmount(credit.paid_amount) : 0);

  let companies = $state<{ id: string; name: string }[]>([]);
  let companyId = $state("");
  let picked = $state<CustomerOption | null>(null);
  let customerSearch = $state("");
  let customerOptions = $state<CustomerOption[]>([]);
  let amount = $state("");
  let dueDate = $state("");
  let note = $state("");
  let loading = $state(false);
  let error = $state<string | null>(null);
  let fieldErrors = $state<Record<string, string>>({});

  const today = new Date().toISOString().slice(0, 10);

  $effect(() => {
    if (!isOpen) return;
    picked = customer;
    customerSearch = "";
    customerOptions = [];
    amount = credit ? String(toAmount(credit.amount)) : "";
    dueDate = credit?.due_date?.slice(0, 10) ?? "";
    note = credit?.note ?? "";
    error = null;
    fieldErrors = {};
    if (!credit) loadCompanies();
  });

  async function loadCompanies() {
    try {
      const res = await getAuthClient("investor").query({ query: COMPANIES_QUERY, fetchPolicy: "network-only" });
      companies = ((res.data as any)?.companies ?? []).map((item: any) => ({ id: item.id, name: item.name }));
      if (!companies.some((item) => item.id === companyId)) companyId = companies[0]?.id ?? "";
    } catch (err) {
      error = formatErrorForToast(err);
    }
  }

  // Customers matching what's typed, a moment after typing stops.
  $effect(() => {
    const value = customerSearch.trim();
    if (!isOpen || picked || !value) {
      customerOptions = [];
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await getAuthClient("investor").query({ query: CUSTOMER_OPTIONS, variables: { search: `%${value}%` }, fetchPolicy: "network-only" });
        customerOptions = (res.data as any)?.customers ?? [];
      } catch {
        customerOptions = [];
      }
    }, 300);
    return () => clearTimeout(timer);
  });

  function close() {
    if (loading) return;
    isOpen = false;
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (!editing && !picked) errors.customer = $_("creditChooseCustomer");
    if (!editing && !companyId) errors.company = $_("customerFormCompanyRequired");
    const value = Number(amount.replace(/,/g, ""));
    if (!Number.isFinite(value) || value <= 0) errors.amount = $_("expenseErrorAmount");
    else if (value < paid) errors.amount = $_("creditAmountBelowPaid", { values: { amount: fmtMoney(paid) } });
    if (editing && !dueDate) errors.dueDate = $_("creditDeadlineRequired");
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
    const value = Math.round(Number(amount.replace(/,/g, "")) * 100) / 100;
    try {
      const client = getAuthClient("investor");
      if (credit) {
        await client.mutate({ mutation: UPDATE_CREDIT, variables: { id: credit.id, set: { amount: value, due_date: dueDate, note: note.trim() || null } } });
        toast.success($_("creditUpdated"));
      } else {
        // An empty deadline takes the company's default (credit settings) in the database.
        await client.mutate({
          mutation: INSERT_CREDIT,
          variables: { object: { customer_id: picked!.id, company: companyId, amount: value, due_date: dueDate || null, note: note.trim() || null } },
        });
        toast.success($_("creditCreated"));
      }
      isOpen = false;
      onSuccess?.();
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      loading = false;
    }
  }
</script>

{#if isOpen}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="credit-form-title"
    tabindex="-1"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="bg-card rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="document"
    >
      <div class="flex items-center justify-between p-6 border-b border-border">
        <div>
          <h2 id="credit-form-title" class="text-xl font-bold text-foreground">{editing ? $_("creditEditTitle") : $_("creditAddTitle")}</h2>
          {#if editing && paid > 0}
            <p class="text-sm text-muted-foreground mt-1">{$_("creditPaidOf", { values: { paid: fmtMoney(paid), amount: fmtMoney(credit?.amount) } })}</p>
          {/if}
        </div>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors disabled:opacity-30" onclick={close} disabled={loading} aria-label="Close modal">
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <form class="p-6 space-y-5" onsubmit={(e) => { e.preventDefault(); submit(); }}>
        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive">{error}</p>
          </div>
        {/if}

        {#if !editing}
          <div class="space-y-2">
            <label for="credit-customer" class="text-sm font-medium text-foreground">{$_("navCustomers")}</label>
            {#if picked}
              <div class="flex items-center justify-between gap-3 px-3 py-2 rounded-md border border-border bg-muted/20">
                <div>
                  <div class="font-medium text-foreground">{personName(picked) || "-"}</div>
                  <div class="text-xs text-muted-foreground">{picked.phone_number ?? ""}</div>
                </div>
                {#if !customer}
                  <button type="button" class="text-sm text-[#4DA0E6] font-medium" onclick={() => (picked = null)}>{$_("creditChange")}</button>
                {/if}
              </div>
            {:else}
              <div class="relative">
                <Input id="credit-customer" placeholder={$_("creditSearchCustomer")} bind:value={customerSearch} disabled={loading} autocomplete="off" />
                {#if customerOptions.length > 0}
                  <div class="absolute z-10 mt-1 w-full max-h-56 overflow-y-auto rounded-md border border-border bg-card shadow-lg">
                    {#each customerOptions as option}
                      <button type="button" class="w-full text-left px-3 py-2 hover:bg-muted" onclick={() => { picked = option; fieldErrors.customer = ""; }}>
                        <div class="text-sm font-medium text-foreground">{personName(option) || "-"}</div>
                        <div class="text-xs text-muted-foreground">{option.phone_number ?? ""}</div>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}
            {#if fieldErrors.customer}<p class="text-xs text-destructive">{fieldErrors.customer}</p>{/if}
          </div>

          {#if companies.length > 1}
            <div class="space-y-2">
              <label for="credit-company" class="text-sm font-medium text-foreground">{$_("customerFormCompany")}</label>
              <select id="credit-company" class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground" bind:value={companyId} disabled={loading}>
                {#each companies as company}
                  <option value={company.id}>{company.name}</option>
                {/each}
              </select>
            </div>
          {/if}
        {/if}

        <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div class="space-y-2">
            <label for="credit-amount" class="text-sm font-medium text-foreground">{$_("expenseAmount")}</label>
            <Input id="credit-amount" inputmode="decimal" placeholder="0.00" bind:value={amount} disabled={loading} />
            {#if fieldErrors.amount}<p class="text-xs text-destructive">{fieldErrors.amount}</p>{/if}
          </div>
          <div class="space-y-2">
            <label for="credit-due" class="text-sm font-medium text-foreground">{$_("creditDeadline")}</label>
            <Input id="credit-due" type="date" min={today} bind:value={dueDate} disabled={loading} />
            {#if fieldErrors.dueDate}
              <p class="text-xs text-destructive">{fieldErrors.dueDate}</p>
            {:else if !editing}
              <p class="text-xs text-muted-foreground">{$_("creditDeadlineHint")}</p>
            {/if}
          </div>
        </div>

        <div class="space-y-2">
          <label for="credit-note" class="text-sm font-medium text-foreground">{$_("creditReason")}</label>
          <Input id="credit-note" placeholder={$_("creditReasonPlaceholder")} bind:value={note} disabled={loading} />
          {#if !editing}<p class="text-xs text-muted-foreground">{$_("creditSmsNotice")}</p>{/if}
        </div>

        <div class="flex items-center justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onclick={close} disabled={loading} class="border-border text-foreground">{$_("cancel")}</Button>
          <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={loading || subscriptionLocked}>
            {#if loading}
              <svg class="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
            {/if}
            {editing ? $_("customerFormSave") : $_("creditSave")}
          </Button>
        </div>
      </form>
    </div>
  </div>
{/if}
