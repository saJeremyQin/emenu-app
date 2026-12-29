import { useEffect, useState, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { RootState, AppDispatch } from '../store/store';
import { setCurrentOrder, setDinerInfo, setError, setDinerOrderId, syncTableTabs } from '../store/orderSlice';
import { query as gqlQuery } from '../services/GraphQLService';
import { GET_TABLE_STATUS } from '../graphql/queries';
import { ServingWaiter } from '../components/ServingWaiterTag';

/**
 * Hook: 管理 diner 订单切换
 * 当 selectedDinerId 改变时，自动从表的所有订单中查找并切换到对应的订单
 */
export function useDinerOrders() {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const selectedTableNumber = useSelector((state: RootState) => state.order.selectedTableNumber);
  const selectedDinerId = useSelector((state: RootState) => state.order.selectedDinerId);
  const currentOrder = useSelector((state: RootState) => state.order.currentOrder);
  const allActiveOrders = useSelector((state: RootState) => state.order.allActiveOrders);
  
  // 维护表的所有订单的本地缓存
  // Seed initial value from Redux allActiveOrders so items show before network.
  const [tableOrders, setTableOrders] = useState<any[]>(() => {
    return [];
  });
  const [isLoading, setIsLoading] = useState(false);
  // The table whose orders last loaded from the server, and the last load's error.
  // Until a table has loaded, this device may not know its tabs, so sending is blocked.
  const [loadedTableNumber, setLoadedTableNumber] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Who last sent items to the open table, from its newest load; null when nothing is open.
  const [servingWaiter, setServingWaiter] = useState<ServingWaiter | null>(null);
  const lastTableNumberRef = useRef<string | undefined>(undefined);
  // Each load gets a number; only the newest one may change the screen, so a slow load
  // that finishes after a newer one can't bring back older data.
  const lastLoadIdRef = useRef(0);

  // Whenever selectedTableNumber changes, immediately populate tableOrders from
  // the Redux allActiveOrders cache so the right-panel has data before the API call.
  useEffect(() => {
    if (!selectedTableNumber) {
      setTableOrders([]);
      return;
    }
    const cachedTable = allActiveOrders[selectedTableNumber];
    if (cachedTable) {
      const orders = Object.values(cachedTable);
      if (orders.length > 0) {
        setTableOrders(orders);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTableNumber]);

  const refreshTableOrders = useCallback(async () => {
    if (!selectedTableNumber) {
      setTableOrders([]);
      return [];
    }

    const tableNumber = String(selectedTableNumber);
    const changeSeqAtStart = () => store.getState().order.tableChangeSeq[tableNumber] ?? 0;
    const startSeq = changeSeqAtStart();
    const loadId = ++lastLoadIdRef.current;
    const isNewestLoad = () => loadId === lastLoadIdRef.current;

    setIsLoading(true);
    try {
      console.log('📦 Refreshing orders for table:', selectedTableNumber);
      const response = await gqlQuery(GET_TABLE_STATUS, {
        tableNumber: selectedTableNumber,
      });

      const tableStatus = (response as any)?.getTableStatus;
      // null is an error, not an empty table: it is what AppSync returns for a query
      // with no resolver, which once hid every open table.
      if (!tableStatus) {
        throw new Error('The server returned no table status.');
      }
      const activeOrders = tableStatus.activeOrders || [];

      // This device sent, cancelled or paid on the table while the load was running:
      // the answer is older than what the screen shows, so keep what we have.
      if (changeSeqAtStart() !== startSeq) {
        console.log('📦 Table changed during the load, ignoring its result');
        const cached = store.getState().order.allActiveOrders[tableNumber];
        return cached ? Object.values(cached) : activeOrders;
      }
      // A newer load was started meanwhile and decides what the screen shows. This answer
      // is still the server's, so the caller can use it.
      if (!isNewestLoad()) {
        return activeOrders;
      }

      setTableOrders(activeOrders);
      setServingWaiter(tableStatus.servingWaiter ?? null);
      dispatch(syncTableTabs({ tableNumber, orders: activeOrders, changeSeq: startSeq }));
      dispatch(setError(null));
      setLoadError(null);
      setLoadedTableNumber(String(selectedTableNumber));
      return activeOrders;
    } catch (error) {
      console.error('❌ Failed to refresh table orders:', error);
      if (!isNewestLoad()) {
        throw error;
      }
      const message = `Failed to load table orders: ${(error as any).message}`;
      dispatch(setError(message));
      setLoadError(message);
      throw error;
    } finally {
      if (isNewestLoad()) {
        setIsLoading(false);
      }
    }
  }, [selectedTableNumber, dispatch, store]);

  // Light sync between devices (no polling): load the table again when the screen comes
  // back into view and when the app returns to the foreground. The first focus is skipped,
  // because opening a table already loads it (Effect 1).
  const refreshRef = useRef(refreshTableOrders);
  refreshRef.current = refreshTableOrders;
  const isFocusedRef = useRef(false);
  const hasFocusedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      isFocusedRef.current = true;
      if (hasFocusedRef.current) {
        refreshRef.current().catch(() => {}); // a failure shows the error banner
      }
      hasFocusedRef.current = true;
      return () => {
        isFocusedRef.current = false;
      };
    }, [])
  );

  useEffect(() => {
    let lastState = AppState.currentState;
    const subscription = AppState.addEventListener('change', nextState => {
      const cameBack = lastState !== 'active' && nextState === 'active';
      lastState = nextState;
      if (cameBack && isFocusedRef.current) {
        refreshRef.current().catch(() => {});
      }
    });
    return () => subscription.remove();
  }, []);

  // 初始化日志（只运行一次）
  useEffect(() => {
    console.log('🎣 useDinerOrders hook initialized');
  }, []);

  // Effect 1: 加载表的订单（当表号改变时）
  useEffect(() => {
    if (!selectedTableNumber) {
      lastTableNumberRef.current = undefined;
      setTableOrders([]);
      return;
    }

    // 如果表号没有改变，不需要重新加载
    if (selectedTableNumber === lastTableNumberRef.current) {
      return;
    }

    console.log('🎣 Table number changed to:', selectedTableNumber);
    lastTableNumberRef.current = selectedTableNumber;
    setServingWaiter(null); // the last table's waiter must not show on this one

    (async () => {
      try {
        const activeOrders = await refreshTableOrders();
        console.log('📦 Table orders loaded:', {
          tableNumber: selectedTableNumber,
          activeOrdersCount: activeOrders.length,
          orders: activeOrders.map((o: any) => ({
            id: o.id,
            dinerId: o.dinerId,
            tabId: o.tabId,
          })),
        });
      } catch (error) {
        console.error('❌ Failed to load table orders:', error);
      }
    })();
  }, [selectedTableNumber, refreshTableOrders]);

  // Effect 1.5: 当 currentOrder 改变时，刷新 tableOrders（确保缓存最新）
  useEffect(() => {
    if (!selectedTableNumber || !currentOrder) {
      return;
    }

    console.log('🔄 currentOrder changed, refreshing tableOrders cache');
    
    // 刷新 tableOrders：添加新的 order 或更新现有的
    setTableOrders(prevOrders => {
      if (currentOrder.status === 'PAID') {
        return prevOrders.filter(o => o.id !== currentOrder.id);
      }

      const existingIndex = prevOrders.findIndex(o => o.id === currentOrder.id);
      if (existingIndex >= 0) {
        // 更新现有订单
        const updated = [...prevOrders];
        updated[existingIndex] = currentOrder;
        return updated;
      } else {
        // 添加新订单
        return [...prevOrders, currentOrder];
      }
    });
  }, [currentOrder, selectedTableNumber]);

  // Effect 2: 切换 diner 的订单（当 diner 改变且订单已加载时）
  useEffect(() => {
    if (!selectedDinerId || tableOrders.length === 0) {
      return;
    }

    const dinerIdStr = String(selectedDinerId);

    console.log('🔄 Diner changed to:', {
      selectedDinerId: dinerIdStr,
      currentOrderId: currentOrder?.id,
      currentOrderDinerId: String(currentOrder?.dinerId),
      availableDiners: tableOrders.map(o => ({ id: o.id, dinerId: o.dinerId })),
    });

    // 在 tableOrders 中找出对应 dinerId 的订单
    const dinerOrder = tableOrders.find(order => String(order.dinerId) === dinerIdStr);

    if (!dinerOrder) {
      console.warn('⚠️ No order found for dinerId:', dinerIdStr);
      return;
    }

    if (dinerOrder.id === currentOrder?.id) {
      console.log('✅ Order already matches current diner');
      return;
    }

    dispatch(setDinerInfo({
      dinerId: String(dinerOrder.dinerId),
      tabId: String(dinerOrder.tabId),
    }));
    dispatch(setDinerOrderId({
      dinerId: String(dinerOrder.dinerId),
      orderId: String(dinerOrder.id),
      tableNumber: String(selectedTableNumber),
    }));

    console.log('✅ Switching currentOrder to:', {
      orderId: dinerOrder.id,
      dinerId: dinerOrder.dinerId,
      tabId: dinerOrder.tabId,
    });
    dispatch(setCurrentOrder(dinerOrder));
  }, [selectedDinerId, selectedTableNumber, tableOrders, currentOrder?.id, currentOrder?.dinerId, dispatch]);

  const isTableLoaded = !!selectedTableNumber && loadedTableNumber === String(selectedTableNumber);

  return { isLoading, isTableLoaded, loadError, tableOrders, servingWaiter, refreshTableOrders };
}
