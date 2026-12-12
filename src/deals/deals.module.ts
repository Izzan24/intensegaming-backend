import { Module } from '@nestjs/common';
import { DealsController } from './deals.controller';
import { DealsScraperService } from './deals-scraper.service';

@Module({
  controllers: [DealsController],
  providers: [DealsScraperService],
})
export class DealsModule {}
