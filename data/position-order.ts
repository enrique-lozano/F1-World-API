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
  /** Only in race results */
  laps?: number | null;
};

export function positionOrders(results: OrderedResult[]) {
  let order = 0;
  let lastPosition = 0;

  const orders = results.map(({ positionText, driverNumber }, i) => {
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

  checkLaps(results, orders);
  return orders;
}

/** A classified, `DNF` or `NC` car can not have more laps than the one above */
function checkLaps(results: OrderedResult[], orders: number[]) {
  // The laps of a shared car are added up. NaN (unknown laps) never fails
  const cars: { group: string; laps: number }[] = [];
  results.forEach(({ positionText, laps }, i) => {
    const group = /^\d+$/.test(positionText) ? 'classified' : positionText;
    const car = (cars[orders[i]! - 1] ??= { group, laps: 0 });
    car.laps += laps ?? NaN;
  });

  cars.forEach(({ group, laps }, i) => {
    const above = cars[i - 1];
    if (
      above?.group === group &&
      ['classified', 'DNF', 'NC'].includes(group) &&
      laps > above.laps
    ) {
      throw new Error(
        `The car ${i + 1} has more laps than the one above (${laps} > ${above.laps})`
      );
    }
  });
}
