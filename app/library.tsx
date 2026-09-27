import { useState } from 'react';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, ActivityIndicator, Linking, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useAsyncData } from '@/lib/useAsyncData';
import {
  LIBRARY_STATUS_LABEL,
  categoryLabel,
  formatMoney,
  librarySourceLabel,
  type LibraryItem,
} from '@/lib/marketplace';
import { getLibrary, openResource } from '@/lib/marketplaceApi';
import { Card, ErrorState } from '@/components/ui';
import { ScreenHeader } from '@/components/ScreenHeader';
import { userMessage } from '@/lib/errors';

/** Resources the student has access to (free claims and confirmed purchases). */
export default function LibraryScreen() {
  const router = useRouter();
  const query = useAsyncData(getLibrary, 0);
  const [message, setMessage] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const open = async (item: LibraryItem) => {
    setMessage(null);
    setOpening(item.resource_id);
    try {
      await Linking.openURL(await openResource(item.resource_id));
    } catch (e) {
      setMessage(userMessage(e));
    } finally {
      setOpening(null);
    }
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="My Library" />
      {!query.data ? (
        <View style={styles.centered}>
          {query.loading ? <ActivityIndicator color={Colors.primary[500]} /> : <ErrorState message={query.error?.message ?? 'Could not load your library'} onRetry={query.reload} />}
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
        >
          {query.data.length === 0 ? (
            <Text style={styles.empty} testID="library-empty">
              You haven't added any resources yet.
            </Text>
          ) : null}
          {message ? <Text style={styles.warn}>{message}</Text> : null}
          {query.data.map((item) => (
            <Card key={item.resource_id} padding={Spacing.md} style={styles.card}>
              <Text style={styles.category}>{categoryLabel(item.category).toUpperCase()}</Text>
              <TouchableOpacity onPress={() => router.push({ pathname: '/resource/[id]', params: { id: item.resource_id } })}>
                <Text style={styles.title}>{item.title}</Text>
              </TouchableOpacity>
              <Text style={styles.meta}>{item.provider}</Text>
              <Text style={styles.meta} testID={`library-status-${item.title}`}>
                {librarySourceLabel(item.source)} · {LIBRARY_STATUS_LABEL[item.status]}
              </Text>
              <Text style={styles.meta}>
                {item.source === 'purchase' && item.purchased_at
                  ? `Purchased ${new Date(item.purchased_at).toLocaleDateString()}${
                      item.paid_minor !== null && item.currency ? ` for ${formatMoney(item.paid_minor, item.currency, item.minor_unit ?? 2)}` : ''
                    }`
                  : `Added ${new Date(item.granted_at).toLocaleDateString()}`}
              </Text>
              {item.status === 'active' ? (
                <TouchableOpacity
                  style={styles.openButton}
                  onPress={() => open(item)}
                  disabled={opening === item.resource_id}
                  accessibilityLabel={`Open ${item.title}`}
                >
                  <Text style={styles.openText}>{opening === item.resource_id ? 'OPENING…' : 'OPEN'}</Text>
                </TouchableOpacity>
              ) : null}
            </Card>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, width: '100%', maxWidth: 640, alignSelf: 'center' },
  empty: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[500], textAlign: 'center', marginTop: Spacing.lg },
  warn: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.error[600], marginBottom: Spacing.sm },
  card: { marginBottom: Spacing.sm, gap: 2 },
  category: { fontFamily: Typography.fontFamilyBold, fontSize: 10, color: Colors.primary[600], letterSpacing: 0.6 },
  title: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[900] },
  meta: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500] },
  openButton: {
    alignSelf: 'flex-start',
    marginTop: Spacing.sm,
    backgroundColor: Colors.primary[600],
    borderRadius: Radius.md,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  openText: { fontFamily: Typography.fontFamilyBold, fontSize: 12, color: Colors.neutral[0], letterSpacing: 0.5 },
});
