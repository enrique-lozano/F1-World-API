/** Blocks of rounds in which only the best results count */
export type BestResults = {
  fromRound: number;
  toRound: number;
  best: number;
}[];

/**
 * Parses the `bestResults` of a championship: `11` (the best 11 of the season)
 * or `5 of 1-6 + 4 of 7-11` (the best 5 of the rounds 1 to 6, and the best 4 of
 * the rounds 7 to 11). `lastRound` is the `toRound` of a plain number.
 */
export function parseBestResults(
  text: string | null,
  lastRound = 99
): BestResults | null {
  if (!text) return null;
  if (/^[1-9][0-9]*$/.test(text)) {
    return [{ fromRound: 1, toRound: lastRound, best: Number(text) }];
  }
  return text.split(' + ').map((block) => {
    const m = /^([1-9][0-9]*) of ([1-9][0-9]*)-([1-9][0-9]*)$/.exec(block);
    if (!m || Number(m[2]) > Number(m[3])) {
      throw new Error(
        `Invalid bestResults "${text}": it must be like "11" or "5 of 1-6 + 4 of 7-11"`
      );
    }
    return {
      fromRound: Number(m[2]),
      toRound: Number(m[3]),
      best: Number(m[1])
    };
  });
}
