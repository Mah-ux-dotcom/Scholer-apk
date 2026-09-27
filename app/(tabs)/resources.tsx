import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Library, ShoppingCart, Search, BadgeCheck } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useStudentData, getDataVersion } from '@/lib/useStudentData';
import { getStageLabel } from '@/lib/scoring';
import {
  CATEGORIES,
  categoryLabel,
  priceLabel,
  ratingLabel,
  type ProviderListing,
  type ResourceSummary,
  type SortOption,
} from '@/lib/marketplace';
import { getCart, listProviders, searchMarketplace, type CatalogQuery } from '@/lib/marketplaceApi';
import { Badge, ErrorState } from '@/components/ui';
import type { Subject } from '@/lib/types';
import { userMessage } from '@/lib/errors';

const STAGES = ['primary', 'junior', 'high_school', 'university', 'masters', 'doctoral'];
const PAGE = 20;
const SORTS: { id: SortOption; label: string }[] = [
  { id: 'relevance', label: 'Best match' },
  { id: 'newest', label: 'Newest' },
  { id: 'price_asc', label: 'Price ↑' },
  { id: 'price_desc', label: 'Price ↓' },
  { id: 'rating', label: 'Rating' },
];

type Filters = Omit<CatalogQuery, 'limit' | 'offset' | 'query'>;

export default function ResourcesScreen() {
  const router = useRouter();
  const data = useStudentData();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState<Filters>({ sort: 'newest' });
  const [items, setItems] = useState<ResourceSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [providers, setProviders] = useState<ProviderListing[]>([]);
  const [cartCount, setCartCount] = useState(0);
  const request = useRef(0);
  const loadedVersion = useRef(-1);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const sort: SortOption = filters.sort === 'relevance' && !debounced ? 'newest' : filters.sort ?? 'newest';

  const load = useCallback(
    async (offset = 0) => {
      const id = ++request.current;
      if (offset === 0) setLoading(true);
      else setLoadingMore(true);
      setError(null);
      try {
        const [res, cart] = await Promise.all([
          searchMarketplace({ ...filters, sort, query: debounced, limit: PAGE, offset }),
          offset === 0 ? getCart() : Promise.resolve(null),
        ]);
        if (id !== request.current) return;
        setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
        if (cart) setCartCount(cart.items.length);
        loadedVersion.current = getDataVersion();
      } catch (e) {
        if (id === request.current) setError(userMessage(e));
      } finally {
        if (id === request.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filters, sort, debounced],
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      if (loadedVersion.current !== -1 && loadedVersion.current !== getDataVersion()) void load(0);
    }, [load]),
  );

  useEffect(() => {
    data.getSubjects().then(setSubjects).catch(() => {});
    listProviders().then(setProviders).catch(() => {});
  }, [data]);

  const setFilter = (patch: Filters) => setFilters((f) => ({ ...f, ...patch }));
  const anyFilter = !!(debounced || filters.category || filters.subjectId || filters.stage || filters.pricing || filters.providerId);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(0)} />}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Study Resources</Text>
          <Text style={styles.subtitle}>
            Learning materials from approved providers. Resources help you learn — they never change your Scholar
            Score, rank or competition results.
          </Text>
        </View>
      </View>

      <View style={styles.headerButtons}>
        <TouchableOpacity style={styles.headerButton} onPress={() => router.push('/library')} accessibilityLabel="My Library">
          <Library size={16} color={Colors.primary[700]} strokeWidth={2} />
          <Text style={styles.headerButtonText}>My Library</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.headerButton} onPress={() => router.push('/cart')} accessibilityLabel="Cart">
          <ShoppingCart size={16} color={Colors.primary[700]} strokeWidth={2} />
          <Text style={styles.headerButtonText} testID="cart-count">
            Cart ({cartCount})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.headerButton} onPress={() => router.push('/orders')} accessibilityLabel="My orders">
          <Text style={styles.headerButtonText}>Orders</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchBox}>
        <Search size={16} color={Colors.neutral[400]} strokeWidth={2} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles and descriptions"
          placeholderTextColor={Colors.neutral[400]}
          accessibilityLabel="Search resources"
          autoCorrect={false}
          maxLength={100}
        />
      </View>

      <ChipRow
        label="Type"
        options={[{ id: null, label: 'All' }, ...CATEGORIES.map((c) => ({ id: c.id, label: c.label }))]}
        value={filters.category ?? null}
        onChange={(v) => setFilter({ category: v })}
      />
      <ChipRow
        label="Price"
        options={[{ id: null, label: 'All' }, { id: 'free', label: 'Free' }, { id: 'paid', label: 'Paid' }]}
        value={filters.pricing ?? null}
        onChange={(v) => setFilter({ pricing: v as Filters['pricing'] })}
      />
      <ChipRow
        label="Stage"
        options={[{ id: null, label: 'All' }, ...STAGES.map((s) => ({ id: s, label: getStageLabel(s) }))]}
        value={filters.stage ?? null}
        onChange={(v) => setFilter({ stage: v })}
      />
      {subjects.length ? (
        <ChipRow
          label="Subject"
          options={[{ id: null, label: 'All' }, ...subjects.map((s) => ({ id: s.id, label: s.name }))]}
          value={filters.subjectId ?? null}
          onChange={(v) => setFilter({ subjectId: v })}
        />
      ) : null}
      {providers.length ? (
        <ChipRow
          label="Provider"
          options={[{ id: null, label: 'All' }, ...providers.map((p) => ({ id: p.id, label: p.name }))]}
          value={filters.providerId ?? null}
          onChange={(v) => setFilter({ providerId: v })}
        />
      ) : null}
      <ChipRow
        label="Sort"
        options={SORTS.filter((s) => s.id !== 'relevance' || debounced).map((s) => ({ id: s.id, label: s.label }))}
        value={sort}
        onChange={(v) => setFilter({ sort: (v ?? 'newest') as SortOption })}
      />

      {error ? <ErrorState compact message={error} onRetry={() => load(0)} /> : null}

      {loading ? (
        <ActivityIndicator style={styles.spinner} color={Colors.primary[500]} />
      ) : (
        <>
          <Text style={styles.count} testID="market-count">
            {total} {total === 1 ? 'resource' : 'resources'}
          </Text>
          {items.length === 0 && !error ? (
            <Text style={styles.empty}>{anyFilter ? 'No resources match your filters.' : 'No resources available yet.'}</Text>
          ) : null}
          {items.map((r) => (
            <ResourceCard key={r.id} r={r} onPress={() => router.push({ pathname: '/resource/[id]', params: { id: r.id } })} />
          ))}
          {items.length < total ? (
            <TouchableOpacity style={styles.moreButton} onPress={() => load(items.length)} disabled={loadingMore}>
              <Text style={styles.moreText}>{loadingMore ? 'LOADING…' : 'LOAD MORE'}</Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function ChipRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string | null; label: string }[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <View style={styles.chipBlock}>
      <Text style={styles.chipLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <TouchableOpacity
              key={`${label}-${o.id ?? 'all'}`}
              style={[styles.chip, selected && styles.chipSelected]}
              onPress={() => onChange(o.id)}
              accessibilityLabel={`${label}: ${o.label}`}
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{o.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

function ResourceCard({ r, onPress }: { r: ResourceSummary; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.8} accessibilityLabel={`Resource: ${r.title}`}>
      <View style={styles.cardTop}>
        <Text style={styles.cardCategory}>{categoryLabel(r.category).toUpperCase()}</Text>
        {r.is_demo ? <Badge label="DEMO" backgroundColor={Colors.warning[100]} color={Colors.warning[800]} /> : null}
      </View>
      <Text style={styles.cardTitle}>{r.title}</Text>
      <View style={styles.providerRow}>
        <Text style={styles.cardMeta}>{r.provider.name}</Text>
        {r.provider.verified ? <BadgeCheck size={13} color={Colors.primary[600]} strokeWidth={2.5} /> : null}
      </View>
      <Text style={styles.cardMeta}>
        {[r.subject_name, r.stages.map(getStageLabel).join(', ')].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.cardBottom}>
        <Text style={styles.cardPrice}>{priceLabel(r)}</Text>
        <Text style={styles.cardRating}>{ratingLabel(r.rating_avg, r.rating_count)}</Text>
      </View>
      {r.access === 'active' ? <Text style={styles.owned}>In your library</Text> : null}
      {r.in_cart ? <Text style={styles.owned}>In your cart</Text> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  content: {
    padding: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.xxl,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  header: { flexDirection: 'row', alignItems: 'flex-start' },
  headerText: { flex: 1 },
  title: { fontFamily: Typography.fontFamilyBold, fontSize: 24, color: Colors.neutral[900] },
  subtitle: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[500], marginTop: 4, lineHeight: 18 },
  headerButtons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md, flexWrap: 'wrap' },
  headerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: Colors.primary[200],
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  headerButtonText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.primary[700] },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.md,
    backgroundColor: Colors.neutral[0],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  searchInput: { flex: 1, fontFamily: Typography.fontFamilyRegular, fontSize: 15, color: Colors.neutral[900], paddingVertical: 11 },
  chipBlock: { marginTop: Spacing.sm },
  chipLabel: { fontFamily: Typography.fontFamilySemiBold, fontSize: 11, color: Colors.neutral[500], marginBottom: 4, letterSpacing: 0.5 },
  chips: { gap: 6, paddingRight: Spacing.md },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    backgroundColor: Colors.neutral[0],
  },
  chipSelected: { borderColor: Colors.primary[500], backgroundColor: Colors.primary[50] },
  chipText: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[600] },
  chipTextSelected: { color: Colors.primary[700] },
  spinner: { marginTop: Spacing.xl },
  count: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[600], marginTop: Spacing.md, marginBottom: Spacing.sm },
  empty: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[500], textAlign: 'center', marginTop: Spacing.lg },
  card: {
    backgroundColor: Colors.neutral[0],
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.neutral[200],
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: 3,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardCategory: { fontFamily: Typography.fontFamilyBold, fontSize: 10, color: Colors.primary[600], letterSpacing: 0.6 },
  cardTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 16, color: Colors.neutral[900] },
  providerRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardMeta: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500] },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  cardPrice: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[900] },
  cardRating: { fontFamily: Typography.fontFamilyMedium, fontSize: 12, color: Colors.neutral[500] },
  owned: { fontFamily: Typography.fontFamilySemiBold, fontSize: 12, color: Colors.success[700] },
  moreButton: { alignItems: 'center', paddingVertical: Spacing.md },
  moreText: { fontFamily: Typography.fontFamilyBold, fontSize: 13, color: Colors.primary[600] },
});
