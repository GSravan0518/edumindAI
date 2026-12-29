import { executeQuery, isDemoMode } from '../config/databases.js';

let initialized = false;
const memorySessions = new Map();

async function ensureTables() {
  if (initialized || isDemoMode('academic')) return;
  try {
    await executeQuery(
      'academic',
      `CREATE TABLE IF NOT EXISTS chat_sessions (
        session_id VARCHAR(80) PRIMARY KEY,
        user_email VARCHAR(120) NOT NULL,
        title VARCHAR(160) NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    );
    await executeQuery(
      'academic',
      `CREATE TABLE IF NOT EXISTS chat_messages (
        message_id SERIAL PRIMARY KEY,
        session_id VARCHAR(80) NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL,
        content TEXT NOT NULL,
        meta_json JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`
    );
    initialized = true;
  } catch (err) {
    console.warn('[EduMind ChatHistory] Could not initialize DB tables:', err.message);
  }
}

export async function listUserSessions(userEmail) {
  if (isDemoMode('academic')) {
    return (memorySessions.get(userEmail) || []).slice(0, 20);
  }
  await ensureTables();
  try {
    const sessions = await executeQuery(
      'academic',
      `SELECT session_id AS id, title, EXTRACT(EPOCH FROM updated_at) * 1000 AS "updatedAt"
       FROM chat_sessions
       WHERE user_email = $1
       ORDER BY updated_at DESC
       LIMIT 20`,
      [userEmail]
    );
    if (!sessions.length) return [];

    const enriched = await Promise.all(
      sessions.map(async (s) => {
        const msgs = await executeQuery(
          'academic',
          `SELECT role, content, meta_json FROM chat_messages WHERE session_id = $1 ORDER BY message_id ASC LIMIT 40`,
          [s.id]
        );
        return {
          id: s.id,
          title: s.title,
          updatedAt: Number(s.updatedAt),
          messages: msgs.map((m) => ({
            role: m.role,
            ...(m.role === 'user' ? { content: m.content } : { answer: m.content, ...(m.meta_json || {}) }),
          })),
        };
      })
    );
    return enriched;
  } catch {
    return memorySessions.get(userEmail) || [];
  }
}

export async function saveChatExchange(userEmail, sessionId, userQuestion, assistantPayload) {
  if (!sessionId || !userEmail) return;
  const title = userQuestion.length > 48 ? `${userQuestion.slice(0, 48)}...` : userQuestion;

  if (isDemoMode('academic')) {
    const list = memorySessions.get(userEmail) || [];
    let sess = list.find((s) => s.id === sessionId);
    if (!sess) {
      sess = { id: sessionId, title, updatedAt: Date.now(), messages: [] };
      list.unshift(sess);
    }
    sess.updatedAt = Date.now();
    sess.messages.push(
      { role: 'user', content: userQuestion },
      { role: 'assistant', ...assistantPayload }
    );
    memorySessions.set(userEmail, list.slice(0, 20));
    return;
  }

  await ensureTables();
  try {
    await executeQuery(
      'academic',
      `INSERT INTO chat_sessions (session_id, user_email, title, updated_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (session_id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP`,
      [sessionId, userEmail, title]
    );
    await executeQuery(
      'academic',
      `INSERT INTO chat_messages (session_id, role, content, meta_json) VALUES ($1, 'user', $2, NULL)`,
      [sessionId, userQuestion]
    );
    const meta = {
      mode: assistantPayload.mode,
      databasesUsed: assistantPayload.databasesUsed || [],
      joinKey: assistantPayload.joinKey || null,
      rowCount: assistantPayload.rowCount || 0,
      chart: assistantPayload.chart || { type: 'none' },
      queries: assistantPayload.queries || [],
      data: (assistantPayload.data || []).slice(0, 50),
    };
    await executeQuery(
      'academic',
      `INSERT INTO chat_messages (session_id, role, content, meta_json) VALUES ($1, 'assistant', $2, $3::jsonb)`,
      [sessionId, assistantPayload.answer || '', JSON.stringify(meta)]
    );
  } catch (err) {
    console.warn('[EduMind ChatHistory] Save failed:', err.message);
  }
}

export async function deleteUserSession(userEmail, sessionId) {
  if (isDemoMode('academic')) {
    const list = (memorySessions.get(userEmail) || []).filter((s) => s.id !== sessionId);
    memorySessions.set(userEmail, list);
    return;
  }
  await ensureTables();
  try {
    await executeQuery(
      'academic',
      `DELETE FROM chat_sessions WHERE session_id = $1 AND user_email = $2`,
      [sessionId, userEmail]
    );
  } catch {
    // Ignore
  }
}
