import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SupabaseService } from '../supabase/supabase.service';
import { AuditService } from '../audit/audit.service';
import { ProfilesService } from '../profiles/profiles.service';
import { AuthenticatedUser } from '../auth/jwt-auth.guard';

const ALLOWED_STATUSES = [
  'Draft',
  'Pending Review',
  'Needs Revision',
  'Scheduled',
  'Published',
] as const;

@Injectable()
export class ArticlesService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly auditService: AuditService,
    private readonly profilesService: ProfilesService,
  ) {}

  async findAllPublic(filters: {
    category?: string;
    tag?: string;
    q?: string;
    hero?: string;
    limit?: number;
  }) {
    const supabase = this.supabaseService.getClient();
    let query = supabase
      .from('articles')
      .select('*')
      .eq('status', 'Published')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (filters.category && filters.category.toUpperCase() !== 'ALL') {
      query = query.eq('category', filters.category.toUpperCase());
    }
    if (filters.hero === 'true') {
      query = query.eq('is_hero', true).limit(4);
    } else if (filters.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);

    let items = data || [];

    if (filters.tag) {
      const targetTag = filters.tag.trim().toLowerCase();
      items = items.filter((item) =>
        Array.isArray(item.tags)
          ? item.tags.some((t: string) => String(t).toLowerCase() === targetTag)
          : false,
      );
    }

    if (filters.q && filters.q.trim()) {
      const q = filters.q.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.title?.toLowerCase().includes(q) ||
          item.excerpt?.toLowerCase().includes(q) ||
          item.category?.toLowerCase().includes(q) ||
          (Array.isArray(item.tags) &&
            item.tags.some((t: string) => String(t).toLowerCase().includes(q))),
      );
    }

    return items;
  }

  async findAllCms(
    user: AuthenticatedUser,
    filters: { status?: string; category?: string },
  ) {
    const supabase = this.supabaseService.getClient();
    let query = supabase
      .from('articles')
      .select('*')
      .order('created_at', { ascending: false });

    if (user.role === 'author') {
      query = query.or(
        `author_id.eq.${user.id},author_name.eq.${user.username}`,
      );
    }
    if (filters.status && filters.status !== 'SEMUA') {
      query = query.eq('status', filters.status);
    }
    if (filters.category && filters.category !== 'ALL') {
      query = query.eq('category', filters.category.toUpperCase());
    }

    const { data, error } = await query;
    if (error) throw new BadRequestException(error.message);
    return data || [];
  }

  async findByIdForCms(id: string, user: AuthenticatedUser) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundException('Artikel tidak ditemukan.');
    }

    if (
      user.role === 'author' &&
      data.author_id !== user.id &&
      data.author_name !== user.username
    ) {
      throw new ForbiddenException('Anda tidak berhak mengakses artikel ini.');
    }

    return data;
  }

  async findBySlug(slug: string, user: AuthenticatedUser | null) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundException(`Artikel "${slug}" tidak ditemukan.`);
    }

    const isStaff =
      user &&
      (['super_admin', 'editor'].includes(user.role) ||
        (user.role === 'author' &&
          (data.author_id === user.id || data.author_name === user.username)));

    if (data.status !== 'Published' && !isStaff) {
      throw new NotFoundException(`Artikel "${slug}" belum diterbitkan.`);
    }

    let userVote: number | null = null;
    let isBookmarked = false;

    if (user) {
      const { data: voteRow } = await supabase
        .from('article_votes')
        .select('score')
        .eq('article_slug', slug)
        .eq('user_id', user.id)
        .maybeSingle();
      if (voteRow) userVote = voteRow.score;

      const { data: bmRow } = await supabase
        .from('bookmarks')
        .select('id')
        .eq('article_slug', slug)
        .eq('user_id', user.id)
        .maybeSingle();
      isBookmarked = Boolean(bmRow);
    }

    return { ...data, userVote, isBookmarked };
  }

  async findRelated(slug: string) {
    const supabase = this.supabaseService.getClient();
    const { data: current } = await supabase
      .from('articles')
      .select('slug, category, tags')
      .eq('slug', slug)
      .maybeSingle();

    const { data: candidates } = await supabase
      .from('articles')
      .select('*')
      .eq('status', 'Published')
      .neq('slug', slug)
      .order('created_at', { ascending: false })
      .limit(30);

    if (!candidates || candidates.length === 0) return [];

    const currentTags: string[] = Array.isArray(current?.tags)
      ? current.tags.map((t: string) => String(t).toLowerCase())
      : [];

    const scored = candidates.map((item) => {
      const itemTags: string[] = Array.isArray(item.tags)
        ? item.tags.map((t: string) => String(t).toLowerCase())
        : [];
      const sharedTags = itemTags.filter((t) => currentTags.includes(t)).length;
      const sameCategory = current && item.category === current.category ? 0.5 : 0;
      return { item, score: sharedTags * 2 + sameCategory };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map((s) => s.item);
  }

  async create(user: AuthenticatedUser, payload: Record<string, any>) {
    if (!payload.title || !String(payload.title).trim()) {
      throw new BadRequestException('Judul artikel wajib diisi.');
    }

    const requestedStatus = ALLOWED_STATUSES.includes(payload.status)
      ? payload.status
      : 'Draft';

    // Authors can save Draft or submit Pending Review, never direct Publish/Schedule
    const finalStatus =
      user.role === 'author' && !['Draft', 'Pending Review'].includes(requestedStatus)
        ? 'Pending Review'
        : requestedStatus;

    const supabase = this.supabaseService.getClient();
    const baseSlug = String(payload.slug || payload.title)
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');

    const slug = payload.slug
      ? baseSlug
      : `${baseSlug}-${Date.now().toString().slice(-4)}`;

    const canPinHero =
      ['super_admin', 'editor'].includes(user.role) && Boolean(payload.is_hero);

    if (canPinHero) {
      const { count } = await supabase
        .from('articles')
        .select('id', { count: 'exact', head: true })
        .eq('is_hero', true);
      if ((count || 0) >= 4) {
        throw new BadRequestException(
          'Maksimal 4 artikel aktif di Hero Carousel. Lepas salah satu terlebih dahulu.',
        );
      }
    }

    const newArticle = {
      slug,
      title: String(payload.title).trim(),
      excerpt: String(payload.excerpt || '').trim(),
      content_html: payload.content_html || '<p></p>',
      cover_image: payload.cover_image || null,
      category: String(payload.category || 'GAMING').toUpperCase(),
      author_id: user.id,
      author_name: payload.author_name || user.username || 'Redaksi Intense',
      author_role:
        user.role === 'super_admin'
          ? 'Editor-in-Chief'
          : user.role === 'editor'
          ? 'Senior Editor'
          : 'Contributor Author',
      status: finalStatus,
      scheduled_at:
        finalStatus === 'Scheduled' && payload.scheduled_at
          ? payload.scheduled_at
          : null,
      published_at:
        finalStatus === 'Published' ? new Date().toISOString() : null,
      editor_score:
        payload.editor_score !== undefined && payload.editor_score !== ''
          ? Number(payload.editor_score)
          : null,
      is_hero: canPinHero,
      tags: Array.isArray(payload.tags) ? payload.tags : [],
      seo_title: payload.seo_title || null,
      seo_description: payload.seo_description || null,
    };

    const { data, error } = await supabase
      .from('articles')
      .insert(newArticle)
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: user.id,
      actorName: user.username,
      actorRole: user.role,
      action: `article.create_${finalStatus.toLowerCase().replace(/\s+/g, '_')}`,
      targetType: 'article',
      targetId: String(data.id),
      details: { title: data.title, slug: data.slug, status: finalStatus },
    });

    return data;
  }

  async update(
    user: AuthenticatedUser,
    id: string,
    payload: Record<string, any>,
  ) {
    const supabase = this.supabaseService.getClient();
    const { data: existing, error: findErr } = await supabase
      .from('articles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (findErr || !existing) {
      throw new NotFoundException('Artikel tidak ditemukan.');
    }

    const isOwner =
      existing.author_id === user.id || existing.author_name === user.username;

    if (user.role === 'author') {
      if (!isOwner) {
        throw new ForbiddenException('Author hanya dapat mengedit artikel miliknya sendiri.');
      }
      if (existing.status === 'Published' || existing.status === 'Scheduled') {
        throw new ForbiddenException(
          'Artikel yang sudah terbit/terjadwal hanya dapat diedit oleh Editor atau Super Admin.',
        );
      }
      if (
        payload.status &&
        !['Draft', 'Pending Review'].includes(payload.status)
      ) {
        throw new ForbiddenException(
          'Author hanya dapat menyimpan sebagai Draft atau mengajukan Pending Review.',
        );
      }
      if (payload.is_hero !== undefined) {
        delete payload.is_hero;
      }
    }

    if (payload.is_hero === true && !existing.is_hero) {
      const { count } = await supabase
        .from('articles')
        .select('id', { count: 'exact', head: true })
        .eq('is_hero', true);
      if ((count || 0) >= 4) {
        throw new BadRequestException(
          'Maksimal 4 berita aktif di Hero Carousel. Lepas salah satu dulu.',
        );
      }
    }

    const allowedPatch: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    const editableFields = [
      'title',
      'slug',
      'excerpt',
      'content_html',
      'cover_image',
      'category',
      'status',
      'revision_note',
      'scheduled_at',
      'editor_score',
      'is_hero',
      'tags',
      'seo_title',
      'seo_description',
    ];

    for (const key of editableFields) {
      if (payload[key] !== undefined) {
        allowedPatch[key] =
          key === 'category' ? String(payload[key]).toUpperCase() : payload[key];
      }
    }

    if (
      allowedPatch.status === 'Published' &&
      !existing.published_at
    ) {
      allowedPatch.published_at = new Date().toISOString();
    }

    const { data: updated, error } = await supabase
      .from('articles')
      .update(allowedPatch)
      .eq('id', id)
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: user.id,
      actorName: user.username,
      actorRole: user.role,
      action:
        allowedPatch.status && allowedPatch.status !== existing.status
          ? `article.status_${String(allowedPatch.status).toLowerCase().replace(/\s+/g, '_')}`
          : 'article.updated',
      targetType: 'article',
      targetId: String(id),
      details: {
        title: updated.title,
        previousStatus: existing.status,
        newStatus: updated.status,
      },
    });

    return updated;
  }

  async remove(user: AuthenticatedUser, id: string) {
    const supabase = this.supabaseService.getClient();
    const { data: existing, error: findErr } = await supabase
      .from('articles')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (findErr || !existing) {
      throw new NotFoundException('Artikel tidak ditemukan.');
    }

    const isOwner =
      existing.author_id === user.id || existing.author_name === user.username;

    if (user.role === 'author') {
      if (!isOwner || existing.status !== 'Draft') {
        throw new ForbiddenException(
          'Author hanya dapat menghapus Draft miliknya sendiri.',
        );
      }
    } else if (user.role === 'editor' && existing.status === 'Published') {
      throw new ForbiddenException(
        'Hanya Super Admin yang dapat menghapus artikel yang sudah Published.',
      );
    }

    const { error } = await supabase.from('articles').delete().eq('id', id);
    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: user.id,
      actorName: user.username,
      actorRole: user.role,
      action: 'article.deleted',
      targetType: 'article',
      targetId: String(id),
      details: { title: existing.title, status: existing.status },
    });

    return { deleted: true, id };
  }

  // Google Docs-style Inline Highlight & Threaded Review Comments
  async listReviewComments(articleId: string, user: AuthenticatedUser) {
    await this.findByIdForCms(articleId, user);
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('article_review_comments')
      .select('*')
      .eq('article_id', String(articleId))
      .order('created_at', { ascending: true });

    if (error) return [];
    return data || [];
  }

  async addReviewComment(
    articleId: string,
    user: AuthenticatedUser,
    payload: {
      threadId?: string;
      highlightId: string;
      quoteText?: string;
      commentText: string;
      parentId?: string;
    },
  ) {
    await this.findByIdForCms(articleId, user);
    if (!payload.commentText?.trim()) {
      throw new BadRequestException('Isi catatan komentar wajib diisi.');
    }
    if (!payload.parentId && user.role === 'author') {
      throw new ForbiddenException(
        'Author hanya dapat membalas thread komentar Editor.',
      );
    }

    const supabase = this.supabaseService.getClient();
    const row = {
      article_id: String(articleId),
      thread_id: payload.threadId || payload.highlightId,
      highlight_id: payload.highlightId,
      quote_text: (payload.quoteText || '').slice(0, 300),
      comment_text: payload.commentText.trim(),
      author_id: user.id,
      author_name: user.username,
      author_role: user.role,
      parent_id: payload.parentId || null,
      status: 'open',
    };

    const { data, error } = await supabase
      .from('article_review_comments')
      .insert(row)
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async toggleResolveReviewComment(
    articleId: string,
    commentId: string,
    user: AuthenticatedUser,
    resolved: boolean,
  ) {
    await this.findByIdForCms(articleId, user);
    const supabase = this.supabaseService.getClient();

    const { data: target } = await supabase
      .from('article_review_comments')
      .select('thread_id')
      .eq('id', commentId)
      .maybeSingle();

    if (!target) {
      throw new NotFoundException('Komentar review tidak ditemukan.');
    }

    const { data, error } = await supabase
      .from('article_review_comments')
      .update({
        status: resolved ? 'resolved' : 'open',
        resolved_by: resolved ? user.username : null,
        resolved_at: resolved ? new Date().toISOString() : null,
      })
      .eq('thread_id', target.thread_id)
      .eq('article_id', String(articleId))
      .select();

    if (error) throw new BadRequestException(error.message);
    return data;
  }

  async submitCommunityVote(
    slug: string,
    score: number,
    user: AuthenticatedUser,
  ) {
    if (!Number.isFinite(score) || score < 1 || score > 10) {
      throw new BadRequestException('Skor komunitas harus antara 1 sampai 10.');
    }

    const rounded = Math.round(score);
    const supabase = this.supabaseService.getClient();

    const { data: article, error: fetchError } = await supabase
      .from('articles')
      .select('id, slug')
      .eq('slug', slug)
      .maybeSingle();

    if (fetchError || !article) {
      throw new NotFoundException('Artikel tidak ditemukan.');
    }

    const { data: existingVote } = await supabase
      .from('article_votes')
      .select('id')
      .eq('article_slug', slug)
      .eq('user_id', user.id)
      .maybeSingle();

    await supabase.from('article_votes').upsert(
      {
        article_slug: slug,
        user_id: user.id,
        score: rounded,
      },
      { onConflict: 'article_slug,user_id' },
    );

    const { data: allVotes } = await supabase
      .from('article_votes')
      .select('score')
      .eq('article_slug', slug);

    const totalVotes = allVotes?.length || 1;
    const sum = (allVotes || []).reduce((acc, v) => acc + Number(v.score), 0);
    const avg = Number((sum / totalVotes).toFixed(1));

    const { data: updated, error: updateError } = await supabase
      .from('articles')
      .update({
        community_score: avg,
        community_votes: totalVotes,
      })
      .eq('id', article.id)
      .select()
      .single();

    if (updateError) throw new BadRequestException(updateError.message);

    let expAward = null;
    if (!existingVote) {
      expAward = await this.profilesService.awardExp(
        user.id,
        `Memberi Community Score (${rounded}/10) pada ${slug}`,
        15,
        `vote:${slug}`,
        undefined,
        'votes_cast',
      );
    }

    return {
      article: updated,
      userVote: rounded,
      expAward,
    };
  }

  // Auto-publish scheduled articles every minute
  @Cron(CronExpression.EVERY_MINUTE)
  async publishScheduledArticles() {
    try {
      const supabase = this.supabaseService.getClient();
      const nowIso = new Date().toISOString();
      const { data: due } = await supabase
        .from('articles')
        .select('id, title')
        .eq('status', 'Scheduled')
        .lte('scheduled_at', nowIso);

      if (!due || due.length === 0) return;

      for (const item of due) {
        await supabase
          .from('articles')
          .update({
            status: 'Published',
            published_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', item.id);
      }
    } catch {
      // Ignore transient network errors in cron
    }
  }
}
