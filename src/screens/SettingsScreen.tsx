import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {THEME} from '../config/theme';
import {getPrinterTarget, useRestaurant} from '../hooks/useRestaurant';
import {sendToPrinter} from '../printing/sendToPrinter';
import {buildTestTicket} from '../printing/testTicket';

// The kitchen printer is set once by the owner in the admin site and shared by every
// device of the restaurant, so this screen only shows it.
const SettingsScreen = () => {
  const {restaurant, loading, error, refresh} = useRestaurant();
  const printer = getPrinterTarget(restaurant?.printer);
  const [printing, setPrinting] = useState(false);

  const printTestTicket = useCallback(async () => {
    if (!printer) return;
    setPrinting(true);
    try {
      await sendToPrinter(buildTestTicket(restaurant?.name ?? '', printer).bytes(), printer);
      Alert.alert('Test ticket sent', 'Check the printer: the ticket should print and be cut.');
    } catch (e: any) {
      Alert.alert(
        'Printer not reachable',
        `${e?.message || 'The ticket could not be sent.'} Check that the printer is on, ` +
          'connected to the same network as this device, and that its IP address matches ' +
          'the one in the admin site.',
      );
    } finally {
      setPrinting(false);
    }
  }, [printer, restaurant?.name]);

  // Show the owner's latest change when the waiter opens this tab.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={false}
          onRefresh={refresh}
          tintColor={THEME.colors.textSecondary}
        />
      }>
      <Text style={styles.pageTitle}>Kitchen Printer</Text>
      <Text style={styles.pageDescription}>
        The owner sets the printer in the admin site, under Settings → Kitchen Printer. Every
        device of the restaurant prints to it.
      </Text>

      <View style={styles.sectionCard}>
        {loading && !restaurant ? (
          <ActivityIndicator color={THEME.colors.textSecondary} />
        ) : printer ? (
          <>
            <Row label="IP address" value={printer.host} />
            <Row label="Port" value={String(printer.port)} />
            <Row label="Paper" value={`${printer.paperWidth} mm`} />
            <TouchableOpacity
              style={[styles.testButton, printing && styles.testButtonDisabled]}
              disabled={printing}
              onPress={printTestTicket}>
              {printing ? (
                <ActivityIndicator color={THEME.colors.textPrimary} />
              ) : (
                <Text style={styles.testButtonText}>Print test ticket</Text>
              )}
            </TouchableOpacity>
          </>
        ) : restaurant ? (
          <Text style={styles.emptyText}>
            No kitchen printer is set yet. Ask the owner to add it in the admin site.
          </Text>
        ) : (
          <Text style={styles.emptyText}>
            Couldn't load the printer settings. Pull down to try again.
          </Text>
        )}
      </View>

      {restaurant && error ? (
        <Text style={styles.warning}>Couldn't refresh: showing the last settings loaded.</Text>
      ) : null}

      <Text style={styles.note}>
        For now, receipts still open the iPad's print dialog.
      </Text>
    </ScrollView>
  );
};

const Row = ({label, value}: {label: string; value: string}) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.darkBg,
  },
  content: {
    padding: 16,
    paddingBottom: 24,
    gap: 12,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  pageDescription: {
    fontSize: 14,
    color: THEME.colors.textSecondary,
    marginBottom: 4,
  },
  sectionCard: {
    backgroundColor: THEME.colors.cardBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.borderColor,
    padding: 14,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  rowLabel: {
    fontSize: 14,
    color: THEME.colors.textSecondary,
  },
  rowValue: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  testButton: {
    marginTop: 6,
    borderRadius: 10,
    backgroundColor: THEME.colors.accent,
    paddingVertical: 12,
    alignItems: 'center',
  },
  testButtonDisabled: {
    opacity: 0.7,
  },
  testButtonText: {
    color: THEME.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 14,
    color: THEME.colors.textSecondary,
  },
  warning: {
    fontSize: 13,
    color: THEME.colors.warning,
  },
  note: {
    fontSize: 13,
    color: THEME.colors.mutedText,
  },
});

export default SettingsScreen;
