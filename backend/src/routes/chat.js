import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { processNaturalLanguageQuery } from '../services/aiService.js';

const router = Router();

const chatSchema = z.object({
  question: z.string().min(1, 'Please enter a message.').max(500),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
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

router.post('/', requireAuth, validateBody(chatSchema), async (req, res, next) => {
  try {
    const { question, history } = req.validatedBody;
    const result = await processNaturalLanguageQuery(question, () => {}, history);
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
    const { question, history } = req.validatedBody;
    const result = await processNaturalLanguageQuery(
      question,
      (stage, info) => {
        sendEvent('progress', { stage, ...info });
      },
      history
    );
    sendEvent('result', result);
  } catch (err) {
    sendEvent('error', { error: err.message || 'Failed to process your question.' });
  } finally {
    res.end();
  }
});

export default router;
