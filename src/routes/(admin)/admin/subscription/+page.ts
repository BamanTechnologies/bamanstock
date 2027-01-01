import { redirect } from '@sveltejs/kit';
import { subscriptionsEnabled } from '$lib/licenseMode';
import type { PageLoad } from './$types';

// Sold deployments have no subscriptions to manage.
export const load: PageLoad = () => {
	if (!subscriptionsEnabled) redirect(307, '/admin/dashboard');
};
