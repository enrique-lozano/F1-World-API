import { Get, Path, Query, Response, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import type { ChampionshipType, Championships } from '../../models/db';
import { JsonApiError } from '../../utils/custom-error';
import {
  ChampionshipDetailDTO,
  ChampionshipService,
  ChampionshipStandingDTO
} from './championship.service';

@Route('championships')
@Tags('Championships')
export class ChampionshipController extends CommonController {
  /** Get the championships, in ascending order of season. A championship is one competition of one season of one series: `f1-1967-drivers`, `f1-1967-constructors` (from 1958). By default every race and sprint of its season scores for it.
   *
   * @param season Only the championships of this season
   * @param type Only the championships of this type */
  @Get('/')
  async getChampionships(
    @Query() season?: number,
    @Query() type?: ChampionshipType
  ): Promise<Championships[]> {
    return this.tryKyselyExecution(
      new ChampionshipService().getChampionships({ season, type })
    );
  }

  /** Get a championship with its rules: the points systems of the races and the sprints (the points of each position, the fastest lap, the shared cars), the best results that count, the races or results that score differently (`exceptions`) and the penalties (point deductions, disqualifications and exclusions).
   *
   * @param championshipId `{series}-{season}-{type}`, e.g. `f1-1967-drivers` */
  @Get('/{championshipId}')
  @Response<JsonApiError>('404', 'Championship not found')
  async getChampionship(
    @Path() championshipId: string
  ): Promise<ChampionshipDetailDTO> {
    return this.tryKyselyExecution(
      new ChampionshipService().getChampionship(championshipId)
    );
  }

  /** Get the standings of a championship, calculated from the results with its rules. Every driver or team with a result has a row, in order; only those that meet the `positionRule` of the championship have a position. The ties are broken by countback of the finishing positions in the races.
   *
   * @param championshipId `{series}-{season}-{type}`, e.g. `f1-1967-drivers`
   * @param round If specified, the standings immediately after that round. The penalties of the championship are always the final ones */
  @Get('/{championshipId}/standings')
  @Response<JsonApiError>('404', 'Championship not found')
  async getStandings(
    @Path() championshipId: string,
    @Query() round?: number
  ): Promise<ChampionshipStandingDTO[]> {
    return this.tryKyselyExecution(
      new ChampionshipService().getStandings(championshipId, round)
    );
  }
}
