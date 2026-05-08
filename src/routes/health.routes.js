import { Router } from 'express';
import { supabase } from '../lib/supabase.js';
import { env } from '../config/env.js';

const router = Router();

router.get('/health', async (req, res) => {
  const dbOk = !!supabase();
  return res.json({
    status: 'ok',
    service: 'zeleno-store',
    env: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    db: dbOk ? 'connected' : 'unavailable'
  });
});

export default router;
