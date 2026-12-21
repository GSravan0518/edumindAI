import { Router } from 'express';
import { checkDatabaseHealth } from '../config/databases.js';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const databases = await checkDatabaseHealth();
    const allConnected = Object.values(databases).every((d) => d.status === 'connected');
    res.status(allConnected ? 200 : 503).json({
      service: 'EduMind AI Backend',
      status: allConnected ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      databases,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
