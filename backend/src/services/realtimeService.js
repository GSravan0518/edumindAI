import crypto from 'node:crypto';

const MAX_RECENT_EVENTS = 50;
const HEARTBEAT_INTERVAL_MS = 25000;

const clients = new Set();
const recentEvents = [];

/**
 * Broadcasts a real-time school event to all connected SSE clients
 * and stores it in the recent-activity ring buffer.
 */
export function publishEvent({
  type,
  title,
  message,
  severity = 'info',
  category = 'system',
  actor = null,
  data = {},
}) {
  const event = {
    id: crypto.randomUUID(),
    type,
    title,
    message,
    severity,
    category,
    actor: actor ? { name: actor.name, role: actor.role } : null,
    data,
    timestamp: new Date().toISOString(),
  };

  recentEvents.unshift(event);
  if (recentEvents.length > MAX_RECENT_EVENTS) {
    recentEvents.length = MAX_RECENT_EVENTS;
  }

  const payload = `event: school_event\ndata: ${JSON.stringify(event)}\n\n`;
  for (const client of clients) {
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client);
    }
  }

  return event;
}

/**
 * Returns the most recent broadcast events.
 */
export function getRecentEvents(limit = 20) {
  return recentEvents.slice(0, limit);
}

/**
 * Returns the count of active SSE subscribers.
 */
export function getActiveClientCount() {
  return clients.size;
}

/**
 * Registers an Express response as a Server-Sent Events (SSE) stream.
 */
export function registerSseClient(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const client = {
    id: crypto.randomUUID(),
    user: req.user,
    res,
  };
  clients.add(client);

  // Send initial handshake + recent events snapshot
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      clientId: client.id,
      activeClients: clients.size,
      recentEvents: getRecentEvents(15),
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, HEARTBEAT_INTERVAL_MS);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
}
