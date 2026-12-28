/**
 * The order of the rows of a results file is data (see `position-order.ts`), so
 * the import checks it against the rest of the columns.
 */

/** Codes of the drivers that did not start, in the order they are listed */
const nonStarterCodes = ['DNS', 'DNQ', 'DNPQ', 'EX', 'DNP', 'WD', 'DNA'];

export type CheckedResult = {
  entryId: string;
  positionText: string;
  laps: number | null;
  time: number | null;
};

/**
 * Returns what is wrong in the order of the results of a session, if anything.
 *
 * @param session abbreviation of the session: `R`, `SR`, `FP1`, `Q2`...
 * @param results rows of its file, in order
 * @param orders their `positionOrder`, so tied rows count as one car
 */
export function resultOrderProblems(
  session: string,
  results: CheckedResult[],
  orders: number[]
) {
  if (session === 'R' || session === 'SR') {
    return raceProblems(results, orders);
  }

  // The times of qualifying are not checked: with several days or deleted times, a slower time can be ahead
  return /^Q\d?$/.test(session) ? [] : timeProblems(results);
}

function raceProblems(results: CheckedResult[], orders: number[]) {
  const problems: string[] = [];

  let hasCode = false;
  let nonStarterRank = -1;
  for (const { entryId, positionText } of results) {
    const isPosition = /^\d+$/.test(positionText);
    if (isPosition && hasCode) {
      problems.push(`${entryId} has a position below a row without it`);
    }
    hasCode ||= !isPosition;

    const rank = nonStarterCodes.indexOf(positionText);
    if (nonStarterRank >= 0 && rank < nonStarterRank) {
      problems.push(
        `${entryId} (${positionText}) is below a ${nonStarterCodes[nonStarterRank]}`
      );
    }
    nonStarterRank = Math.max(nonStarterRank, rank);
  }

  // The laps of a car are the ones of all its drivers (the rows with the same order)
  const cars: { entryId: string; group: string; laps: number | null }[] = [];
  results.forEach(({ entryId, positionText, laps }, i) => {
    if (i > 0 && orders[i] === orders[i - 1]) {
      const car = cars[cars.length - 1]!;
      car.laps = car.laps === null || laps === null ? null : car.laps + laps;
    } else {
      const group = /^\d+$/.test(positionText) ? 'classified' : positionText;
      cars.push({ entryId, group, laps });
    }
  });

  for (let i = 1; i < cars.length; i++) {
    const [above, car] = [cars[i - 1]!, cars[i]!];
    if (
      car.group === above.group &&
      ['classified', 'DNF', 'NC'].includes(car.group) &&
      car.laps !== null &&
      above.laps !== null &&
      car.laps > above.laps
    ) {
      problems.push(
        `${car.entryId} is below ${above.entryId} with more laps (${car.laps} > ${above.laps})`
      );
    }
  }

  return problems;
}

/** In practice and in pre-qualifying, the rows are sorted by their best time */
function timeProblems(results: CheckedResult[]) {
  const problems: string[] = [];
  let slowest = 0;

  for (const { entryId, positionText, time } of results) {
    if (time === null || !/^\d+$/.test(positionText)) continue;
    if (time < slowest) {
      problems.push(`${entryId} is below a slower time`);
    }
    slowest = Math.max(slowest, time);
  }

  return problems;
}
