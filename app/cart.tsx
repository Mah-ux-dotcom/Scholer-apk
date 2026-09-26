import { useState } from 'react';
import { StyleSheet, View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Colors, Typography, Radius, Spacing } from '@/lib/theme';
import { useAsyncData } from '@/lib/useAsyncData';
import { categoryLabel, formatMoney, type Cart } from '@/lib/marketplace';
import { checkout, getCart, removeFromCart } from '@/lib/marketplaceApi';
import { Card, ErrorState } from '@/components/ui';
import { ScreenHeader } from '@/components/ScreenHeader';

/**
 * Cart of digital resources (one copy each, one currency). Prices shown are
 * the current catalog prices; checkout snapshots them on the server.
 */
export default function CartScreen() {
  const router = useRouter();
  const query = useAsyncData(getCart, 0);
  const [cart, setCart] = useState<Cart | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = cart ?? query.data;

  const remove = async (id: string) => {
    setError(null);
    try {
      setCart(await removeFromCart(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onCheckout = async () => {
    setBusy(true);
    setError(null);
    try {
      const order = await checkout();
      router.replace({ pathname: '/orders', params: { created: order.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <ScreenHeader title="Cart" />
      {!current ? (
        <View style={styles.centered}>
          {query.loading ? <ActivityIndicator color={Colors.primary[500]} /> : <ErrorState message={query.error?.message ?? 'Could not load your cart'} onRetry={query.reload} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {current.items.length === 0 ? (
            <Text style={styles.empty} testID="cart-empty">
              Your cart is empty.
            </Text>
          ) : null}
          {current.items.map((i) => (
            <Card key={i.resource_id} padding={Spacing.md} style={styles.item}>
              <Text style={styles.itemCategory}>{categoryLabel(i.category).toUpperCase()}</Text>
              <Text style={styles.itemTitle}>{i.title}</Text>
              <Text style={styles.itemMeta}>{i.provider} · quantity 1 (digital)</Text>
              <View style={styles.itemBottom}>
                <Text style={styles.itemPrice}>{formatMoney(i.price_minor, i.currency, current.minor_unit ?? 2)}</Text>
                <TouchableOpacity onPress={() => remove(i.resource_id)} accessibilityLabel={`Remove ${i.title}`}>
                  <Text style={styles.remove}>Remove</Text>
                </TouchableOpacity>
              </View>
              {!i.available ? <Text style={styles.warn}>No longer available — remove it to check out.</Text> : null}
            </Card>
          ))}
          {current.items.length > 0 && current.currency ? (
            <Card padding={Spacing.md} style={styles.item}>
              <Row label="Subtotal" value={formatMoney(current.subtotal_minor, current.currency, current.minor_unit ?? 2)} />
              <Row label="Discounts" value={formatMoney(current.discount_minor, current.currency, current.minor_unit ?? 2)} />
              <Row label="Total" value={formatMoney(current.total_minor, current.currency, current.minor_unit ?? 2)} bold testID="cart-total" />
              <Text style={styles.note}>
                All items are in {current.currency}. Checkout creates an order at these prices; access is granted only after
                payment is confirmed.
              </Text>
            </Card>
          ) : null}
          {error ? <Text style={styles.warn}>{error}</Text> : null}
          {current.items.length > 0 ? (
            <TouchableOpacity style={[styles.button, busy && styles.disabled]} onPress={onCheckout} disabled={busy} accessibilityLabel="Checkout">
              <Text style={styles.buttonText}>{busy ? 'CREATING ORDER…' : 'CHECKOUT'}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function Row({ label, value, bold, testID }: { label: string; value: string; bold?: boolean; testID?: string }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, bold && styles.bold]}>{label}</Text>
      <Text style={[styles.rowValue, bold && styles.bold]} testID={testID}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral[50] },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, width: '100%', maxWidth: 640, alignSelf: 'center' },
  empty: { fontFamily: Typography.fontFamilyMedium, fontSize: 14, color: Colors.neutral[500], textAlign: 'center', marginTop: Spacing.lg },
  item: { marginBottom: Spacing.sm },
  itemCategory: { fontFamily: Typography.fontFamilyBold, fontSize: 10, color: Colors.primary[600], letterSpacing: 0.6 },
  itemTitle: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[900], marginTop: 2 },
  itemMeta: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 2 },
  itemBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  itemPrice: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[900] },
  remove: { fontFamily: Typography.fontFamilySemiBold, fontSize: 13, color: Colors.error[600] },
  warn: { fontFamily: Typography.fontFamilyMedium, fontSize: 13, color: Colors.error[600], marginTop: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { fontFamily: Typography.fontFamilyRegular, fontSize: 14, color: Colors.neutral[600] },
  rowValue: { fontFamily: Typography.fontFamilySemiBold, fontSize: 14, color: Colors.neutral[900] },
  bold: { fontFamily: Typography.fontFamilyBold, color: Colors.neutral[900] },
  note: { fontFamily: Typography.fontFamilyRegular, fontSize: 12, color: Colors.neutral[500], marginTop: 6, lineHeight: 17 },
  button: { backgroundColor: Colors.primary[600], borderRadius: Radius.lg, paddingVertical: Spacing.md, alignItems: 'center', marginTop: Spacing.sm },
  buttonText: { fontFamily: Typography.fontFamilyBold, fontSize: 15, color: Colors.neutral[0], letterSpacing: 0.8 },
  disabled: { opacity: 0.5 },
});
