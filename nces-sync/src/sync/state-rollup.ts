import type { SupabaseClient } from '@supabase/supabase-js';
import { ALL_STATE_CODES } from '../config/states.js';
import { SYNC_CONFIG } from '../config/sync-config.js';
import type { Logger } from '../lib/logger.js';

/**
 * Rebuild nces_state_rollup (state/country totals shown in the map's bottom panel).
 * Needs sql/migrations/020_nces_state_rollup.sql. Returns the number of failed steps.
 */
export async function refreshStateRollup(db: SupabaseClient, logger: Logger): Promise<number> {
  let failed = 0;
  for (const state of ALL_STATE_CODES) {
    let rows = 0;
    for (const year of SYNC_CONFIG.schoolYears) {
      const { data, error } = await db.rpc('nces_refresh_state_rollup', {
        p_state: state,
        p_year: year,
      });
      if (!error) {
        rows += Number(data) || 0;
        continue;
      }
      if (error.code === 'PGRST202') {
        logger.warn('State totals not set up: run sql/migrations/020_nces_state_rollup.sql in Supabase');
        return failed + 1;
      }
      failed++;
      logger.warn('State totals refresh failed', { state, year, error: error.message });
    }
    logger.info('State totals refreshed', { state, rows });
  }
  return failed;
}
