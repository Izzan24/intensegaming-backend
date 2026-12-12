import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('bookmarks')
@UseGuards(JwtAuthGuard)
export class BookmarksController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Get()
  async list(@Req() req: any) {
    const supabase = this.supabaseService.getClient();
    const { data: rows } = await supabase
      .from('bookmarks')
      .select('article_slug, created_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (!rows || rows.length === 0) return [];

    const slugs = rows.map((r) => r.article_slug);
    const { data: articles } = await supabase
      .from('articles')
      .select('slug, title, category, cover_image, excerpt, published_at')
      .in('slug', slugs);

    return articles || rows;
  }

  @Post(':slug')
  async toggle(@Req() req: any, @Param('slug') slug: string) {
    const supabase = this.supabaseService.getClient();
    const { data: existing } = await supabase
      .from('bookmarks')
      .select('id')
      .eq('user_id', req.user.id)
      .eq('article_slug', slug)
      .maybeSingle();

    if (existing) {
      await supabase.from('bookmarks').delete().eq('id', existing.id);
      return { bookmarked: false, slug };
    }

    await supabase.from('bookmarks').insert({
      user_id: req.user.id,
      article_slug: slug,
    });
    return { bookmarked: true, slug };
  }
}
