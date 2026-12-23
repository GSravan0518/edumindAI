import { useEffect, useRef, useState } from 'react';
import {
  Send,
  Bot,
  User,
  Database,
  Code2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import DynamicChart from '../components/DynamicChart';
import { exportRowsToCsv } from '../utils/exportCsv';

const INITIAL_MESSAGE = {
  role: 'assistant',
  answer:
    "Hi! I'm EduMind AI. I'm strictly connected to our school's Academic, Finance, and Attendance databases—ask me anything about students, teachers, marks, fees, or attendance.",
  databasesUsed: [],
  queries: [],
  data: [],
  chart: { type: 'none' },
};

export default function ChatbotPage() {
  const { user } = useAuth();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const [loading, setLoading] = useState(false);
  const [liveStage, setLiveStage] = useState('');
  const [expandedSql, setExpandedSql] = useState({});
  const bottomRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    return () => clearTimeout(timer);
  }, [messages, loading, liveStage]);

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

  const toggleSql = (idx) => {
    setExpandedSql((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-4rem)]">
      <div className="pb-4 border-b border-slate-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-sm">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">EduMind AI</h2>
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Database-only assistant · Academic, Finance & Attendance
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-5 space-y-5 pr-1">
        {messages.map((msg, idx) =>
          msg.role === 'user' ? (
            <div key={idx} className="flex items-end justify-end gap-2.5">
              <div className="flex flex-col items-end max-w-xl">
                <span className="text-[11px] text-slate-400 mb-1 mr-1">
                  {user?.name || 'You'}
                </span>
                <div className="bg-brand-600 text-white px-4 py-2.5 rounded-2xl rounded-br-sm text-sm shadow-sm leading-relaxed">
                  {msg.content}
                </div>
              </div>
              <div className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
            </div>
          ) : (
            <div key={idx} className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0 mt-5">
                <Bot className="w-4 h-4" />
              </div>
              <div className="flex flex-col items-start max-w-3xl w-full space-y-2.5">
                <span className="text-[11px] text-slate-400 ml-1">EduMind AI</span>

                {msg.error ? (
                  <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl rounded-tl-sm text-sm">
                    {msg.error}
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3.5 shadow-sm space-y-3 w-full">
                    <p className="text-sm text-slate-800 leading-relaxed">{msg.answer}</p>

                    {(msg.databasesUsed?.length > 0 || msg.data?.length > 0 || msg.queries?.length > 0) && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(msg.databasesUsed || []).map((db) => (
                            <span
                              key={db}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-100"
                            >
                              <Database className="w-3 h-3" />
                              {db}
                            </span>
                          ))}
                          {msg.joinKey && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">
                              Joined on {msg.joinKey}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {msg.data?.length > 0 && (
                            <button
                              onClick={() => exportRowsToCsv(`edumind-query-${idx + 1}.csv`, msg.data)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-brand-600"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Export CSV
                            </button>
                          )}
                          {msg.queries?.length > 0 && (
                            <button
                              onClick={() => toggleSql(idx)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-brand-600"
                            >
                              <Code2 className="w-3.5 h-3.5" />
                              {expandedSql[idx] ? 'Hide SQL' : `Inspect SQL (${msg.queries.length})`}
                              {expandedSql[idx] ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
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

                    {msg.chart?.type && msg.chart.type !== 'none' && msg.data?.length > 0 && (
                      <DynamicChart chart={msg.chart} data={msg.data} />
                    )}

                    {msg.data?.length > 0 && (
                      <DataTable rows={msg.data} emptyMessage="No matching records found." />
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        )}

        {loading && (
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 text-sm text-slate-600 flex items-center gap-2.5 shadow-sm">
              <Loader2 className="w-4 h-4 text-brand-600 animate-spin shrink-0" />
              <span>{liveStage || 'Checking the school databases...'}</span>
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
          placeholder="Message EduMind AI (school academics, fees, or attendance only)..."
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
