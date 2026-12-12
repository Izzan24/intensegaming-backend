import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Post('view')
  recordView(@Body() body: { slug: string; category?: string }) {
    return this.analyticsService.recordView(body.slug, body.category);
  }

  @Post('read-time')
  recordReadTime(
    @Body() body: { slug: string; seconds: number; completed?: boolean },
  ) {
    return this.analyticsService.recordReadTime(
      body.slug,
      Number(body.seconds),
      Boolean(body.completed),
    );
  }

  @Get('summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor', 'author')
  getSummary(@Query('days') days?: string) {
    return this.analyticsService.getSummary(Number(days) || 14);
  }
}
