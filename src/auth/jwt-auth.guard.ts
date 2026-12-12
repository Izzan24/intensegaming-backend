import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { AppRole, normalizeRole } from './roles.decorator';

export interface AuthenticatedUser {
  id: string;
  email: string;
  username: string;
  role: AppRole;
  level: number;
  exp: number;
  status: string;
  badges: string[];
}

async function resolveUserFromRequest(
  req: any,
  supabaseService: SupabaseService,
): Promise<AuthenticatedUser | null> {
  const authHeader: string = req.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const supabase = supabaseService.getClient();
  const { data: authData, error } = await supabase.auth.getUser(token);
  if (error || !authData?.user) return null;

  const email = (authData.user.email || '').toLowerCase();
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .or(`id.eq.${authData.user.id},email.eq.${email}`)
    .limit(1)
    .maybeSingle();

  if (profile?.status === 'suspended') {
    throw new ForbiddenException('Akun Anda sedang dinonaktifkan oleh administrator.');
  }

  return {
    id: profile?.id || authData.user.id,
    email: profile?.email || email,
    username:
      profile?.username ||
      authData.user.user_metadata?.username ||
      email.split('@')[0],
    role: normalizeRole(profile?.role),
    level: Number(profile?.level || 1),
    exp: Number(profile?.exp || 0),
    status: profile?.status || 'active',
    badges: Array.isArray(profile?.badges) ? profile.badges : ['First Blood'],
  };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly supabaseService: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const user = await resolveUserFromRequest(req, this.supabaseService);
    if (!user) {
      throw new UnauthorizedException('Sesi tidak valid atau belum login.');
    }
    req.user = user;
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly supabaseService: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    try {
      req.user = await resolveUserFromRequest(req, this.supabaseService);
    } catch {
      req.user = null;
    }
    return true;
  }
}
