<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import INSERT_CUSTOMER from "$graphql/mutation/customers/insert.gql";
  import UPDATE_CUSTOMER from "$graphql/mutation/customers/update.gql";
  import COMPANIES_QUERY from "$graphql/queries/customers/companies_with_branches.gql";
  import { LANGUAGE_LABELS } from "$lib/stores/language.svelte";
  import { _ } from "svelte-i18n";

  type Company = { id: string; name: string; branches: { id: string; name: string | null }[] };

  interface CustomerFormModalProps {
    isOpen?: boolean;
    /** The customer to edit; empty to add a new one. */
    customer?: {
      id: string;
      first_name?: string | null;
      last_name?: string | null;
      phone_number?: string | null;
      address?: string | null;
      preferred_language?: string | null;
    } | null;
    onClose?: () => void;
    /** Called with the customer's id after it's saved. */
    onSuccess?: (id: string) => void;
  }

  let {
    isOpen = $bindable(false),
    customer = null,
    onClose,
    onSuccess,
  }: CustomerFormModalProps = $props();

  const subscriptionLocked = $derived($subscriptionBlocksMutations);
  const editing = $derived(!!customer);

  let firstName = $state("");
  let lastName = $state("");
  let phone = $state("");
  let address = $state("");
  let language = $state("am");
  let companies = $state<Company[]>([]);
  let companyId = $state("");
  /** The branch the customer belongs to: only that branch's merchants see them. */
  let branchId = $state("");
  let loading = $state(false);
  let companiesLoading = $state(false);
  let error = $state<string | null>(null);
  let fieldErrors = $state<Record<string, string>>({});

  const company = $derived(companies.find((item) => item.id === companyId) ?? null);

  // Fill the form each time it opens: the customer's details, or a blank form with the investor's companies.
  $effect(() => {
    if (!isOpen) return;
    firstName = customer?.first_name ?? "";
    lastName = customer?.last_name ?? "";
    phone = customer?.phone_number ?? "";
    address = customer?.address ?? "";
    language = customer?.preferred_language ?? "am";
    error = null;
    fieldErrors = {};
    if (!customer) loadCompanies();
  });

  async function loadCompanies() {
    companiesLoading = true;
    try {
      const res = await getAuthClient("investor").query({ query: COMPANIES_QUERY, fetchPolicy: "network-only" });
      companies = ((res.data as any)?.companies ?? []) as Company[];
      if (!companies.some((item) => item.id === companyId)) companyId = companies[0]?.id ?? "";
      branchId = companies.find((item) => item.id === companyId)?.branches[0]?.id ?? "";
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      companiesLoading = false;
    }
  }

  function handleClose() {
    if (loading) return;
    isOpen = false;
    onClose?.();
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) handleClose();
  }

  function handleEscape(e: KeyboardEvent) {
    if (e.key === "Escape") handleClose();
  }

  /** Same rules as the merchant portal and the mobile app. */
  function validate() {
    const errors: Record<string, string> = {};
    if (!firstName.trim()) errors.firstName = $_("customerFormFirstNameRequired");
    if (!lastName.trim()) errors.lastName = $_("customerFormLastNameRequired");
    if (!/^\+?\d{9,13}$/.test(phone.replace(/[\s-]/g, ""))) errors.phone = $_("customerFormPhoneInvalid");
    if (!address.trim()) errors.address = $_("customerFormAddressRequired");
    if (!editing && !companyId) errors.company = $_("customerFormCompanyRequired");
    if (!editing && !branchId) errors.branch = $_(company && company.branches.length === 0 ? "customerFormNoBranches" : "customerFormBranchRequired");
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit() {
    if (subscriptionLocked) {
      error = SUBSCRIPTION_BLOCKED_MESSAGE;
      toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
      return;
    }
    if (!validate()) return;

    loading = true;
    error = null;
    const fields = {
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      phone_number: phone.replace(/[\s-]/g, ""),
      address: address.trim(),
      preferred_language: language,
    };

    try {
      const client = getAuthClient("investor");
      let id: string;
      if (customer) {
        await client.mutate({ mutation: UPDATE_CUSTOMER, variables: { id: customer.id, set: fields } });
        id = customer.id;
        toast.success($_("customerFormUpdated"));
      } else {
        const res = await client.mutate({
          mutation: INSERT_CUSTOMER,
          variables: {
            object: {
              ...fields,
              company_customers: { data: [{ company: companyId, branch: branchId }] },
            },
          },
        });
        id = (res.data as any)?.insert_customers_one?.id;
        if (!id) throw new Error($_("customerFormFailed"));
        toast.success($_("customerFormCreated"));
      }
      isOpen = false;
      onSuccess?.(id);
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
    onclick={handleBackdropClick}
    onkeydown={handleEscape}
    role="dialog"
    aria-modal="true"
    aria-labelledby="customer-form-title"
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
        <div>
          <h2 id="customer-form-title" class="text-xl font-bold text-foreground">
            {editing ? $_("customerFormEditTitle") : $_("customerFormAddTitle")}
          </h2>
          {#if !editing}
            <p class="text-sm text-muted-foreground mt-1">{$_("customerFormAddSubtitle")}</p>
          {/if}
        </div>
        <button
          type="button"
          class="p-1 rounded-md hover:bg-muted transition-colors disabled:opacity-30"
          onclick={handleClose}
          disabled={loading}
          aria-label="Close modal"
        >
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <form
        class="p-6 space-y-6"
        onsubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive">{error}</p>
          </div>
        {/if}

        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="space-y-2">
            <label for="customer-first-name" class="text-sm font-medium text-foreground">{$_("customerFormFirstName")}</label>
            <Input id="customer-first-name" type="text" bind:value={firstName} placeholder={$_("customerFormFirstNamePlaceholder")} class="w-full" disabled={loading} />
            {#if fieldErrors.firstName}<p class="text-xs text-destructive">{fieldErrors.firstName}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="customer-last-name" class="text-sm font-medium text-foreground">{$_("customerFormLastName")}</label>
            <Input id="customer-last-name" type="text" bind:value={lastName} placeholder={$_("customerFormLastNamePlaceholder")} class="w-full" disabled={loading} />
            {#if fieldErrors.lastName}<p class="text-xs text-destructive">{fieldErrors.lastName}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="customer-phone" class="text-sm font-medium text-foreground">{$_("phone")}</label>
            <Input id="customer-phone" type="tel" bind:value={phone} placeholder="09XXXXXXXX" class="w-full" disabled={loading} />
            {#if fieldErrors.phone}<p class="text-xs text-destructive">{fieldErrors.phone}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="customer-address" class="text-sm font-medium text-foreground">{$_("address")}</label>
            <Input id="customer-address" type="text" bind:value={address} placeholder={$_("customerFormAddressPlaceholder")} class="w-full" disabled={loading} />
            {#if fieldErrors.address}<p class="text-xs text-destructive">{fieldErrors.address}</p>{/if}
          </div>

          <div class="space-y-2 md:col-span-2">
            <span class="text-sm font-medium text-foreground">{$_("settingsLanguage")}</span>
            <p class="text-xs text-muted-foreground">{$_("customerFormLanguageHint")}</p>
            <div class="flex flex-wrap gap-2">
              {#each Object.entries(LANGUAGE_LABELS) as [value, label]}
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-full text-sm border transition-colors {language === value
                    ? 'bg-[var(--primary-blue)] text-white border-[var(--primary-blue)]'
                    : 'border-border text-foreground hover:bg-muted'}"
                  onclick={() => (language = value)}
                  disabled={loading}
                  aria-pressed={language === value}
                >
                  {label}
                </button>
              {/each}
            </div>
          </div>

          {#if !editing}
            <div class="space-y-2">
              <label for="customer-company" class="text-sm font-medium text-foreground">{$_("customerFormCompany")}</label>
              <select
                id="customer-company"
                class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground disabled:opacity-50"
                bind:value={companyId}
                onchange={() => (branchId = companies.find((item) => item.id === companyId)?.branches[0]?.id ?? "")}
                disabled={loading || companiesLoading || companies.length <= 1}
              >
                {#if companiesLoading}
                  <option value="">{$_("loading")}</option>
                {/if}
                {#each companies as item}
                  <option value={item.id}>{item.name}</option>
                {/each}
              </select>
              {#if fieldErrors.company}<p class="text-xs text-destructive">{fieldErrors.company}</p>{/if}
            </div>

            <div class="space-y-2">
              <label for="customer-branch" class="text-sm font-medium text-foreground">{$_("customerFormBranch")}</label>
              <select
                id="customer-branch"
                class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground disabled:opacity-50"
                bind:value={branchId}
                disabled={loading || !company}
              >
                {#if (company?.branches.length ?? 0) === 0}<option value="">{$_("customerFormNoBranches")}</option>{/if}
                {#each company?.branches ?? [] as branch}
                  <option value={branch.id}>{branch.name ?? branch.id}</option>
                {/each}
              </select>
              {#if fieldErrors.branch}
                <p class="text-xs text-destructive">{fieldErrors.branch}</p>
              {:else}
                <p class="text-xs text-muted-foreground">{$_("customerFormBranchHint")}</p>
              {/if}
            </div>
          {/if}
        </div>

        <div class="flex items-center justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onclick={handleClose} disabled={loading} class="border-border text-foreground">
            {$_("cancel")}
          </Button>
          <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={loading || subscriptionLocked}>
            {#if loading}
              <svg class="animate-spin h-4 w-4 mr-2" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" />
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            {/if}
            {editing ? $_("customerFormSave") : $_("customerFormAdd")}
          </Button>
        </div>
      </form>
    </div>
  </div>
{/if}
