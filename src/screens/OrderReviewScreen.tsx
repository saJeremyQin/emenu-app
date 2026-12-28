import React, { useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Modal,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { RootState, AppDispatch } from '../store/store';
import { clearDraftItems, DraftItem, tabLabel } from '../store/orderSlice';
import { useConfirmOrderItems } from '../hooks/useOrder';
import { THEME } from '../config/theme';
import { formatMoney } from '../utils/money';

interface OrderReviewModalProps {
  visible: boolean;
  onClose: () => void;
}

interface DinerGroup {
  dinerId: string;
  tabId: string;
  name: string; // the tab's label, e.g. "Bill 2 · Bob"
  tabName: string; // the typed name alone, '' when none
  isPaid: boolean; // paid on this device: the send is refused
  items: DraftItem[];
  subtotal: number;
}

/**
 * Review and send every diner's unsent items at the selected table.
 * The backend keeps one order per diner, so each diner is one confirmOrderItems call.
 * A diner's unsent items are cleared as soon as their call succeeds, so a retry
 * after a partial failure only sends the diners that failed.
 */
export default function OrderReviewScreen({ visible, onClose }: OrderReviewModalProps) {
  const dispatch = useDispatch<AppDispatch>();
  const allDraftItems = useSelector((state: RootState) => state.order.draftItems);
  const allDinerTabs = useSelector((state: RootState) => state.order.dinerTabs);
  const selectedTableNumber = useSelector((state: RootState) => state.order.selectedTableNumber);

  const { confirmOrder } = useConfirmOrderItems();
  const [isSending, setIsSending] = useState(false);
  const [lastSendFailed, setLastSendFailed] = useState(false); // turns the button into "Retry"
  const sendingRef = useRef(false); // blocks a second tap before the re-render disables the button

  // Unsent items for this table, grouped by diner in tab order
  const groups = useMemo<DinerGroup[]>(() => {
    if (!selectedTableNumber) return [];
    const tableItems = allDraftItems.filter(item => item.tableNumber === selectedTableNumber);
    const tableTabs = allDinerTabs.filter(tab => tab.tableNumber === selectedTableNumber);

    return tableTabs
      .map(tab => {
        const items = tableItems.filter(item => String(item.dinerId) === String(tab.dinerId));
        return {
          dinerId: String(tab.dinerId),
          tabId: String(tab.tabId),
          name: tabLabel(tab),
          tabName: tab.name,
          isPaid: tab.checkoutState === 'paid',
          items,
          subtotal: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
        };
      })
      .filter(group => group.items.length > 0);
  }, [allDraftItems, allDinerTabs, selectedTableNumber]);

  const totalPrice = groups.reduce((sum, group) => sum + group.subtotal, 0);
  const totalItems = groups.reduce(
    (sum, group) => sum + group.items.reduce((n, item) => n + item.quantity, 0),
    0
  );

  const handleConfirm = async () => {
    if (sendingRef.current) return;

    if (!selectedTableNumber) {
      Alert.alert('Error', 'No table selected');
      return;
    }

    if (groups.length === 0) {
      Alert.alert('Error', 'No items to send');
      return;
    }

    sendingRef.current = true;
    setIsSending(true);

    const sent: string[] = [];
    const failed: Array<{ name: string; message: string }> = [];

    try {
      // One diner at a time, so the backend never gets two writes for the same table at once
      for (const group of groups) {
        if (group.isPaid) {
          failed.push({
            name: group.name,
            message: `${group.name} is already paid. Add a new bill for more items.`,
          });
          continue;
        }
        try {
          await confirmOrder({
            tableNumber: selectedTableNumber,
            dinerId: group.dinerId,
            tabId: group.tabId,
            // Saved by the backend with the order, so every device shows the same label
            tabName: group.tabName || undefined,
            items: group.items.map(item => ({
              dishId: item.dishId,
              quantity: item.quantity,
              notes: item.notes || undefined,
            })),
            isFromCustomerScan: false,
          });
          dispatch(clearDraftItems({ tableNumber: selectedTableNumber, dinerId: group.dinerId }));
          sent.push(group.name);
        } catch (error) {
          failed.push({ name: group.name, message: (error as any)?.message || 'Unknown error' });
        }
      }
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }

    setLastSendFailed(failed.length > 0);

    if (failed.length === 0) {
      // Close first: on Android an alert can be dismissed without pressing OK
      onClose();
      Alert.alert('Sent', `Table ${selectedTableNumber} sent to kitchen`);
      return;
    }

    // Partial or full failure: keep the modal open; it now lists only the diners that failed
    const lines = [
      sent.length > 0 ? `Sent: ${sent.join(', ')}` : null,
      `Not sent: ${failed.map(f => f.name).join(', ')}`,
      '',
      failed[0].message,
      '',
      'Tap Retry to send the rest.',
    ].filter(line => line !== null);
    Alert.alert('Some items were not sent', lines.join('\n'));
  };

  const handleClose = () => {
    if (isSending) return;
    setLastSendFailed(false);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['landscape', 'portrait']}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={handleClose}
        />

        <View style={[styles.modal, { backgroundColor: THEME.colors.darkBg }]}>
          {/* Title */}
          <View style={styles.title}>
            <Text style={[styles.titleText, { color: THEME.colors.textPrimary }]}>
              Send to Kitchen
            </Text>
            <Text style={[styles.subtitle, { color: THEME.colors.textSecondary }]}>
              Table {selectedTableNumber} · {groups.length} {groups.length === 1 ? 'diner' : 'diners'}
            </Text>
          </View>

          {/* Items, grouped by diner */}
          <ScrollView style={styles.itemsContainer}>
            {groups.map(group => (
              <View key={group.tabId} style={styles.group}>
                <View style={[styles.groupHeader, { borderBottomColor: THEME.colors.accent }]}>
                  <Text style={[styles.groupName, { color: THEME.colors.accent }]}>
                    {group.name}
                  </Text>
                  <Text style={[styles.groupSubtotal, { color: THEME.colors.textSecondary }]}>
                    {formatMoney(group.subtotal)}
                  </Text>
                </View>
                {group.items.map(item => (
                  <View
                    key={`${group.dinerId}-${item.dishId}`}
                    style={[styles.item, { borderBottomColor: THEME.colors.borderColor }]}
                  >
                    <View style={styles.itemLeft}>
                      <Text style={[styles.itemName, { color: THEME.colors.textPrimary }]}>
                        {item.name}
                      </Text>
                      <Text style={[styles.itemPrice, { color: THEME.colors.textSecondary }]}>
                        {formatMoney(item.price)}
                      </Text>
                    </View>
                    <Text style={[styles.itemQty, { color: THEME.colors.accent }]}>
                      ×{item.quantity}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>

          {/* Summary */}
          <View style={[styles.summary, { borderTopColor: THEME.colors.borderColor }]}>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: THEME.colors.textSecondary }]}>
                Total:
              </Text>
              <Text style={[styles.summaryTotal, { color: THEME.colors.accent }]}>
                {formatMoney(totalPrice)}
              </Text>
            </View>
            <Text style={[styles.itemCount, { color: THEME.colors.textSecondary }]}>
              {totalItems} items
            </Text>
          </View>

          {/* Buttons */}
          <View style={styles.buttons}>
            <TouchableOpacity
              activeOpacity={0.7}
              style={[styles.btn, styles.cancelBtn, { borderColor: THEME.colors.textSecondary, opacity: isSending ? 0.45 : 1 }]}
              onPress={handleClose}
              disabled={isSending}
            >
              <Text style={[styles.btnText, { color: THEME.colors.textSecondary }]}>
                Cancel
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              style={[styles.btn, styles.confirmBtn, { backgroundColor: THEME.colors.accent }]}
              onPress={handleConfirm}
              disabled={isSending || groups.length === 0}
            >
              {isSending ? (
                <ActivityIndicator color={THEME.colors.textPrimary} />
              ) : (
                <Text style={[styles.btnText, { color: THEME.colors.textPrimary }]}>
                  {lastSendFailed ? 'Retry' : 'Send'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modal: {
    width: '90%',
    maxWidth: 500,
    borderRadius: THEME.borderRadius.lg,
    maxHeight: '80%',
    minHeight: 300,
    flexDirection: 'column',
  },
  title: {
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.borderColor,
  },
  titleText: {
    fontSize: THEME.typography.sizes.xl,
    fontWeight: '700',
    marginBottom: THEME.spacing.xs,
  },
  subtitle: {
    fontSize: THEME.typography.sizes.sm,
  },
  itemsContainer: {
    flexGrow: 1,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
  },
  group: {
    marginBottom: THEME.spacing.md,
  },
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: THEME.spacing.sm,
    borderBottomWidth: 1,
  },
  groupName: {
    fontSize: THEME.typography.sizes.base,
    fontWeight: '700',
  },
  groupSubtotal: {
    fontSize: THEME.typography.sizes.sm,
    fontWeight: '600',
  },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
    borderBottomWidth: 1,
  },
  itemLeft: {
    flex: 1,
    marginRight: THEME.spacing.md,
  },
  itemName: {
    fontSize: THEME.typography.sizes.base,
    fontWeight: '600',
    marginBottom: THEME.spacing.xs,
  },
  itemPrice: {
    fontSize: THEME.typography.sizes.sm,
  },
  itemQty: {
    fontSize: THEME.typography.sizes.lg,
    fontWeight: '700',
    minWidth: 40,
    textAlign: 'right',
  },
  summary: {
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
    borderTopWidth: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: THEME.spacing.sm,
  },
  summaryLabel: {
    fontSize: THEME.typography.sizes.base,
  },
  summaryTotal: {
    fontSize: THEME.typography.sizes.lg,
    fontWeight: '700',
  },
  itemCount: {
    fontSize: THEME.typography.sizes.sm,
    textAlign: 'right',
  },
  buttons: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    paddingTop: THEME.spacing.md,
    paddingBottom: THEME.spacing.lg,
  },
  btn: {
    flex: 1,
    paddingVertical: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  cancelBtn: {
    borderWidth: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  confirmBtn: {
    backgroundColor: THEME.colors.accent,
  },
  btnText: {
    fontSize: THEME.typography.sizes.base,
    fontWeight: '700',
  },
});
