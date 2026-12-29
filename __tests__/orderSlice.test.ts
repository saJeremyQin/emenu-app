import reducer, {
  addDinerTab,
  addDraftItem,
  markDinerPaid,
  markTableChanged,
  Order,
  setCurrentOrder,
  setDinerInfo,
  setSelectedTable,
  syncTableTabs,
  tabLabel,
} from '../src/store/orderSlice';

// A table's tabs are rebuilt from its open orders on the server (syncTableTabs), so they
// survive an app restart and every device sends to the same order.

// An open order on table 5 as getTableStatus returns it; dishes = how many batches it has.
const order = (dinerId: string, tabId: string, tabName?: string | null, dishes = 1): Order => ({
  id: `order-${dinerId}`,
  restaurantId: 'r1',
  waiterId: 'w1',
  tableNumber: '5',
  dinerId,
  tabId,
  tabName,
  batches: Array.from({ length: dishes }, (_, i) => ({
    batchId: `b-${dinerId}-${i}`,
    tabId,
    dinerId,
    confirmedAt: '2026-12-27T09:00:00Z',
    items: [{ itemId: `i-${dinerId}-${i}`, dishId: 'd1', name: 'Dish', price: 1000, quantity: 1, status: 'CONFIRMED' }],
  })),
  totalConfirmedAmount: 1000 * dishes,
  status: 'PENDING',
  isFromCustomerScan: false,
  createdAt: '2026-12-27T09:00:00Z',
  updatedAt: '2026-12-27T09:00:00Z',
});

// What a device with nothing in memory has after opening table 5: one new local tab.
const freshTable = () => reducer(undefined, setSelectedTable('5'));

const tabsOf = (state: ReturnType<typeof freshTable>, tableNumber = '5') =>
  state.dinerTabs.filter(tab => tab.tableNumber === tableNumber);

describe('syncTableTabs', () => {
  it('restores every open tab after a restart, with the server tabIds', () => {
    const state = reducer(freshTable(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1'), order('2', 'tab-5-abc-2')],
    }));

    expect(tabsOf(state).map(t => [t.dinerId, t.tabId, t.orderId, t.checkoutState])).toEqual([
      ['0', 'tab-5-abc-0', 'order-0', 'payable'],
      ['1', 'tab-5-abc-1', 'order-1', 'payable'],
      ['2', 'tab-5-abc-2', 'order-2', 'payable'],
    ]);
    expect(tabsOf(state).map(tabLabel)).toEqual(['Bill 1', 'Bill 2', 'Bill 3']);
  });

  it('replaces the new local tabId of the first tab, so sending adds to the same order', () => {
    const before = freshTable();
    expect(before.selectedTabId).not.toBe('tab-5-abc-0');

    const state = reducer(before, syncTableTabs({ tableNumber: '5', orders: [order('0', 'tab-5-abc-0')] }));

    expect(tabsOf(state)).toHaveLength(1);
    expect(tabsOf(state)[0].tabId).toBe('tab-5-abc-0');
    expect(state.selectedTabId).toBe('tab-5-abc-0');
  });

  it('keeps names typed on this device and tabs not sent yet', () => {
    let state = freshTable();
    state = reducer(state, addDinerTab({ name: 'Bob' }));   // diner 1, sent before
    state = reducer(state, addDinerTab({ name: 'Alice' })); // diner 2, nothing sent yet
    const aliceTabId = tabsOf(state)[2].tabId;

    state = reducer(state, syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1')],
    }));

    expect(tabsOf(state).map(t => [t.dinerId, t.name])).toEqual([['0', ''], ['1', 'Bob'], ['2', 'Alice']]);
    expect(tabsOf(state)[2].tabId).toBe(aliceTabId);
    expect(tabsOf(state)[2].orderId).toBeUndefined();
  });

  it('restores the names saved on the server, which win over a local name', () => {
    let state = reducer(freshTable(), addDinerTab({ name: 'Robert' }));
    state = reducer(state, syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1', 'Bob'), order('2', 'tab-5-abc-2', 'Alice')],
    }));

    expect(tabsOf(state).map(tabLabel)).toEqual(['Bill 1', 'Bill 2 · Bob', 'Bill 3 · Alice']);
  });

  it('keeps a local name when the server has none yet', () => {
    let state = reducer(freshTable(), addDinerTab({ name: 'Bob' }));
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1', null)] }));

    expect(tabLabel(tabsOf(state)[1])).toBe('Bill 2 · Bob');
  });

  it('keeps tabs in diner order and leaves other tables alone', () => {
    let state = reducer(undefined, setSelectedTable('3'));
    state = reducer(state, setSelectedTable('5'));
    const table3 = tabsOf(state, '3');

    state = reducer(state, syncTableTabs({
      tableNumber: '5',
      orders: [order('10', 'tab-5-abc-10'), order('2', 'tab-5-abc-2')],
    }));

    expect(tabsOf(state).map(t => t.dinerId)).toEqual(['0', '2', '10']);
    expect(tabsOf(state, '3')).toEqual(table3);
  });

  it('updates the selected tabId when the selected diner was restored', () => {
    let state = reducer(freshTable(), syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1')] }));
    state = reducer(state, setDinerInfo({ dinerId: '1', tabId: 'stale' }));
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1')] }));

    expect(state.selectedTabId).toBe('tab-5-abc-1');
  });
});

describe('addDinerTab', () => {
  it('makes the name optional and cuts it to 20 characters', () => {
    let state = reducer(freshTable(), addDinerTab({ name: '   ' }));
    state = reducer(state, addDinerTab({ name: '  Bartholomew Montgomery  ' }));

    expect(tabsOf(state).map(t => t.name)).toEqual(['', '', 'Bartholomew Montgome']);
    expect(tabsOf(state).map(tabLabel)).toEqual(['Bill 1', 'Bill 2', 'Bill 3 · Bartholomew Montgome']);
  });

  it('uses the next id after the highest, so a gap left by a paid diner is not reused', () => {
    // Diner 1 paid on another device, so only diners 0 and 2 are open.
    let state = reducer(freshTable(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('2', 'tab-5-abc-2')],
    }));
    state = reducer(state, addDinerTab({ name: 'Carol' }));

    expect(tabsOf(state).map(t => t.dinerId)).toEqual(['0', '2', '3']);
    // A new time part, never the seating's, so it can't be a paid bill's tabId
    expect(tabsOf(state)[2].tabId).toMatch(/^tab-5-[0-9a-z]+-3$/);
    expect(tabsOf(state)[2].tabId).not.toBe('tab-5-abc-3');
  });
});

describe('tabLabel', () => {
  it('numbers from the default tab and adds the name when there is one', () => {
    expect(tabLabel({ dinerId: '0', name: '' })).toBe('Bill 1');
    expect(tabLabel({ dinerId: '1', name: 'Bob' })).toBe('Bill 2 · Bob');
    expect(tabLabel({ dinerId: '9', name: '' })).toBe('Bill 10');
  });
});

describe('syncTableTabs: the server replaces this device\'s copy', () => {
  it('shows a dish another device added: the cache and the order on screen are replaced', () => {
    // The iPad opened table 5 when Bob's bill had 1 dish...
    let state = reducer(freshTable(), syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1', 'Bob', 1)] }));
    state = reducer(state, setDinerInfo({ dinerId: '1', tabId: 'tab-5-abc-1' }));
    state = reducer(state, setCurrentOrder(state.allActiveOrders['5']['1']));
    // ...the simulator added a second dish, and the iPad loads the table again.
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1', 'Bob', 2)] }));

    expect(state.allActiveOrders['5']['1'].batches).toHaveLength(2);
    expect(state.currentOrder?.batches).toHaveLength(2);
  });

  it('removes a sent bill that was paid on another device, and keeps unsent bills', () => {
    let state = reducer(freshTable(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1', 'Bob')],
    }));
    state = reducer(state, addDinerTab({ name: 'Alice' })); // Bill 3, not sent
    state = reducer(state, setDinerInfo({ dinerId: '1', tabId: 'tab-5-abc-1' }));
    state = reducer(state, setCurrentOrder(state.allActiveOrders['5']['1']));

    // Bob paid on the other device: only Bill 1 is still open.
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('0', 'tab-5-abc-0')] }));

    expect(tabsOf(state).map(tabLabel)).toEqual(['Bill 1', 'Bill 3 · Alice']);
    expect(Object.keys(state.allActiveOrders['5'])).toEqual(['0']);
    expect(state.currentOrder).toBeNull();
    expect([state.selectedDinerId, state.selectedTabId]).toEqual(['0', 'tab-5-abc-0']);
  });

  it('starts the table again as Bill 1 with a new tabId when every sent bill is closed', () => {
    let state = reducer(freshTable(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1')],
    }));
    // Closed at the cutover (or paid on another device): nothing is open.
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [] }));

    expect(tabsOf(state)).toHaveLength(1);
    expect(tabsOf(state)[0].dinerId).toBe('0');
    expect(tabsOf(state)[0].orderId).toBeUndefined();
    expect(tabsOf(state)[0].tabId).not.toBe('tab-5-abc-0');
    expect(state.selectedTabId).toBe(tabsOf(state)[0].tabId);
    expect(state.allActiveOrders['5']).toBeUndefined();
  });

  it('keeps unsent items', () => {
    let state = reducer(freshTable(), addDraftItem({ dishId: 'd1', name: 'Dish', price: 1000, quantity: 1, tableNumber: '5', dinerId: '0' }));
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('1', 'tab-5-abc-1')] }));

    expect(state.draftItems).toHaveLength(1);
  });

  it('ignores a load that started before this device changed the table', () => {
    let state = reducer(freshTable(), syncTableTabs({ tableNumber: '5', orders: [order('0', 'tab-5-abc-0')] }));
    const startSeq = state.tableChangeSeq['5'] ?? 0; // a load starts...
    // ...this device sends Bill 2's first dish...
    state = reducer(state, addDinerTab({ name: '' }));
    state = reducer(state, markTableChanged('5'));
    const sent = order('1', 'tab-5-abc-1');
    state = reducer(state, setCurrentOrder(sent));
    // ...and then the load's answer arrives, read before the send: it has no Bill 2.
    state = reducer(state, syncTableTabs({ tableNumber: '5', orders: [order('0', 'tab-5-abc-0')], changeSeq: startSeq }));

    expect(Object.keys(state.allActiveOrders['5']).sort()).toEqual(['0', '1']);
    expect(state.currentOrder?.id).toBe('order-1');
  });
});

describe('paying a bill on this device', () => {
  // Bills 1-3 sent; Bill 3 (diner 2) is then paid here.
  const paidBill3 = () => {
    let state = reducer(freshTable(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1'), order('2', 'tab-5-abc-2')],
    }));
    state = reducer(state, setDinerInfo({ dinerId: '2', tabId: 'tab-5-abc-2' }));
    state = reducer(state, markTableChanged('5'));
    return reducer(state, markDinerPaid({ tableNumber: '5', dinerId: '2' }));
  };

  it('marks the bill paid and keeps its orderId', () => {
    const bill3 = tabsOf(paidBill3())[2];
    expect(bill3.checkoutState).toBe('paid');
    expect(bill3.orderId).toBe('order-2');
  });

  it('removes the paid bill at the next load, as on other devices', () => {
    const state = reducer(paidBill3(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1')],
      changeSeq: 1,
    }));

    expect(tabsOf(state).map(t => t.dinerId)).toEqual(['0', '1']);
    expect(state.selectedDinerId).toBe('0');
  });

  it('gives the next bill a higher number and a new tabId, never the paid one', () => {
    let state = reducer(paidBill3(), syncTableTabs({
      tableNumber: '5',
      orders: [order('0', 'tab-5-abc-0'), order('1', 'tab-5-abc-1')],
      changeSeq: 1,
    }));
    state = reducer(state, addDinerTab({ name: '' }));

    const added = tabsOf(state)[2];
    expect(tabLabel(added)).toBe('Bill 4');
    expect(added.tabId).not.toBe('tab-5-abc-2');
    expect(added.tabId).not.toBe('tab-5-abc-3');
  });

  it('starts again from Bill 1 when every bill is closed', () => {
    let state = reducer(paidBill3(), syncTableTabs({ tableNumber: '5', orders: [], changeSeq: 1 }));
    state = reducer(state, addDinerTab({ name: '' }));

    expect(tabsOf(state).map(tabLabel)).toEqual(['Bill 1', 'Bill 2']);
  });
});

describe('setSelectedTable', () => {
  it('keeps unsent items of every table when switching tables', () => {
    const draft = (tableNumber: string, dishId: string) => ({
      tableNumber, dinerId: '0', dishId, name: 'Dish', price: 1000, quantity: 1,
    });
    let state = reducer(undefined, setSelectedTable('4'));
    state = reducer(state, addDraftItem(draft('4', 'd1')));
    state = reducer(state, setSelectedTable('7'));
    state = reducer(state, addDraftItem(draft('7', 'd2')));
    state = reducer(state, setSelectedTable('4'));

    expect(state.draftItems.map(i => [i.tableNumber, i.dishId])).toEqual([['4', 'd1'], ['7', 'd2']]);
  });
});
