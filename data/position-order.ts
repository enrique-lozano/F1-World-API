/**
 * `positionOrder` of the results is not stored in the CSV files: it is deduced
 * from the order of the rows of each file. A row takes the next number, unless
 * it is tied with the row above:
 *
 * - both have the same finishing position in `positionText`, or
 * - both have the same `DNF`, `DSQ` or `NC` code and the same car number (a
 *   car shared by several drivers).
 */

/** Codes that two drivers of a shared car can have, being tied */
const sharedCarCodes = new Set(['DNF', 'DSQ', 'NC']);

export type OrderedResult = {
  positionText: string;
  driverNumber: number;
};

export function positionOrders(results: OrderedResult[]) {
  let order = 0;
  let lastPosition = 0;

  return results.map(({ positionText, driverNumber }, i) => {
    if (!positionText) {
      throw new Error(`Row ${i + 1} has no positionText`);
    }

    // A finishing position lower than one above it means the rows are unsorted
    if (/^\d+$/.test(positionText)) {
      if (Number(positionText) < lastPosition) {
        throw new Error(
          `Row ${i + 1} has position ${positionText} below position ${lastPosition}`
        );
      }
      lastPosition = Number(positionText);
    }

    const previous = results[i - 1];
    const isTied =
      previous?.positionText === positionText &&
      (/^\d+$/.test(positionText) ||
        (sharedCarCodes.has(positionText) &&
          previous.driverNumber === driverNumber));

    if (!isTied) order++;
    return order;
  });
}
