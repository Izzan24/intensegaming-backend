import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { AuditService } from '../audit/audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

const DEFAULT_TICKER = {
  enabled: true,
  label: 'BREAKING',
  text: 'Epic Games Freebies Mingguan & Steam Seasonal Sale Sedang Berlangsung — Pantau Radar Deals!',
  href: '/deals',
};

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly auditService: AuditService,
  ) {}

  @Get('ticker')
  async getTicker() {
    try {
      const supabase = this.supabaseService.getClient();
      const { data } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', 'breaking_ticker')
        .maybeSingle();

      return data?.value || DEFAULT_TICKER;
    } catch {
      return DEFAULT_TICKER;
    }
  }

  @Put('ticker')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'editor')
  async updateTicker(
    @Req() req: any,
    @Body() body: { enabled: boolean; label: string; text: string; href: string },
  ) {
    const value = {
      enabled: Boolean(body.enabled),
      label: (body.label || 'BREAKING').slice(0, 20),
      text: (body.text || '').slice(0, 180),
      href: body.href || '/deals',
    };

    const supabase = this.supabaseService.getClient();
    await supabase.from('site_settings').upsert({
      key: 'breaking_ticker',
      value,
      updated_at: new Date().toISOString(),
    });

    await this.auditService.record({
      actorId: req.user.id,
      actorName: req.user.username,
      actorRole: req.user.role,
      action: 'settings.ticker_updated',
      targetType: 'site_settings',
      targetId: 'breaking_ticker',
      details: value,
    });

    return value;
  }
}
