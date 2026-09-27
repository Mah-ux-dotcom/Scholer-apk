import { useState } from 'react';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useAsyncData } from '@/lib/useAsyncData';
import { ORDER_STATUS_LABEL, canCancel, formatMoney, orderMessage, type Order } from '@/lib/marketplace';
import { cancelOrder, getOrders } from '@/lib/marketplaceApi';
import { Card, ErrorState } from '@/components/ui';
import { ScreenHeader } from '@/components/ScreenHeader';
import { userMessage } from '@/lib/errors';

/** The student's own marketplace orders with their real (server) status. */
export default function OrdersScreen() {
  const { created } = useLocalSearchParams<{ created?: string }>();
  const query = useAsyncData(getOrders, 0);
  const [error, setError] = useState<string | null>(null);

  const cancel = async (id: string) => {
    setError(null);
    try {
      await cancelOrder(id);
      query.reload();
    } catch (e) {
      setError(userMessage(e));
    }
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="My Orders" />
      {!query.data ? (
        <View style={styles.centered}>
          {query.loading ? <ActivityIndicator color={Colors.primary[500]} /> : <ErrorState message={query.error?.message ?? 'Could not load your orders'} onRetry={query.reload} />}
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={query.refreshing} onRefresh={query.refresh} />}
        >
          <Text style={styles.paymentNote}>
            Online payment is not connected in this version of SCHOLAR. Orders stay "Awaiting payment" and nothing is
            charged or unlocked until a payment provider confirms payment.
          </Text>
          {query.data.length === 0 ? <Text style={styles.empty}>You have no orders yet.</Text> : null}
          {error ? <Text style={styles.warn}>{error}</Text> : null}
          {query.data.map((o: Order, idx: number) => (
            <Card key={o.id} padding={Spacing.md} style={[styles.card, o.id === created ? styles.highlight : styles.card]}>
              <View style={styles.top}>
                <Text style={styles.status} testID={`order-status-${idx}`}>
                  {ORDER_STATUS_LABEL[o.status]}
                </Text>
                <Text style={styles.date}>{new Date(o.created_at).toLocaleDateString()}</Text>
              </View>
              {o.items.map((i) => (
                <View key={i.resource_id} style={styles.row}>
                  <Text style={styles.itemTitle}>{i.title}</Text>
                  <Text style={styles.itemPrice}>{formatMoney(i.unit_price_minor, i.currency, o.minor_unit)}</Text>
                </View>
              ))}
              <View style={styles.row}>
                <Text style={styles.total}>Total</Text>
                <Text style={styles.total} testID={`order-total-${idx}`}>
                  {formatMoney(o.total_minor, o.currency, o.minor_unit)}
                </Text>
              </View>
              <Text style={[styles.message, o.status === 'paid' && styles.ok]} testID={`order-message-${idx}`}>
                {orderMessage(o.status)}
              </Text>
              {canCancel(o.status) ? (
                <TouchableOpacity onPress={() => cancel(o.id)} accessibilityLabel="Cancel order">
                  <Text style={styles.cancel}>Cancel order</Text>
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
  paymentNote: {
    fontFamily: Typography.fontFamilyRegular,
    fontSize: 12,
    color: Colors.neutral[600],
    backgroundColor: Colors.neutral[100],
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
    lineHeight: 17,
  },
  empty: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[500], textAlign: 'center' },
  card: { marginBottom: Spacing.sm },
  highlight: { borderColor: Colors.primary[400], borderWidth: 1.5 },
  top: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  status: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[900] },
  date: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500] },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, gap: Spacing.md },
  itemTitle: { flex: 1, fontFamily: Typography.fontFamilyRegular, fontSize: 13, color: Colors.neutral[700] },
  itemPrice: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.neutral[800] },
  total: { fontFamily: Typography.fontFamilyBold, fontSize: 14, color: Colors.neutral[900] },
  message: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[600], marginTop: 6, lineHeight: 17 },
  ok: { color: Colors.success[700], fontFamily: Typography.fontFamilySemiBold },
  warn: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.error[600], marginBottom: Spacing.sm },
  cancel: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.error[600], marginTop: Spacing.sm },
});
