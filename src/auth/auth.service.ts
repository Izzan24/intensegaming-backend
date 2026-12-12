import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { normalizeRole } from './roles.decorator';

@Injectable()
export class AuthService {
  constructor(private readonly supabaseService: SupabaseService) {}

  async register(payload: {
    username: string;
    email: string;
    password: string;
  }) {
    const username = payload.username?.trim();
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password;

    if (!username || username.length < 3) {
      throw new BadRequestException('Username minimal 3 karakter.');
    }
    if (!email || !email.includes('@')) {
      throw new BadRequestException('Format email tidak valid.');
    }
    if (!password || password.length < 6) {
      throw new BadRequestException('Password minimal 6 karakter.');
    }

    const supabase = this.supabaseService.getClient();

    const { data: existingUsername } = await supabase
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (existingUsername) {
      throw new BadRequestException('Username sudah digunakan, pilih nama lain.');
    }

    const { data: authData, error: authError } =
      await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username },
      });

    if (authError || !authData.user) {
      throw new BadRequestException(
        authError?.message || 'Gagal mendaftarkan akun baru.',
      );
    }

    const today = new Date().toISOString().slice(0, 10);

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .upsert(
        {
          id: authData.user.id,
          email,
          username,
          role: 'reader',
          status: 'active',
          exp: 50,
          level: 1,
          badges: ['First Blood'],
          last_login_date: today,
          login_streak: 1,
        },
        { onConflict: 'email' },
      )
      .select()
      .single();

    if (profileError) {
      throw new BadRequestException(profileError.message);
    }

    try {
      await supabase.from('exp_logs').insert({
        user_id: profile.id,
        action: 'Registrasi akun baru di Intense Gaming',
        amount: 50,
        reference_key: `register:${profile.id}`,
      });
    } catch {
      // Ignore if exp_logs not yet migrated
    }

    const { data: sessionData } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return {
      message: 'Registrasi berhasil! Selamat datang di Intense Gaming (+50 EXP).',
      user: { ...profile, role: normalizeRole(profile.role) },
      accessToken: sessionData.session?.access_token || null,
    };
  }

  async login(payload: { email: string; password: string }) {
    const email = payload.email?.trim().toLowerCase();
    const password = payload.password;

    if (!email || !password) {
      throw new BadRequestException('Email dan password wajib diisi.');
    }

    const supabase = this.supabaseService.getClient();

    const { data: authData, error: authError } =
      await supabase.auth.signInWithPassword({
        email,
        password,
      });

    if (authError || !authData.user) {
      throw new UnauthorizedException('Email atau password salah.');
    }

    let { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    const today = new Date().toISOString().slice(0, 10);

    if (!profile) {
      const fallbackUsername =
        authData.user.user_metadata?.username || email.split('@')[0];
      const { data: createdProfile } = await supabase
        .from('profiles')
        .insert({
          id: authData.user.id,
          email,
          username: fallbackUsername,
          role: 'reader',
          status: 'active',
          exp: 50,
          level: 1,
          badges: ['First Blood'],
          last_login_date: today,
          login_streak: 1,
        })
        .select()
        .single();
      profile = createdProfile;
    }

    if (profile?.status === 'suspended') {
      throw new ForbiddenException('Akun Anda sedang dinonaktifkan oleh administrator.');
    }

    // Award Daily Login EXP once per calendar day
    let dailyLoginReward = 0;
    if (profile && profile.last_login_date !== today) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const nextStreak =
        profile.last_login_date === yesterday
          ? Number(profile.login_streak || 0) + 1
          : 1;
      const streakBonus = nextStreak >= 3 ? 15 : 0;
      dailyLoginReward = 15 + streakBonus;

      const newExp = Number(profile.exp || 0) + dailyLoginReward;
      const newLevel = Math.floor(newExp / 300) + 1;

      const { data: updatedProfile } = await supabase
        .from('profiles')
        .update({
          exp: newExp,
          level: newLevel,
          last_login_date: today,
          login_streak: nextStreak,
        })
        .eq('id', profile.id)
        .select()
        .single();

      if (updatedProfile) profile = updatedProfile;

      try {
        await supabase.from('exp_logs').insert({
          user_id: profile.id,
          action:
            streakBonus > 0
              ? `Bonus Login Harian Beruntun (${nextStreak} Hari)`
              : 'Login Harian Pembaca Aktif',
          amount: dailyLoginReward,
          reference_key: `daily_login:${profile.id}:${today}`,
        });
      } catch {
        // Ignore if exp_logs not yet migrated
      }
    }

    return {
      message:
        dailyLoginReward > 0
          ? `Login berhasil! +${dailyLoginReward} EXP Login Harian.`
          : 'Login berhasil!',
      user: profile ? { ...profile, role: normalizeRole(profile.role) } : null,
      accessToken: authData.session?.access_token || null,
      dailyLoginReward,
    };
  }
}
