import { Get, Path, Query, Response, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import type { StandingPenalty } from '../../models/db';
import { ConstructorDTO, EngineManufacturerDTO } from '../../models/dto';
import { JsonApiError } from '../../utils/custom-error';
import { ConstructorStandingService } from './constructor-standings.service';

export interface ConstructorChampResult {
  /** Position in the standings (1 = champion). `null` if the constructor has no points (until 2001) or no classified finish (from 2002), as formula1.com, or if it was excluded from the championship (McLaren 2007). The rows come in order anyway */
  position: number | null;

  /** Name used in the championship: the chassis constructor and, when it is not the maker of the engine, the engine brand (`Tyrrell-Ford`, `Ferrari`) */
  name: string;

  /** Designer of the chassis */
  chassisConstructor: ConstructorDTO | null;

  /** Brand of the engine of the cars (`engineBrand` of the entry, or its builder if it is not rebadged) */
  engineManufacturer: EngineManufacturerDTO | null;

  /** Points of the constructor in the season, in the specified round, with the rule of the best results (until 1978) and the penalties */
  points: number;

  /** Points that the constructor would have without excluding any result */
  totalPoints: number;

  /** Races (session `R`) won by a car of the constructor */
  wins: number;

  /** Penalty in the championship (its note is in `/championships/{championshipId}`): `DEDUCTION` (Racing Point 2020), `DISQUALIFIED`, `EXCLUDED` (no points, no position: McLaren 2007) or `PARTLY_EXCLUDED` (no points in some sessions: Force India 2018). `null` if none */
  penalty: StandingPenalty | null;
}

@Route('championships')
@Tags('Championships')
export class ConstructorStandingController extends CommonController {
  /** Get the constructors' world championship standings of the specified season: the standings of the championship `f1-{season}-constructors` (see `/championships/{championshipId}/standings`), calculated from the race results with the rules of the season. Two cars with the same chassis and different engines score separately (Tyrrell-Ford and Tyrrell-Renault in 1985).
   *
   * - It exists since 1958. Earlier seasons return an empty list.
   * - Until 1978 only the best placed car of each constructor in a race scores; since 1979 all of them.
   * - The Indianapolis 500 of 1958-1960 does not count for the constructors, nor the point of the fastest lap (1958-1959) and the shared cars (1958-1961).
   * - Until 1978 only the best N results of the season count (`points`). `totalPoints` are the points without excluding any result.
   * - Every constructor with a result has a row; only those with points (until 2001) or with a classified finish (from 2002) have a position.
   *
   * @param round If specified, the result obtained will be the championship situation immediately after that round. */
  @Get('/{season}/constructors')
  @Response<JsonApiError>('4XX', 'Client error')
  async getConstructorChampionshipResults(
    @Path() season: number,
    @Query() round?: number
  ): Promise<ConstructorChampResult[]> {
    return this.tryKyselyExecution(
      new ConstructorStandingService().getConstructorChampionshipResults(
        season,
        round
      )
    );
  }
}
