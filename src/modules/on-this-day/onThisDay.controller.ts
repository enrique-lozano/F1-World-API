import { Get, Query, Response, Route, Tags } from 'tsoa';
import { CommonController } from '../../controllers/common.controller';
import { JsonApiError } from '../../utils/custom-error';
import { OnThisDayDTO } from './onThisDay.dto';
import { OnThisDayService } from './onThisDay.service';

@Route('/on-this-day')
@Tags('On this day')
export class OnThisDayController extends CommonController {
  /** What happened on a day of the year across the history of F1: the races held and the drivers born. Defaults to today (UTC). Impossible dates (Apr 31) just return nothing
   *
   * @param month Month (1-12). Defaults to the current one
   * @param day Day of the month (1-31). Defaults to the current one
   * @isInt month The `month` param should be an integer
   * @isInt day The `day` param should be an integer
   * @minimum month 1
   * @maximum month 12
   * @minimum day 1
   * @maximum day 31
   */
  @Get('/')
  @Response<JsonApiError>('4XX', 'Client error')
  async get(
    @Query() month?: number,
    @Query() day?: number
  ): Promise<OnThisDayDTO> {
    const now = new Date();
    const m = month ?? now.getUTCMonth() + 1;
    const d = day ?? now.getUTCDate();

    return this.tryKyselyExecution(new OnThisDayService().get(m, d));
  }
}
