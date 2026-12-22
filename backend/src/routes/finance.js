import { Router } from 'express';
import { z } from 'zod';
import { executeQuery, financePool, isDemoMode } from '../config/databases.js';
import { recordDemoPayment } from '../config/demoData.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { publishEvent } from '../services/realtimeService.js';

const router = Router();
router.use(requireAuth);

router.get('/fees', async (req, res, next) => {
  try {
    const [fees, students] = await Promise.all([
      executeQuery(
        'finance',
        `SELECT sf.fee_id, sf.student_id, sf.total_fee, sf.paid_amount,
                (sf.total_fee - sf.paid_amount) AS balance_due,
                sf.due_date, sf.payment_status, fc.category_name, fs.academic_year
         FROM student_fees sf
         JOIN fee_structures fs ON sf.fee_structure_id = fs.fee_structure_id
         JOIN fee_categories fc ON fs.category_id = fc.category_id
         ORDER BY sf.fee_id ASC`
      ),
      executeQuery(
        'academic',
        `SELECT s.student_id, s.student_name, s.admission_number, c.class_name
         FROM students s JOIN classes c ON s.class_id = c.class_id`
      ),
    ]);

    const studentMap = new Map(students.map((s) => [s.student_id, s]));
    const enriched = fees.map((f) => ({
      ...f,
      student_name: studentMap.get(f.student_id)?.student_name || `Student #${f.student_id}`,
      admission_number: studentMap.get(f.student_id)?.admission_number || '',
      class_name: studentMap.get(f.student_id)?.class_name || '',
    }));

    res.json({ fees: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/payments', async (req, res, next) => {
  try {
    const payments = await executeQuery(
      'finance',
      `SELECT p.*, sf.student_id
       FROM payments p
       JOIN student_fees sf ON p.fee_id = sf.fee_id
       ORDER BY p.payment_date DESC, p.payment_id DESC`
    );
    res.json({ payments });
  } catch (err) {
    next(err);
  }
});

const paymentSchema = z.object({
  fee_id: z.coerce.number().int().positive(),
  amount_paid: z.coerce.number().positive(),
  payment_method: z.enum(['Card', 'Bank Transfer', 'UPI', 'Cash', 'Cheque']),
  payment_date: z.string(),
  transaction_reference: z.string().min(3).max(80),
});

router.post('/payments', requireRole('admin', 'accountant'), validateBody(paymentSchema), async (req, res, next) => {
  if (isDemoMode('finance')) {
    const { fee_id, amount_paid, payment_method, payment_date, transaction_reference } = req.validatedBody;
    const result = recordDemoPayment({ fee_id, amount_paid, payment_method, payment_date, transaction_reference });
    if (result.notFound) {
      return res.status(404).json({ error: 'Fee record not found.' });
    }
    publishEvent({
      type: 'payment:recorded',
      title: 'Fee Payment Received',
      message: `$${Number(amount_paid).toLocaleString()} received via ${payment_method} (Fee #${fee_id}, Status: ${result.payment_status}).`,
      severity: 'success',
      category: 'finance',
      actor: req.user,
      data: { fee_id, student_id: result.fee.student_id, amount_paid, payment_method, payment_status: result.payment_status },
    });
    return res.status(201).json({ message: 'Payment recorded successfully', payment_status: result.payment_status });
  }

  const conn = await financePool.getConnection();
  try {
    const { fee_id, amount_paid, payment_method, payment_date, transaction_reference } = req.validatedBody;
    await conn.beginTransaction();

    const [feeRows] = await conn.execute('SELECT * FROM student_fees WHERE fee_id = ? FOR UPDATE', [fee_id]);
    if (!feeRows.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Fee record not found.' });
    }

    const fee = feeRows[0];
    const newPaid = Number(fee.paid_amount) + Number(amount_paid);
    const total = Number(fee.total_fee);
    const newStatus = newPaid >= total ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';

    await conn.execute(
      `INSERT INTO payments (fee_id, amount_paid, payment_method, payment_date, transaction_reference)
       VALUES (?, ?, ?, ?, ?)`,
      [fee_id, amount_paid, payment_method, payment_date, transaction_reference]
    );

    await conn.execute(
      'UPDATE student_fees SET paid_amount = ?, payment_status = ? WHERE fee_id = ?',
      [Math.min(newPaid, total), newStatus, fee_id]
    );

    await conn.commit();
    publishEvent({
      type: 'payment:recorded',
      title: 'Fee Payment Received',
      message: `$${Number(amount_paid).toLocaleString()} received via ${payment_method} (Fee #${fee_id}, Status: ${newStatus}).`,
      severity: 'success',
      category: 'finance',
      actor: req.user,
      data: { fee_id, student_id: fee.student_id, amount_paid, payment_method, payment_status: newStatus },
    });
    return res.status(201).json({ message: 'Payment recorded successfully', payment_status: newStatus });
  } catch (err) {
    await conn.rollback();
    return next(err);
  } finally {
    conn.release();
  }
});

router.get('/discounts', async (req, res, next) => {
  try {
    const discounts = await executeQuery('finance', 'SELECT * FROM discounts ORDER BY discount_id ASC');
    res.json({ discounts });
  } catch (err) {
    next(err);
  }
});

export default router;
