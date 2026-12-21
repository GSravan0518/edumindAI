import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { getRealTimeRiskAlerts } from '../services/riskAlertService.js';
import { publishEvent } from '../services/realtimeService.js';

const router = Router();
router.use(requireAuth);

router.get('/risk', async (req, res, next) => {
  try {
    const result = await getRealTimeRiskAlerts();
    res.json({
      generatedAt: new Date().toISOString(),
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

const notifySchema = z.object({
  student_id: z.coerce.number().int().positive(),
  student_name: z.string().min(2).max(120),
  risk_level: z.enum(['Critical', 'High', 'Moderate', 'Low']),
  channel: z.enum(['Parent SMS/Email', 'Counselor Referral', 'Fee Reminder']).default('Parent SMS/Email'),
  note: z.string().max(300).optional().default(''),
});

router.post('/notify', requireRole('admin', 'teacher', 'accountant'), validateBody(notifySchema), (req, res) => {
  const { student_id, student_name, risk_level, channel, note } = req.validatedBody;
  const event = publishEvent({
    type: 'alert:intervention',
    title: `Intervention Dispatched (${channel})`,
    message: `${risk_level} risk alert sent for ${student_name}${note ? `: ${note}` : '.'}`,
    severity: risk_level === 'Critical' ? 'critical' : 'warning',
    category: 'alert',
    actor: req.user,
    data: { student_id, student_name, risk_level, channel, note },
  });

  res.status(201).json({
    message: 'Intervention alert dispatched in real time.',
    event,
  });
});

export default router;
