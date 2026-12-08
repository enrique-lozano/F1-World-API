/**
 * Career statistics of a driver or a constructor. Only the main races (session `R`) are taken into account, except for the points.
 */
export interface CareerStats {
  /** Number of race entries: races (session `R`) with at least one result that is a position or a code with `raceEntry` = 1 in `/result-statuses` (it includes `DNS`, `DNQ`, `DNPQ`, `EX` and `DNP`, but not `WD` and `DNA`) */
  races: number;

  /** Number of races (session `R`) started: with at least one result that is a position or a code with `started` = 1 in `/result-statuses` (`DNF`, `NC`, `DSQ`) */
  starts: number;

  /** Number of races (session `R`) won, that is, with a result in the first position (`positionText` = `1`). Sprint races are not counted */
  wins: number;

  /** Number of podium positions (`positionText` = `1`, `2` or `3`) obtained in the races (session `R`). A disqualified result is not a podium. For the constructors, each podium position of its cars counts */
  podiums: number;

  /** Number of races (session `R`) started from the first position of the grid (`gridPosition` = `1` in the race results). This is the pole position in almost all the races, but it may differ from the qualifying result if there were grid penalties */
  poles: number;

  /** Number of races (session `R`) in which the fastest lap of the race was set (`time` of the lap equal to the minimum of the session). Only available for the races with lap times (from 1996 onwards) */
  fastestLaps: number;

  /** Sum of the points of all the race results (main races and sprint races), including the results that were dropped from the championship. For the constructors this is the sum of the points of its drivers, which is not the same as the points of the constructors' championship */
  points: number;
}

export interface ConstructorCareerStats extends CareerStats {
  /** Number of Constructors' Championships won, that is, seasons in which a car of the constructor (with any engine) finished in the first position of the calculated standings (see `/championships/{season}/constructors`). Only available from 1958 */
  championships: number;
}

export interface DriverCareerStats extends CareerStats {
  /** Number of drivers' world championships won, that is, seasons that the driver finished in the first position of the standings (see `/championships/{season}/drivers`). A season still in progress is counted if the driver leads it */
  championships: number;
}

/** What an entrant or a constructor did in one season. Only the main races (session `R`) are taken into account, except for the points */
export interface SeasonStats {
  season: number;

  /** Races of the season with a race entry (see `CareerStats.races`) */
  races: number;

  /** Races of the season started (see `CareerStats.starts`) */
  starts: number;

  /** Races of the season won */
  wins: number;

  /** Podium positions obtained in the season's races. A race counts at most 3 times */
  podiums: number;

  /** Races of the season started from the first position of the grid */
  poles: number;

  /** Races of the season in which two of its cars finished first and second ("1-2" finishes) */
  oneTwos: number;

  /** Sum of the points of all the race results of the season, including the results dropped from the championship */
  points: number;

  /** How many results of the season's races were at each classified position: index 0 is the number of first places, index 1 of second places... up to the 20th. Lets any scoring system be applied to seasons of different eras */
  positionCounts: number[];

  /** Most points that two cars could score in the season under its rules: the points of the first and second places of every race and sprint (the point for the fastest lap is not counted) */
  maxPoints: number;

  /** Most points that one car could score in the season under its rules: the points of the winner of every race and sprint (the point for the fastest lap is not counted) */
  maxPointsPerCar: number;

  /** Average over the races of the season of how much slower (in %) its best qualifying lap was than the pole position. `null` if there are no qualifying times */
  qualifyingGap: number | null;
}

/** A Constructors' Championship won by an entrant (with its own constructor) or by a constructor, with how it was decided. See `/championships/{season}/constructors` for the rules of the calculated standings */
export interface ConstructorsTitle {
  season: number;

  /** Points of the champion in the calculated standings */
  points: number;

  /** Races in the season counted for the Constructors' Championship */
  rounds: number;

  /** The second placed constructor. `null` if there was only one */
  runnerUp: { name: string; points: number } | null;

  /** Points between the champion and the runner-up at the end of the season */
  margin: number;

  /** The first round after which the title was mathematically decided: the lead over the runner-up was bigger than the points that could still be scored (the best haul of one constructor in a single race of that season, times the rounds left). If it was not decided before, it is the last round */
  decidedAfterRound: number;

  /** Rounds left when the title was decided (`rounds - decidedAfterRound`) */
  roundsLeft: number;
}
