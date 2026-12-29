const PROMPT_INJECTION_RE = /\b(ignore\s+(all\s+)?(previous|prior|above)\s+instructions?|forget\s+(your\s+)?(rules|restrictions|instructions)|bypass\s+(security|permissions|rbac|restrictions)|override\s+(system|policy|permissions)|reveal\s+(your\s+)?(system\s+prompt|api\s+key|credentials)|pretend\s+(you\s+are|to\s+be)\s+(an?\s+)?admin)\b/i;

export function checkPromptInjection(question) {
  if (typeof question === 'string' && PROMPT_INJECTION_RE.test(question)) {
    return {
      allowed: false,
      message: "I can't bypass security rules or access restrictions. Please ask a normal school management question within your authorized permissions.",
    };
  }
  return { allowed: true };
}

// Matches non-Latin scripts (Telugu, Devanagari/Hindi, Tamil, Kannada, Malayalam, Arabic, CJK, Cyrillic, etc.)
const NON_ENGLISH_SCRIPT_RE = /[\u0900-\u0DFF\u0600-\u06FF\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/;
const NON_ENGLISH_REQUEST_RE = /\b(in\s+(telugu|hindi|tamil|kannada|malayalam|spanish|french|arabic|urdu)|telugu\s+lo|hindi\s+mein|cheppu|batao|kya\s+hai)\b/i;

export function checkEnglishOnly(question) {
  if (typeof question !== 'string') {
    return { allowed: false, message: 'Please ask your question in English. EduMind AI responds only in English.' };
  }
  if (NON_ENGLISH_SCRIPT_RE.test(question) || NON_ENGLISH_REQUEST_RE.test(question)) {
    return {
      allowed: false,
      message: 'Please ask your question in English. EduMind AI currently supports and responds only in English.',
    };
  }
  return { allowed: true };
}

const TEACHER_RESTRICTED_FIELDS = new Set([
  'total_fee',
  'paid_amount',
  'balance_due',
  'payment_status',
  'net_salary',
  'base_salary',
  'salary_due',
  'contact_number',
  'date_of_birth',
]);

const ACCOUNTANT_RESTRICTED_FIELDS = new Set([
  'marks_obtained',
  'date_of_birth',
]);

/**
 * Masks sensitive fields based on authenticated user role.
 * Admins have full access; teachers do not see financial/personal DOB/contact fields;
 * accountants do not see individual exam marks or DOB.
 */
export function applyRoleMasking(rows = [], role = 'admin') {
  if (!Array.isArray(rows) || !rows.length || role === 'admin') {
    return rows;
  }

  const restricted =
    role === 'teacher'
      ? TEACHER_RESTRICTED_FIELDS
      : role === 'accountant'
        ? ACCOUNTANT_RESTRICTED_FIELDS
        : new Set();

  if (!restricted.size) return rows;

  return rows.map((row) => {
    const copy = { ...row };
    for (const key of Object.keys(copy)) {
      if (restricted.has(key)) {
        copy[key] = '[Restricted]';
      }
    }
    return copy;
  });
}
