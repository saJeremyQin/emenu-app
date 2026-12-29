import { createSlice, PayloadAction } from '@reduxjs/toolkit';

export interface OrderItem {
  itemId: string;
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  notes?: string;
  status: 'ORDERED' | 'CONFIRMED' | 'CANCELLED';
  confirmedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
}

export interface OrderBatch {
  batchId: string;
  items: OrderItem[];
  confirmedAt: string;
  tabId: string; // Associate batch with specific diner
  dinerId: string; // Store diner ID for filtering
}

export interface Order {
  id: string;
  restaurantId: string;
  waiterId: string;
  tableNumber: string;
  dinerId: string;
  tabId: string;
  tabName?: string | null; // optional name typed for the tab, saved by its first send
  batches: OrderBatch[];
  totalConfirmedAmount: number;
  paidAmount?: number;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  isFromCustomerScan: boolean;
  scannedAt?: string;
  paidAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DraftItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  notes?: string;
  tableNumber: string; // Draft items belong to one table...
  dinerId: string; // ...and one diner at that table
}

type DraftKey = { tableNumber: string; dinerId: string; dishId: string };

const isSameDraft = (item: DraftItem, key: DraftKey) =>
  item.tableNumber === key.tableNumber &&
  item.dinerId === key.dinerId &&
  item.dishId === key.dishId;

export interface DinerTab {
  dinerId: string;
  tabId: string;
  name: string; // optional name typed by the waiter ('Bob'), '' when none; see tabLabel
  tableNumber: string; // Associate diner with specific table
  orderId?: string; // Active backend order id for this diner in current table session
  // paid: paid on this device; the bill stays until the next load of the table removes it,
  // and nothing more can be sent to it (its tabId belongs to the paid order).
  checkoutState?: 'editing' | 'sending' | 'payable' | 'paid';
}

// Per-table active orders used as an across-navigation cache so right-panel
// items survive switching between tables.
interface ActiveOrdersCache {
  [tableNumber: string]: {
    [dinerId: string]: Order;
  };
}

interface OrderState {
  currentOrder: Order | null;
  allActiveOrders: ActiveOrdersCache;
  draftItems: DraftItem[];
  dinerTabs: DinerTab[];
  isLoading: boolean;
  error: string | null;
  selectedTableNumber: string | null;
  selectedDinerId: string;
  selectedTabId: string;
  // Raised each time this device changes a table on the server (send, cancel, pay).
  // A load of the table that started before the latest change is out of date.
  tableChangeSeq: { [tableNumber: string]: number };
  // Highest dinerId used at each table this seating, paid bills included, so Add Bill
  // never gives a new bill the number of one that was paid and left.
  lastDinerIdByTable: { [tableNumber: string]: number };
}

const initialState: OrderState = {
  currentOrder: null,
  allActiveOrders: {},
  draftItems: [],
  dinerTabs: [],
  isLoading: false,
  error: null,
  selectedTableNumber: null,
  selectedDinerId: '0',
  selectedTabId: 'tab-0',
  tableChangeSeq: {},
  lastDinerIdByTable: {},
};

function createSessionTabPrefix(tableNumber: string): string {
  const token = Date.now().toString(36);
  return `tab-${tableNumber}-${token}`;
}

// The first tab of a table opened with no open orders: Bill 1, with a new session tabId.
// The tabId is new for each seating because the orders' unique index covers paid orders too.
function newDefaultTab(tableNumber: string): DinerTab {
  return {
    dinerId: '0',
    tabId: `${createSessionTabPrefix(tableNumber)}-0`,
    name: '',
    tableNumber,
    orderId: undefined,
    checkoutState: 'editing',
  };
}

// Diner ids are "0", "1", "2"...; sort them as numbers so "10" comes after "9".
const byDinerId = (a: DinerTab, b: DinerTab) =>
  Number(a.dinerId) - Number(b.dinerId) || a.dinerId.localeCompare(b.dinerId);

// Same limit as the backend's tabName.
export const TAB_NAME_MAX_LENGTH = 20;

// What a tab is called everywhere: numbered from the default tab (Bill 1, Bill 2...), with
// the typed name when there is one ("Bill 2 · Bob"). The number is dinerId + 1, so it never
// shifts when another bill pays and leaves.
export function tabLabel(tab: Pick<DinerTab, 'dinerId' | 'name'>): string {
  const label = `Bill ${Number(tab.dinerId) + 1}`;
  return tab.name ? `${label} · ${tab.name}` : label;
}

const orderSlice = createSlice({
  name: 'order',
  initialState,
  reducers: {
    // 设置当前订单（同步写入 allActiveOrders 跨桌缓存）
    setCurrentOrder: (state, action: PayloadAction<Order>) => {
      state.currentOrder = action.payload;
      state.error = null;
      const o = action.payload;
      if (o.tableNumber && o.dinerId !== undefined && o.dinerId !== null) {
        const tNum = String(o.tableNumber);
        const dId = String(o.dinerId);
        if (o.status === 'PAID' || o.status === 'CANCELLED') {
          if (state.allActiveOrders[tNum]) {
            delete state.allActiveOrders[tNum][dId];
            if (Object.keys(state.allActiveOrders[tNum]).length === 0) {
              delete state.allActiveOrders[tNum];
            }
          }
        } else {
          if (!state.allActiveOrders[tNum]) {
            state.allActiveOrders[tNum] = {};
          }
          state.allActiveOrders[tNum][dId] = o;
        }
      }
    },

    // 清空当前订单
    clearCurrentOrder: (state) => {
      state.currentOrder = null;
      state.draftItems = [];
      state.error = null;
    },

    // 结束本次 dining session（整桌结账完成后）
    completeDiningSession: (state) => {
      const currentTableNumber = state.selectedTableNumber;

      if (currentTableNumber) {
        state.dinerTabs = state.dinerTabs.filter(
          tab => tab.tableNumber !== currentTableNumber
        );
        delete state.allActiveOrders[currentTableNumber];
        delete state.lastDinerIdByTable[currentTableNumber];
      }

      state.currentOrder = null;
      // Only this table's unsent items go; other tables keep theirs.
      state.draftItems = currentTableNumber
        ? state.draftItems.filter(item => item.tableNumber !== currentTableNumber)
        : state.draftItems;
      state.error = null;
      state.selectedTableNumber = null;
      state.selectedDinerId = '0';
      state.selectedTabId = 'tab-0';
    },

    // 添加菜品到草稿
    addDraftItem: (state, action: PayloadAction<DraftItem>) => {
      const existingIndex = state.draftItems.findIndex(item => isSameDraft(item, action.payload));

      if (existingIndex >= 0) {
        // 如果菜品已存在于当前diner，增加数量
        state.draftItems[existingIndex].quantity += action.payload.quantity;
      } else {
        // 新增菜品
        state.draftItems.push(action.payload);
      }
    },

    // 更新草稿菜品数量
    updateDraftItemQuantity: (
      state,
      action: PayloadAction<DraftKey & { quantity: number }>
    ) => {
      const item = state.draftItems.find(i => isSameDraft(i, action.payload));
      if (item) {
        item.quantity = Math.max(0, action.payload.quantity);
        if (item.quantity === 0) {
          state.draftItems = state.draftItems.filter(i => !isSameDraft(i, action.payload));
        }
      }
    },

    // 更新草稿菜品备注
    updateDraftItemNotes: (
      state,
      action: PayloadAction<DraftKey & { notes: string }>
    ) => {
      const item = state.draftItems.find(i => isSameDraft(i, action.payload));
      if (item) {
        item.notes = action.payload.notes;
      }
    },

    // 删除草稿菜品
    removeDraftItem: (state, action: PayloadAction<DraftKey>) => {
      state.draftItems = state.draftItems.filter(i => !isSameDraft(i, action.payload));
    },

    // Clear one diner's unsent items at one table
    clearDraftItems: (state, action: PayloadAction<{ tableNumber: string; dinerId: string }>) => {
      // Called after that diner's send succeeds
      const { tableNumber, dinerId } = action.payload;
      state.draftItems = state.draftItems.filter(
        item => !(item.tableNumber === tableNumber && item.dinerId === dinerId)
      );
    },

    // 设置选中的桌号
    setSelectedTable: (state, action: PayloadAction<string>) => {
      const tableNumber = action.payload;
      state.selectedTableNumber = tableNumber;
      // Restore the cached order for this table so right-panel shows items
      // immediately while the background refresh catches up.
      const tableCache = state.allActiveOrders[tableNumber];
      const defaultDinerOrder = tableCache ? (tableCache['0'] || Object.values(tableCache)[0] || null) : null;
      state.currentOrder = defaultDinerOrder;
      state.error = null;
      
      // Get existing diners for this table
      const tableDiners = state.dinerTabs.filter(tab => tab.tableNumber === tableNumber);
      
      if (tableDiners.length === 0) {
        // First time opening this table: add default diner
        const defaultTab = newDefaultTab(tableNumber);
        state.dinerTabs.push(defaultTab);
        state.selectedDinerId = '0';
        state.selectedTabId = defaultTab.tabId;
      } else {
        // Table already has diners: restore to first/default diner
        const defaultTab = tableDiners.find(tab => tab.dinerId === '0') || tableDiners[0];
        state.selectedDinerId = defaultTab.dinerId;
        state.selectedTabId = defaultTab.tabId;
      }
      // Unsent items stay, on every table: a waiter may switch tables before sending.
      // They go when they are sent (clearDraftItems) or the table finishes (completeDiningSession).
    },

    // 设置分餐信息
    setDinerInfo: (
      state,
      action: PayloadAction<{ dinerId: string; tabId: string }>
    ) => {
      state.selectedDinerId = action.payload.dinerId;
      state.selectedTabId = action.payload.tabId;
    },

    // Make this device's copy of a table match its open orders on the server: tabs, the
    // cached orders and the order on screen. Tabs live only in memory, so without this
    // they vanish after an app restart, and another device's changes never show.
    // - Each open order's tab is created or updated with the server's tabId: the backend
    //   finds an order by table, dinerId and tabId, so a new tabId would start a second
    //   order for the same diner. The server's tab name wins.
    // - A tab that was sent (it has an orderId) but whose order is no longer open was paid
    //   on another device or closed at the cutover, so it goes; sending to its old tabId
    //   would fail on the unique index. If no tab is left, the table starts again as Bill 1.
    // - Tabs added on this device and not sent yet stay, and so do unsent items.
    // changeSeq is tableChangeSeq when the load started; if this device changed the table
    // since, the load is out of date and is ignored.
    syncTableTabs: (
      state,
      action: PayloadAction<{ tableNumber: string; orders: Order[]; changeSeq?: number }>
    ) => {
      const { tableNumber, orders, changeSeq = 0 } = action.payload;
      if ((state.tableChangeSeq[tableNumber] ?? 0) !== changeSeq) {
        return;
      }

      const openOrders = orders.filter(order => order?.id && order.dinerId != null && order.tabId);
      const openByDiner = new Map(openOrders.map(order => [String(order.dinerId), order]));

      openOrders.forEach(order => {
        const dinerId = String(order.dinerId);
        const serverName = order.tabName ? String(order.tabName) : '';
        const tab = state.dinerTabs.find(
          t => t.tableNumber === tableNumber && t.dinerId === dinerId
        );
        if (tab) {
          tab.tabId = String(order.tabId);
          tab.orderId = String(order.id);
          tab.checkoutState = 'payable';
          if (serverName) {
            tab.name = serverName;
          }
        } else {
          state.dinerTabs.push({
            dinerId,
            tabId: String(order.tabId),
            name: serverName,
            tableNumber,
            orderId: String(order.id),
            checkoutState: 'payable',
          });
        }
      });

      // Sent tabs whose order is no longer open
      state.dinerTabs = state.dinerTabs.filter(
        t => !(t.tableNumber === tableNumber && t.orderId && !openByDiner.has(t.dinerId))
      );
      if (!state.dinerTabs.some(t => t.tableNumber === tableNumber)) {
        // Every bill is closed: the next party starts again at Bill 1.
        state.dinerTabs.push(newDefaultTab(tableNumber));
        delete state.lastDinerIdByTable[tableNumber];
      }

      // Restored tabs were appended; keep this table's tabs in diner order.
      const tableTabs = state.dinerTabs.filter(t => t.tableNumber === tableNumber).sort(byDinerId);
      state.dinerTabs = [
        ...state.dinerTabs.filter(t => t.tableNumber !== tableNumber),
        ...tableTabs,
      ];
      state.lastDinerIdByTable[tableNumber] = tableTabs.reduce(
        (max, t) => Math.max(max, Number(t.dinerId) || 0),
        state.lastDinerIdByTable[tableNumber] ?? 0
      );

      // The server's orders replace the cached ones, which the screen shows first.
      if (openOrders.length > 0) {
        state.allActiveOrders[tableNumber] = Object.fromEntries(
          openOrders.map(order => [String(order.dinerId), order])
        );
      } else {
        delete state.allActiveOrders[tableNumber];
      }
      if (state.currentOrder && String(state.currentOrder.tableNumber) === tableNumber) {
        state.currentOrder = openByDiner.get(String(state.currentOrder.dinerId)) ?? null;
      }

      // Keep the selected bill if it is still there (its tabId may be new), else Bill 1
      // or the first bill left.
      if (state.selectedTableNumber === tableNumber) {
        const selected =
          tableTabs.find(t => t.dinerId === String(state.selectedDinerId)) ||
          tableTabs.find(t => t.dinerId === '0') ||
          tableTabs[0];
        state.selectedDinerId = selected.dinerId;
        state.selectedTabId = selected.tabId;
      }
    },

    // This device changed a table on the server (send, cancel, pay): loads of the table
    // that started before now are out of date.
    markTableChanged: (state, action: PayloadAction<string>) => {
      const tableNumber = String(action.payload);
      state.tableChangeSeq[tableNumber] = (state.tableChangeSeq[tableNumber] ?? 0) + 1;
    },

    // 记录某个 diner 当前活跃订单 id（用于 mark paid 直接命中）
    setDinerOrderId: (
      state,
      action: PayloadAction<{
        dinerId: string;
        orderId?: string | null;
        tableNumber?: string;
      }>
    ) => {
      const targetTable = action.payload.tableNumber || state.selectedTableNumber;
      if (!targetTable) return;

      const tab = state.dinerTabs.find(
        t => t.tableNumber === targetTable && String(t.dinerId) === String(action.payload.dinerId)
      );
      if (!tab) return;

      tab.orderId = action.payload.orderId || undefined;
      tab.checkoutState = tab.orderId ? 'payable' : 'editing';
    },

    // Paid on this device. The orderId stays, so the next load of the table, which no longer
    // lists the order as open, removes the bill (see syncTableTabs).
    markDinerPaid: (state, action: PayloadAction<{ tableNumber: string; dinerId: string }>) => {
      const tab = state.dinerTabs.find(
        t => t.tableNumber === action.payload.tableNumber && t.dinerId === action.payload.dinerId
      );
      if (tab) {
        tab.checkoutState = 'paid';
      }
    },

    // 设置某个 diner 的结账状态机（editing -> sending -> payable）
    setDinerCheckoutState: (
      state,
      action: PayloadAction<{
        dinerId: string;
        checkoutState: 'editing' | 'sending' | 'payable' | 'paid';
        tableNumber?: string;
      }>
    ) => {
      const targetTable = action.payload.tableNumber || state.selectedTableNumber;
      if (!targetTable) return;

      const tab = state.dinerTabs.find(
        t => t.tableNumber === targetTable && String(t.dinerId) === String(action.payload.dinerId)
      );
      if (!tab) return;

      tab.checkoutState = action.payload.checkoutState;
    },

    // 清空整桌 diner 的订单引用（避免跨会话复用）
    clearDinerOrderIdsForTable: (state, action: PayloadAction<string | undefined>) => {
      const targetTable = action.payload || state.selectedTableNumber;
      if (!targetTable) return;

      state.dinerTabs.forEach(tab => {
        if (tab.tableNumber === targetTable) {
          tab.orderId = undefined;
          tab.checkoutState = 'editing';
        }
      });
    },

    // 添加新的分餐（diner）
    addDinerTab: (
      state,
      action: PayloadAction<{ name: string }>
    ) => {
      if (!state.selectedTableNumber) return;
      // Count diners for current table only
      const tableNumber = state.selectedTableNumber;
      const tableDiners = state.dinerTabs.filter(tab => tab.tableNumber === tableNumber);
      // One more than the highest id used this seating, not the count: tabs can have gaps
      // (e.g. 0 and 2 after diner 1 paid), and a paid bill's number isn't given out again.
      const lastDinerId = tableDiners.reduce(
        (max, tab) => Math.max(max, Number(tab.dinerId) || 0),
        state.lastDinerIdByTable[tableNumber] ?? -1
      );
      const nextDinerId = String(lastDinerId + 1);
      state.lastDinerIdByTable[tableNumber] = lastDinerId + 1;
      const newTab: DinerTab = {
        dinerId: nextDinerId,
        // A new time part every time: after a restart or on another device this device may
        // not know a paid bill's number, and reusing its tabId would hit the unique index.
        tabId: `${createSessionTabPrefix(tableNumber)}-${nextDinerId}`,
        // The name is optional: without one the tab is just "Bill N".
        name: action.payload.name.trim().slice(0, TAB_NAME_MAX_LENGTH).trim(),
        tableNumber,
        orderId: undefined,
        checkoutState: 'editing',
      };
      state.dinerTabs.push(newTab);
      // 自动切换到新的 diner
      state.selectedDinerId = nextDinerId;
      state.selectedTabId = newTab.tabId;
    },

    // 移除分餐（不能移除 diner-0）
    removeDinerTab: (
      state,
      action: PayloadAction<string> // dinerId
    ) => {
      if (action.payload === '0') {
        console.warn('Cannot remove default diner (diner-0)');
        return;
      }
      state.dinerTabs = state.dinerTabs.filter(
        tab => !(tab.dinerId === action.payload && tab.tableNumber === state.selectedTableNumber)
      );
      // 如果删除的是当前选中的 diner，切换回 diner-0
      if (state.selectedDinerId === action.payload) {
        state.selectedDinerId = '0';
        state.selectedTabId = state.selectedTableNumber ? `tab-${state.selectedTableNumber}-0` : 'tab-0';
      }
    },

    // 重置分餐（删除当前表的所有 diner，只保留其他表的）
    resetDinerTabs: (state) => {
      if (state.selectedTableNumber) {
        state.dinerTabs = state.dinerTabs.filter(
          tab => tab.tableNumber !== state.selectedTableNumber
        );
      }
      state.selectedDinerId = '0';
      state.selectedTabId = state.selectedTableNumber ? `tab-${state.selectedTableNumber}-0` : 'tab-0';
    },

    // 设置加载状态
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.isLoading = action.payload;
    },

    // 设置错误
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },

    // 更新订单总金额
    updateOrderTotal: (state, action: PayloadAction<number>) => {
      if (state.currentOrder) {
        state.currentOrder.totalConfirmedAmount = action.payload;
      }
    },

    // 更新订单状态
    updateOrderStatus: (
      state,
      action: PayloadAction<'PENDING' | 'PAID' | 'CANCELLED'>
    ) => {
      if (state.currentOrder) {
        state.currentOrder.status = action.payload;
      }
    },

    // 添加batch到订单
    addBatchToOrder: (state, action: PayloadAction<OrderBatch>) => {
      if (state.currentOrder) {
        state.currentOrder.batches.push(action.payload);
      }
    },

    // 从订单中删除item
    removeItemFromOrder: (state, action: PayloadAction<string>) => {
      if (state.currentOrder) {
        state.currentOrder.batches = state.currentOrder.batches
          .map(batch => ({
            ...batch,
            items: batch.items.filter(item => item.itemId !== action.payload),
          }))
          .filter(batch => batch.items.length > 0);
      }
    },

    // 更新item状态
    updateItemStatus: (
      state,
      action: PayloadAction<{
        itemId: string;
        status: 'ORDERED' | 'CONFIRMED' | 'CANCELLED';
        cancelReason?: string;
      }>
    ) => {
      if (state.currentOrder) {
        state.currentOrder.batches.forEach(batch => {
          const item = batch.items.find(i => i.itemId === action.payload.itemId);
          if (item) {
            item.status = action.payload.status;
            if (action.payload.status === 'CANCELLED') {
              item.cancelledAt = new Date().toISOString();
              item.cancelReason = action.payload.cancelReason;
            } else if (action.payload.status === 'CONFIRMED') {
              item.confirmedAt = new Date().toISOString();
            }
          }
        });
      }
    },
  },
});

export const {
  setCurrentOrder,
  clearCurrentOrder,
  completeDiningSession,
  addDraftItem,
  updateDraftItemQuantity,
  updateDraftItemNotes,
  removeDraftItem,
  clearDraftItems,
  setSelectedTable,
  setDinerInfo,
  syncTableTabs,
  markTableChanged,
  setDinerOrderId,
  markDinerPaid,
  setDinerCheckoutState,
  clearDinerOrderIdsForTable,
  addDinerTab,
  removeDinerTab,
  resetDinerTabs,
  setLoading,
  setError,
  updateOrderTotal,
  updateOrderStatus,
  addBatchToOrder,
  removeItemFromOrder,
  updateItemStatus,
} = orderSlice.actions;

export default orderSlice.reducer;
