<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import MANAGED_TYPES from "$graphql/queries/product_types/manage.gql";
  import INSERT_TYPE from "$graphql/mutation/product_types/insert.gql";
  import UPDATE_TYPE from "$graphql/mutation/product_types/update.gql";
  import DELETE_TYPE from "$graphql/mutation/product_types/delete.gql";
  import { personName } from "$lib/constants/money-records";
  import { _ } from "svelte-i18n";

  interface ProductTypesModalProps {
    isOpen?: boolean;
    /** Called after any change, so pickers that list types can reload. */
    onChange?: () => void;
  }

  let { isOpen = $bindable(false), onChange }: ProductTypesModalProps = $props();

  /** These names switch on attribute fields and generated product names; they can't be renamed. */
  const BUILT_IN = ["glass", "brake_lining", "brake_pad", "break_pad", "coffee_tools"];

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let types = $state<any[]>([]);
  let merchants = $state<any[]>([]);
  let loading = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let newName = $state("");
  let merchantId = $state("");
  let editingId = $state<string | null>(null);
  let editingName = $state("");
  let confirmDeleteId = $state<string | null>(null);

  $effect(() => {
    if (!isOpen) return;
    newName = "";
    error = null;
    editingId = null;
    confirmDeleteId = null;
    load();
  });

  async function load() {
    loading = true;
    try {
      const res = await getAuthClient("investor").query({ query: MANAGED_TYPES, fetchPolicy: "network-only" });
      const data = res.data as any;
      types = data?.product_types ?? [];
      merchants = data?.merchant ?? [];
      if (!merchants.some((item) => item.id === merchantId)) merchantId = merchants[0]?.id ?? "";
    } catch (err) {
      error = formatErrorForToast(err);
    } finally {
      loading = false;
    }
  }

  const label = (name: string) => name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
  const isBuiltIn = (name: string) => BUILT_IN.includes(name.trim().toLowerCase());
  const uses = (row: any) => (row.products_aggregate?.aggregate?.count ?? 0) + (row.stocks_aggregate?.aggregate?.count ?? 0);
  const clean = (value: string) => value.trim().replace(/\s+/g, " ");
  const taken = (name: string, exceptId?: string) => types.some((row) => row.id !== exceptId && row.name.trim().toLowerCase() === name.toLowerCase());

  async function mutate(run: () => Promise<unknown>, success: string) {
    if (subscriptionLocked) {
      toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
      return false;
    }
    saving = true;
    error = null;
    try {
      await run();
      toast.success(success);
      await load();
      onChange?.();
      return true;
    } catch (err) {
      const message = formatErrorForToast(err);
      error = /foreign key|violates/i.test(message) ? $_("productTypeInUse") : message;
      return false;
    } finally {
      saving = false;
    }
  }

  async function add() {
    const name = clean(newName);
    if (!name) return;
    if (!merchantId) {
      error = $_("productTypeChooseMerchant");
      return;
    }
    if (taken(name)) {
      error = $_("productTypeExists", { values: { name } });
      return;
    }
    const ok = await mutate(
      () => getAuthClient("investor").mutate({ mutation: INSERT_TYPE, variables: { object: { name, merchant_id: merchantId } } }),
      $_("productTypeAdded")
    );
    if (ok) newName = "";
  }

  async function rename(row: any) {
    const name = clean(editingName);
    if (!name) return;
    if (taken(name, row.id)) {
      error = $_("productTypeExists", { values: { name } });
      return;
    }
    const ok = await mutate(() => getAuthClient("investor").mutate({ mutation: UPDATE_TYPE, variables: { id: row.id, name } }), $_("productTypeRenamed"));
    if (ok) editingId = null;
  }

  async function remove(row: any) {
    if (confirmDeleteId !== row.id) {
      confirmDeleteId = row.id;
      return;
    }
    const ok = await mutate(() => getAuthClient("investor").mutate({ mutation: DELETE_TYPE, variables: { id: row.id } }), $_("productTypeDeleted"));
    if (ok) confirmDeleteId = null;
  }

  function close() {
    if (saving) return;
    isOpen = false;
  }
</script>

{#if isOpen}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="product-types-title"
    tabindex="-1"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="bg-card rounded-lg shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="document"
    >
      <div class="flex items-center justify-between p-6 border-b border-border">
        <div>
          <h2 id="product-types-title" class="text-xl font-bold text-foreground">{$_("productTypesTitle")}</h2>
          <p class="text-sm text-muted-foreground mt-1">{$_("productTypesSubtitle")}</p>
        </div>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors" onclick={close} aria-label="Close modal">
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <div class="p-6 space-y-5">
        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive">{error}</p>
          </div>
        {/if}

        <form class="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end" onsubmit={(e) => { e.preventDefault(); add(); }}>
          <div class="space-y-1.5">
            <label for="type-name" class="text-sm font-medium text-foreground">{$_("productTypeNew")}</label>
            <Input id="type-name" maxlength={60} placeholder={$_("productTypePlaceholder")} bind:value={newName} disabled={saving} />
          </div>
          <div class="space-y-1.5">
            <label for="type-merchant" class="text-sm font-medium text-foreground">{$_("productTypeForMerchant")}</label>
            <select id="type-merchant" class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground" bind:value={merchantId} disabled={saving || merchants.length === 0}>
              {#if merchants.length === 0}<option value="">{$_("productTypeNoMerchants")}</option>{/if}
              {#each merchants as merchant}
                <option value={merchant.id}>{personName(merchant)}{merchant.branchByBranch?.name ? ` · ${merchant.branchByBranch.name}` : ""}</option>
              {/each}
            </select>
          </div>
          <Button type="submit" class="bg-[var(--primary-blue)] text-white hover:opacity-90" disabled={saving || subscriptionLocked || !newName.trim() || !merchantId}>
            <Icon iconName="icon/plus" size={16} class="mr-2" />{$_("productTypeAdd")}
          </Button>
        </form>

        <div class="rounded-lg border border-border overflow-hidden">
          <table class="w-full text-sm">
            <thead class="bg-muted/30 border-b border-border">
              <tr class="text-left text-xs text-muted-foreground uppercase">
                <th class="px-4 py-3 font-medium">{$_("productTypeName")}</th>
                <th class="px-4 py-3 font-medium">{$_("productTypeOwner")}</th>
                <th class="px-4 py-3 font-medium text-center">{$_("productTypeUsedBy")}</th>
                <th class="px-4 py-3 font-medium text-right">{$_("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {#if loading && types.length === 0}
                <tr><td colspan="4" class="px-4 py-6"><div class="h-4 rounded bg-muted animate-pulse"></div></td></tr>
              {:else if types.length === 0}
                <tr><td colspan="4" class="px-4 py-10 text-center text-muted-foreground">{$_("productTypeEmpty")}</td></tr>
              {/if}
              {#each types as row (row.id)}
                <tr class="border-b border-border last:border-0">
                  <td class="px-4 py-3">
                    {#if editingId === row.id}
                      <Input maxlength={60} bind:value={editingName} onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") rename(row); if (e.key === "Escape") editingId = null; }} />
                    {:else}
                      <span class="font-medium text-foreground">{label(row.name)}</span>
                      {#if isBuiltIn(row.name)}<span class="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{$_("productTypeBuiltIn")}</span>{/if}
                    {/if}
                  </td>
                  <td class="px-4 py-3 text-foreground">
                    {personName(row.merchant) || "-"}
                    <div class="text-xs text-muted-foreground">{row.merchant?.branchByBranch?.companyByCompany?.name ?? ""}{row.merchant?.branchByBranch?.name ? ` · ${row.merchant.branchByBranch.name}` : ""}</div>
                  </td>
                  <td class="px-4 py-3 text-center text-muted-foreground">{uses(row) || "—"}</td>
                  <td class="px-4 py-3">
                    <div class="flex items-center justify-end gap-1">
                      {#if editingId === row.id}
                        <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("customerFormSave")} onclick={() => rename(row)} disabled={saving}><Icon iconName="icon/check" size={16} /></button>
                        <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("cancel")} onclick={() => (editingId = null)}><Icon iconName="icon/x" size={16} /></button>
                      {:else}
                        {#if !isBuiltIn(row.name)}
                          <button type="button" class="p-2 rounded-md hover:bg-muted" title={$_("productTypeRename")} onclick={() => { editingId = row.id; editingName = row.name; confirmDeleteId = null; }} disabled={saving}>
                            <Icon iconName="icon/edit" size={16} class="text-foreground" />
                          </button>
                        {/if}
                        <button
                          type="button"
                          class="px-2 py-1.5 rounded-md text-xs font-medium disabled:opacity-40 {confirmDeleteId === row.id ? 'bg-destructive text-white' : 'hover:bg-muted text-destructive'}"
                          title={uses(row) > 0 ? $_("productTypeInUse") : $_("productTypeDelete")}
                          onclick={() => remove(row)}
                          disabled={saving || uses(row) > 0}
                        >
                          {#if confirmDeleteId === row.id}{$_("creditConfirmRemove")}{:else}<Icon iconName="icon/trash" size={14} />{/if}
                        </button>
                      {/if}
                    </div>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
{/if}
