import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  getActiveClientCount,
  getRecentEvents,
  registerSseClient,
} from '../services/realtimeService.js';

const router = Router();

router.get('/stream', requireAuth, (req, res) => {
  registerSseClient(req, res);
});

router.get('/recent', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  res.json({
    activeClients: getActiveClientCount(),
    events: getRecentEvents(limit),
  });
});

export default router;
