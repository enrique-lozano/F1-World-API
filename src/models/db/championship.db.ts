export type ChampionshipType = 'DRIVERS' | 'CONSTRUCTORS';

/** One competition of one season (`f1-1967-drivers`) */
export interface Championships {
  /** `{series}-{season}-{type}`: `f1-1967-drivers`, `f1-1967-constructors` */
  id: string;
  season: number;
  type: ChampionshipType;
  /** Official name: the constructors' one was the International Cup for F1 Manufacturers until 1980 */
  name: string;
  /** Points system of the races */
  raceSystemId: string;
  /** Points system of the sprints. `null` if the season has none */
  sprintSystemId: string | null;
  /** Only the best results count: `11` (the best 11 of the season) or `5 of 1-6 + 4 of 7-11` (the best 5 of the rounds 1 to 6 and the best 4 of the rounds 7 to 11). `null` if all of them count */
  bestResults: string | null;
  /** The cars of a team that score in a race: `BEST_CAR` (only the best placed one, until 1978) or `ALL_CARS`. `null` in the drivers' championships */
  teamScoring: 'BEST_CAR' | 'ALL_CARS' | null;
  /** Who gets a position in the standings: `HAS_POINTS` (those with points, until 2001) or `HAS_FINISH` (those with a classified finish, from 2002), as formula1.com does */
  positionRule: 'HAS_POINTS' | 'HAS_FINISH';
}

/** A scale of points and its rules */
export interface PointsSystems {
  id: string;
  name: string;
  /** Points of each position, from the winner. A JSON array in the database: `[25,18,15,12,10,8,6,4,2,1]` */
  points: number[];
  /** Points of the fastest lap, split if several drivers set it. `0` if it does not score */
  fastestLapPoints: number;
  /** `true` if the fastest lap only scores when its driver finishes in the top 10 */
  fastestLapTopTen: boolean;
  /** Points of a car driven by several drivers: `SPLIT` between them, or `NONE` */
  sharedCars: 'SPLIT' | 'NONE';
}

/** A race, or one result of it, that scores differently from its points system */
export interface PointsExceptions {
  sessionId: string;
  /** `null` = every result of the session */
  entryId: string | null;
  /** `null` = every championship of the season */
  championshipId: string | null;
  /** The points are multiplied by it: `0` does not score (keeping its place), `0.5` half points, `2` double points. `null`: the points do not follow the system, as the note explains */
  factor: number | null;
  note: string;
}

export type PenaltyType = 'DEDUCTION' | 'DISQUALIFIED' | 'EXCLUDED';

/** A driver or a team penalised in a championship */
export interface ChampionshipPenalties {
  championshipId: string;
  driverId: string | null;
  constructorId: string | null;
  engineManufacturerId: string | null;
  /** `DEDUCTION`: `points` are subtracted. `DISQUALIFIED`: keeps its points but has no position. `EXCLUDED`: loses its points and its position, or only the points of the sessions from `fromSessionId` to `toSessionId` */
  type: PenaltyType;
  points: number | null;
  fromSessionId: string | null;
  toSessionId: string | null;
  note: string;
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
export type StandingPenalty = PenaltyType | 'PARTLY_EXCLUDED';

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
  penalty: StandingPenalty | null;
}
