/**
 * SCHOLAR Marketplace — client model (pure, platform-free).
 *
 * The server is authoritative for prices, totals, orders and access (see
 * supabase/migrations/*_phase5_marketplace.sql). These helpers only present
 * server data and mirror its rules for immediate feedback. Nothing here —
 * and nothing in the marketplace — reads or writes academic data: resources
 * are learning material, never Scholar Score, mastery, rank or qualification.
 */

export type ResourceCategory =
  | 'textbook'
  | 'past_paper'
  | 'study_guide'
  | 'revision_notes'
  | 'question_bank'
  | 'course'
  | 'practice'
  | 'other';

export const CATEGORIES: { id: ResourceCategory; label: string }[] = [
  { id: 'textbook', label: 'Textbooks' },
  { id: 'past_paper', label: 'Past Papers' },
  { id: 'study_guide', label: 'Study Guides' },
  { id: 'revision_notes', label: 'Revision Notes' },
  { id: 'question_bank', label: 'Question Banks' },
  { id: 'course', label: 'Courses' },
  { id: 'practice', label: 'Practice Materials' },
  { id: 'other', label: 'Other Resources' },
];

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? 'Resource';
}

export const FORMAT_LABEL: Record<string, string> = {
  pdf: 'PDF',
  epub: 'eBook (EPUB)',
  video: 'Video',
  audio: 'Audio',
  interactive: 'Interactive',
  web: 'Web',
  other: 'Other',
};

export const LICENSE_LABEL: Record<string, string> = {
  provider_owned: 'Owned by the provider',
  licensed_to_provider: 'Licensed to the provider',
  creative_commons: 'Creative Commons',
  public_domain: 'Public domain',
  other: 'Other licence',
};

export type AccessState = 'active' | 'expired' | 'revoked' | 'none';
export type Pricing = 'free' | 'paid';
export type SortOption = 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'rating';

export interface ProviderSummary {
  id: string;
  name: string;
  kind: string;
  verified: boolean;
}

export interface ResourceSummary {
  id: string;
  title: string;
  category: ResourceCategory;
  subject_id: string | null;
  subject_name: string | null;
  stages: string[];
  country_codes: string[] | null;
  author: string;
  language: string;
  format: string;
  details: Record<string, unknown>;
  cover_url: string | null;
  pricing: Pricing;
  price_minor: number;
  currency: string | null;
  minor_unit: number | null;
  license_type: string;
  rights_holder: string;
  is_demo: boolean;
  published_at: string;
  provider: ProviderSummary;
  rating_avg: number | null;
  rating_count: number;
  access: AccessState;
  in_cart: boolean;
}

export interface ResourceDetail extends ResourceSummary {
  description: string;
  open_order: { id: string; status: OrderStatus } | null;
  my_review: { rating: number; body: string; status: string; updated_at: string } | null;
  can_review: boolean;
}

export interface SearchResult {
  items: ResourceSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface ProviderListing extends ProviderSummary {
  description: string;
  logo_url: string | null;
  resource_count: number;
}

export interface CartItem {
  resource_id: string;
  title: string;
  category: ResourceCategory;
  provider: string;
  price_minor: number;
  currency: string;
  available: boolean;
}

export interface Cart {
  items: CartItem[];
  currency: string | null;
  minor_unit: number | null;
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
}

export type OrderStatus = 'unpaid' | 'checkout_started' | 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';

export interface OrderItem {
  resource_id: string;
  title: string;
  unit_price_minor: number;
  currency: string;
  quantity: number;
}

export interface Order {
  id: string;
  status: OrderStatus;
  currency: string;
  minor_unit: number;
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  refunded_at: string | null;
  items: OrderItem[];
}

export type LibraryStatus = 'active' | 'expired' | 'refunded' | 'revoked' | 'unavailable';

export interface LibraryItem {
  resource_id: string;
  title: string;
  category: ResourceCategory;
  format: string;
  provider: string;
  source: 'free_claim' | 'purchase' | 'admin_grant';
  granted_at: string;
  expires_at: string | null;
  purchased_at: string | null;
  paid_minor: number | null;
  currency: string | null;
  minor_unit: number | null;
  status: LibraryStatus;
}

export interface Review {
  rating: number;
  body: string;
  reviewer: string;
  updated_at: string;
  is_mine: boolean;
}

export type OpenInstruction =
  | { delivery: 'storage_file'; bucket: string; path: string; expires_in: number }
  | { delivery: 'external_url'; url: string };

// ── Money ───────────────────────────────────────────────────────────────────

export function isValidCurrencyCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code);
}

/** Formats integer minor units exactly (no floating-point accumulation). */
export function formatMoney(minor: number, currency: string, minorUnit = 2): string {
  if (!Number.isInteger(minor) || minor < 0) throw new Error('Amount must be a non-negative integer of minor units');
  if (!isValidCurrencyCode(currency)) throw new Error(`Invalid currency ${String(currency)}`);
  const major = minor / 10 ** minorUnit;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: minorUnit,
      maximumFractionDigits: minorUnit,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(minorUnit)}`;
  }
}

export function priceLabel(r: Pick<ResourceSummary, 'pricing' | 'price_minor' | 'currency' | 'minor_unit'>): string {
  if (r.pricing === 'free') return 'Free';
  return formatMoney(r.price_minor, r.currency as string, r.minor_unit ?? 2);
}

export interface Totals {
  currency: string | null;
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
}

/** Sums prices of one currency. Mixing currencies is an error, never a silent sum. */
export function sumSameCurrency(lines: { amount_minor: number; currency: string }[]): Totals {
  if (lines.length === 0) return { currency: null, subtotal_minor: 0, discount_minor: 0, total_minor: 0 };
  const currency = lines[0].currency;
  let subtotal = 0;
  for (const l of lines) {
    if (l.currency !== currency) throw new Error('Items in different currencies cannot be combined');
    if (!Number.isInteger(l.amount_minor) || l.amount_minor < 0) throw new Error('Invalid amount');
    subtotal += l.amount_minor;
  }
  return { currency, subtotal_minor: subtotal, discount_minor: 0, total_minor: subtotal };
}

export function cartTotals(items: Pick<CartItem, 'price_minor' | 'currency'>[]): Totals {
  return sumSameCurrency(items.map((i) => ({ amount_minor: i.price_minor, currency: i.currency })));
}

/** Historical total from the order's own snapshot prices — never current prices. */
export function orderTotalFromItems(items: Pick<OrderItem, 'unit_price_minor' | 'currency' | 'quantity'>[]): Totals {
  return sumSameCurrency(items.map((i) => ({ amount_minor: i.unit_price_minor * i.quantity, currency: i.currency })));
}

/** Mirrors the server's add-to-cart rules for instant feedback. Returns an error message or null. */
export function cartAddError(
  cart: Pick<Cart, 'items' | 'currency'>,
  r: Pick<ResourceSummary, 'id' | 'pricing' | 'currency' | 'access'>,
): string | null {
  if (r.pricing !== 'paid') return 'Free resources don’t need a cart — use Get Resource.';
  if (r.access === 'active') return 'You already have this resource.';
  if (cart.items.some((i) => i.resource_id === r.id)) return 'This resource is already in your cart.';
  if (cart.currency && r.currency && cart.currency !== r.currency) {
    return `Your cart has ${cart.currency} items. Check out or clear your cart before adding ${r.currency} items.`;
  }
  return null;
}

// ── Access / actions ────────────────────────────────────────────────────────

export type PrimaryAction = 'access' | 'get' | 'purchase' | 'in_cart' | 'awaiting_payment' | 'unavailable';

/**
 * Which main button a resource shows. Derived only from the server's access
 * record, order state and pricing. SCHOLAR Pro is deliberately not an input:
 * Pro never grants marketplace resources.
 */
export function primaryAction(
  r: Pick<ResourceDetail, 'pricing' | 'access' | 'in_cart'> & { open_order?: ResourceDetail['open_order'] },
): PrimaryAction {
  if (r.access === 'active') return 'access';
  if (r.pricing === 'free') return r.access === 'revoked' ? 'unavailable' : 'get';
  if (r.open_order) return 'awaiting_payment';
  if (r.in_cart) return 'in_cart';
  return 'purchase';
}

export const ACTION_LABEL: Record<PrimaryAction, string> = {
  access: 'ACCESS RESOURCE',
  get: 'GET RESOURCE',
  purchase: 'PURCHASE',
  in_cart: 'IN CART — VIEW CART',
  awaiting_payment: 'AWAITING PAYMENT — VIEW ORDER',
  unavailable: 'NOT AVAILABLE',
};

// ── Orders ──────────────────────────────────────────────────────────────────

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  unpaid: 'Awaiting payment',
  checkout_started: 'Checkout started',
  pending: 'Payment pending',
  paid: 'Paid',
  failed: 'Payment failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

/** Only a confirmed payment grants purchase access. */
export function grantsAccess(status: OrderStatus): boolean {
  return status === 'paid';
}

export function canCancel(status: OrderStatus): boolean {
  return status === 'unpaid' || status === 'checkout_started';
}

/** Student-facing message for an order. Confirmation appears only for `paid`. */
export function orderMessage(status: OrderStatus): string {
  switch (status) {
    case 'paid':
      return 'Purchase confirmed — your resource is now in My Library.';
    case 'unpaid':
      return 'Order saved. Online payment is not available in this version of SCHOLAR yet, so you have not been charged. The resource unlocks only after a payment is confirmed.';
    case 'checkout_started':
      return 'Checkout started. Nothing is unlocked until the payment provider confirms payment.';
    case 'pending':
      return 'Payment pending. Your resource unlocks once the payment is confirmed.';
    case 'failed':
      return 'The payment failed. You have not been given access.';
    case 'cancelled':
      return 'Order cancelled.';
    case 'refunded':
      return 'Order refunded. Access to its resources has been removed.';
  }
}

export const LIBRARY_STATUS_LABEL: Record<LibraryStatus, string> = {
  active: 'Available',
  expired: 'Access expired',
  refunded: 'Refunded',
  revoked: 'Access removed',
  unavailable: 'Temporarily unavailable',
};

export function librarySourceLabel(source: LibraryItem['source']): string {
  return source === 'purchase' ? 'Purchased' : source === 'free_claim' ? 'Free' : 'Granted';
}

// ── Reviews ─────────────────────────────────────────────────────────────────

export const REVIEW_MAX = 2000;

export function validateReview(rating: number, body: string): string | null {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Choose a rating from 1 to 5.';
  if (body.trim().length > REVIEW_MAX) return `Reviews can be at most ${REVIEW_MAX} characters.`;
  return null;
}

export function ratingLabel(avg: number | null, count: number): string {
  if (!count || avg === null) return 'No reviews yet';
  return `${Number(avg).toFixed(1)} ★ (${count} ${count === 1 ? 'review' : 'reviews'})`;
}
