import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ProfilesService } from '../profiles/profiles.service';
import { AuthenticatedUser } from '../auth/jwt-auth.guard';

@Injectable()
export class CommentsService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly profilesService: ProfilesService,
  ) {}

  async listBySlug(slug: string) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('comments')
      .select('*')
      .eq('article_slug', slug)
      .eq('is_flagged', false)
      .order('created_at', { ascending: false });

    if (error) return [];
    return data || [];
  }

  async listModeration() {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('comments')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) return [];
    return data || [];
  }

  async create(
    slug: string,
    user: AuthenticatedUser,
    payload: { content: string; website?: string },
  ) {
    // Honeypot anti-bot field
    if (payload.website && payload.website.trim().length > 0) {
      throw new BadRequestException('Permintaan ditolak oleh filter anti-spam.');
    }

    const content = (payload.content || '').trim();
    if (content.length < 3 || content.length > 1000) {
      throw new BadRequestException(
        'Komentar harus antara 3 hingga 1000 karakter.',
      );
    }

    // Anti-spam link limit (max 1 URL allowed)
    const urlMatches = content.match(/https?:\/\/[^\s]+/gi) || [];
    if (urlMatches.length > 1) {
      throw new BadRequestException(
        'Komentar terdeteksi mengandung terlalu banyak tautan (maksimal 1 tautan).',
      );
    }

    const supabase = this.supabaseService.getClient();

    // Cooldown & duplicate check (20s cooldown, 10 min duplicate check)
    const { data: recent } = await supabase
      .from('comments')
      .select('content, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(3);

    if (recent && recent.length > 0) {
      const lastTime = new Date(recent[0].created_at).getTime();
      if (Date.now() - lastTime < 20_000) {
        throw new HttpException(
          'Mohon tunggu 20 detik sebelum mengirim komentar berikutnya.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const isDuplicate = recent.some(
        (r) =>
          r.content.toLowerCase() === content.toLowerCase() &&
          Date.now() - new Date(r.created_at).getTime() < 600_000,
      );
      if (isDuplicate) {
        throw new BadRequestException(
          'Komentar duplikat terdeteksi. Tulis tanggapan yang berbeda.',
        );
      }
    }

    const { data: created, error } = await supabase
      .from('comments')
      .insert({
        article_slug: slug,
        user_id: user.id,
        author_name: user.username,
        author_level: user.level,
        author_role: user.role,
        content,
        is_flagged: false,
      })
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    const today = new Date().toISOString().slice(0, 10);
    const expAward = await this.profilesService.awardExp(
      user.id,
      `Berkomentar di artikel ${slug}`,
      10,
      `comment:${slug}:${today}`,
      undefined,
      'comments_count',
    );

    return { comment: created, expAward };
  }

  async toggleFlag(id: string, flagged: boolean) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('comments')
      .update({ is_flagged: flagged })
      .eq('id', id)
      .select()
      .single();

    if (error || !data) throw new NotFoundException('Komentar tidak ditemukan.');
    return data;
  }

  async remove(id: string, user: AuthenticatedUser) {
    const supabase = this.supabaseService.getClient();
    const { data: existing } = await supabase
      .from('comments')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!existing) throw new NotFoundException('Komentar tidak ditemukan.');

    const isModerator = ['super_admin', 'editor'].includes(user.role);
    if (!isModerator && existing.user_id !== user.id) {
      throw new ForbiddenException('Tidak berhak menghapus komentar ini.');
    }

    const { error } = await supabase.from('comments').delete().eq('id', id);
    if (error) throw new BadRequestException(error.message);

    return { deleted: true, id };
  }
}
