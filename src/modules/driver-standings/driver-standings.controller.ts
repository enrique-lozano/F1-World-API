import { Get, Path, Query, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import type { StandingPenalty } from '../../models/db';
import { DriverDTO } from '../../models/dto';
import { DriverStandingService } from './driver-standings.service';

export interface DriverChampResult {
  /** Position in the standings (1 = champion). `null` if the driver has no points (until 2001) or no classified finish (from 2002), as formula1.com, or if he was disqualified from the championship (Schumacher 1997). The rows come in order anyway */
  position: number | null;

  driver: DriverDTO;

  /** Points that this driver had for this championship season, in the specified round, with the rule of the best results and the penalties */
  points: number;

  /** Points that this driver would have for this championship season, without excluding any result (until 1990, only the best N results count, check https://en.wikipedia.org/wiki/List_of_Formula_One_World_Championship_points_scoring_systems)*/
  totalPoints: number;

  /** Races (session `R`) won */
  wins: number;

  /** Penalty in the championship (its note is in `/championships/{championshipId}`): `DEDUCTION`, `DISQUALIFIED` (keeps his points, no position), `EXCLUDED` or `PARTLY_EXCLUDED`. `null` if none */
  penalty: StandingPenalty | null;
}

@Route('championships')
@Tags('Championships')
export class DriverStandingController extends CommonController {
  /** Get the drivers' world championship standings of the specified season: the standings of the championship `f1-{season}-drivers` (see `/championships/{championshipId}/standings`). Every driver with a result has a row; only those with points (until 2001) or with a classified finish (from 2002) have a position.
   *
   * @param round If specified, the result obtained will be the championship situation immediately after that round. */ @Get(
    '/{season}/drivers'
  )
  async getDriverChampionshipResults(
    @Path() season: number,
    @Query() round?: number
  ): Promise<DriverChampResult[]> {
    return this.tryKyselyExecution(
      new DriverStandingService().getDriverChampionshipResults(season, round)
    );
  }

  /** Get the driver's world championship result for a specified season and driver
   *
   * @param round If specified, the result obtained will be the championship situation of the driver immediately after that round. */ @Get(
    '/{season}/drivers/{driverId}'
  )
  async getDriverChampionshipResult(
    @Path() season: number,
    @Path() driverId: string,
    @Query() round?: number
  ): Promise<DriverChampResult | undefined> {
    return (await this.getDriverChampionshipResults(season, round)).find(
      (x) => x.driver?.id == driverId
    );
  }
}
