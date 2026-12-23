import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { WeightDisputesService } from './weight-disputes.service';

@Controller('weight-disputes')
export class WeightDisputesController {
  constructor(private readonly service: WeightDisputesService) {}

  // Upload uses the field name "file". Validation finishes before any DB write.
  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  upload(@UploadedFile() file?: { originalname: string; buffer: Buffer }) {
    if (!file?.buffer) throw new BadRequestException('Choose an Excel file to upload.');
    return this.service.upload(file.originalname, file.buffer);
  }

  @Get('history')
  history() {
    return this.service.getHistory();
  }

  // Dates are supplied as YYYY-MM-DD and applied inclusively to shipmentDate.
  @Get('report')
  async report(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Res() response: Response,
  ) {
    const workbook = await this.service.createReport(startDate, endDate);
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    response.setHeader('Content-Disposition', 'attachment; filename=weight-dispute-report.xlsx');
    await workbook.xlsx.write(response);
    response.end();
  }
}
