import { NativeModules, Platform, Alert } from 'react-native';
import { useSelector } from 'react-redux';
import { useMemo, useCallback } from 'react';
import { RootState } from '../store/store';
import { generateReceiptHTML, ReceiptData } from '../utils/receiptTemplate';
import { gstIncluded } from '../utils/money';
import { getRestaurant } from './useRestaurant';

const { PrintModule } = NativeModules;

type RestaurantHeader = { company: string; address: string; logo: string };

// Receipt header from the restaurant (shared with the table screen, see useRestaurant).
const fetchRestaurantInfo = async (): Promise<RestaurantHeader> => {
  try {
    const r = await getRestaurant();
    if (r?.name) {
      return { company: r.name, address: r.address || '', logo: r.logoUrl || '' };
    }
  } catch (error) {
    console.warn('[Receipt] Could not load restaurant details:', error);
  }
  // Still print the receipt without the header details rather than fail.
  return { company: 'Receipt', address: '', logo: '' };
};

type MergedDish = { name: string; quantity: number; price: number };

// One line per dish and unit price, so a price change mid-service can't break the line totals.
const mergeDishes = (items: Array<{ name: string; quantity: number; price: number }>): MergedDish[] => {
  const merged: { [key: string]: MergedDish } = {};
  items.forEach(item => {
    const key = `${item.name}|${item.price}`;
    if (merged[key]) {
      merged[key].quantity += item.quantity;
    } else {
      merged[key] = { name: item.name, quantity: item.quantity, price: item.price };
    }
  });
  return Object.values(merged);
};

type ReceiptOrderLike = {
  id?: string;
  dinerId?: string;
  batches?: Array<{
    dinerId?: string;
    items?: Array<{
      name: string;
      quantity: number;
      price: number;
      status: string;
    }>;
  }>;
};

// 错误分类辅助函数 (pure, so it lives outside the hook)
const classifyPrintError = (error: any) => {
  const msg = (error?.message || error?.localizedDescription || '').toLowerCase();
  const description = error?.localizedDescription?.toLowerCase() || '';
  
  if (msg.includes('timeout') || description.includes('timeout')) {
    return 'TIMEOUT';
  }
  if (msg.includes('connect') || description.includes('failed to connect') || description.includes('refused')) {
    return 'CONNECTION_FAILED';
  }
  if (msg.includes('resolve') || description.includes('failed to resolve')) {
    return 'DNS_RESOLUTION';
  }
  if (msg.includes('send') || description.includes('failed while sending')) {
    return 'TRANSMISSION_ERROR';
  }
  if (msg.includes('cancel')) {
    return 'USER_CANCELLED';
  }
  return 'UNKNOWN';
};

export const usePrintReceipt = () => {
  const currentOrder = useSelector((state: RootState) => state.order.currentOrder);
  const selectedTableNumber = useSelector((state: RootState) => state.order.selectedTableNumber);
  const selectedDinerId = useSelector((state: RootState) => state.order.selectedDinerId);
  const allDinerTabs = useSelector((state: RootState) => state.order.dinerTabs);

  // 获取当前 diner 的已确认菜品
  const confirmedItems = useMemo(() => {
    if (!currentOrder?.batches) return [];
    return currentOrder.batches
      .filter((batch: any) => batch.dinerId === selectedDinerId)
      .flatMap((batch: any) =>
        batch.items.filter((item: any) => item.status === 'CONFIRMED')
      );
  }, [currentOrder, selectedDinerId]);

  // 获取当前桌所有 diner 的已确认菜品（用于整桌结账）
  const allConfirmedItems = useMemo(() => {
    if (!currentOrder?.batches) return [];
    const tableTabIds = allDinerTabs
      .filter(tab => tab.tableNumber === selectedTableNumber)
      .map(tab => tab.dinerId);
    return currentOrder.batches
      .filter((batch: any) => tableTabIds.includes(batch.dinerId))
      .flatMap((batch: any) =>
        batch.items.filter((item: any) => item.status === 'CONFIRMED')
      );
  }, [currentOrder, allDinerTabs, selectedTableNumber]);

  const buildReceiptHTML = useCallback(async (printAllDiners: boolean) => {
    const items = printAllDiners ? allConfirmedItems : confirmedItems;

    if (items.length === 0) {
      Alert.alert('No Items', 'No confirmed items to print.');
      return null;
    }

    const restaurant = await fetchRestaurantInfo();

    const dishes = mergeDishes(items);
    // Menu prices include GST: the total is the sum of the items.
    const total = dishes.reduce((sum, d) => sum + d.price * d.quantity, 0);

    const dinerCount = printAllDiners
      ? allDinerTabs.filter(tab => tab.tableNumber === selectedTableNumber).length
      : 1;

    const receiptData: ReceiptData = {
      restaurant,
      tableNumber: Number(selectedTableNumber) || 0,
      diners: dinerCount,
      dishes,
      total,
      gst: gstIncluded(total),
      printTime: new Date().toLocaleString('en-AU', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    };

    return generateReceiptHTML(receiptData);
  }, [confirmedItems, allConfirmedItems, selectedTableNumber, allDinerTabs]);

  // The bill goes through AirPrint (the iPad's print dialog) until it is printed in ESC/POS
  // on the kitchen printer, like the kitchen tickets (src/printing).
  const printWithAirPrint = useCallback(async (html: string) => {
    if (!PrintModule?.printHTML) {
      throw new Error('Print module is not available. Please restart the app.');
    }
    await PrintModule.printHTML(html);
  }, []);

  const printReceipt = useCallback(async (printAllDiners: boolean = true) => {
    try {
      const html = await buildReceiptHTML(printAllDiners);
      if (!html) return;

      if (Platform.OS === 'ios') {
        await printWithAirPrint(html);
        // 成功提示
        console.log('✅ Receipt printed successfully');
      } else {
        Alert.alert('Not Supported', 'Printing is currently only supported on iOS.');
      }
    } catch (error: any) {
      const errorType = classifyPrintError(error);
      console.error('❌ Print failed:', { errorType, error });

      // 不同错误类型的用户提示
      const errorMessages: Record<string, string> = {
        TIMEOUT: 'Printer connection timed out. Please check the printer and try again.',
        CONNECTION_FAILED: 'Cannot connect to the configured printer. Please verify the IP address and network connection.',
        DNS_RESOLUTION: 'Cannot resolve printer address. Please check the printer configuration.',
        TRANSMISSION_ERROR: 'Error sending print data. The printer may have lost connection.',
        USER_CANCELLED: 'Print cancelled.',
        UNKNOWN: 'Failed to print receipt. Please try again.',
      };

      Alert.alert(
        'Print Error',
        errorMessages[errorType] || error.message || 'Failed to print receipt.'
      );
    }
  }, [buildReceiptHTML, printWithAirPrint]);

  const previewReceipt = useCallback(async (printAllDiners: boolean = true) => {
    try {
      const html = await buildReceiptHTML(printAllDiners);
      if (!html) return;

      if (Platform.OS === 'ios') {
        if (!PrintModule?.previewHTML) {
          Alert.alert('Preview Error', 'Preview module is not available. Please restart the app.');
          return;
        }
        await PrintModule.previewHTML(html);
      } else {
        Alert.alert('Not Supported', 'Preview is currently only supported on iOS.');
      }
    } catch (error: any) {
      console.error('❌ Preview failed:', error);
      Alert.alert('Preview Error', error.message || 'Failed to preview receipt.');
    }
  }, [buildReceiptHTML]);

  const buildTableSummaryHTMLFromOrders = useCallback(async (orders: ReceiptOrderLike[]) => {
    if (!orders || orders.length === 0) {
      Alert.alert('No Orders', 'No paid orders to print for this table.');
      return null;
    }

    const allItems = orders.flatMap(order =>
      (order.batches || []).flatMap(batch =>
        (batch.items || []).filter(item => item.status === 'CONFIRMED')
      )
    );

    if (allItems.length === 0) {
      Alert.alert('No Items', 'No confirmed items to print.');
      return null;
    }

    const restaurant = await fetchRestaurantInfo();

    const dishes = mergeDishes(allItems);
    const total = dishes.reduce((sum, d) => sum + d.price * d.quantity, 0);

    const uniqueDiners = new Set(
      orders
        .map(order => String(order.dinerId ?? '0'))
        .filter(Boolean)
    );

    const receiptData: ReceiptData = {
      restaurant,
      tableNumber: Number(selectedTableNumber) || 0,
      diners: uniqueDiners.size || 1,
      dishes,
      total,
      gst: gstIncluded(total),
      printTime: new Date().toLocaleString('en-AU', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    };

    return generateReceiptHTML(receiptData);
  }, [selectedTableNumber]);

  const printTableSummaryFromOrders = useCallback(async (orders: ReceiptOrderLike[]) => {
    try {
      const html = await buildTableSummaryHTMLFromOrders(orders);
      if (!html) return;

      if (Platform.OS === 'ios') {
        await printWithAirPrint(html);
      } else {
        Alert.alert('Not Supported', 'Printing is currently only supported on iOS.');
      }
    } catch (error: any) {
      console.error('❌ Table summary print failed:', error);
      Alert.alert('Print Error', error.message || 'Failed to print table summary receipt.');
    }
  }, [buildTableSummaryHTMLFromOrders, printWithAirPrint]);

  const previewTableSummaryFromOrders = useCallback(async (orders: ReceiptOrderLike[]) => {
    try {
      const html = await buildTableSummaryHTMLFromOrders(orders);
      if (!html) return;

      if (Platform.OS === 'ios') {
        if (!PrintModule?.previewHTML) {
          Alert.alert('Preview Error', 'Preview module is not available. Please restart the app.');
          return;
        }
        await PrintModule.previewHTML(html);
      } else {
        Alert.alert('Not Supported', 'Preview is currently only supported on iOS.');
      }
    } catch (error: any) {
      console.error('❌ Table summary preview failed:', error);
      Alert.alert('Preview Error', error.message || 'Failed to preview table summary receipt.');
    }
  }, [buildTableSummaryHTMLFromOrders]);

  const showPrintDialog = useCallback(() => {
    Alert.alert(
      'Print Receipt',
      'Would you like to print a receipt?',
      [
        {
          text: 'No',
          style: 'cancel',
        },
        {
          text: 'Preview',
          onPress: () => setTimeout(() => previewReceipt(true), 120),
        },
        {
          text: 'Print',
          onPress: () => setTimeout(() => printReceipt(true), 120),
        },
      ]
    );
  }, [printReceipt, previewReceipt]);

  return {
    printReceipt,
    previewReceipt,
    showPrintDialog,
    printTableSummaryFromOrders,
    previewTableSummaryFromOrders,
  };
};