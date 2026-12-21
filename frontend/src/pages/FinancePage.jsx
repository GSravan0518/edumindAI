import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import api from '../services/api';
import DataTable from '../components/DataTable';

export default function FinancePage() {
  const [tab, setTab] = useState('fees');
  const [fees, setFees] = useState([]);
  const [payments, setPayments] = useState([]);
  const [discounts, setDiscounts] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.get('/finance/fees'),
      api.get('/finance/payments'),
      api.get('/finance/discounts'),
    ])
      .then(([f, p, d]) => {
        setFees(f.data.fees || []);
        setPayments(p.data.payments || []);
        setDiscounts(d.data.discounts || []);
      })
      .catch((err) => setError(err.response?.data?.error || 'Failed to load finance records.'));
  }, []);

  const statusBadge = (status) => {
    const map = {
      Paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      Partial: 'bg-amber-50 text-amber-700 border-amber-200',
      Pending: 'bg-orange-50 text-orange-700 border-orange-200',
      Overdue: 'bg-rose-50 text-rose-700 border-rose-200',
    };
    return (
      <span className={`px-2 py-0.5 rounded-full text-xs font-medium border ${map[status] || ''}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Wallet className="w-6 h-6 text-brand-600" />
            Financial Management
          </h2>
          <p className="text-sm text-slate-500">Student fee balances, payments, and discounts</p>
        </div>

        <div className="flex bg-white border border-slate-200 rounded-lg p-1 gap-1">
          {['fees', 'payments', 'discounts'].map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold capitalize transition ${
                tab === t ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div>}

      {tab === 'fees' && (
        <DataTable
          rows={fees}
          columns={[
            { key: 'admission_number', label: 'Admission #' },
            { key: 'student_name', label: 'Student' },
            { key: 'class_name', label: 'Class' },
            { key: 'category_name', label: 'Category' },
            { key: 'total_fee', label: 'Total ($)' },
            { key: 'paid_amount', label: 'Paid ($)' },
            { key: 'balance_due', label: 'Balance ($)' },
            { key: 'payment_status', label: 'Status', render: (val) => statusBadge(val) },
          ]}
        />
      )}

      {tab === 'payments' && (
        <DataTable
          rows={payments}
          columns={[
            { key: 'payment_id', label: 'ID' },
            { key: 'student_id', label: 'Student ID' },
            { key: 'amount_paid', label: 'Amount ($)' },
            { key: 'payment_method', label: 'Method' },
            { key: 'payment_date', label: 'Date', render: (v) => String(v).slice(0, 10) },
            { key: 'transaction_reference', label: 'Reference' },
          ]}
        />
      )}

      {tab === 'discounts' && (
        <DataTable
          rows={discounts}
          columns={[
            { key: 'discount_id', label: 'ID' },
            { key: 'student_id', label: 'Student ID' },
            { key: 'discount_amount', label: 'Amount ($)' },
            { key: 'reason', label: 'Reason' },
          ]}
        />
      )}
    </div>
  );
}
