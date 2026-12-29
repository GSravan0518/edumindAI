/**
 * Context-Aware Conversation Manager.
 *
 * Maintains isolated, expiring per-user per-session context (last entity,
 * grade/class filter, subject, date, exam, rank list) so multi-turn follow-ups
 * like "Who is second?", "What about his attendance?", and "Only from Class 10"
 * work accurately without leaking context across users or sessions.
 */

const CONTEXT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_SESSIONS = 500;

const sessionStore = new Map();

function makeKey(userEmail, sessionId) {
  if (!userEmail || !sessionId) return null;
  return `${String(userEmail).toLowerCase()}::${String(sessionId)}`;
}

export function getConversationContext(userEmail, sessionId) {
  const key = makeKey(userEmail, sessionId);
  if (!key) return null;
  const entry = sessionStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessionStore.delete(key);
    return null;
  }
  return entry.context;
}

export function updateConversationContext(userEmail, sessionId, patch = {}) {
  const key = makeKey(userEmail, sessionId);
  if (!key) return null;

  if (sessionStore.size >= MAX_SESSIONS && !sessionStore.has(key)) {
    const oldest = sessionStore.keys().next().value;
    if (oldest) sessionStore.delete(oldest);
  }

  const existing = getConversationContext(userEmail, sessionId) || {};
  const next = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  sessionStore.set(key, { context: next, expiresAt: Date.now() + CONTEXT_TTL_MS });
  return next;
}

export function clearConversationContext(userEmail, sessionId) {
  const key = makeKey(userEmail, sessionId);
  if (key) sessionStore.delete(key);
}
