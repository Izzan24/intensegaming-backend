import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { DealsScraperService } from './deals-scraper.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('deals')
export class DealsController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly scraperService: DealsScraperService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  async findAll(
    @Query('store') store?: string,
    @Query('free') free?: string,
  ) {
    const supabase = this.supabaseService.getClient();
    let query = supabase
      .from('deals')
      .select('*')
      .order('created_at', { ascending: false });

    if (store && store !== 'SEMUA') {
      query = query.eq('store', store);
    }
    if (free === 'true') {
      query = query.eq('is_free', true);
    }

    const { data, error } = await query;
    if (error) return [];
    return data || [];
  }

  @Get('events')
  async findEvents() {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('sale_events')
      .select('*')
      .eq('is_active', true)
      .order('ends_at', { ascending: true });

    if (error) return [];
    return data || [];
  }

  @Post('events')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  async createEvent(@Req() req: any, @Body() body: Record<string, any>) {
    if (!body.title || !body.store || !body.ends_at) {
      throw new BadRequestException('Title, store, dan ends_at wajib diisi.');
    }
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('sale_events')
      .insert({
        title: body.title,
        store: body.store,
        starts_at: body.starts_at || new Date().toISOString(),
        ends_at: body.ends_at,
        event_url: body.event_url || 'https://store.steampowered.com',
        badge_text: body.badge_text || 'EVENT SALE',
        is_active: true,
      })
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: req.user.id,
      actorName: req.user.username,
      actorRole: req.user.role,
      action: 'sale_event.created',
      targetType: 'sale_event',
      targetId: String(data.id),
      details: { title: data.title, store: data.store },
    });

    return data;
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  async create(@Req() req: any, @Body() body: Record<string, any>) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('deals')
      .insert({ ...body, source: 'manual' })
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: req.user.id,
      actorName: req.user.username,
      actorRole: req.user.role,
      action: 'deal.created',
      targetType: 'deal',
      targetId: String(data.id),
      details: { title: data.title, store: data.store },
    });

    return data;
  }

  @Post('sync')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  async triggerSync(@Req() req: any) {
    const result = await this.scraperService.syncAllSources();
    await this.auditService.record({
      actorId: req.user.id,
      actorName: req.user.username,
      actorRole: req.user.role,
      action: 'deals.scraper_sync',
      targetType: 'deals',
      targetId: 'cron_manual',
      details: result,
    });
    return result;
  }
}
