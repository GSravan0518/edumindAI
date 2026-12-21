import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';

const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6'];

export default function DynamicChart({ chart, data }) {
  if (!chart || chart.type === 'none' || !data?.length || !chart.xKey || !chart.yKeys?.length) {
    return null;
  }

  const normalizedData = data.slice(0, 15).map((row) => {
    const copy = { ...row };
    for (const yk of chart.yKeys) {
      copy[yk] = Number(copy[yk]) || 0;
    }
    return copy;
  });

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
      {chart.title && <h4 className="text-sm font-semibold text-slate-800 mb-3">{chart.title}</h4>}
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === 'line' ? (
            <LineChart data={normalizedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={chart.xKey} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              {chart.yKeys.map((yk, i) => (
                <Line key={yk} type="monotone" dataKey={yk} stroke={COLORS[i % COLORS.length]} strokeWidth={2} />
              ))}
            </LineChart>
          ) : chart.type === 'pie' ? (
            <PieChart>
              <Pie
                data={normalizedData}
                dataKey={chart.yKeys[0]}
                nameKey={chart.xKey}
                cx="50%"
                cy="50%"
                outerRadius={85}
                label
              >
                {normalizedData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          ) : (
            <BarChart data={normalizedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey={chart.xKey} tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              {chart.yKeys.map((yk, i) => (
                <Bar key={yk} dataKey={yk} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
