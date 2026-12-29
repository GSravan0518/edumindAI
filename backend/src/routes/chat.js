import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { processNaturalLanguageQuery } from '../services/aiService.js';
import { listUserSessions, saveChatExchange, deleteUserSession } from '../services/chatHistoryService.js';
import { getObservabilityMetrics } from '../services/queryCache.js';
import { listToolsForRole } from '../services/agentToolRegistry.js';
import { recordAuditEvent, getAuditLogs } from '../services/auditService.js';

const router = Router();

const chatSchema = z.object({
  question: z.string().min(1, 'Please enter a message.').max(4000),
  sessionId: z.string().max(80).nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(12000),
      })
    )
    .max(20)
    .optional()
    .default([]),
});

router.get('/suggestions', requireAuth, (req, res) => {
  res.json({
    suggestions: [
      'Find students who have attendance below 75%, pending fees, and scored below 40 in Mathematics.',
      'Show all students with pending or overdue fees and their remaining balance.',
      'Which students have attendance below 75%?',
      'List top 5 students by average marks across all subjects.',
      'Show total fee collection vs pending amount by class.',
    ],
  });
});

router.get('/history', requireAuth, async (req, res, next) => {
  try {
    const sessions = await listUserSessions(req.user.email);
    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

router.delete('/history/:sessionId', requireAuth, async (req, res, next) => {
  try {
    await deleteUserSession(req.user.email, req.params.sessionId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/metrics', requireAuth, requireRole('admin'), (req, res) => {
  res.json(getObservabilityMetrics());
});

router.get('/audit', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const logs = await getAuditLogs(50);
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

router.get('/tools', requireAuth, (req, res) => {
  res.json({
    role: req.user.role,
    tools: listToolsForRole(req.user.role),
  });
});

const confirmActionSchema = z.object({
  proposalId: z.string().min(4).max(80),
  actionType: z.enum(['fee_reminders', 'attendance_alerts', 'parent_notification']),
  decision: z.enum(['approve', 'dismiss']),
  recipientCount: z.number().int().min(0).max(1000).optional().default(0),
});

router.post('/actions/confirm', requireAuth, validateBody(confirmActionSchema), async (req, res, next) => {
  try {
    const { proposalId, actionType, decision, recipientCount } = req.validatedBody;
    if (actionType === 'fee_reminders' && !['admin', 'accountant'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for fee reminder actions.' });
    }
    if (actionType === 'attendance_alerts' && !['admin', 'teacher'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for attendance alert actions.' });
    }

    await recordAuditEvent({
      userEmail: req.user.email,
      role: req.user.role,
      question: `Action ${decision}: ${actionType} (${proposalId}, ${recipientCount} recipients)`,
      databasesUsed: [],
      rowCount: recipientCount,
      status: decision === 'approve' ? 'draft_approved' : 'draft_dismissed',
    });

    res.json({
      proposalId,
      actionType,
      status: decision === 'approve' ? 'approved_draft_logged' : 'dismissed',
      mutatedDatabase: false,
      message:
        decision === 'approve'
          ? `Draft ${actionType.replace('_', ' ')} (${proposalId}) has been recorded as approved in the audit log. Live delivery remains read-only until an external messaging channel is enabled.`
          : `Draft ${actionType.replace('_', ' ')} (${proposalId}) was dismissed. No records were modified.`,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, validateBody(chatSchema), async (req, res, next) => {
  try {
    const { question, sessionId, history } = req.validatedBody;
    const result = await processNaturalLanguageQuery(question, () => {}, history, req.user, sessionId);
    if (sessionId) {
      saveChatExchange(req.user.email, sessionId, question, result).catch(() => {});
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/stream', requireAuth, validateBody(chatSchema), async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const { question, sessionId, history } = req.validatedBody;
    const result = await processNaturalLanguageQuery(
      question,
      (stage, info) => {
        if (stage === 'token') {
          sendEvent('token', { delta: info.delta });
        } else {
          sendEvent('progress', { stage, ...info });
        }
      },
      history,
      req.user,
      sessionId
    );
    if (sessionId) {
      saveChatExchange(req.user.email, sessionId, question, result).catch(() => {});
    }
    sendEvent('result', result);
  } catch (err) {
    sendEvent('error', { error: err.message || 'Failed to process your question.' });
  } finally {
    res.end();
  }
});

export default router;
