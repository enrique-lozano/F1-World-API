import { DbService } from '../../services/db.service';
import { ChampionshipService } from '../championship/championship.service';
import type { ConstructorsTitle } from '../../models/dto';
import type {
  ConstructorChampResult,
  ConstructorStandingController
} from './constructor-standings.controller';

/** First season of the Constructors' Championship */
export const FIRST_CONSTRUCTORS_SEASON = 1958;

export class ConstructorStandingService
  extends DbService
  implements
    Pick<ConstructorStandingController, 'getConstructorChampionshipResults'>
{
  /** The stored standings of the Formula 1 constructors' championship of the season (see `ChampionshipService`) */
  async getConstructorChampionshipResults(
    season: number,
    round?: number
  ): Promise<ConstructorChampResult[]> {
    const championships = new ChampionshipService();
    const championship = await championships.findF1Championship(
      season,
      'CONSTRUCTORS'
    );
    if (!championship) return [];

    const rows = await championships.getStandingRows(championship.id, round);
    const teams = await championships.getTeams(rows);

    return rows.map((row, i) => ({
      position: row.position,
      ...teams[i]!,
      points: row.points,
      totalPoints: row.totalPoints,
      wins: row.wins,
      adjustment: row.adjustment
    }));
  }

  /**
   * How the Constructors' Championship of a season was won, if the constructor won it
   * (with any engine). `null` if it did not.
   */
  async getTitle(
    season: number,
    constructorId: string
  ): Promise<ConstructorsTitle | null> {
    const championship = await new ChampionshipService().findF1Championship(
      season,
      'CONSTRUCTORS'
    );
    if (!championship) return null;

    const rows = await this.db
      .selectFrom('championshipStandings')
      .select([
        'eventId',
        'constructorId',
        'engineManufacturerId',
        'position',
        'points',
        'totalPoints'
      ])
      .where('championshipId', '==', championship.id)
      .orderBy('eventId')
      .orderBy('positionOrder')
      .execute();
    if (rows.length === 0) return null;

    const roundOf = (eventId: string) => Number(eventId.slice(5, 7));
    const key = (x: (typeof rows)[number]) =>
      `${x.constructorId}|${x.engineManufacturerId}`;
    const byEvent = new Map<string, typeof rows>();
    for (const row of rows) {
      byEvent.set(row.eventId, [...(byEvent.get(row.eventId) ?? []), row]);
    }

    const events = [...byEvent.keys()];
    const final = byEvent.get(events.at(-1)!)!;
    const champion = final.find((x) => x.position === 1);
    if (!champion || champion.constructorId !== constructorId) return null;

    const rounds = roundOf(events.at(-1)!);

    // The most that a constructor scored in a single event that season
    let bestHaul = 0;
    const previous = new Map<string, number>();
    for (const event of events) {
      for (const row of byEvent.get(event)!) {
        bestHaul = Math.max(
          bestHaul,
          row.totalPoints - (previous.get(key(row)) ?? 0)
        );
        previous.set(key(row), row.totalPoints);
      }
    }

    let decidedAfterRound = rounds;
    for (const event of events) {
      const standings = byEvent.get(event)!;
      const mine = standings.find((x) => key(x) === key(champion));
      const rival = Math.max(
        0,
        ...standings
          .filter((x) => key(x) !== key(champion) && x.position !== null)
          .map((x) => x.points)
      );
      const round = roundOf(event);
      if (mine && mine.points - rival > (rounds - round) * bestHaul) {
        decidedAfterRound = round;
        break;
      }
    }

    const runnerUp = final.find((x) => x.position === 2);
    const [runnerUpTeam] = runnerUp
      ? await new ChampionshipService().getTeams([runnerUp])
      : [null];

    return {
      season,
      points: champion.points,
      rounds,
      runnerUp: runnerUp
        ? { name: runnerUpTeam!.name, points: runnerUp.points }
        : null,
      margin: champion.points - (runnerUp?.points ?? 0),
      decidedAfterRound,
      roundsLeft: rounds - decidedAfterRound
    };
  }
}
