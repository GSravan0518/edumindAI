import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';

import authRoutes from './routes/auth.js';
import healthRoutes from './routes/health.js';
import chatRoutes from './routes/chat.js';
import academicRoutes from './routes/academic.js';
import financeRoutes from './routes/finance.js';
import attendanceRoutes from './routes/attendance.js';
import dashboardRoutes from './routes/dashboard.js';
import eventsRoutes from './routes/events.js';
import alertsRoutes from './routes/alerts.js';

const app = express();
app.set('trust proxy', 1);

const allowedOrigins = env.FRONTEND_URL.split(',').map((s) => s.trim());

const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        origin.endsWith('.vercel.app') ||
        (env.NODE_ENV !== 'production' && LOCAL_ORIGIN_RE.test(origin))
      ) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

app.get('/', (_req, res) => {
  res.json({
    service: 'EduMind AI Backend',
    status: 'running',
    health: '/api/health',
  });
});

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/academic', academicRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/alerts', alertsRoutes);

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Centralized error handler
app.use((err, req, res, _next) => {
  const status = err.statusCode || 500;
  if (env.NODE_ENV !== 'test') {
    console.error('[EduMind Error]', err.message);
  }
  res.status(status).json({
    error: status === 500 ? 'Internal server error' : err.message,
    ...(env.NODE_ENV === 'development' && { details: err.message }),
  });
});

export default app;
