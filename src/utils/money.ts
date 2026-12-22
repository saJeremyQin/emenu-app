// Prices are stored in cents (integers). Menu prices in Australia include GST.

/** Formats cents as Australian dollars, e.g. 1295 -> "$12.95". */
export const formatMoney = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** The GST already included in a GST-inclusive total (1/11 of it), in cents. */
export const gstIncluded = (totalCents: number): number => Math.round(totalCents / 11);
