export type ChampionshipType = 'DRIVERS' | 'CONSTRUCTORS';

/** One competition of one season of one series (`f1-1967-drivers`) */
export interface Championships {
  /** `{series}-{season}-{type}`: `f1-1967-drivers`, `f1-1967-constructors` */
  id: string;
  /** The series (`f1`) */
  seriesId: string;
  season: number;
  type: ChampionshipType;
  /** Official name: the constructors' one was the International Cup for F1 Manufacturers until 1980 */
  name: string;
  /** Points system of the races, unless `championshipSessions` gives another one */
  raceSystemId: string;
  /** Points system of the sprints. `null` if the season has none */
  sprintSystemId: string | null;
  /** How the cars of a team score in a race: `SUM` (all of them) or `BEST_CAR` (only the best placed one, until 1978). `null` in the drivers' championships */
  teamScoring: 'SUM' | 'BEST_CAR' | null;
  /** What a team is: `CONSTRUCTOR_ENGINE`, the chassis constructor and the engine brand (Tyrrell-Ford and Tyrrell-Renault score apart). `null` in the drivers' championships */
  teamKey: 'CONSTRUCTOR_ENGINE' | null;
  /** Who gets a position in the standings: `HAS_POINTS` (those with points, until 2001) or `HAS_FINISH` (those with a classified finish, from 2002), as formula1.com does */
  classified: 'HAS_POINTS' | 'HAS_FINISH';
}

/** A scale of points and its rules */
export interface PointsSystems {
  id: string;
  name: string;
  /** `NONE`, `SHARED` (to the fastest lap, split if several drivers set it), `TOP_TEN` (only if the driver finishes in the top 10), `TOP_TEN_HALF_RACE` (and the race reached half its distance) */
  fastestLap: 'NONE' | 'SHARED' | 'TOP_TEN' | 'TOP_TEN_HALF_RACE';
  fastestLapPoints: number;
  /** Rule for the shortened races, only described (the factor of each one is in `championshipSessions`): `NONE`, `HALF_30_60`, `HALF_2L_75` or `BANDS_2022` */
  partial: 'NONE' | 'HALF_30_60' | 'HALF_2L_75' | 'BANDS_2022';
  /** Points of a car driven by several drivers: `SHARED` (split), `SHARED_MULTI` (split, also among more than two), `SHARED_HIGHEST_FINISH` (split, and a driver only scores his best placed car), `NONE` (no points) or `FULL` (all of them to each driver) */
  sharedDrive:
    'SHARED' | 'SHARED_MULTI' | 'SHARED_HIGHEST_FINISH' | 'NONE' | 'FULL';
}

export interface PointsSystemPositions {
  pointsSystemId: string;
  position: number;
  points: number;
}

/** Only the `best` events of the rounds from `fromRound` to `toRound` count */
export interface ChampionshipCountedResults {
  championshipId: string;
  fromRound: number;
  /** `99` = until the last round */
  toRound: number;
  best: number;
}

/** A session that scores for a championship differently from the default */
export interface ChampionshipSessions {
  championshipId: string;
  sessionId: string;
  /** `null` = the default system of the championship */
  pointsSystemId: string | null;
  /** `0` does not score, `0.5` half points, `2` double points. `null` = 1 */
  factor: number | null;
  /** `false` when the cars of another class keep their places and their points are not given to the cars behind. `null` = `true` */
  redistributeIneligible: boolean | null;
  note: string | null;
}

/** A result that does not score for a championship */
export interface ResultExclusions {
  sessionId: string;
  entryId: string;
  championshipId: string;
  reason: string;
}

export type AdjustmentType = 'POINT_DEDUCTION' | 'DISQUALIFIED' | 'EXCLUDED';

/** A driver or a team penalised in a championship */
export interface ChampionshipAdjustments {
  championshipId: string;
  driverId: string | null;
  constructorId: string | null;
  engineManufacturerId: string | null;
  /** `POINT_DEDUCTION`: `points` are subtracted. `DISQUALIFIED`: keeps its points but has no position. `EXCLUDED`: loses its points, of the whole season or of the sessions from `fromSessionId` to `toSessionId` */
  type: AdjustmentType;
  points: number | null;
  fromSessionId: string | null;
  toSessionId: string | null;
  note: string;
}

/** An entry that is not of the main class of its series (the Formula 2 cars of some Formula 1 GPs) */
export interface EntryClasses {
  entryId: string;
  classId: string;
}

/** Calculated by the import: the points of a race or sprint result in a championship */
export interface ResultPoints {
  championshipId: string;
  sessionId: string;
  entryId: string;
  /** Drivers: the `points` of the result. Teams: what the car adds to its team */
  points: number;
  /** What the result adds to the total of the championship when it happens, once the best results rule is applied */
  pointsGained: number;
  /** `true` if the event of the result is among the ones that count at the end of the season */
  counted: boolean;
}

/** `PARTLY_EXCLUDED`: excluded for some sessions only */
export type StandingAdjustment = AdjustmentType | 'PARTLY_EXCLUDED';

/** Calculated by the import: the standings of a championship after an event */
export interface ChampionshipStandings {
  championshipId: string;
  eventId: string;
  driverId: string | null;
  constructorId: string | null;
  engineManufacturerId: string | null;
  positionOrder: number;
  position: number | null;
  points: number;
  totalPoints: number;
  wins: number;
  adjustment: StandingAdjustment | null;
}
