import { useCallback, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, BadgeCheck, Star } from 'lucide-react-native';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useAsyncData } from '@/lib/useAsyncData';
import { getStageLabel } from '@/lib/scoring';
import {
  ACTION_LABEL,
  FORMAT_LABEL,
  LICENSE_LABEL,
  categoryLabel,
  priceLabel,
  primaryAction,
  ratingLabel,
  validateReview,
  type ResourceDetail,
  type Review,
} from '@/lib/marketplace';
import {
  addToCart,
  claimFreeResource,
  deleteReview,
  getResource,
  getReviews,
  openResource,
  saveReview,
} from '@/lib/marketplaceApi';
import { Badge, Card, ErrorState, SectionHeader } from '@/components/ui';

export default function ResourceDetailScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const [resource, reviews] = await Promise.all([getResource(String(id)), getReviews(String(id))]);
    return { resource, reviews };
  }, [id]);
  const query = useAsyncData(load, 0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="Back">
        <ChevronLeft size={22} color={Colors.neutral[700]} strokeWidth={2} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Resource</Text>
      <View style={styles.backButton} />
    </View>
  );

  if (!query.data) {
    return (
      <View style={styles.container}>
        {header}
        <View style={styles.centered}>
          {query.loading ? (
            <ActivityIndicator color={Colors.primary[500]} />
          ) : (
            <ErrorState message={query.error?.message ?? 'Could not load this resource'} onRetry={query.reload} />
          )}
        </View>
      </View>
    );
  }

  const { resource: r, reviews } = query.data;
  const action = primaryAction(r);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const onPrimary = () =>
    run(async () => {
      if (action === 'access') {
        const url = await openResource(r.id);
        await Linking.openURL(url);
        setMessage({ text: 'Opened in a new window. The secure link expires in a few minutes.', ok: true });
      } else if (action === 'get') {
        await claimFreeResource(r.id);
        query.reload();
        setMessage({ text: 'Added to My Library.', ok: true });
      } else if (action === 'purchase') {
        await addToCart(r.id);
        router.push('/cart');
      } else if (action === 'in_cart') {
        router.push('/cart');
      } else if (action === 'awaiting_payment') {
        router.push('/orders');
      }
    });

  return (
    <View style={styles.container}>
      {header}
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topRow}>
          <Text style={styles.category}>{categoryLabel(r.category).toUpperCase()}</Text>
          {r.is_demo ? <Badge label="DEMO — not a real product" backgroundColor={Colors.warning[100]} color={Colors.warning[800]} /> : null}
        </View>
        <Text style={styles.title} testID="resource-title">
          {r.title}
        </Text>
        <View style={styles.providerRow}>
          <Text style={styles.provider}>by {r.provider.name}</Text>
          {r.provider.verified ? (
            <View style={styles.verified}>
              <BadgeCheck size={13} color={Colors.primary[600]} strokeWidth={2.5} />
              <Text style={styles.verifiedText}>Verified provider</Text>
            </View>
          ) : null}
        </View>
        {r.author ? <Text style={styles.meta}>Author: {r.author}</Text> : null}

        <Text style={styles.price} testID="resource-price">
          {priceLabel(r)}
        </Text>
        <Text style={styles.meta} testID="resource-rating">
          {ratingLabel(r.rating_avg, r.rating_count)}
        </Text>

        <TouchableOpacity
          style={[styles.primaryButton, (busy || action === 'unavailable') && styles.disabled]}
          onPress={onPrimary}
          disabled={busy || action === 'unavailable'}
          accessibilityLabel={ACTION_LABEL[action]}
          testID="resource-action"
        >
          {busy ? <ActivityIndicator color={Colors.neutral[0]} /> : <Text style={styles.primaryText}>{ACTION_LABEL[action]}</Text>}
        </TouchableOpacity>
        {action === 'awaiting_payment' ? (
          <Text style={styles.note}>An order for this resource is awaiting payment. It unlocks only after payment is confirmed.</Text>
        ) : null}
        {message ? (
          <Text style={[styles.message, message.ok ? styles.ok : styles.warn]} testID="resource-message">
            {message.text}
          </Text>
        ) : null}

        <Card padding={Spacing.md} style={styles.section}>
          <Text style={styles.description}>{r.description}</Text>
        </Card>

        <Card padding={Spacing.md} style={styles.section}>
          <Row label="Type" value={categoryLabel(r.category)} />
          <Row label="Format" value={FORMAT_LABEL[r.format] ?? r.format} />
          {r.subject_name ? <Row label="Subject" value={r.subject_name} /> : null}
          <Row label="Education stage" value={r.stages.map(getStageLabel).join(', ')} />
          {r.country_codes ? <Row label="Applies to" value={r.country_codes.join(', ')} /> : null}
          <Row label="Language" value={r.language.toUpperCase()} />
          <Row label="Price" value={r.pricing === 'free' ? 'Free' : `${priceLabel(r)} (${r.currency})`} />
          <Row label="Rights" value={`${LICENSE_LABEL[r.license_type] ?? r.license_type} · ${r.rights_holder}`} />
          {Object.entries(r.details ?? {}).map(([k, v]) => (
            <Row key={k} label={k.replace(/_/g, ' ')} value={String(v)} />
          ))}
        </Card>

        <Text style={styles.integrity}>
          Learning material only: owning or reading this resource does not add Scholar Score, mastery, study time or
          competition credit. Only your own study sessions and assessments do.
        </Text>

        <SectionHeader title="Reviews" subtitle="From students who have this resource" />
        {r.can_review ? <ReviewForm resource={r} onSaved={query.reload} /> : null}
        {reviews.length === 0 ? <Text style={styles.meta}>No reviews yet</Text> : null}
        {reviews.map((rv: Review, i: number) => (
          <View key={i} style={styles.review}>
            <Text style={styles.reviewHead}>
              {'★'.repeat(rv.rating)}
              {'☆'.repeat(5 - rv.rating)} · {rv.reviewer}
              {rv.is_mine ? ' (you)' : ''}
            </Text>
            {rv.body ? <Text style={styles.reviewBody}>{rv.body}</Text> : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function ReviewForm({ resource, onSaved }: { resource: ResourceDetail; onSaved: () => void }) {
  const [rating, setRating] = useState(resource.my_review?.rating ?? 0);
  const [body, setBody] = useState(resource.my_review?.body ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const problem = validateReview(rating, body);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      await saveReview(resource.id, rating, body.trim());
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card padding={Spacing.md} style={styles.section}>
      <Text style={styles.formTitle}>{resource.my_review ? 'Edit your review' : 'Rate this resource'}</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <TouchableOpacity key={n} onPress={() => setRating(n)} accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
            <Star size={26} color={Colors.warning[500]} fill={n <= rating ? Colors.warning[400] : 'transparent'} strokeWidth={2} />
          </TouchableOpacity>
        ))}
      </View>
      <TextInput
        style={styles.input}
        value={body}
        onChangeText={setBody}
        placeholder="What helped you? (optional)"
        placeholderTextColor={Colors.neutral[400]}
        multiline
        maxLength={2000}
        accessibilityLabel="Review text"
      />
      {error ? <Text style={[styles.message, styles.warn]}>{error}</Text> : null}
      <View style={styles.formButtons}>
        <TouchableOpacity style={[styles.smallButton, saving && styles.disabled]} onPress={submit} disabled={saving}>
          <Text style={styles.smallButtonText}>{saving ? 'SAVING…' : 'SAVE REVIEW'}</Text>
        </TouchableOpacity>
        {resource.my_review ? (
          <TouchableOpacity
            onPress={async () => {
              await deleteReview(resource.id).catch((e) => setError(String(e?.message ?? e)));
              onSaved();
            }}
          >
            <Text style={styles.deleteText}>Delete</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Platform.OS === 'web' ? Spacing.lg : Spacing.xl,
    paddingBottom: Spacing.sm,
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 18, color: Colors.neutral[900] },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.lg },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, width: '100%', maxWidth: 640, alignSelf: 'center', gap: 6 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  category: { fontFamily: Typography.fontFamilyBold, fontSize: 11, color: Colors.primary[600], letterSpacing: 0.6 },
  title: { fontFamily: Typography.fontFamilyBold, fontSize: 22, color: Colors.neutral[900] },
  providerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  provider: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[700] },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  verifiedText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 12, color: Colors.primary[700] },
  meta: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[500] },
  price: { fontFamily: Typography.fontFamilyBold, fontSize: 22, color: Colors.neutral[900], marginTop: Spacing.sm },
  primaryButton: {
    marginTop: Spacing.sm,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  primaryText: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[0], letterSpacing: 0.8 },
  disabled: { opacity: 0.5 },
  note: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[600], lineHeight: 17 },
  message: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, lineHeight: 18 },
  ok: { color: Colors.success[700] },
  warn: { color: Colors.error[600] },
  section: { marginTop: Spacing.sm },
  description: { fontFamily: Typography.fontFamilyRegular, fontSize: 14, color: Colors.neutral[700], lineHeight: 21 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: Spacing.md },
  rowLabel: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[500], textTransform: 'capitalize' },
  rowValue: { flex: 1, textAlign: 'right', fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[800] },
  integrity: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[600],
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginVertical: Spacing.sm,
    lineHeight: 17,
  },
  review: { paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.neutral[100] },
  reviewHead: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[800] },
  reviewBody: { fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[700], marginTop: 3 },
  formTitle: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  stars: { flexDirection: 'row', gap: 6, marginVertical: Spacing.sm },
  input: {
    minHeight: 70,
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 14,
    color: Colors.neutral[900],
    borderWidth: 1.5,
    borderColor: Colors.neutral[200],
    borderRadius: Radius.md,
    padding: Spacing.sm,
    textAlignVertical: 'top',
  },
  formButtons: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg, marginTop: Spacing.sm },
  smallButton: { backgroundColor: Colors.primary[600], borderRadius: Radius.md, paddingVertical: 9, paddingHorizontal: 14 },
  smallButtonText: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.neutral[0] },
  deleteText: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.error[600] },
});
