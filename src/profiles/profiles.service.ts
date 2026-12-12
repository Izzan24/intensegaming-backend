import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { AuditService } from '../audit/audit.service';
import { AppRole, normalizeRole } from '../auth/roles.decorator';
import { AuthenticatedUser } from '../auth/jwt-auth.guard';

@Injectable()
export class ProfilesService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly auditService: AuditService,
  ) {}

  async getMe(user: AuthenticatedUser) {
    const supabase = this.supabaseService.getClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    const { data: logs } = await supabase
      .from('exp_logs')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20);

    return {
      profile: profile
        ? { ...profile, role: normalizeRole(profile.role) }
        : user,
      expLogs: logs || [],
    };
  }

  async getLeaderboard(limit = 20) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('profiles')
      .select(
        'id, username, role, exp, level, badges, login_streak, articles_read, votes_cast, comments_count, created_at',
      )
      .neq('status', 'suspended')
      .order('exp', { ascending: false })
      .limit(limit);

    if (error) return [];
    return (data || []).map((row) => ({
      ...row,
      role: normalizeRole(row.role),
    }));
  }

  async listAllUsers(query?: string, role?: string) {
    const supabase = this.supabaseService.getClient();
    let req = supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (role && role !== 'ALL') {
      req = req.eq('role', role);
    }

    const { data, error } = await req;
    if (error) throw new BadRequestException(error.message);

    const normalized = (data || []).map((u) => ({
      ...u,
      role: normalizeRole(u.role),
    }));

    if (!query || !query.trim()) return normalized;
    const q = query.trim().toLowerCase();
    return normalized.filter(
      (u) =>
        u.username?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q),
    );
  }

  async createStaffAccount(
    actor: AuthenticatedUser,
    payload: {
      username: string;
      email: string;
      password: string;
      role: AppRole;
      bio?: string;
    },
  ) {
    const username = payload.username?.trim();
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password;
    const targetRole = normalizeRole(payload.role);

    if (!username || username.length < 3) {
      throw new BadRequestException('Username minimal 3 karakter.');
    }
    if (!email || !email.includes('@')) {
      throw new BadRequestException('Format email tidak valid.');
    }
    if (!password || password.length < 6) {
      throw new BadRequestException('Password minimal 6 karakter.');
    }
    if (!['author', 'editor', 'super_admin'].includes(targetRole)) {
      throw new BadRequestException(
        'Role staf harus author, editor, atau super_admin.',
      );
    }

    const supabase = this.supabaseService.getClient();

    const { data: existingUsername } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (existingUsername) {
      throw new BadRequestException('Username sudah terdaftar.');
    }

    const { data: authData, error: authError } =
      await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username, role: targetRole },
      });

    if (authError || !authData.user) {
      throw new BadRequestException(
        authError?.message || 'Gagal membuat akun staf baru.',
      );
    }

    const { data: createdProfile, error: profileError } = await supabase
      .from('profiles')
      .upsert(
        {
          id: authData.user.id,
          email,
          username,
          role: targetRole,
          status: 'active',
          bio: payload.bio?.trim() || null,
          exp: 100,
          level: 1,
          badges: ['First Blood', 'Editorial Crew'],
        },
        { onConflict: 'email' },
      )
      .select()
      .single();

    if (profileError) {
      throw new BadRequestException(profileError.message);
    }

    await this.auditService.record({
      actorId: actor.id,
      actorName: actor.username,
      actorRole: actor.role,
      action: 'user.create_staff',
      targetType: 'profile',
      targetId: createdProfile.id,
      details: { username, email, assignedRole: targetRole },
    });

    return {
      ...createdProfile,
      role: normalizeRole(createdProfile.role),
    };
  }

  async updateRole(
    actor: AuthenticatedUser,
    targetId: string,
    newRoleInput: string,
  ) {
    const newRole = normalizeRole(newRoleInput);
    const supabase = this.supabaseService.getClient();

    const { data: target, error: findErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', targetId)
      .maybeSingle();

    if (findErr || !target) {
      throw new NotFoundException('User tidak ditemukan.');
    }

    if (target.id === actor.id && newRole !== 'super_admin') {
      throw new ForbiddenException(
        'Super Admin tidak dapat menurunkan role akun sendiri.',
      );
    }

    const { data: updated, error } = await supabase
      .from('profiles')
      .update({ role: newRole, updated_at: new Date().toISOString() })
      .eq('id', targetId)
      .select()
      .single();

    if (error) throw new BadRequestException(error.message);

    await this.auditService.record({
      actorId: actor.id,
      actorName: actor.username,
      actorRole: actor.role,
      action: 'user.role_changed',
      targetType: 'profile',
      targetId,
      details: {
        username: target.username,
        fromRole: normalizeRole(target.role),
        toRole: newRole,
      },
    });

    return { ...updated, role: normalizeRole(updated.role) };
  }

  async updateStatus(
    actor: AuthenticatedUser,
    targetId: string,
    status: 'active' | 'suspended',
  ) {
    if (!['active', 'suspended'].includes(status)) {
      throw new BadRequestException('Status harus active atau suspended.');
    }
    if (targetId === actor.id && status === 'suspended') {
      throw new ForbiddenException('Tidak dapat menonaktifkan akun sendiri.');
    }

    const supabase = this.supabaseService.getClient();
    const { data: updated, error } = await supabase
      .from('profiles')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', targetId)
      .select()
      .single();

    if (error || !updated) {
      throw new NotFoundException('User tidak ditemukan.');
    }

    await this.auditService.record({
      actorId: actor.id,
      actorName: actor.username,
      actorRole: actor.role,
      action: `user.status_${status}`,
      targetType: 'profile',
      targetId,
      details: { username: updated.username, status },
    });

    return { ...updated, role: normalizeRole(updated.role) };
  }

  async awardExp(
    userId: string,
    action: string,
    amount: number,
    referenceKey?: string,
    badge?: string,
    incrementField?: 'articles_read' | 'votes_cast' | 'comments_count',
  ) {
    const supabase = this.supabaseService.getClient();

    if (referenceKey) {
      const { data: existingLog } = await supabase
        .from('exp_logs')
        .select('id')
        .eq('user_id', userId)
        .eq('reference_key', referenceKey)
        .maybeSingle();

      if (existingLog) {
        const { data: current } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .single();
        return { awarded: false, profile: current };
      }
    }

    const { data: profile, error: fetchErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (fetchErr || !profile) {
      throw new NotFoundException('Profil user tidak ditemukan.');
    }

    const newExp = Number(profile.exp || 0) + Number(amount);
    const newLevel = Math.floor(newExp / 300) + 1;
    const badges: string[] = Array.isArray(profile.badges)
      ? [...profile.badges]
      : ['First Blood'];

    if (badge && !badges.includes(badge)) badges.push(badge);
    if (newLevel >= 10 && !badges.includes('Lore Master')) {
      badges.push('Lore Master');
    }

    const nextCounts: Record<string, any> = {
      exp: newExp,
      level: newLevel,
      badges,
      updated_at: new Date().toISOString(),
    };

    if (incrementField) {
      nextCounts[incrementField] = Number(profile[incrementField] || 0) + 1;
      if (incrementField === 'votes_cast' && nextCounts[incrementField] >= 5 && !badges.includes("Critic's Eye")) {
        badges.push("Critic's Eye");
      }
      if (incrementField === 'comments_count' && nextCounts[incrementField] >= 3 && !badges.includes('Social Spark')) {
        badges.push('Social Spark');
      }
    }

    const { data: updated, error: updateErr } = await supabase
      .from('profiles')
      .update(nextCounts)
      .eq('id', userId)
      .select()
      .single();

    if (updateErr) throw new BadRequestException(updateErr.message);

    try {
      await supabase.from('exp_logs').insert({
        user_id: userId,
        action,
        amount,
        reference_key: referenceKey || null,
      });
    } catch {
      // Ignore if exp_logs missing
    }

    return {
      awarded: true,
      amount,
      profile: { ...updated, role: normalizeRole(updated.role) },
    };
  }
}
