<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import PAYMENTS_QUERY from "$graphql/queries/credits/payments.gql";
  import INSERT_PAYMENT from "$graphql/mutation/credits/insert_payment.gql";
  import DELETE_PAYMENT from "$graphql/mutation/credits/delete_payment.gql";
  import { CREDIT_PAYMENT_METHODS, CREDIT_STATUSES, fmtDate, fmtMoney, personName, recordedBy, toAmount } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  interface CreditPaymentsModalProps {
    isOpen?: boolean;
    credit?: Record<string, any> | null;
    /** Called after a payment is recorded or removed, so the list's totals reload. */
    onChange?: () => void;
  }

  let { isOpen = $bindable(false), credit = null, onChange }: CreditPaymentsModalProps = $props();

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let payments = $state<any[]>([]);
  let paymentsLoading = $state(false);
  let amount = $state("");
  let method = $state("Cash");
  let note = $state("");
  let saving = $state(false);
  let error = $state<string | null>(null);
  let confirmingDelete = $state<string | null>(null);
  /** What's left, kept up to date locally as payments are added or removed here. */
  let left = $state(0);

  const total = $derived(toAmount(credit?.amount));
  const open = $derived(!!credit && !credit.is_deleted && left > 0);
  const status = $derived(CREDIT_STATUSES[credit?.status ?? "unpaid"] ?? CREDIT_STATUSES.unpaid);

  $effect(() => {
    if (!isOpen || !credit) return;
    left = toAmount(credit.outstanding_amount);
    amount = "";
    method = "Cash";
    note = "";
    error = null;
    confirmingDelete = null;
    loadPayments();
  });

  async function loadPayments() {
    if (!credit) return;
    paymentsLoading = true;
    try {
      const res = await getAuthClient("investor").query({ query: PAYMENTS_QUERY, variables: { creditId: credit.id }, fetchPolicy: "network-only" });
      payments = (res.data as any)?.credit_payments ?? [];
      left = Math.max(0, total - payments.reduce((sum, payment) => sum + toAmount(payment.amount), 0));
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      paymentsLoading = false;
    }
  }

  function close() {
    if (saving) return;
    isOpen = false;
  }

  async function pay() {
    if (!credit) return;
    if (subscriptionLocked) {
      error = SUBSCRIPTION_BLOCKED_MESSAGE;
      toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
      return;
    }
    const value = Math.round(Number(amount.replace(/,/g, "")) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0) {
      error = $_("expenseErrorAmount");
      return;
    }
    if (value > left + 0.001) {
      error = $_("creditTooMuch", { values: { amount: fmtMoney(left) } });
      return;
    }
    saving = true;
    error = null;
    try {
      await getAuthClient("investor").mutate({
        mutation: INSERT_PAYMENT,
        variables: { object: { credit_id: credit.id, amount: value, payment_method: method, note: note.trim() || null } },
      });
      toast.success($_("creditPaymentRecorded"));
      amount = "";
      note = "";
      await loadPayments();
      onChange?.();
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      saving = false;
    }
  }

  async function removePayment(id: string) {
    if (confirmingDelete !== id) {
      confirmingDelete = id;
      return;
    }
    saving = true;
    try {
      await getAuthClient("investor").mutate({ mutation: DELETE_PAYMENT, variables: { id } });
      toast.success($_("creditPaymentRemoved"));
      confirmingDelete = null;
      await loadPayments();
      onChange?.();
    } catch (err) {
      toast.error(formatErrorForToast(err));
    } finally {
      saving = false;
    }
  }
</script>

{#if isOpen && credit}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="credit-payments-title"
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
          <h2 id="credit-payments-title" class="text-xl font-bold text-foreground">{personName(credit.customer) || $_("creditTitle")}</h2>
          <p class="text-sm text-muted-foreground mt-1">{credit.note || $_("creditTitle")} · {$_("creditDeadline")}: {fmtDate(credit.due_date)}</p>
        </div>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors" onclick={close} aria-label="Close modal">
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <div class="p-6 space-y-6">
        <div class="rounded-lg border border-border p-4 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-sm text-muted-foreground">{$_("creditLeftToPay")}</span>
            <span class="inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium border {status.class}">{$_(status.label)}</span>
          </div>
          <div class="text-3xl font-bold text-foreground">{fmtMoney(left)}</div>
          <div class="h-2 rounded-full bg-muted overflow-hidden">
            <div class="h-full rounded-full bg-green-500 transition-all" style="width: {total > 0 ? Math.min(100, ((total - left) / total) * 100) : 0}%"></div>
          </div>
          <p class="text-sm text-muted-foreground">{$_("creditPaidOf", { values: { paid: fmtMoney(total - left), amount: fmtMoney(total) } })}</p>
        </div>

        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive">{error}</p>
          </div>
        {/if}

        {#if open}
          <form class="space-y-4" onsubmit={(e) => { e.preventDefault(); pay(); }}>
            <h3 class="text-sm font-semibold text-foreground">{$_("creditRecordPayment")}</h3>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div class="space-y-2">
                <label for="payment-amount" class="text-sm font-medium text-foreground">{$_("expenseAmount")}</label>
                <Input id="payment-amount" inputmode="decimal" placeholder="0.00" bind:value={amount} disabled={saving} />
                <button type="button" class="text-xs font-medium text-[#4DA0E6]" onclick={() => (amount = String(left))}>
                  {$_("creditPayAll", { values: { amount: fmtMoney(left) } })}
                </button>
              </div>
              <div class="space-y-2">
                <label for="payment-method" class="text-sm font-medium text-foreground">{$_("creditPaidWith")}</label>
                <select id="payment-method" class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground" bind:value={method} disabled={saving}>
                  {#each CREDIT_PAYMENT_METHODS as option}
                    <option value={option}>{option}</option>
                  {/each}
                </select>
              </div>
            </div>
            <Input placeholder={$_("expenseNote")} bind:value={note} disabled={saving} />
            <div class="flex justify-end">
              <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={saving || subscriptionLocked}>
                <Icon iconName="icon/wallet" size={16} class="mr-2" />
                {$_("creditSavePayment")}
              </Button>
            </div>
          </form>
        {/if}

        <div class="space-y-2">
          <h3 class="text-sm font-semibold text-foreground">{$_("creditPayments")}</h3>
          {#if paymentsLoading && payments.length === 0}
            <div class="h-12 rounded-md bg-muted animate-pulse"></div>
          {:else if payments.length === 0}
            <p class="text-sm text-muted-foreground">{$_("creditNoPayments")}</p>
          {:else}
            <div class="divide-y divide-border rounded-lg border border-border">
              {#each payments as payment (payment.id)}
                <div class="flex items-center gap-3 px-4 py-3">
                  <div class="flex-1 min-w-0">
                    <div class="text-sm font-medium text-foreground">{payment.payment_method}{payment.note ? ` · ${payment.note}` : ""}</div>
                    <div class="text-xs text-muted-foreground">{fmtDate(payment.created_at)} · {recordedBy(payment)}</div>
                  </div>
                  <div class="text-sm font-semibold text-green-600 dark:text-green-400">{fmtMoney(payment.amount)}</div>
                  {#if !credit.is_deleted}
                    <button
                      type="button"
                      class="px-2 py-1 rounded-md text-xs font-medium {confirmingDelete === payment.id ? 'bg-destructive text-white' : 'hover:bg-muted text-destructive'}"
                      title={$_("creditRemovePayment")}
                      onclick={() => removePayment(payment.id)}
                      disabled={saving}
                    >
                      {#if confirmingDelete === payment.id}{$_("creditConfirmRemove")}{:else}<Icon iconName="icon/trash" size={14} />{/if}
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
