import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

export interface AuditEntryInput {
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, any>;
}

@Injectable()
export class AuditService {
  constructor(private readonly supabaseService: SupabaseService) {}

  async record(entry: AuditEntryInput): Promise<void> {
    try {
      const supabase = this.supabaseService.getClient();
      await supabase.from('audit_logs').insert({
        actor_id: entry.actorId,
        actor_name: entry.actorName,
        actor_role: entry.actorRole,
        action: entry.action,
        target_type: entry.targetType,
        target_id: entry.targetId,
        details: entry.details || {},
      });
    } catch {
      // Never block primary operations if audit_logs table isn't migrated yet
    }
  }

  async findRecent(limit = 60) {
    const supabase = this.supabaseService.getClient();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) return [];
    return data || [];
  }
}
