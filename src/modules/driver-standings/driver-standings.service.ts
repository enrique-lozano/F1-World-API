import { DbService } from '../../services/db.service';
import { ChampionshipService } from '../championship/championship.service';
import {
  DriverChampResult,
  DriverStandingController
} from './driver-standings.controller';

export class DriverStandingService
  extends DbService
  implements
    Pick<
      DriverStandingController,
      'getDriverChampionshipResult' | 'getDriverChampionshipResults'
    >
{
  /** The stored standings of the Formula 1 drivers' championship of the season (see `ChampionshipService`) */
  async getDriverChampionshipResults(
    season: number,
    round?: number
  ): Promise<DriverChampResult[]> {
    const championships = new ChampionshipService();
    const championship = await championships.findF1Championship(
      season,
      'DRIVERS'
    );
    if (!championship) return [];

    const rows = await championships.getStandingRows(championship.id, round);
    const drivers = await championships.getDrivers(rows);

    return rows.map((row) => ({
      position: row.position,
      driver: drivers.get(row.driverId!)!,
      points: row.points,
      totalPoints: row.totalPoints,
      wins: row.wins,
      adjustment: row.adjustment
    }));
  }

  async getDriverChampionshipResult(
    season: number,
    driverId: string,
    round?: number
  ) {
    return (await this.getDriverChampionshipResults(season, round)).find(
      (x) => x.driver?.id == driverId
    );
  }
}
