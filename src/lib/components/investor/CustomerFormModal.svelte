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
  import BRANCH_WALK_IN from "$graphql/queries/customers/branch_walk_in.gql";
  import { authStore } from "$lib/stores/auth.svelte.js";
  import { LANGUAGE_LABELS } from "$lib/stores/language.svelte";
  import { _ } from "svelte-i18n";

  type Company = { id: string; name: string; branches: { id: string; name: string | null }[] };
  type WalkIn = { id: string; first_name: string | null; last_name: string | null };

  const WALK_IN_NAME = "Walk-in";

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
      /** Who added the customer (account.users id); investors can only edit the ones they added. */
      created_by?: string | null;
      is_walking_customer?: boolean | null;
      walking_customer_id?: string | null;
      walkingCustomer?: WalkIn | null;
      company_customers?: { branch: string | null }[];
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
  /** Customers added before created_by existed (null) aren't editable by investors either. */
  const canEdit = $derived(!editing || (!!customer?.created_by && customer.created_by === authStore.user?.id));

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
  /** Adding the branch's walk-in customer: it stands for everyone who buys once and may not come back. */
  let isWalkIn = $state(false);
  /** A regular customer who first came as a walk-in: attached to the branch's walk-in customer. */
  let cameAsWalkIn = $state(false);
  /** The branch's walk-in customer; null when it has none, undefined while unknown (loading or failed). */
  let branchWalkIn = $state<WalkIn | null | undefined>(undefined);

  const company = $derived(companies.find((item) => item.id === companyId) ?? null);
  // The branch being added to, or (editing) the customer's current branch.
  const walkInBranchId = $derived(editing ? (customer?.company_customers?.find((link) => link.branch)?.branch ?? "") : branchId);
  /** A walk-in customer only needs a name. */
  const nameOnly = $derived(editing ? !!customer?.is_walking_customer : isWalkIn);
  const showAttach = $derived(!nameOnly && (!!branchWalkIn || (editing && !!customer?.walking_customer_id)));
  const attachName = $derived.by(() => {
    const walkIn = (editing && customer?.walkingCustomer) || branchWalkIn;
    return walkIn ? `${walkIn.first_name ?? ""} ${walkIn.last_name ?? ""}`.trim() : "";
  });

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
    isWalkIn = false;
    cameAsWalkIn = !!customer?.walking_customer_id;
    if (!customer) loadCompanies();
  });

  // Look up the branch's walk-in customer whenever the branch changes: the walk-in option is only
  // offered when it has none, and "came in as a walk-in" only when it has one.
  $effect(() => {
    if (!isOpen) return;
    const branch = walkInBranchId;
    branchWalkIn = undefined;
    if (!editing) cameAsWalkIn = false;
    if (!branch) return;
    let stale = false;
    getAuthClient("investor")
      .query({ query: BRANCH_WALK_IN, variables: { branch }, fetchPolicy: "network-only" })
      .then((res) => {
        if (stale) return;
        branchWalkIn = ((res.data as any)?.customers?.[0] ?? null) as WalkIn | null;
        if (branchWalkIn && isWalkIn) setWalkIn(false);
      })
      .catch(() => {
        if (stale) return;
        branchWalkIn = undefined;
        if (isWalkIn) setWalkIn(false);
      });
    return () => {
      stale = true;
    };
  });

  function setWalkIn(value: boolean) {
    isWalkIn = value;
    fieldErrors = {};
    if (value && !firstName.trim()) firstName = WALK_IN_NAME;
    if (!value && firstName === WALK_IN_NAME) firstName = "";
  }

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
    const phoneNumber = phone.replace(/[\s-]/g, "");
    if (!firstName.trim()) errors.firstName = $_("customerFormFirstNameRequired");
    if (!nameOnly && !lastName.trim()) errors.lastName = $_("customerFormLastNameRequired");
    if ((!nameOnly || phoneNumber) && !/^\+?\d{9,13}$/.test(phoneNumber)) errors.phone = $_("customerFormPhoneInvalid");
    if (!nameOnly && !address.trim()) errors.address = $_("customerFormAddressRequired");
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
    if (!canEdit) {
      error = $_("customerFormNotYours");
      return;
    }
    if (!validate()) return;

    loading = true;
    error = null;
    // A walk-in's optional fields go in as "" (the columns are NOT NULL).
    const fields: Record<string, unknown> = {
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      phone_number: phone.replace(/[\s-]/g, ""),
      address: address.trim(),
      preferred_language: language,
    };
    // Keep an existing link as it is (it may be to the walk-in of a branch they've since moved from).
    const attachTo = !nameOnly && cameAsWalkIn ? (customer?.walking_customer_id ?? branchWalkIn?.id ?? null) : null;
    if (!customer && isWalkIn) fields.is_walking_customer = true;
    // Only sent when it changes, so other edits don't depend on it.
    if (!nameOnly && attachTo !== (customer?.walking_customer_id ?? null)) fields.walking_customer_id = attachTo;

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
        {#if editing && !canEdit}
          <div class="p-3 rounded-md bg-muted border border-border flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-muted-foreground shrink-0 mt-0.5" />
            <p class="text-sm text-muted-foreground">{$_("customerFormNotYours")}</p>
          </div>
        {/if}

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
            <label for="customer-last-name" class="text-sm font-medium text-foreground">{$_("customerFormLastName")}{#if nameOnly}<span class="font-normal text-muted-foreground"> ({$_("customerFormOptional")})</span>{/if}</label>
            <Input id="customer-last-name" type="text" bind:value={lastName} placeholder={$_("customerFormLastNamePlaceholder")} class="w-full" disabled={loading} />
            {#if fieldErrors.lastName}<p class="text-xs text-destructive">{fieldErrors.lastName}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="customer-phone" class="text-sm font-medium text-foreground">{$_("phone")}{#if nameOnly}<span class="font-normal text-muted-foreground"> ({$_("customerFormOptional")})</span>{/if}</label>
            <Input id="customer-phone" type="tel" bind:value={phone} placeholder="09XXXXXXXX" class="w-full" disabled={loading} />
            {#if fieldErrors.phone}<p class="text-xs text-destructive">{fieldErrors.phone}</p>{/if}
          </div>

          <div class="space-y-2">
            <label for="customer-address" class="text-sm font-medium text-foreground">{$_("address")}{#if nameOnly}<span class="font-normal text-muted-foreground"> ({$_("customerFormOptional")})</span>{/if}</label>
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

            <!-- Offered only while the branch has no walk-in customer: a branch has at most one. -->
            {#if branchId && branchWalkIn === null}
              <label class="md:col-span-2 flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer">
                <input
                  type="checkbox"
                  class="rounded mt-0.5"
                  checked={isWalkIn}
                  onchange={(e) => setWalkIn(e.currentTarget.checked)}
                  disabled={loading}
                />
                <span class="space-y-0.5">
                  <span class="block text-sm font-medium text-foreground">{$_("customerWalkInOption")}</span>
                  <span class="block text-xs text-muted-foreground">{$_("customerWalkInOptionHint")}</span>
                </span>
              </label>
            {/if}
          {/if}

          {#if showAttach}
            <label class="md:col-span-2 flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer">
              <input type="checkbox" class="rounded mt-0.5" bind:checked={cameAsWalkIn} disabled={loading || !canEdit} />
              <span class="space-y-0.5">
                <span class="block text-sm font-medium text-foreground">{$_("customerCameAsWalkIn")}</span>
                <span class="block text-xs text-muted-foreground">{$_("customerCameAsWalkInHint", { values: { name: attachName } })}</span>
              </span>
            </label>
          {/if}
        </div>

        <div class="flex items-center justify-end gap-3 pt-2">
          <Button type="button" variant="outline" onclick={handleClose} disabled={loading} class="border-border text-foreground">
            {$_("cancel")}
          </Button>
          <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={loading || subscriptionLocked || !canEdit}>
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
