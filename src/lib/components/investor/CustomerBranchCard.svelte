<script lang="ts">
  import { SUBSCRIPTION_BLOCKED_MESSAGE, subscriptionBlocksMutations } from "$lib/subscription/client";
  import { toast } from "svelte-sonner";
  import { formatErrorForToast } from "$lib/utils/error";
  import { Button } from "$lib/components/ui/button/index.js";
  import Icon from "$lib/components/ui/Icon/index.js";
  import { getAuthClient } from "$lib/graphql/client";
  import BRANCH_LINKS from "$graphql/queries/customers/branch_links.gql";
  import SET_BRANCH from "$graphql/mutation/customers/set_branch.gql";
  import BRANCH_WALK_IN from "$graphql/queries/customers/branch_walk_in.gql";
  import { _ } from "svelte-i18n";

  /**
   * The branch a customer belongs to in each of the investor's companies. Merchants only see the
   * customers of their own branch, so a customer without a branch is invisible to every merchant.
   */
  let { customerId, isWalkIn = false }: { customerId: string; isWalkIn?: boolean } = $props();

  type Link = {
    id: string;
    branch: string | null;
    companyByCompany: { id: string; name: string; branches: { id: string; name: string | null }[] } | null;
  };

  const subscriptionLocked = $derived($subscriptionBlocksMutations);

  let links = $state<Link[]>([]);
  let choice = $state<Record<string, string>>({});
  let savingId = $state<string | null>(null);
  let loading = $state(true);

  $effect(() => {
    void customerId;
    load();
  });

  async function load() {
    loading = true;
    try {
      const res = await getAuthClient("investor").query({ query: BRANCH_LINKS, variables: { customerId }, fetchPolicy: "network-only" });
      links = ((res.data as any)?.company_customer ?? []) as Link[];
      choice = Object.fromEntries(links.map((link) => [link.id, link.branch ?? link.companyByCompany?.branches[0]?.id ?? ""]));
    } catch {
      links = [];
    } finally {
      loading = false;
    }
  }

  async function save(link: Link) {
    if (subscriptionLocked) return toast.error(SUBSCRIPTION_BLOCKED_MESSAGE);
    const branch = choice[link.id];
    if (!branch) return;
    savingId = link.id;
    try {
      // A branch has at most one walk-in customer. The database enforces it too; checking first
      // gives a readable message even if the database's error doesn't come through.
      if (isWalkIn) {
        const res = await getAuthClient("investor").query({ query: BRANCH_WALK_IN, variables: { branch }, fetchPolicy: "network-only" });
        const existing = (res.data as any)?.customers?.[0];
        if (existing && existing.id !== customerId) {
          toast.error($_("customerWalkInBranchTaken"));
          return;
        }
      }
      await getAuthClient("investor").mutate({ mutation: SET_BRANCH, variables: { id: link.id, branch } });
      toast.success($_("customerBranchSaved"));
      await load();
    } catch (err) {
      toast.error(formatErrorForToast(err));
    } finally {
      savingId = null;
    }
  }
</script>

{#if !loading && links.length > 0}
  <div class="bg-card border border-border rounded-lg p-4 sm:p-6 space-y-4">
    <div class="flex items-center gap-2">
      <Icon iconName="icon/map-pin" size={18} class="text-[#4DA0E6]" />
      <h3 class="text-base font-semibold text-foreground">{$_("customerBranchTitle")}</h3>
    </div>
    <p class="text-sm text-muted-foreground">{$_("customerBranchHint")}</p>
    {#each links as link (link.id)}
      {@const current = link.companyByCompany?.branches.find((item) => item.id === link.branch)}
      <div class="flex flex-col md:flex-row md:items-center gap-3 rounded-md border border-border p-3">
        <div class="md:w-48">
          <div class="text-sm font-medium text-foreground">{link.companyByCompany?.name ?? "-"}</div>
          {#if current}
            <div class="text-xs text-muted-foreground">{$_("customerBranchCurrent", { values: { branch: current.name ?? "" } })}</div>
          {:else}
            <div class="text-xs font-medium text-amber-600 dark:text-amber-400">{$_("customerBranchNone")}</div>
          {/if}
        </div>
        <select
          class="flex-1 h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground"
          bind:value={choice[link.id]}
          disabled={savingId !== null || (link.companyByCompany?.branches.length ?? 0) === 0}
        >
          {#each link.companyByCompany?.branches ?? [] as branch}
            <option value={branch.id}>{branch.name ?? branch.id}</option>
          {/each}
        </select>
        <Button
          class="bg-[var(--primary-blue)] text-white hover:opacity-90"
          disabled={savingId !== null || subscriptionLocked || !choice[link.id] || choice[link.id] === link.branch}
          onclick={() => save(link)}
        >
          {link.branch ? $_("customerBranchMove") : $_("customerBranchAssign")}
        </Button>
      </div>
    {/each}
  </div>
{/if}
