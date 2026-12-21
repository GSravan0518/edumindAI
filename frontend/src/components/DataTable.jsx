import { useState, useMemo } from 'react';
import { Search } from 'lucide-react';

export default function DataTable({ rows = [], columns, emptyMessage = 'No records found.' }) {
  const [search, setSearch] = useState('');

  const inferredColumns = useMemo(() => {
    if (columns?.length) return columns;
    if (!rows.length) return [];
    return Object.keys(rows[0]).map((key) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    }));
  }, [columns, rows]);

  const filtered = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter((row) =>
      inferredColumns.some((col) => String(row[col.key] ?? '').toLowerCase().includes(q))
    );
  }, [rows, search, inferredColumns]);

  if (!rows.length) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/50">
        <div className="relative flex-1 max-w-xs">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter rows..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <span className="text-xs text-slate-500">{filtered.length} row(s)</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
              {inferredColumns.map((col) => (
                <th key={col.key} className="px-4 py-3 whitespace-nowrap">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((row, idx) => (
              <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                {inferredColumns.map((col) => (
                  <td key={col.key} className="px-4 py-2.5 whitespace-nowrap text-slate-700">
                    {col.render ? col.render(row[col.key], row) : String(row[col.key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
