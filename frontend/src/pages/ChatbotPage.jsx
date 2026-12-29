import { useEffect, useRef, useState } from 'react';
import {
  Send,
  User,
  Database,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Plus,
  Table2,
  History,
  Trash2,
  RotateCcw,
  Copy,
  Check,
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
  const [streamingText, setStreamingText] = useState('');
  const [expandedDetails, setExpandedDetails] = useState({});
  const [expandedSteps, setExpandedSteps] = useState({});
  const [actionStates, setActionStates] = useState({});
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState(null);
  const bottomRef = useRef(null);

  const handleCopy = async (idx, text) => {
    try {
      await navigator.clipboard?.writeText(text || '');
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  useEffect(() => {
    api
      .get('/chat/history')
      .then(({ data }) => {
        if (Array.isArray(data?.sessions) && data.sessions.length > 0) {
          setSessions((prev) => {
            const byId = new Map(prev.map((s) => [s.id, s]));
            for (const srv of data.sessions) {
              if (!byId.has(srv.id) || (srv.messages?.length || 0) >= (byId.get(srv.id)?.messages?.length || 0)) {
                byId.set(srv.id, srv);
              }
            }
            const merged = [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 20);
            try {
              localStorage.setItem(storageKey, JSON.stringify(merged));
            } catch {
              // Ignore
            }
            return merged;
          });
        }
      })
      .catch(() => {});
  }, [storageKey]);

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
    setExpandedSteps({});
    setActionStates({});
    setQuestion('');
    setHistoryOpen(false);
  };

  const loadSession = (session) => {
    if (loading) return;
    setActiveSessionId(session.id);
    setMessages(session.messages || []);
    setExpandedDetails({});
    setExpandedSteps({});
    setActionStates({});
    setHistoryOpen(false);
  };

  const handleActionDecision = async (msgIdx, proposal, decision) => {
    setActionStates((prev) => ({ ...prev, [msgIdx]: { status: 'submitting' } }));
    try {
      const { data } = await api.post('/chat/actions/confirm', {
        proposalId: proposal.proposalId,
        actionType: proposal.actionType,
        decision,
        recipientCount: proposal.recipientCount || 0,
      });
      setActionStates((prev) => ({ ...prev, [msgIdx]: { status: data.status, message: data.message } }));
    } catch (err) {
      setActionStates((prev) => ({
        ...prev,
        [msgIdx]: { status: 'error', message: err.response?.data?.error || 'Could not record confirmation.' },
      }));
    }
  };

  const deleteSession = (e, sessionId) => {
    e.stopPropagation();
    api.delete(`/chat/history/${sessionId}`).catch(() => {});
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

  const askQuestion = async (e, retryText = null) => {
    e?.preventDefault();
    const q = (retryText ?? question).trim();
    if (!q || loading) return;

    const historyPayload = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: String(m.role === 'user' ? m.content : m.answer || '').slice(0, 1500),
      }));

    if (!retryText) {
      setMessages((prev) => [...prev, { role: 'user', content: q }]);
      setQuestion('');
    }
    setLoading(true);
    setLiveStage('Thinking...');
    setStreamingText('');

    try {
      const baseUrl = import.meta.env.VITE_API_URL || '/api';
      const token = localStorage.getItem('edumind_token');
      const response = await fetch(`${baseUrl}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: q, sessionId: activeSessionId, history: historyPayload }),
      });

      if (response.status === 401) {
        localStorage.removeItem('edumind_token');
        localStorage.removeItem('edumind_user');
        window.location.href = '/login';
        return;
      }

      if (response.status === 400) {
        const errBody = await response.json().catch(() => ({}));
        const fieldMsgs = errBody?.details ? Object.values(errBody.details).flat().filter(Boolean) : [];
        throw new Error(fieldMsgs[0] || errBody?.error || 'Validation failed');
      }

      if (!response.ok || !response.body) {
        const { data } = await api.post('/chat', { question: q, sessionId: activeSessionId, history: historyPayload });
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
            let payload;
            try {
              payload = JSON.parse(line.slice(5).trim());
            } catch {
              continue;
            }
            if (currentEvent === 'progress') {
              setLiveStage(payload.message || payload.stage);
            } else if (currentEvent === 'token') {
              setStreamingText((prev) => prev + (payload.delta || ''));
            } else if (currentEvent === 'result') {
              setStreamingText('');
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
          failedQuestion: q,
          error: err.response?.data?.error || err.message || 'Failed to process your question.',
        },
      ]);
    } finally {
      setLoading(false);
      setLiveStage('');
      setStreamingText('');
    }
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col h-[calc(100vh-4rem)]">
      <div className="pb-3 border-b border-slate-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <ChatbotAvatar size="md" showStatus />
          <div>
            <h2 className="text-base font-semibold text-slate-900 leading-tight">EduMind AI</h2>
            <p className="text-[11px] text-slate-500">Autonomous School Management Agent</p>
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

      <div className="flex-1 overflow-y-auto py-6 px-2 space-y-6">
        {messages.length === 0 && !loading && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <div className="mb-4">
              <ChatbotAvatar size="lg" showStatus />
            </div>
            <h3 className="text-xl font-semibold text-slate-800">How can I help you today?</h3>
            <p className="text-sm text-slate-500 mt-1 max-w-md">
              Ask me anything about students, faculty, attendance, academics, or school finances.
            </p>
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
                  <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-2.5 rounded-2xl rounded-tl-sm text-sm flex items-center justify-between gap-3">
                    <span>{msg.error}</span>
                    {msg.failedQuestion && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => askQuestion(null, msg.failedQuestion)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-xs font-medium text-rose-700 hover:bg-rose-100 shrink-0 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm space-y-3">
                    <FormattedText text={msg.answer} />

                    {msg.actionProposal && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-amber-900 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {msg.actionProposal.title}
                            </p>
                            <p className="text-amber-800 mt-0.5">{msg.actionProposal.description}</p>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium shrink-0">
                            {actionStates[idx]?.status === 'approved_draft_logged'
                              ? 'Approved (Draft)'
                              : actionStates[idx]?.status === 'dismissed'
                                ? 'Dismissed'
                                : 'Awaiting Confirmation'}
                          </span>
                        </div>
                        {msg.actionProposal.preview?.length > 0 && (
                          <div className="space-y-1.5 bg-white/80 border border-amber-100 rounded-lg p-2.5 max-h-36 overflow-y-auto">
                            {msg.actionProposal.preview.map((item, pIdx) => (
                              <div key={pIdx} className="text-[11px] text-slate-700 border-b border-slate-100 last:border-0 pb-1 last:pb-0">
                                <span className="font-medium text-slate-900">{item.recipient}:</span> {item.message}
                              </div>
                            ))}
                          </div>
                        )}
                        {actionStates[idx]?.message ? (
                          <p className="text-[11px] font-medium text-slate-700">{actionStates[idx].message}</p>
                        ) : (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={actionStates[idx]?.status === 'submitting'}
                              onClick={() => handleActionDecision(idx, msg.actionProposal, 'approve')}
                              className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-medium transition disabled:opacity-50"
                            >
                              Confirm Draft
                            </button>
                            <button
                              type="button"
                              disabled={actionStates[idx]?.status === 'submitting'}
                              onClick={() => handleActionDecision(idx, msg.actionProposal, 'dismiss')}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium transition disabled:opacity-50"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    )}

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
                        {msg.verification?.passed && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700">
                            <ShieldCheck className="w-3 h-3" />
                            Verified
                          </span>
                        )}
                        {msg.reportMeta?.title && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700">
                            <FileSpreadsheet className="w-3 h-3" />
                            Report Ready
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleCopy(idx, msg.answer)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="text-emerald-600">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>

                        {(msg.data?.length > 1 || (msg.data?.length === 1 && Object.keys(msg.data[0] || {}).length > 2)) && (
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

                        {(msg.data?.length > 1 || (msg.data?.length === 1 && Object.keys(msg.data[0] || {}).length > 2)) && (
                          <button
                            type="button"
                            onClick={() =>
                              exportRowsToCsv(msg.reportMeta?.csvFilename || `edumind-report-${idx + 1}.csv`, msg.data)
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {msg.reportMeta ? 'Report CSV' : 'CSV'}
                          </button>
                        )}

                        {(msg.agentTrace?.length > 0 || msg.verification?.checks?.length > 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            {expandedSteps[idx] ? 'Hide steps' : 'Agent steps'}
                          </button>
                        )}
                      </div>
                    </div>

                    {expandedSteps[idx] && (msg.agentTrace?.length > 0 || msg.verification?.checks?.length > 0) && (
                      <div className="space-y-3 bg-slate-50 border border-slate-200 p-3.5 rounded-xl text-xs">
                        {msg.agentTrace?.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="font-semibold text-slate-700 text-[11px] uppercase tracking-wider">Execution Steps</p>
                            {msg.agentTrace.map((step, sIdx) => (
                              <div key={sIdx} className="flex items-center justify-between gap-2 text-slate-700">
                                <span className="flex items-center gap-1.5">
                                  <CheckCircle2
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      step.status === 'completed'
                                        ? 'text-emerald-600'
                                        : step.status === 'blocked'
                                          ? 'text-amber-600'
                                          : 'text-rose-500'
                                    }`}
                                  />
                                  <span>{step.label}</span>
                                </span>
                                <span className="text-[11px] text-slate-500 shrink-0">
                                  {step.rowCount > 0 ? `${step.rowCount} records · ` : ''}
                                  {step.durationMs}ms
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {msg.verification?.checks?.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-slate-200">
                            <p className="font-semibold text-slate-700 text-[11px] uppercase tracking-wider">Verification Checks</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {msg.verification.checks.map((chk, cIdx) => (
                                <div key={cIdx} className="flex items-start gap-1.5 text-[11px] text-slate-600">
                                  <ShieldCheck
                                    className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${chk.passed ? 'text-emerald-600' : 'text-amber-600'}`}
                                  />
                                  <span>
                                    <strong className="text-slate-800">{chk.name}:</strong> {chk.detail}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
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
            {streamingText ? (
              <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm max-w-2xl">
                <FormattedText text={streamingText} />
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-2.5 text-sm text-slate-600 flex items-center gap-2 shadow-sm">
                <Loader2 className="w-4 h-4 text-brand-600 animate-spin shrink-0" />
                <span>{liveStage || 'Thinking...'}</span>
              </div>
            )}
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
