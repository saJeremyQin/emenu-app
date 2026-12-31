import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Hub } from 'aws-amplify/utils';
import { query as gqlQuery } from '../services/GraphQLService';
import { GET_RESTAURANT } from '../graphql/queries';

export interface PrinterSettings {
  host: string | null; // null = the owner hasn't set a printer
  port: number;
  paperWidth: number; // 58 or 80 (mm)
}

/** The signed-in waiter's restaurant, as getRestaurant returns it. */
export interface Restaurant {
  id: string;
  name: string;
  address?: string | null;
  logoUrl?: string | null;
  subscriptionPlan: 'FREE' | 'PRO';
  tableCount: number; // 8 on FREE; set by the owner in admin on PRO (8 or more)
  printer: PrinterSettings;
}

export const DEFAULT_PRINTER_PORT = 9100;

export interface PrinterTarget {
  host: string;
  port: number;
  paperWidth: 58 | 80;
}

/** Where to print, from the printer the owner set in admin; null when no printer is set. */
export function getPrinterTarget(printer: PrinterSettings | null | undefined): PrinterTarget | null {
  const host = printer?.host?.trim();
  if (!host) return null;
  return {
    host,
    port: Number(printer?.port) || DEFAULT_PRINTER_PORT,
    paperWidth: printer?.paperWidth === 58 ? 58 : 80,
  };
}

// Every restaurant has at least 8 tables (FREE always has 8), so a new install draws 8
// until the first load answers.
export const DEFAULT_TABLE_COUNT = 8;
const TABLE_COUNT_STORAGE_KEY = '@emenu/table_count';

// Each phone used to keep its own printer IP; the printer now comes from the restaurant.
AsyncStorage.removeItem('@emenu/printer_config').catch(() => {});

// One copy for the whole app, so the table screen and the receipt share a single fetch.
let cachedRestaurant: Restaurant | null = null;
let inFlight: Promise<Restaurant> | null = null;
// Goes up on every sign-out, so a request that was running then is thrown away.
let signOuts = 0;

async function loadRestaurant(): Promise<Restaurant> {
  const signOutsAtStart = signOuts;
  const response = await gqlQuery(GET_RESTAURANT);
  if (signOuts !== signOutsAtStart) {
    // The waiter signed out while this was loading: don't bring the old restaurant back.
    throw new Error('Signed out while loading the restaurant.');
  }
  const restaurant = (response as any)?.getRestaurant as Restaurant | null;
  if (!restaurant?.id) {
    throw new Error('Restaurant not found.');
  }
  cachedRestaurant = restaurant;
  // Kept on the device so the next app start draws the right number of tables at once.
  AsyncStorage.setItem(TABLE_COUNT_STORAGE_KEY, String(restaurant.tableCount)).catch(() => {});
  return restaurant;
}

/** Loads the restaurant from the server (one request at a time) and remembers it. */
export function fetchRestaurant(): Promise<Restaurant> {
  if (!inFlight) {
    const request = loadRestaurant();
    inFlight = request;
    // When it settles, let the next call start a new request, unless a newer one
    // (started after a sign-out) has already taken its place.
    request
      .finally(() => {
        if (inFlight === request) inFlight = null;
      })
      .catch(() => {}); // the caller handles the error; this chain only cleans up
  }
  return inFlight;
}

/** The remembered restaurant, or a fresh load the first time. */
export async function getRestaurant(): Promise<Restaurant> {
  return cachedRestaurant ?? fetchRestaurant();
}

// Another waiter, perhaps of another restaurant, may sign in next on this device.
Hub.listen('auth', ({ payload }) => {
  if (payload.event === 'signedOut') {
    signOuts += 1;
    cachedRestaurant = null;
    inFlight = null;
    AsyncStorage.removeItem(TABLE_COUNT_STORAGE_KEY).catch(() => {});
  }
});

/**
 * The restaurant for a screen. Loads it when the screen mounts and again whenever the app
 * comes back to the foreground; call refresh() to reload it, e.g. when the screen is focused,
 * so changes the owner makes in admin (like the number of tables) show without a restart.
 *
 * tableCount is always a number: the loaded count, else the count saved on the device from
 * the last load, else 8.
 */
export function useRestaurant() {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(cachedRestaurant);
  const [savedTableCount, setSavedTableCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(!cachedRestaurant);
  const [error, setError] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const loaded = await fetchRestaurant();
      if (!isMountedRef.current) return;
      setRestaurant(loaded);
      setError(null);
    } catch (e: any) {
      if (!isMountedRef.current) return;
      // Keep showing what we had; the next refresh tries again.
      console.warn('[Restaurant] Could not load the restaurant:', e);
      setError(e?.message || 'Could not load the restaurant.');
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    if (!cachedRestaurant) {
      AsyncStorage.getItem(TABLE_COUNT_STORAGE_KEY)
        .then(raw => {
          const count = Number(raw);
          if (isMountedRef.current && raw && Number.isInteger(count) && count > 0) {
            setSavedTableCount(count);
          }
        })
        .catch(() => {});
    }
    refresh();

    let appState = AppState.currentState;
    const subscription = AppState.addEventListener('change', next => {
      if (appState !== 'active' && next === 'active') {
        refresh();
      }
      appState = next;
    });
    return () => {
      isMountedRef.current = false;
      subscription.remove();
    };
  }, [refresh]);

  const tableCount = restaurant?.tableCount ?? savedTableCount ?? DEFAULT_TABLE_COUNT;

  return { restaurant, tableCount, loading, error, refresh };
}
