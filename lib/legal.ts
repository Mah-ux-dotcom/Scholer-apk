/**
 * Legal links (public configuration). Real URLs must be supplied before store
 * submission via EXPO_PUBLIC_PRIVACY_URL / EXPO_PUBLIC_TERMS_URL — SCHOLAR
 * never invents them. Missing links are reported honestly in the app.
 */
function httpsUrl(value: string | undefined): string | null {
  const v = (value ?? '').trim();
  return /^https:\/\/\S+$/.test(v) ? v : null;
}

export const PRIVACY_URL = httpsUrl(process.env.EXPO_PUBLIC_PRIVACY_URL);
export const TERMS_URL = httpsUrl(process.env.EXPO_PUBLIC_TERMS_URL);
