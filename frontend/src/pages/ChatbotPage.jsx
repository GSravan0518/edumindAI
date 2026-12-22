import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, Database, Code2, ChevronDown, ChevronUp, Download, Loader2 } from 'lucide-react';
import api from '../services/api';
import DataTable from '../components/DataTable';
import DynamicChart from '../components/DynamicChart';
import { exportRowsToCsv } from '../utils/exportCsv';

export default function ChatbotPage() {
  const [question, setQuestion] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [liveStage, setLiveStage] = useState('');
  const [expandedSql, setExpandedSql] = useState({});
  const bottomRef = useRef(null);

  useEffect(() => {
    api.get('/chat/suggestions').then((res) => setSuggestions(res.data.suggestions || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (messages.length > 0 || loading) {
      const timer = setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [messages, loading, liveStage]);

  const askQuestion = async (text) => {
    const q = (text ?? question).trim();
    if (!q || loading) return;

    setMessages((prev) => [...prev, { role: 'user', content: q }]);
    if (!text) setQuestion('');
    setLoading(true);
    setLiveStage('Connecting to EduMind AI stream...');

    try {
      const baseUrl = import.meta.env.VITE_API_URL || '/api';
      const token = localStorage.getItem('edumind_token');
      const response = await fetch(`${baseUrl}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ question: q }),
      });

      if (!response.ok || !response.body) {
        const { data } = await api.post('/chat', { question: q });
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
    <div className="max-w-6xl mx-auto flex flex-col min-h-[calc(100vh-4rem)] space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-brand-600" />
          EduMind AI Assistant
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Ask questions in plain English about students, grades, fees, and attendance to get instant insights and charts.
        </p>
      </div>

      <div className="flex-1 space-y-4">
        {messages.map((msg, idx) =>
          msg.role === 'user' ? (
            <div key={idx} className="flex justify-end">
              <div className="bg-brand-600 text-white px-4 py-2.5 rounded-2xl rounded-tr-sm max-w-2xl text-sm shadow-sm">
                {msg.content}
              </div>
            </div>
          ) : msg.error ? (
            <div key={idx} className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-xl text-sm">
              {msg.error}
            </div>
          ) : (
            <div key={idx} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {(msg.databasesUsed || []).map((db) => (
                    <span
                      key={db}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-100"
                    >
                      <Database className="w-3 h-3" />
                      {db}
                    </span>
                  ))}
                  {msg.joinKey && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">
                      Joined on {msg.joinKey}
                    </span>
                  )}
                  <span className="text-xs text-slate-400">Mode: {msg.mode}</span>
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
                      {expandedSql[idx] ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>

              <p className="text-sm text-slate-800 leading-relaxed">{msg.answer}</p>

              {expandedSql[idx] && msg.queries && (
                <div className="space-y-2 bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono overflow-x-auto">
                  {msg.queries.map((q, qIdx) => (
                    <div key={qIdx} className="space-y-1 pb-2 border-b border-slate-800 last:border-0 last:pb-0">
                      <div className="flex items-center justify-between text-emerald-400">
                        <span>[{q.db}] {q.purpose}</span>
                        <span>{q.rowCount} rows · {q.durationMs}ms</span>
                      </div>
                      <pre className="whitespace-pre-wrap text-slate-300">{q.sql}</pre>
                    </div>
                  ))}
                </div>
              )}

              <DynamicChart chart={msg.chart} data={msg.data} />
              <DataTable rows={msg.data || []} emptyMessage="No matching records found." />
            </div>
          )
        )}

        {loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-sm text-slate-600 flex items-center gap-2.5">
            <Loader2 className="w-4 h-4 text-brand-600 animate-spin shrink-0" />
            <span>{liveStage || 'Analyzing your question and gathering school records...'}</span>
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => askQuestion(s)}
                className="text-xs px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-brand-400 hover:bg-brand-50 text-slate-700 transition text-left disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <div ref={bottomRef} className="h-4 scroll-mb-24" />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion();
        }}
        className="sticky bottom-4 bg-white border border-slate-300 rounded-2xl p-2 shadow-lg flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask anything about students, marks, fees, or attendance..."
          className="flex-1 px-3 py-2 text-sm focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          Ask AI
        </button>
      </form>
    </div>
  );
}
