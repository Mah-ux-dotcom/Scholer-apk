/**
 * Marketplace data access. Every call goes through a SECURITY DEFINER RPC
 * that derives the student from the session (see *_phase5_marketplace.sql):
 * the client never sends a user id, price, total, order status or access
 * grant. Files are delivered via short-lived signed URLs from a private
 * bucket, issued only after the server has verified access.
 */
import { supabase } from './supabase';
import { DataError, markDataChanged } from './useStudentData';
import type {
  Cart,
  LibraryItem,
  OpenInstruction,
  Order,
  ProviderListing,
  ResourceDetail,
  Review,
  SearchResult,
  SortOption,
} from './marketplace';

async function rpc<T>(action: string, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new DataError(action, error);
  if (data === null || data === undefined) throw new DataError(action, { message: 'No data returned' });
  return data as T;
}

export interface CatalogQuery {
  query?: string;
  category?: string | null;
  subjectId?: string | null;
  stage?: string | null;
  pricing?: 'free' | 'paid' | null;
  providerId?: string | null;
  sort?: SortOption;
  limit?: number;
  offset?: number;
}

export function searchMarketplace(q: CatalogQuery): Promise<SearchResult> {
  return rpc('Could not load resources', 'search_marketplace', {
    p_query: q.query?.trim() || null,
    p_category: q.category ?? null,
    p_subject_id: q.subjectId ?? null,
    p_stage: q.stage ?? null,
    p_pricing: q.pricing ?? null,
    p_provider_id: q.providerId ?? null,
    p_sort: q.sort ?? 'newest',
    p_limit: q.limit ?? 20,
    p_offset: q.offset ?? 0,
  });
}

export function listProviders(): Promise<ProviderListing[]> {
  return rpc('Could not load providers', 'list_marketplace_providers');
}

export function getResource(id: string): Promise<ResourceDetail> {
  return rpc('Could not load this resource', 'get_marketplace_resource', { p_resource_id: id });
}

export function getReviews(id: string): Promise<Review[]> {
  return rpc('Could not load reviews', 'get_resource_reviews', { p_resource_id: id, p_limit: 20, p_offset: 0 });
}

export async function claimFreeResource(id: string): Promise<void> {
  await rpc('Could not add this resource', 'claim_free_resource', { p_resource_id: id });
  markDataChanged();
}

export function getCart(): Promise<Cart> {
  return rpc('Could not load your cart', 'get_marketplace_cart');
}

export async function addToCart(id: string): Promise<Cart> {
  const cart = await rpc<Cart>('Could not add to cart', 'add_to_marketplace_cart', { p_resource_id: id });
  markDataChanged();
  return cart;
}

export async function removeFromCart(id: string): Promise<Cart> {
  const cart = await rpc<Cart>('Could not remove from cart', 'remove_from_marketplace_cart', { p_resource_id: id });
  markDataChanged();
  return cart;
}

/** Creates an UNPAID order from the cart at current server prices. */
export async function checkout(): Promise<Order> {
  const order = await rpc<Order>('Could not create your order', 'checkout_marketplace_cart');
  markDataChanged();
  return order;
}

export function getOrders(): Promise<Order[]> {
  return rpc('Could not load your orders', 'get_my_marketplace_orders');
}

export function getOrder(id: string): Promise<Order> {
  return rpc('Could not load this order', 'get_my_marketplace_order', { p_order_id: id });
}

export async function cancelOrder(id: string): Promise<Order> {
  const order = await rpc<Order>('Could not cancel this order', 'cancel_marketplace_order', { p_order_id: id });
  markDataChanged();
  return order;
}

export function getLibrary(): Promise<LibraryItem[]> {
  return rpc('Could not load your library', 'get_my_library');
}

/**
 * Asks the server how to open a resource (it verifies access first). For
 * files, a signed URL valid for a few minutes is created from the private
 * bucket; Storage re-checks access through its RLS policy.
 */
export async function openResource(id: string): Promise<string> {
  const how = await rpc<OpenInstruction>('Could not open this resource', 'open_marketplace_resource', { p_resource_id: id });
  markDataChanged();
  if (how.delivery === 'external_url') return how.url;
  const { data, error } = await supabase.storage.from(how.bucket).createSignedUrl(how.path, how.expires_in);
  if (error || !data?.signedUrl) throw new DataError('Could not open this resource', error ?? { message: 'No link returned' });
  return data.signedUrl;
}

export async function saveReview(id: string, rating: number, body: string): Promise<void> {
  await rpc('Could not save your review', 'upsert_resource_review', { p_resource_id: id, p_rating: rating, p_body: body });
  markDataChanged();
}

export async function deleteReview(id: string): Promise<void> {
  const { error } = await supabase.rpc('delete_my_resource_review', { p_resource_id: id });
  if (error) throw new DataError('Could not delete your review', error);
  markDataChanged();
}
