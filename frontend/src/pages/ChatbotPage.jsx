import { useEffect, useRef, useState } from 'react';
import {
  Send,
  User,
  Database,
  Code2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Plus,
  Table2,
  History,
  Trash2,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import DynamicChart from '../components/DynamicChart';
import ChatbotAvatar from '../components/ChatbotAvatar';
import { exportRowsToCsv } from '../utils/exportCsv';

function FormattedText({ text }) {
  if (!text) return null;
  const lines = text.split('\n');

  const renderInline = (line) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <span key={i}>{part}</span>
      )
    );
  };

  return (
    <div className="space-y-1.5 text-sm text-slate-800 leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('- ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-brand-600 mt-1.5 w-1.5 h-1.5 rounded-full bg-brand-500 shrink-0" />
              <span>{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

export default function ChatbotPage() {
  const { user } = useAuth();
  const storageKey = `edumind_chat_sessions_${user?.email || 'guest'}`;

  const [sessions, setSessions] = useState(() => {
    try {
      const raw = localStorage.getItem(`edumind_chat_sessions_${user?.email || 'guest'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [activeSessionId, setActiveSessionId] = useState(() => {
    try {
      const raw = localStorage.getItem(`edumind_chat_sessions_${user?.email || 'guest'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return parsed[0]?.id || `chat-${Date.now()}`;
    } catch {
      return `chat-${Date.now()}`;
    }
  });
  const [messages, setMessages] = useState(() => {
    try {
      const raw = localStorage.getItem(`edumind_chat_sessions_${user?.email || 'guest'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return parsed[0]?.messages || [];
    } catch {
      return [];
    }
  });

  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [liveStage, setLiveStage] = useState('');
  const [expandedDetails, setExpandedDetails] = useState({});
  const [expandedSql, setExpandedSql] = useState({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottomRef = useRef(null);

  // Persist current conversation into sessions list in localStorage
  useEffect(() => {
    if (!messages.length) return;
    const firstUser = messages.find((m) => m.role === 'user')?.content || 'Conversation';
    const title = firstUser.length > 48 ? `${firstUser.slice(0, 48)}...` : firstUser;

    setSessions((prev) => {
      const existingIdx = prev.findIndex((s) => s.id === activeSessionId);
      const updatedSession = {
        id: activeSessionId,
        title,
        updatedAt: Date.now(),
        messages: messages.slice(-40),
      };
      const next =
        existingIdx >= 0
          ? [updatedSession, ...prev.filter((s) => s.id !== activeSessionId)]
          : [updatedSession, ...prev];
      const trimmed = next.slice(0, 20);
      try {
        localStorage.setItem(storageKey, JSON.stringify(trimmed));
      } catch {
        // Ignore storage quota errors
      }
      return trimmed;
    });
  }, [messages, activeSessionId, storageKey]);

  useEffect(() => {
    if (messages.length > 0 || loading) {
      const timer = setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [messages, loading, liveStage]);

  const startNewChat = () => {
    if (loading) return;
    setActiveSessionId(`chat-${Date.now()}`);
    setMessages([]);
    setExpandedDetails({});
    setExpandedSql({});
    setQuestion('');
    setHistoryOpen(false);
  };

  const loadSession = (session) => {
    if (loading) return;
    setActiveSessionId(session.id);
    setMessages(session.messages || []);
    setExpandedDetails({});
    setExpandedSql({});
    setHistoryOpen(false);
  };

  const deleteSession = (e, sessionId) => {
    e.stopPropagation();
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });
    if (sessionId === activeSessionId) {
      startNewChat();
    }
  };

  const askQuestion = async (e) => {
    e?.preventDefault();
    const q = question.trim();
    if (!q || loading) return;

    const historyPayload = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.role === 'user' ? m.content : m.answer || '',
      }));

    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    setQuestion('');
    setLoading(true);
    setLiveStage('Thinking...');

    try {
      const baseUrl = import.meta.env.VITE_API_URL || '/api';
      const token = localStorage.getItem('edumind_token');
      const response = await fetch(`${baseUrl}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: q, history: historyPayload }),
      });

      if (!response.ok || !response.body) {
        const { data } = await api.post('/chat', { question: q, history: historyPayload });
        setMessages((prev) => [...prev, { role: 'assistant', ...data }]);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const payload = JSON.parse(line.slice(5).trim());
            if (currentEvent === 'progress') {
              setLiveStage(payload.message || payload.stage);
            } else if (currentEvent === 'result') {
              setMessages((prev) => [...prev, { role: 'assistant', ...payload }]);
            } else if (currentEvent === 'error') {
              throw new Error(payload.error || 'Failed to process your question.');
            }
          }
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          error: err.response?.data?.error || err.message || 'Failed to process your question.',
        },
      ]);
    } finally {
      setLoading(false);
      setLiveStage('');
    }
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col h-[calc(100vh-4rem)]">
      <div className="pb-3 border-b border-slate-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ChatbotAvatar size="md" showStatus />
          <div>
            <h2 className="text-base font-semibold text-slate-900 leading-tight">EduMind AI</h2>
            <p className="text-[11px] text-slate-500">School Database Assistant</p>
          </div>
        </div>

        <div className="relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition"
          >
            <History className="w-3.5 h-3.5" />
            History{sessions.length > 0 ? ` (${sessions.length})` : ''}
          </button>

          <button
            type="button"
            onClick={startNewChat}
            disabled={loading || messages.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            New Chat
          </button>

          {historyOpen && (
            <div className="absolute right-0 top-10 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-30 p-2 space-y-1 max-h-80 overflow-y-auto">
              <div className="px-2 py-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Previous Conversations
              </div>
              {sessions.length === 0 ? (
                <p className="text-xs text-slate-400 px-2 py-4 text-center">No saved conversations yet.</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    onClick={() => loadSession(s)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-xs transition ${
                      s.id === activeSessionId
                        ? 'bg-brand-50 text-brand-700 font-medium'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{s.title}</p>
                      <p className="text-[10px] text-slate-400">
                        {s.messages?.length || 0} messages · {new Date(s.updatedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => deleteSession(e, s.id)}
                      title="Delete conversation"
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-6 space-y-6 pr-1">
        {messages.length === 0 && !loading && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <div className="mb-4">
              <ChatbotAvatar size="lg" showStatus />
            </div>
            <h3 className="text-xl font-semibold text-slate-800">How can I help you today?</h3>
          </div>
        )}

        {messages.map((msg, idx) =>
          msg.role === 'user' ? (
            <div key={idx} className="flex items-end justify-end gap-2.5">
              <div className="bg-brand-600 text-white px-4 py-2.5 rounded-2xl rounded-br-sm max-w-xl text-sm shadow-sm leading-relaxed">
                {msg.content}
              </div>
              <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0" title={user?.name || 'You'}>
                <User className="w-3.5 h-3.5" />
              </div>
            </div>
          ) : (
            <div key={idx} className="flex items-start gap-3">
              <div className="mt-0.5">
                <ChatbotAvatar size="sm" />
              </div>

              <div className="flex-1 min-w-0 space-y-2.5">
                {msg.error ? (
                  <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-2.5 rounded-2xl rounded-tl-sm text-sm">
                    {msg.error}
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm space-y-3">
                    <FormattedText text={msg.answer} />

                    {(msg.data?.length > 0 || msg.queries?.length > 0) && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(msg.databasesUsed || []).map((db) => (
                            <span
                              key={db}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600"
                            >
                              <Database className="w-3 h-3" />
                              {db}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-3">
                          {msg.data?.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDetails((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
                            >
                              <Table2 className="w-3.5 h-3.5" />
                              {expandedDetails[idx]
                                ? 'Hide table & chart'
                                : `View table & chart (${msg.data.length})`}
                              {expandedDetails[idx] ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {msg.data?.length > 0 && (
                            <button
                              type="button"
                              onClick={() => exportRowsToCsv(`edumind-query-${idx + 1}.csv`, msg.data)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                            >
                              <Download className="w-3.5 h-3.5" />
                              CSV
                            </button>
                          )}

                          {msg.queries?.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSql((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                            >
                              <Code2 className="w-3.5 h-3.5" />
                              SQL
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {expandedSql[idx] && msg.queries?.length > 0 && (
                      <div className="space-y-2 bg-slate-900 text-slate-100 p-3.5 rounded-xl text-xs font-mono overflow-x-auto">
                        {msg.queries.map((q, qIdx) => (
                          <div key={qIdx} className="space-y-1 pb-2 border-b border-slate-800 last:border-0 last:pb-0">
                            <div className="flex items-center justify-between text-emerald-400">
                              <span>
                                [{q.db}] {q.purpose}
                              </span>
                              <span>
                                {q.rowCount} rows · {q.durationMs}ms
                              </span>
                            </div>
                            <pre className="whitespace-pre-wrap text-slate-300">{q.sql}</pre>
                          </div>
                        ))}
                      </div>
                    )}

                    {expandedDetails[idx] && (
                      <div className="space-y-3 pt-1">
                        {msg.chart?.type && msg.chart.type !== 'none' && msg.data?.length > 0 && (
                          <DynamicChart chart={msg.chart} data={msg.data} />
                        )}
                        {msg.data?.length > 0 && (
                          <DataTable rows={msg.data} emptyMessage="No matching records found." />
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {loading && (
          <div className="flex items-start gap-3">
            <ChatbotAvatar size="sm" thinking />
            <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm text-slate-600 flex items-center gap-2 shadow-sm">
              <Loader2 className="w-4 h-4 text-brand-600 animate-spin shrink-0" />
              <span>{liveStage || 'Thinking...'}</span>
            </div>
          </div>
        )}

        <div ref={bottomRef} className="h-2" />
      </div>

      <form
        onSubmit={askQuestion}
        className="mt-2 bg-white border border-slate-300 rounded-2xl p-2 shadow-md flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Message EduMind AI..."
          className="flex-1 px-3 py-2 text-sm focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
}
