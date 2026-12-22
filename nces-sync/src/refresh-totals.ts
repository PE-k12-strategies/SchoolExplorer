import 'dotenv/config';
import { createLogger } from './lib/logger.js';
import { createServiceClient } from './lib/supabase-client.js';
import { refreshStateRollup } from './sync/state-rollup.js';

const failed = await refreshStateRollup(createServiceClient(), createLogger(false));
if (failed) process.exitCode = 1;
