import { SetMetadata } from '@nestjs/common';

export type AppRole = 'super_admin' | 'editor' | 'author' | 'reader';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: AppRole[]) => SetMetadata(ROLES_KEY, roles);

export function normalizeRole(role?: string | null): AppRole {
  const r = (role || 'reader').toLowerCase().trim();
  if (r === 'admin' || r === 'super_admin') return 'super_admin';
  if (r === 'editor') return 'editor';
  if (r === 'author') return 'author';
  return 'reader';
}
