import { browser } from '$app/environment';
import { jwtDecode } from 'jwt-decode';
import { get } from 'svelte/store';
import { getAuthClient } from '$lib/graphql/client';
import PREFERRED_LANGUAGE_QUERY from '$graphql/queries/auth/preferred_language.gql';
import UPDATE_ACCOUNT_USER_MUTATION from '$graphql/mutation/auth/update_account_user.gql';
import { locale, setLocale } from '$lib/i18n/index.js';

const STORAGE_KEY = 'locale';
const UI_LOCALES = ['en', 'am', 'om'] as const;
const ACCOUNT_LANGUAGES = ['en', 'am', 'om', 'ti'] as const;

export const LANGUAGE_LABELS: Record<string, string> = {
  am: 'አማርኛ',
  en: 'English',
  om: 'Afaan Oromoo',
  ti: 'ትግርኛ',
};

export function languageLabel(value: string | null | undefined): string {
  return LANGUAGE_LABELS[value ?? ''] ?? LANGUAGE_LABELS.am;
}

type UiLocale = (typeof UI_LOCALES)[number];

function isUiLocale(value: unknown): value is UiLocale {
  return typeof value === 'string' && (UI_LOCALES as readonly string[]).includes(value);
}

function isAccountLanguage(value: unknown): value is string {
  return typeof value === 'string' && (ACCOUNT_LANGUAGES as readonly string[]).includes(value);
}

function getToken(): string | null {
  return browser ? localStorage.getItem('auth_token') : null;
}

function getUserId(): string | null {
  const token = getToken();
  if (!token) return null;
  try {
    const payload = jwtDecode<Record<string, any>>(token);
    return payload?.metadata?.['x-hasura-user-id'] ?? payload?.sub ?? null;
  } catch {
    return null;
  }
}

function storedLocale(): string | null {
  if (!browser) return null;
  const raw = localStorage.getItem(STORAGE_KEY);
  return isUiLocale(raw) ? raw : null;
}

let syncedToken: string | null = null;
let syncInFlight = false;

export function resetLanguageSync() {
  syncedToken = null;
}

export async function updateLocale(lang: string) {
  const normalized = isUiLocale(lang) ? lang : 'en';
  setLocale(normalized);

  const token = getToken();
  const userId = getUserId();
  if (!token || !userId) return;

  try {
    const client = getAuthClient('user');
    await client.mutate({
      mutation: UPDATE_ACCOUNT_USER_MUTATION,
      variables: {
        id: userId,
        object: { preferred_language: normalized },
      },
    });
  } catch (err) {
    console.error('[language sync] failed to update preferred language', err);
  }
}

export async function syncLocaleWithAccount() {
  if (!browser) return;

  const token = getToken();
  const userId = getUserId();
  if (!token || !userId) {
    syncedToken = null;
    return;
  }

  if (token === syncedToken || syncInFlight) return;
  syncInFlight = true;

  try {
    const client = getAuthClient('user');
    const result = await client.query<{
      profile: { id: string; preferred_language?: string | null } | null;
    }>({
      query: PREFERRED_LANGUAGE_QUERY,
      variables: { id: userId },
      fetchPolicy: 'network-only',
    });

    const serverRaw = result.data?.profile?.preferred_language;
    if (!isAccountLanguage(serverRaw)) return;

    // The web portals do not ship Tigrinya translations yet; keep the current
    // UI locale without overwriting the account preference.
    if (serverRaw === 'ti') return;

    const stored = storedLocale();
    if (stored && stored !== serverRaw && serverRaw === 'en') {
      // Preserve language choices made in this portal before account sync
      // existed, and migrate them to the account record.
      await updateLocale(stored);
    } else if (serverRaw !== get(locale)) {
      setLocale(serverRaw);
    }
  } catch (err) {
    console.error('[language sync] failed to load preferred language', err);
  } finally {
    syncInFlight = false;
    syncedToken = token;
  }
}
