import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class DealsScraperService {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Cron(CronExpression.EVERY_6_HOURS)
  async scheduledSync() {
    try {
      await this.syncAllSources();
    } catch {
      // Avoid crashing scheduler on upstream errors
    }
  }

  async syncAllSources() {
    const [epicCount, steamCount] = await Promise.all([
      this.syncEpicFreeGames(),
      this.syncSteamSpecials(),
    ]);
    return {
      syncedAt: new Date().toISOString(),
      epicGamesUpserted: epicCount,
      steamDealsUpserted: steamCount,
    };
  }

  private async syncEpicFreeGames(): Promise<number> {
    try {
      const res = await fetch(
        'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=ID&allowCountries=ID',
        { signal: AbortSignal.timeout(8000) },
      );
      if (!res.ok) return 0;
      const json: any = await res.json();
      const elements: any[] =
        json?.data?.Catalog?.searchStore?.elements || [];

      const freeItems = elements.filter((el) => {
        const promo = el?.promotions?.promotionalOffers?.[0]?.promotionalOffers?.[0];
        return promo && promo?.discountSetting?.discountPercentage === 0;
      });

      const supabase = this.supabaseService.getClient();
      let upserted = 0;

      for (const el of freeItems.slice(0, 6)) {
        const promo = el.promotions.promotionalOffers[0].promotionalOffers[0];
        const endIso = promo.endDate || null;
        const slug =
          el.catalogNs?.mappings?.[0]?.pageSlug ||
          el.productSlug ||
          el.urlSlug ||
          el.id;
        const image =
          el.keyImages?.find((k: any) => k.type === 'OfferImageWide')?.url ||
          el.keyImages?.[0]?.url ||
          null;
        const originalPrice =
          el.price?.totalPrice?.fmtPrice?.originalPrice || 'Rp 399.000';

        const { error } = await supabase.from('deals').upsert(
          {
            store: 'Epic Games',
            title: el.title,
            genre: 'Free Game • Epic Weekly',
            discount: 'GRATIS',
            is_free: true,
            original_price: originalPrice,
            final_price: 'Rp 0',
            valid_until: endIso
              ? `Berakhir ${new Date(endIso).toLocaleDateString('id-ID')}`
              : 'Gratis Minggu Ini',
            ends_at: endIso,
            image,
            store_url: `https://store.epicgames.com/en-US/p/${slug}`,
            source: 'epic',
            external_id: String(el.id),
          },
          { onConflict: 'source,external_id' },
        );
        if (!error) upserted++;
      }

      return upserted;
    } catch {
      return 0;
    }
  }

  private async syncSteamSpecials(): Promise<number> {
    try {
      const res = await fetch(
        'https://store.steampowered.com/api/featuredcategories/?cc=id&l=english',
        { signal: AbortSignal.timeout(8000) },
      );
      if (!res.ok) return 0;
      const json: any = await res.json();
      const specials: any[] = json?.specials?.items || [];

      const supabase = this.supabaseService.getClient();
      let upserted = 0;

      for (const item of specials.slice(0, 8)) {
        if (!item.discount_percent || item.discount_percent <= 0) continue;
        const formatIdr = (cents?: number) =>
          cents
            ? `Rp ${Math.round(cents / 100).toLocaleString('id-ID')}`
            : 'Rp 0';

        const endIso = item.discount_expiration
          ? new Date(item.discount_expiration * 1000).toISOString()
          : null;

        const { error } = await supabase.from('deals').upsert(
          {
            store: 'Steam',
            title: item.name,
            genre: 'Steam Special Offer',
            discount: `-${item.discount_percent}%`,
            is_free: item.final_price === 0,
            original_price: formatIdr(item.original_price),
            final_price: formatIdr(item.final_price),
            valid_until: endIso
              ? `Berakhir ${new Date(endIso).toLocaleDateString('id-ID')}`
              : 'Steam Promo',
            ends_at: endIso,
            image: item.large_capsule_image || item.header_image || null,
            store_url: `https://store.steampowered.com/app/${item.id}`,
            source: 'steam',
            external_id: String(item.id),
          },
          { onConflict: 'source,external_id' },
        );
        if (!error) upserted++;
      }
      return upserted;
    } catch {
      return 0;
    }
  }
}
