import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class AnalyticsService {
  constructor(private readonly supabaseService: SupabaseService) {}

  async recordView(articleSlug: string, category = 'GAMING') {
    if (!articleSlug) return { ok: false };
    const supabase = this.supabaseService.getClient();
    const today = new Date().toISOString().slice(0, 10);

    try {
      const { data: article } = await supabase
        .from('articles')
        .select('id, views, category')
        .eq('slug', articleSlug)
        .maybeSingle();

      if (article) {
        await supabase
          .from('articles')
          .update({ views: Number(article.views || 0) + 1 })
          .eq('id', article.id);
      }

      const { data: daily } = await supabase
        .from('article_analytics_daily')
        .select('id, views')
        .eq('article_slug', articleSlug)
        .eq('date', today)
        .maybeSingle();

      if (daily) {
        await supabase
          .from('article_analytics_daily')
          .update({ views: Number(daily.views || 0) + 1 })
          .eq('id', daily.id);
      } else {
        await supabase.from('article_analytics_daily').insert({
          article_slug: articleSlug,
          category: (article?.category || category || 'GAMING').toUpperCase(),
          date: today,
          views: 1,
          total_read_seconds: 0,
          completions: 0,
        });
      }
    } catch {
      // Non-blocking analytics
    }
    return { ok: true };
  }

  async recordReadTime(
    articleSlug: string,
    seconds: number,
    completed: boolean,
  ) {
    if (!articleSlug || seconds <= 0) return { ok: false };
    const safeSeconds = Math.min(Math.round(seconds), 1800);
    const supabase = this.supabaseService.getClient();
    const today = new Date().toISOString().slice(0, 10);

    try {
      const { data: article } = await supabase
        .from('articles')
        .select('id, views, avg_read_seconds, read_completions, category')
        .eq('slug', articleSlug)
        .maybeSingle();

      if (article) {
        const prevViews = Math.max(Number(article.views || 1), 1);
        const prevAvg = Number(article.avg_read_seconds || 0);
        const nextAvg = Math.round(
          (prevAvg * (prevViews - 1) + safeSeconds) / prevViews,
        );
        await supabase
          .from('articles')
          .update({
            avg_read_seconds: nextAvg,
            read_completions:
              Number(article.read_completions || 0) + (completed ? 1 : 0),
          })
          .eq('id', article.id);
      }

      const { data: daily } = await supabase
        .from('article_analytics_daily')
        .select('id, total_read_seconds, completions')
        .eq('article_slug', articleSlug)
        .eq('date', today)
        .maybeSingle();

      if (daily) {
        await supabase
          .from('article_analytics_daily')
          .update({
            total_read_seconds:
              Number(daily.total_read_seconds || 0) + safeSeconds,
            completions: Number(daily.completions || 0) + (completed ? 1 : 0),
          })
          .eq('id', daily.id);
      }
    } catch {
      // Non-blocking
    }

    return { ok: true };
  }

  async getSummary(days = 14) {
    const supabase = this.supabaseService.getClient();
    const rangeDays = Math.min(Math.max(days, 7), 30);
    const sinceDate = new Date(Date.now() - (rangeDays - 1) * 86400000)
      .toISOString()
      .slice(0, 10);

    const [{ data: articles }, { data: dailyRows }, { count: userCount }] =
      await Promise.all([
        supabase.from('articles').select('*'),
        supabase
          .from('article_analytics_daily')
          .select('*')
          .gte('date', sinceDate)
          .order('date', { ascending: true }),
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true }),
      ]);

    const articleList = articles || [];
    const totalViews = articleList.reduce(
      (sum, a) => sum + Number(a.views || 0),
      0,
    );
    const publishedList = articleList.filter((a) => a.status === 'Published');
    const pendingReviewCount = articleList.filter(
      (a) => a.status === 'Pending Review',
    ).length;
    const draftCount = articleList.filter((a) => a.status === 'Draft').length;
    const scheduledCount = articleList.filter(
      (a) => a.status === 'Scheduled',
    ).length;

    const totalCompletions = articleList.reduce(
      (sum, a) => sum + Number(a.read_completions || 0),
      0,
    );
    const avgReadSeconds =
      publishedList.length > 0
        ? Math.round(
            publishedList.reduce(
              (sum, a) => sum + Number(a.avg_read_seconds || 0),
              0,
            ) / publishedList.length,
          )
        : 0;
    const completionRate =
      totalViews > 0
        ? Math.min(100, Math.round((totalCompletions / totalViews) * 100))
        : 0;

    // Daily trend map
    const dailyMap = new Map<
      string,
      { date: string; views: number; completions: number; avgReadSec: number; _secs: number }
    >();
    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      dailyMap.set(d, { date: d, views: 0, completions: 0, avgReadSec: 0, _secs: 0 });
    }
    for (const row of dailyRows || []) {
      const bucket = dailyMap.get(row.date);
      if (bucket) {
        bucket.views += Number(row.views || 0);
        bucket.completions += Number(row.completions || 0);
        bucket._secs += Number(row.total_read_seconds || 0);
      }
    }
    const dailySeries = Array.from(dailyMap.values()).map((d) => ({
      date: d.date,
      views: d.views,
      completions: d.completions,
      avgReadSec: d.views > 0 ? Math.round(d._secs / d.views) : 0,
    }));

    // Category breakdown (Pie/Donut chart)
    const catMap = new Map<string, { category: string; views: number; articles: number }>();
    for (const a of articleList) {
      const cat = (a.category || 'GAMING').toUpperCase();
      const prev = catMap.get(cat) || { category: cat, views: 0, articles: 0 };
      prev.views += Number(a.views || 0);
      prev.articles += 1;
      catMap.set(cat, prev);
    }
    const categoryBreakdown = Array.from(catMap.values()).sort(
      (a, b) => b.views - a.views,
    );

    // Top 5 Articles (Bar chart)
    const topArticles = [...articleList]
      .sort((a, b) => Number(b.views || 0) - Number(a.views || 0))
      .slice(0, 5)
      .map((a) => ({
        slug: a.slug,
        title: a.title,
        category: a.category,
        views: Number(a.views || 0),
        avgReadSeconds: Number(a.avg_read_seconds || 0),
      }));

    // Author productivity (Bar chart)
    const authorMap = new Map<
      string,
      { author: string; articles: number; published: number; views: number }
    >();
    for (const a of articleList) {
      const name = a.author_name || 'Redaksi Intense';
      const prev = authorMap.get(name) || {
        author: name,
        articles: 0,
        published: 0,
        views: 0,
      };
      prev.articles += 1;
      if (a.status === 'Published') prev.published += 1;
      prev.views += Number(a.views || 0);
      authorMap.set(name, prev);
    }
    const topAuthors = Array.from(authorMap.values())
      .sort((a, b) => b.views - a.views)
      .slice(0, 6);

    return {
      kpis: {
        totalViews,
        publishedCount: publishedList.length,
        pendingReviewCount,
        draftCount,
        scheduledCount,
        totalUsers: userCount || 0,
        avgReadSeconds,
        completionRate,
      },
      dailySeries,
      categoryBreakdown,
      topArticles,
      topAuthors,
    };
  }
}
