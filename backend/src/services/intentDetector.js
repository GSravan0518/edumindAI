/**
 * Structured Intent Detection & Entity Extraction Service.
 *
 * Separates natural-language understanding from SQL retrieval and response
 * generation. Handles simple English, conversational phrasing, incomplete
 * sentences, synonyms, common spelling mistakes, multi-turn follow-ups,
 * and ambiguous/missing-person clarification without hardcoding answers.
 */

export const SPELLING_CORRECTIONS = new Map([
  // Attendance / absence
  ['attendence', 'attendance'],
  ['attandance', 'attendance'],
  ['atendance', 'attendance'],
  ['attendace', 'attendance'],
  ['attndance', 'attendance'],
  ['abesent', 'absent'],
  ['absnt', 'absent'],
  ['absents', 'absent'],
  ['abscent', 'absent'],
  ['presnt', 'present'],
  ['presented', 'present'],
  ['attended', 'present'],
  ['absented', 'absent'],
  ['regulerly', 'regularly'],
  ['regulary', 'regularly'],
  // People
  ['studnt', 'student'],
  ['studnts', 'students'],
  ['studet', 'student'],
  ['studets', 'students'],
  ['studeents', 'students'],
  ['stdents', 'students'],
  ['tacher', 'teacher'],
  ['techer', 'teacher'],
  ['techr', 'teacher'],
  ['techers', 'teachers'],
  ['faculity', 'faculty'],
  ['faculy', 'faculty'],
  // Academics
  ['mathamatics', 'mathematics'],
  ['matematics', 'mathematics'],
  ['maths', 'mathematics'],
  ['mths', 'mathematics'],
  ['physiscs', 'physics'],
  ['phisics', 'physics'],
  ['chemisty', 'chemistry'],
  ['chemsitry', 'chemistry'],
  ['biolgy', 'biology'],
  ['ecnomics', 'economics'],
  ['histroy', 'history'],
  ['compter', 'computer'],
  ['exm', 'exam'],
  ['examm', 'exam'],
  ['exms', 'exams'],
  ['faild', 'failed'],
  ['faled', 'failed'],
  ['fialed', 'failed'],
  ['toper', 'topper'],
  ['topers', 'toppers'],
  ['toppr', 'topper'],
  ['mrks', 'marks'],
  ['scors', 'scores'],
  ['avrage', 'average'],
  ['averge', 'average'],
  // Finance
  ['fess', 'fees'],
  ['panding', 'pending'],
  ['pendng', 'pending'],
  ['overdu', 'overdue'],
  ['salery', 'salary'],
  ['sallary', 'salary'],
  ['salries', 'salaries'],
  ['paymnt', 'payment'],
  ['paymnts', 'payments'],
  ['scolarship', 'scholarship'],
  ['scholership', 'scholarship'],
  // Extended modules
  ['asignment', 'assignment'],
  ['asignments', 'assignments'],
  ['assigment', 'assignment'],
  ['assigments', 'assignments'],
  ['libary', 'library'],
  ['librery', 'library'],
  ['transprt', 'transport'],
  ['alloted', 'allotted'],
  ['alotted', 'allotted'],
]);

const KNOWN_WORDS = [
  'attendance', 'absent', 'present', 'regularly', 'student', 'students', 'teacher',
  'teachers', 'faculty', 'mathematics', 'physics', 'chemistry', 'biology', 'economics',
  'history', 'english', 'computer', 'science', 'exam', 'exams', 'failed', 'passed',
  'topper', 'marks', 'score', 'average', 'fees', 'pending', 'overdue', 'salary',
  'payment', 'discount', 'scholarship', 'assignment', 'library', 'transport', 'leave',
  'session', 'sessions', 'allotted', 'admission', 'workload', 'discipline', 'holiday',
];

export const MONTHS = {
  january: '01', jan: '01',
  february: '02', feb: '02',
  march: '03', mar: '03',
  april: '04', apr: '04',
  may: '05',
  june: '06', jun: '06',
  july: '07', jul: '07',
  august: '08', aug: '08',
  september: '09', sep: '09', sept: '09',
  october: '10', oct: '10',
  november: '11', nov: '11',
  december: '12', dec: '12',
};

const WEEKDAYS = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const SUBJECT_KEYWORDS = [
  ['computer science', 'Computer Science'],
  ['computer', 'Computer Science'],
  ['cs', 'Computer Science'],
  ['mathematics', 'Mathematics'],
  ['math', 'Mathematics'],
  ['physics', 'Physics'],
  ['chemistry', 'Chemistry'],
  ['biology', 'Biology'],
  ['economics', 'Economics'],
  ['english', 'English'],
  ['history', 'History'],
];

const NON_NAME_WORDS = new Set([
  'tell', 'about', 'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'how',
  'show', 'find', 'get', 'give', 'list', 'check', 'fetch', 'display', 'please', 'pls',
  'can', 'could', 'would', 'will', 'the', 'and', 'for', 'with', 'from', 'into', 'that',
  'this', 'these', 'those', 'their', 'they', 'them', 'his', 'her', 'him', 'she', 'our',
  'your', 'all', 'any', 'some', 'only', 'also', 'more', 'details', 'detail', 'info',
  'information', 'profile', 'record', 'records', 'report', 'summary', 'overview',
  'student', 'students', 'pupil', 'teacher', 'teachers', 'faculty', 'staff', 'member',
  'members', 'class', 'classes', 'grade', 'grades', 'section', 'sections', 'homeroom',
  'deal', 'deals', 'dealing', 'handle', 'handles', 'handling', 'take', 'takes', 'taking',
  'teach', 'teaches', 'teaching', 'taught', 'subject', 'subjects', 'exam', 'exams',
  'test', 'tests', 'last', 'latest', 'recent', 'previous', 'next', 'today', 'yesterday',
  'tomorrow', 'week', 'month', 'year', 'term', 'semester', 'morning', 'afternoon',
  'full', 'day', 'date', 'admission', 'number', 'num', 'dob', 'birth', 'parent', 'father',
  'mother', 'guardian', 'contact', 'phone', 'mobile', 'email', 'mail', 'gender', 'male',
  'female', 'boy', 'boys', 'girl', 'girls', 'mark', 'marks', 'score', 'scores', 'scored',
  'scoring', 'average', 'avg', 'total', 'sum', 'count', 'many', 'much', 'percent',
  'percentage', 'top', 'topper', 'toppers', 'first', 'rank', 'highest', 'best', 'lowest',
  'worst', 'bottom', 'weak', 'weakest', 'poor', 'low', 'high', 'good', 'bad', 'pass',
  'passed', 'passing', 'fail', 'failed', 'failing', 'declining', 'improving', 'compare',
  'comparison', 'attendance', 'absent', 'present', 'late', 'excused', 'missing',
  'coming', 'going', 'regularly', 'regular', 'irregular', 'skipping', 'session',
  'sessions', 'allotted', 'allocated', 'taken', 'conducted', 'missed', 'workload',
  'leave', 'leaves', 'fee', 'fees', 'paid', 'unpaid', 'pending', 'overdue', 'partial',
  'due', 'dues', 'owes', 'owe', 'balance', 'billing', 'billed', 'collected', 'collection',
  'revenue', 'payment', 'payments', 'discount', 'discounts', 'tuition', 'salary',
  'salaries', 'payroll', 'package', 'pay', 'earn', 'earned', 'earning', 'compensation',
  'assignment', 'assignments', 'homework', 'submission', 'submissions', 'submitted',
  'unsubmitted', 'library', 'book', 'books', 'borrowed', 'issued', 'returned', 'author',
  'transport', 'bus', 'route', 'routes', 'driver', 'pickup', 'vehicle', 'scholarship',
  'scholarships', 'eligible', 'award', 'awards', 'approved', 'rejected', 'discipline',
  'disciplinary', 'sports', 'competition', 'achievement', 'achievements', 'event',
  'events', 'holiday', 'holidays', 'ptm', 'calendar', 'announcement', 'announcements',
  'risk', 'critical', 'alert', 'alerts', 'school', 'performing', 'performance', 'enrolled', 'registered', 'studying', 'outstanding', 'absenteeism', 'higher', 'worse', 'both', 'not', 'are', 'were', 'was', 'does',
  'did', 'has', 'have', 'had', 'been', 'being', 'used', 'below', 'under', 'less', 'than',
  'above', 'over', 'greater', 'more', 'between', 'after', 'before', 'since', 'until',
  'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr', 'may', 'june',
  'jun', 'july', 'jul', 'august', 'aug', 'september', 'sep', 'sept', 'october', 'oct',
  'november', 'nov', 'december', 'dec', 'sunday', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat',
  'mathematics', 'math', 'physics', 'chemistry', 'biology', 'economics', 'english',
  'history', 'computer', 'science', 'dr', 'mr', 'mrs', 'ms', 'prof', 'sir', 'madam',
  'everyone', 'everybody', 'anyone', 'anybody', 'nobody', 'still', 'just', 'only',
  'like', 'there', 'here', 'now', 'then', 'same', 'yes', 'yeah', 'yep', 'sure', 'okay',
  'out', 'off', 'per', 'via', 'and', 'but', 'with', 'without', 'both', 'each', 'every',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  '8th', '9th', '10th', '11th', '12th', '1st', '2nd', '3rd', '4th', '5th', 'why',
  'name', 'names', 'along', 'presented', 'absented', 'attended', 'joined', 'joining', 'join', 'admit', 'admitted', 'enroll', 'enrolled',
  'give', 'want', 'need', 'know', 'see', 'look', 'find', 'search', 'status', 'update',
  'updated', 'change', 'changed', 'again', 'very', 'lot', 'much', 'really', 'currently',
  'right', 'today', 'who', 'is', 'am', 'an', 'at', 'by', 'do', 'go', 'if', 'in', 'it',
  'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
]);

export function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

/**
 * Normalizes common misspellings in school-domain terms while leaving proper
 * names and numbers intact.
 */
export function normalizeQueryText(raw) {
  const text = String(raw || '').trim();
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part)) return part;
      const m = part.match(/^([^a-zA-Z]*)([a-zA-Z]+)([^a-zA-Z]*)$/);
      if (!m) return part;
      const [, prefix, word, suffix] = m;
      const lower = word.toLowerCase();
      if (SPELLING_CORRECTIONS.has(lower)) {
        return `${prefix}${SPELLING_CORRECTIONS.get(lower)}${suffix}`;
      }
      // Gentle fuzzy fix only for longer unknown domain words (length >= 6)
      if (lower.length >= 6 && !NON_NAME_WORDS.has(lower)) {
        for (const kw of KNOWN_WORDS) {
          if (Math.abs(kw.length - lower.length) <= 1 && levenshtein(lower, kw) === 1) {
            return `${prefix}${kw}${suffix}`;
          }
        }
      }
      return part;
    })
    .join('');
}

function formatLocalIsoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function extractIsoDate(text) {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];

  const now = new Date();
  const currentYear = String(now.getFullYear());

  const mdy = text.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i);
  if (mdy && MONTHS[mdy[1].toLowerCase()]) {
    return `${mdy[3] || currentYear}-${MONTHS[mdy[1].toLowerCase()]}-${mdy[2].padStart(2, '0')}`;
  }

  const dmy = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:,?\s+(\d{4}))?\b/i);
  if (dmy && MONTHS[dmy[2].toLowerCase()]) {
    return `${dmy[3] || currentYear}-${MONTHS[dmy[2].toLowerCase()]}-${dmy[1].padStart(2, '0')}`;
  }
  if (/\btoday\b/i.test(text)) return formatLocalIsoDate(now);
  if (/\byesterday\b/i.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return formatLocalIsoDate(d);
  }
  const wdMatch = text.match(/\b(?:last\s+)?(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat)\b/i);
  if (wdMatch) {
    const targetDay = WEEKDAYS[wdMatch[1].toLowerCase()];
    const diff = (now.getDay() - targetDay + 7) % 7 || 7;
    const d = new Date(now);
    d.setDate(d.getDate() - diff);
    return formatLocalIsoDate(d);
  }
  return null;
}

export function extractGradeNumber(text) {
  const m1 = text.match(/\b(?:grade|class|std|standard)\s*(\d{1,2})\b/i);
  if (m1) return m1[1];
  for (const m2 of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\s*(?:grade|class|std|standard)?\b/gi)) {
    const n = Number(m2[1]);
    if (n >= 8 && n <= 12) return String(n);
    if (/\b(?:grade|class|std|standard)\b/i.test(m2[0])) return String(n);
  }
  const m3 = text.match(/\bin\s+(8|9|10|11|12)\b/i);
  if (m3) return m3[1];
  return null;
}

export function extractSubjectName(text) {
  const q = text.toLowerCase();
  const match = SUBJECT_KEYWORDS.find(([kw]) => new RegExp(`\\b${kw}\\b`, 'i').test(q));
  return match ? match[1] : null;
}

function extractThreshold(text) {
  const below = text.match(/\b(?:below|under|less\s+than|fewer\s+than|<)\s*(\d+(?:\.\d+)?)/i);
  if (below) return { op: '<', value: Number(below[1]) };
  const above = text.match(/\b(?:above|over|more\s+than|greater\s+than|at\s+least|>=|>)\s*(\d+(?:\.\d+)?)/i);
  if (above) return { op: '>=', value: Number(above[1]) };
  return null;
}

function extractMonthFilter(text) {
  const iso = text.match(/\b(202\d-\d{2})\b/);
  if (iso) return iso[1];
  const now = new Date();
  if (/\blast\s+month\b/i.test(text)) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  if (/\b(this|current)\s+month\b/i.test(text)) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  for (const [name, num] of Object.entries(MONTHS)) {
    if (name.length >= 3 && new RegExp(`\\b${name}\\b`, 'i').test(text)) {
      const yearMatch = text.match(/\b(202\d)\b/);
      const year = yearMatch ? yearMatch[1] : String(now.getFullYear());
      return `${year}-${num}`;
    }
  }
  return null;
}

const ACADEMIC_YEAR_CATALOG = [
  { academicYearId: 1, yearName: '2024-2025', status: 'Completed' },
  { academicYearId: 2, yearName: '2025-2026', status: 'Completed' },
  { academicYearId: 3, yearName: '2026-2027', status: 'Active' },
  { academicYearId: 4, yearName: '2027-2028', status: 'Upcoming' },
];

export function extractAcademicYearFilter(text, sessionContext = null) {
  const q = String(text || '').toLowerCase();
  const explicitMatches = [];
  for (const m of q.matchAll(/\b(202\d)[-\s–]+(?:(202\d)|(\d{2}))\b/g)) {
    const startYear = Number(m[1]);
    const endFull = m[2] ? Number(m[2]) : 2000 + Number(m[3]);
    if (endFull === startYear + 1) {
      const normalized = `${startYear}-${endFull}`;
      if (!explicitMatches.includes(normalized)) explicitMatches.push(normalized);
    }
  }

  const isComparison =
    explicitMatches.length >= 2 ||
    (/\b(compare|comparison|trend|trends|across|year[- ]over[- ]year|vs\.?)\b/i.test(q) &&
      /\b(academic\s+years?|years?|last\s+year|previous\s+year)\b/i.test(q));

  if (explicitMatches.length >= 1) {
    const primary = explicitMatches[0];
    const found = ACADEMIC_YEAR_CATALOG.find((y) => y.yearName === primary);
    return {
      yearName: primary,
      academicYearId: found?.academicYearId || null,
      mode: explicitMatches.length >= 2 ? 'comparison' : 'explicit',
      isYearComparison: isComparison,
      comparisonYears: explicitMatches.length >= 2 ? explicitMatches : isComparison ? ['2025-2026', primary] : [],
    };
  }

  if (/\b(previous|last|prior)\s+(?:academic\s+)?year\b/i.test(q)) {
    return {
      yearName: '2025-2026',
      academicYearId: 2,
      mode: 'previous',
      isYearComparison: isComparison,
      comparisonYears: isComparison ? ['2025-2026', '2026-2027'] : [],
    };
  }

  if (/\b(next|upcoming|future)\s+(?:academic\s+)?year\b/i.test(q)) {
    return {
      yearName: '2027-2028',
      academicYearId: 4,
      mode: 'next',
      isYearComparison: false,
      comparisonYears: [],
    };
  }

  if (/\b(current|this|active)\s+(?:academic\s+)?year\b/i.test(q)) {
    return {
      yearName: '2026-2027',
      academicYearId: 3,
      mode: 'current',
      isYearComparison: isComparison,
      comparisonYears: isComparison ? ['2025-2026', '2026-2027'] : [],
    };
  }

  if (isComparison) {
    return {
      yearName: '2026-2027',
      academicYearId: 3,
      mode: 'comparison',
      isYearComparison: true,
      comparisonYears: ['2025-2026', '2026-2027'],
    };
  }

  if (sessionContext?.lastAcademicYear && /\b(them|those|same|that\s+year|how\s+about|what\s+about|and\s+for)\b/i.test(q)) {
    const found = ACADEMIC_YEAR_CATALOG.find((y) => y.yearName === sessionContext.lastAcademicYear);
    return {
      yearName: sessionContext.lastAcademicYear,
      academicYearId: found?.academicYearId || null,
      mode: 'context',
      isYearComparison: false,
      comparisonYears: [],
    };
  }

  return null;
}

export function extractAllMonthFilters(text) {
  const matches = [];
  const yearMatch = text.match(/\b(202\d)\b/);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const tokens = String(text || '').toLowerCase().match(/\b[a-z]+\b/g) || [];
  for (const tok of tokens) {
    const num = MONTHS[tok];
    if (num) {
      const ym = `${year}-${num}`;
      if (!matches.includes(ym)) matches.push(ym);
    }
  }
  return matches;
}

function extractCandidateNameTokens(text) {
  // Strip possessive 's so "Ravi's attendance" extracts "ravi"
  const cleaned = text
    .replace(/'s\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ');
  return cleaned
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !NON_NAME_WORDS.has(t));
}

function scoreNameMatch(tokens, fullName) {
  const parts = fullName
    .toLowerCase()
    .replace(/\b(dr|mr|mrs|ms|prof)\.?\b/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let exactHits = 0;
  let score = 0;
  for (const tok of tokens) {
    let bestForTok = 0;
    let tokExact = false;
    for (const part of parts) {
      if (part === tok) {
        bestForTok = 2.0;
        tokExact = true;
        break;
      }
      const dist = levenshtein(tok, part);
      const maxLen = Math.max(tok.length, part.length);
      const sim = 1 - dist / maxLen;
      if (sim >= 0.72 && sim > bestForTok) {
        bestForTok = sim;
      }
    }
    if (tokExact) exactHits += 1;
    score += bestForTok;
  }
  return { score, exactHits, allExact: exactHits === tokens.length && tokens.length > 0 };
}

/**
 * Matches a candidate person name against real DB students and teachers.
 * Returns { status: 'unique' | 'ambiguous' | 'not_found' | 'none', ... }
 */
export function resolvePersonFromDirectory(text, students = [], teachers = [], history = []) {
  const attemptMatch = (rawText) => {
    const tokens = extractCandidateNameTokens(rawText);
    if (!tokens.length) return { status: 'none', tokens: [] };

    const teacherMatches = [];
    for (const t of teachers) {
      const m = scoreNameMatch(tokens, t.teacher_name);
      if (m.score >= (tokens.length >= 2 ? 1.5 : 0.85)) {
        teacherMatches.push({ type: 'teacher', record: t, ...m });
      }
    }

    const studentMatches = [];
    for (const st of students) {
      const m = scoreNameMatch(tokens, st.student_name);
      if (m.score >= (tokens.length >= 2 ? 1.5 : 0.85)) {
        studentMatches.push({ type: 'student', record: st, ...m });
      }
    }

    const all = [...teacherMatches, ...studentMatches].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.allExact !== a.allExact) return b.allExact ? 1 : -1;
      // Slightly prefer teachers on exact tie (e.g., "Priya Menon")
      if (a.type !== b.type) return a.type === 'teacher' ? -1 : 1;
      return 0;
    });

    if (!all.length) {
      return { status: 'not_found', tokens };
    }

    const topScore = all[0].score;
    const tied = all.filter((m) => Math.abs(m.score - topScore) < 0.05 && m.type === all[0].type);

    if (tied.length === 1) {
      return { status: 'unique', type: tied[0].type, record: tied[0].record, matches: tied, tokens };
    }

    // Check if an exact teacher match outranks fuzzy matches
    const exactTeachers = tied.filter((m) => m.type === 'teacher' && m.allExact);
    if (exactTeachers.length === 1) {
      return { status: 'unique', type: 'teacher', record: exactTeachers[0].record, matches: exactTeachers, tokens };
    }

    return { status: 'ambiguous', type: all[0].type, matches: tied.slice(0, 6), totalMatches: tied.length, tokens };
  };

  // Admission number lookup takes absolute priority
  const admMatch = text.match(/\b(ADM-\d{4}-\d{3,5})\b/i);
  if (admMatch) {
    const found = students.find((s) => s.admission_number?.toLowerCase() === admMatch[1].toLowerCase());
    if (found) return { status: 'unique', type: 'student', record: found, matches: [{ type: 'student', record: found }], tokens: [admMatch[1]] };
    return { status: 'not_found', tokens: [admMatch[1]], isAdmissionNumber: true };
  }

  const direct = attemptMatch(text);
  // Treat as explicit person lookup if it found someone, OR if the user clearly named someone ("tell me about Ravi")
  const explicitPersonPhrase = /\b(tell\s+me\s+about|about|who\s+is|who's|profile\s+of|details\s+of|details\s+for|info\s+on|admission\s+(?:number|no|id)\s+of)\s+[a-z]{3,}/i.test(text);
  if (direct.status === 'unique' || direct.status === 'ambiguous') {
    return direct;
  }
  if (direct.status === 'not_found' && explicitPersonPhrase && direct.tokens.length) {
    return direct;
  }

  // Follow-up pronouns ("What about his attendance?", "and her fees?", "their marks?")
  const hasPronoun = /\b(he|him|his|she|her|hers|they|them|their)\b/i.test(text);
  if (hasPronoun) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const hContent = history[i].content || '';
      // If the previous assistant message said we couldn't find X, keep that context honestly
      const prevNotFound = hContent.match(/couldn'?t find anyone named \*\*([^*]+)\*\*/i);
      if (prevNotFound) {
        return { status: 'not_found', tokens: [prevNotFound[1]], fromHistory: true };
      }
      const prev = attemptMatch(hContent);
      if (prev.status === 'unique') {
        return { ...prev, fromHistory: true };
      }
    }
    return { status: 'missing_antecedent', tokens: [] };
  }

  return { status: 'none', tokens: [] };
}

/**
 * Produces a structured query intent from raw natural English + conversation history + isolated session context.
 */
export function detectIntent(rawQuestion, history = [], directory = { students: [], teachers: [] }, sessionContext = null) {
  const academicYear = extractAcademicYearFilter(rawQuestion, sessionContext);
  const res = detectIntentCore(rawQuestion, history, directory, sessionContext);
  return {
    ...res,
    academicYear,
    entities: {
      ...(res.entities || {}),
      academicYear: academicYear?.yearName || null,
      academicYearId: academicYear?.academicYearId || null,
    },
  };
}

function detectIntentCore(rawQuestion, history = [], { students = [], teachers = [] } = {}, sessionContext = null) {
  const normalizedQuestion = normalizeQueryText(rawQuestion);
  const q = normalizedQuestion.toLowerCase();

  const gradeNumber = extractGradeNumber(q);
  const sectionMatch = q.match(/\bsection\s+([a-d])\b/i);
  const section = sectionMatch ? sectionMatch[1].toUpperCase() : null;
  const subject = extractSubjectName(q);
  const date = extractIsoDate(q);
  const month = extractMonthFilter(q);
  const threshold = extractThreshold(q);
  const isCount = /\b(how\s+many|count|number\s+of)\b/i.test(q);
  const topNMatch = q.match(/\btop\s+(\d+)\b/i);
  const limit = topNMatch ? Math.min(Number(topNMatch[1]), 100) : null;
  const examRef = /\b(last|latest|recent|most\s+recent)\s+(exam|test|assessment)\b/i.test(q)
    ? 'latest'
    : /\bmid[- ]?term\b/i.test(q)
      ? 'Mid-Term'
      : /\bunit\s+test\b/i.test(q)
        ? 'Unit Test 1'
        : /\bpre[- ]?winter\b/i.test(q)
          ? 'Pre-Winter'
          : /\bdecember\s+term\b/i.test(q)
            ? 'December Term'
            : null;

  // 0a. Ordinal ranking follow-up ("Who is second?", "Who is second in that class?", "Who is third?")
  const ordinalMatch = q.match(/\bwho(?:'s|\s+is)\s+(second|2nd|third|3rd|fourth|4th|fifth|5th)\b/i);
  if (ordinalMatch) {
    const map = { second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4 };
    const rankOffset = map[ordinalMatch[1].toLowerCase()] ?? 1;
    const effectiveGrade = gradeNumber || sessionContext?.lastGradeNumber || null;
    const effectiveSubject = subject || sessionContext?.lastSubject || null;
    return {
      intent: 'ordinal_rank',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber: effectiveGrade, subject: effectiveSubject, rankOffset, rankLabel: ordinalMatch[1].toLowerCase() },
      databases: ['academic'],
      isFollowUp: true,
      isCount: false,
    };
  }

  // 0b. Compare last two examinations / academic improvement
  if (/\b(compare|comparison)\b.*\b(last\s+two|two\s+most\s+recent|previous)\s+(exam|exams|examination|examinations|term|terms)\b/i.test(q) || /\bimproved\s+the\s+most\b/i.test(q) || /\bdeclining\s+(academic\s+)?performance\b/i.test(q)) {
    return {
      intent: 'exam_comparison',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber: gradeNumber || null },
      databases: ['academic'],
      isCount: false,
    };
  }

  // 0c. Side-by-side student comparison ("Compare Aarav and Ananya")
  const compareMatch = normalizedQuestion.match(/\bcompare\s+([a-z]+(?:\s+[a-z]+)?)\s+(?:and|vs\.?|with)\s+([a-z]+(?:\s+[a-z]+)?)/i);
  if (compareMatch && !/\b(exam|exams|term|terms|month|months|class|grade|collection|last\s+two)\b/i.test(q)) {
    const a = resolvePersonFromDirectory(`tell me about ${compareMatch[1]}`, students, teachers, []);
    const b = resolvePersonFromDirectory(`tell me about ${compareMatch[2]}`, students, teachers, []);
    if (a.status === 'unique' && b.status === 'unique' && a.type === 'student' && b.type === 'student') {
      return {
        intent: 'student_compare',
        domain: 'cross-db',
        normalizedQuestion,
        entities: { studentA: a.record, studentB: b.record },
        databases: ['academic', 'attendance'],
        isCount: false,
      };
    }
    if (a.status === 'not_found' || b.status === 'not_found') {
      const missing = a.status === 'not_found' ? compareMatch[1] : compareMatch[2];
      return {
        intent: 'person_not_found',
        domain: 'general',
        normalizedQuestion,
        targetName: missing,
        notFoundMessage: `I couldn't find anyone named **${missing}** in the school records to compare.`,
      };
    }
  }

  // 0d. Daily yes/no attendance check ("Was everyone present today?", "Was everyone present yesterday?")
  if (/\b(everyone|everybody|all\s+students|all)\b.*\bpresent\b|\bpresent\b.*\b(everyone|everybody|all)\b/i.test(q)) {
    const effectiveDate = date || (/\b(that\s+day|that\s+date|same\s+day)\b/i.test(q) ? sessionContext?.lastDate || null : null);
    if (!effectiveDate) {
      return {
        intent: 'clarification_needed',
        domain: 'attendance',
        normalizedQuestion,
        isAmbiguous: true,
        clarificationQuestion: 'Which date would you like me to check attendance for? For example, you can say "today", "yesterday", or a date like `2026-12-25`.',
      };
    }
    return {
      intent: 'daily_attendance_check',
      domain: 'attendance',
      normalizedQuestion,
      entities: { date: effectiveDate, gradeNumber: gradeNumber || null },
      databases: ['academic', 'attendance'],
      isCount: false,
    };
  }

  // 0e. Timetable / schedule requests
  if (/\b(timetable|schedule|free\s+period|free\s+periods|period\s+conflict|class\s+periods)\b/i.test(q)) {
    return {
      intent: 'timetable_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber: gradeNumber || null },
      databases: ['academic'],
      isCount: false,
    };
  }

  // 0f. Monthly fee collection & comparison
  if (/\b(fee|fees|collection|collected|revenue)\b/i.test(q) && /\b(this\s+month|last\s+month|monthly|compare.*month)\b/i.test(q)) {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const targetMonth = month || (/\blast\s+month\b/i.test(q) ? lastMonth : /\bthis\s+month\b/i.test(q) ? thisMonth : null);
    return {
      intent: 'monthly_fee_collection',
      domain: 'finance',
      normalizedQuestion,
      entities: { month: targetMonth },
      databases: ['finance'],
      isCount: false,
    };
  }

  const isConfirmation = /^\s*(yes|yeah|yep|sure|please|ok|okay|check\s+that\s+day|check\s+it)\b/i.test(q);

  // Person resolution (direct or pronoun follow-up using isolated sessionContext first)
  // Ignore plural possessives like "students ... along with their names" or "teachers with their salaries".
  const hasPluralSubjectInQuery = /\b(students|teachers|faculty|staff|boys|girls|pupils)\b/i.test(q);
  const hasSingularPronoun = /\b(he|him|his|she|her|hers)\b/i.test(q);
  const hasPluralPronoun = /\b(they|them|their)\b/i.test(q);
  const hasPronoun = hasSingularPronoun || (hasPluralPronoun && !hasPluralSubjectInQuery);
  let person = resolvePersonFromDirectory(normalizedQuestion, students, teachers, []);
  if (hasPronoun && (person.status === 'missing_antecedent' || person.status === 'none')) {
    if (sessionContext?.lastEntity?.record) {
      person = { status: 'unique', type: sessionContext.lastEntity.type, record: sessionContext.lastEntity.record, fromHistory: true };
    } else if (sessionContext?.lastNotFoundName) {
      person = { status: 'not_found', tokens: [sessionContext.lastNotFoundName], fromHistory: true };
    } else {
      person = resolvePersonFromDirectory(normalizedQuestion, students, teachers, history);
    }
  } else if (!hasPronoun && person.status === 'missing_antecedent') {
    person = { status: 'none', tokens: [] };
  }

  // 1. Ambiguous bare prompt with no entity or clear request
  if (/^\s*(show|check|tell\s+me|details|report|compare|list|info|data|status|summary)[.?!\s]*$/i.test(q)) {
    return {
      intent: 'clarification_needed',
      domain: 'general',
      normalizedQuestion,
      isAmbiguous: true,
      clarificationQuestion:
        'Could you tell me a bit more about what you want to check? For example, you can ask about a student, attendance, pending fees, exam marks, or faculty sessions.',
    };
  }

  // 2. Pronoun follow-up with no previous person in context
  if (person.status === 'missing_antecedent') {
    return {
      intent: 'clarification_needed',
      domain: 'general',
      normalizedQuestion,
      isAmbiguous: true,
      clarificationQuestion:
        'Which student or teacher are you referring to? Please mention their name or admission number.',
    };
  }

  // 3. Explicit person lookup that does not exist in DB (never fabricate!)
  if (person.status === 'not_found') {
    const label = person.tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
    return {
      intent: 'person_not_found',
      domain: 'general',
      normalizedQuestion,
      targetName: label,
      isAmbiguous: false,
      notFoundMessage: person.isAdmissionNumber
        ? `I couldn't find any student with admission number **${label.toUpperCase()}**. Please double-check the number and try again.`
        : `I couldn't find anyone named **${label}** in the school records.${person.fromHistory ? ' Could you share their full name or admission number?' : ' Could you double-check the spelling or share their full name or admission number?'}`,
    };
  }

  // 4. Ambiguous person match (multiple students/teachers share the name)
  if (person.status === 'ambiguous') {
    const examples = person.matches
      .slice(0, 5)
      .map((m) => (m.type === 'teacher' ? m.record.teacher_name : `${m.record.student_name}${m.record.admission_number ? ` (${m.record.admission_number})` : ''}`))
      .join(', ');
    const more = person.totalMatches > 5 ? `, and ${person.totalMatches - 5} more` : '';
    return {
      intent: 'clarification_needed',
      domain: person.type === 'teacher' ? 'faculty' : 'students',
      normalizedQuestion,
      isAmbiguous: true,
      clarificationQuestion: `I found ${person.totalMatches} ${person.type === 'teacher' ? 'teachers' : 'students'} matching that name: ${examples}${more}. Which one would you like me to check?`,
    };
  }

  // 5. Confirmation follow-up ("yes", "check that day") after a suggested date
  if (isConfirmation) {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const dates = (history[i].content || '').match(/\b\d{4}-\d{2}-\d{2}\b/g);
      if (dates?.length) {
        return {
          intent: 'absent_students',
          domain: 'attendance',
          normalizedQuestion: `how many students absent on ${dates[dates.length - 1]}`,
          entities: { date: dates[dates.length - 1], gradeNumber, section },
          databases: ['academic', 'attendance'],
          isFollowUp: true,
          isCount: true,
        };
      }
    }
  }

  // 6. Specific person intent (teacher or student)
  if (person.status === 'unique') {
    const isSalary = /\b(salary|salaries|payroll|package|pay|earn|compensation)\b/i.test(q);
    const isAtt = /\b(attendance|absent|present|late|session|sessions|allotted|allocated|taken|missed|workload)\b/i.test(q);
    const isFee = /\b(fee|fees|paid|unpaid|pending|overdue|due|dues|balance|owes|owe|payment)\b/i.test(q);
    const isMarks = /\b(mark|marks|score|scores|scored|exam|test|result|results|subject|grade|average)\b/i.test(q);

    if (person.type === 'teacher') {
      const subIntent = isSalary ? 'teacher_salary' : isAtt ? 'teacher_attendance' : 'teacher_profile';
      return {
        intent: subIntent,
        domain: 'faculty',
        normalizedQuestion,
        entities: { teacher: person.record, month, date },
        databases: subIntent === 'teacher_salary' ? ['finance', 'academic'] : subIntent === 'teacher_attendance' ? ['academic', 'attendance'] : ['academic'],
        isFollowUp: Boolean(person.fromHistory),
        isCount,
      };
    }

    const subIntent = isMarks ? 'student_marks' : isFee ? 'student_fees' : isAtt ? 'student_attendance' : 'student_profile';
    return {
      intent: subIntent,
      domain: subIntent === 'student_fees' ? 'finance' : subIntent === 'student_attendance' ? 'attendance' : 'academic',
      normalizedQuestion,
      entities: { student: person.record, subject, examRef, date },
      databases: subIntent === 'student_marks' ? ['academic'] : subIntent === 'student_fees' ? ['academic', 'finance'] : subIntent === 'student_attendance' ? ['academic', 'attendance'] : ['academic', 'finance', 'attendance'],
      isFollowUp: Boolean(person.fromHistory),
      isCount,
    };
  }

  // 7. Semantic intent classification (natural English & synonyms)
  const isIrregularAttendance = /\b(not\s+coming\s+regularly|irregular|skipping\s+class|skipping\s+school|poor\s+attendance|low\s+attendance|bad\s+attendance|frequently\s+absent|rarely\s+come|less\s+attendance)\b/i.test(q);
  const isExamFailure = /\b(fail|failed|failing|did\s+not\s+pass|didn'?t\s+pass|below\s+pass)\b/i.test(q);
  const isTopStudent = /\b(topper|toppers|first\s+in|1st\s+in|rank\s*1|highest[-\s]+performing|highest\s+(?:mark|marks|score|scores|average)|scored?\s+(?:the\s+)?highest|best\s+student|top\s+(?:student|students|performer|performers|\d+))\b/i.test(q) && !/\b(grade|class)\b\s*[.?]?$/i.test(q) && !/\bhighest[-\s]+performing\s+(grade|class)\b/i.test(q);
  const isTeacherQuery = /\b(teacher|teachers|faculty|staff|handles?|deals?\s+with|teaches|taught|homeroom|class\s+teacher)\b/i.test(q);
  const isSalaryQuery = /\b(salary|salaries|payroll|package|compensation|earn|earning)\b/i.test(q);
  const isFeeQuery = /\b(fee|fees|payment|payments|paid|unpaid|pending|overdue|due|dues|owes|owe|balance|collection|revenue)\b/i.test(q);
  const isAbsentQuery = /\b(absent|absence|absences|missing\s+today|not\s+present|(?:did\s+not|didn'?t|not)\s+(?:attend|come|show\s+up)|missed\s+(?:class|school)|skipped\s+(?:class|school))\b/i.test(q);
  const isAttendanceQuery = /\b(attendance|present|late|excused|attend)\b/i.test(q);
  const hasAttendanceCondition = isIrregularAttendance || (isAttendanceQuery && Boolean(threshold));
  const hasAcademicCondition = /\b(mark|marks|score|scores|exam|examination|average|averages|math|mathematics|(?:low|poor)\s+(?:marks?|scores?|grades?|academic|performance))\b/i.test(q);
  const isMultiRisk = hasAttendanceCondition && (hasAcademicCondition || isFeeQuery) && !/\bcompare\b/i.test(q);

  if (isMultiRisk) {
    return {
      intent: 'at_risk_students',
      domain: 'cross-db',
      normalizedQuestion,
      entities: { gradeNumber, section, subject, threshold: threshold || { op: '<', value: 75 } },
      databases: ['academic', 'finance', 'attendance'],
      isCount,
    };
  }

  if (isExamFailure) {
    return {
      intent: 'exam_failures',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber, section, subject, examRef: examRef || 'latest', passMark: threshold?.value ?? 40 },
      databases: ['academic'],
      isCount,
    };
  }

  if (isTopStudent && !isSalaryQuery) {
    return {
      intent: 'top_students',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber, section, subject, examRef, limit: limit || (/\b(topper|first|1st|rank\s*1|highest|best\s+student)\b/i.test(q) ? 1 : 10) },
      databases: ['academic'],
      isCount,
    };
  }

  if (isIrregularAttendance) {
    return {
      intent: 'low_attendance',
      domain: 'attendance',
      normalizedQuestion,
      entities: { gradeNumber, section, threshold: threshold || { op: '<', value: 75 } },
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (isSalaryQuery) {
    return {
      intent: 'faculty_salary',
      domain: 'finance',
      normalizedQuestion,
      entities: { month, onlyDue: /\b(due|dues|pending|unpaid|overdue|partial)\b/i.test(q), direction: /\blowest|min|least\b/i.test(q) ? 'asc' : /\bhighest|max|top|most\b/i.test(q) ? 'desc' : null },
      databases: ['finance', 'academic'],
      isCount,
    };
  }

  if (isTeacherQuery && (isAttendanceQuery || /\b(session|sessions|allotted|allocated|taken|conducted|missed|workload)\b/i.test(q))) {
    return {
      intent: 'faculty_attendance',
      domain: 'attendance',
      normalizedQuestion,
      entities: { date, month, onlyUnderAllotted: /\b(fewer|less|below|under|short)\b/i.test(q) },
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (isTeacherQuery) {
    return {
      intent: 'teacher_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: { subject, gradeNumber, isClassTeacherAsk: /\b(class\s+teacher|homeroom)\b/i.test(q) },
      databases: ['academic'],
      isCount,
    };
  }

  if (/\b(library|book|books|borrowed)\b/i.test(q)) {
    return {
      intent: 'library_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: { onlyOverdue: /\boverdue\b/i.test(q) },
      databases: ['academic'],
      isCount,
    };
  }

  if (/\b(assignment|assignments|homework|submission|submissions)\b/i.test(q)) {
    return {
      intent: 'assignment_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: { onlyPending: /\b(not\s+submitted|unsubmitted|pending|missing|late)\b/i.test(q) },
      databases: ['academic'],
      isCount,
    };
  }

  if (/\bscholarship/i.test(q)) {
    return {
      intent: 'scholarship_lookup',
      domain: 'finance',
      normalizedQuestion,
      entities: { onlyApproved: /\b(approved|awarded)\b/i.test(q) },
      databases: ['finance', 'academic'],
      isCount,
    };
  }

  if (/\b(transport|bus|route|routes|driver)\b/i.test(q)) {
    return {
      intent: 'transport_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: {},
      databases: ['academic'],
      isCount,
    };
  }

  if (/\b(discipline|disciplinary|achievement|achievements|sports|competition)\b/i.test(q)) {
    return {
      intent: 'discipline_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: {},
      databases: ['academic'],
      isCount,
    };
  }

  if (/\b(event|events|holiday|holidays|ptm|calendar|announcement)\b/i.test(q)) {
    return {
      intent: 'events_lookup',
      domain: 'academic',
      normalizedQuestion,
      entities: {},
      databases: ['academic'],
      isCount,
    };
  }

  if (/\bleave/i.test(q)) {
    return {
      intent: 'leave_requests',
      domain: 'attendance',
      normalizedQuestion,
      entities: {},
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (isAbsentQuery && !/\b(which|what)\s+(day|date|month|class|grade|department)\b/i.test(q) && !/\bmissed\s+the\s+most\b/i.test(q)) {
    return {
      intent: 'absent_students',
      domain: 'attendance',
      normalizedQuestion,
      entities: { date, month: !date ? month : null, gradeNumber, section },
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (/\bmissed\s+the\s+most\b|\bmost\s+(?:school\s+days\s+missed|absences)\b/i.test(q)) {
    return {
      intent: 'attendance_summary',
      domain: 'attendance',
      normalizedQuestion,
      entities: { groupBy: 'student', direction: 'desc', gradeNumber, sortBy: 'absent_count' },
      databases: ['academic', 'attendance'],
      isCount: false,
    };
  }

  if (date && /\bpresent\b/i.test(q)) {
    return {
      intent: 'present_students',
      domain: 'attendance',
      normalizedQuestion,
      entities: { date, gradeNumber, section, wantNames: /\b(name|names|list|who|show|which)\b/i.test(q) },
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (isAttendanceQuery || isAbsentQuery) {
    const direction = /\b(least|lowest|worst|minimum|min|bottom)\b/i.test(q)
      ? 'asc'
      : /\b(highest|best|most|maximum|max|top)\b/i.test(q)
        ? 'desc'
        : null;
    let groupBy = 'student';
    if (/\b(which|what)\s+(day|date)\b|\b(day|date)\s+(has|had|with)\b/i.test(q)) {
      groupBy = 'day';
    } else if (/\b(which|what)\s+month\b|\bmonth\s+(has|had|with)\b/i.test(q)) {
      groupBy = 'month';
    } else if (/\b(which|what)\s+(class|grade|department)\b|\b(class|grade|department)\s+(has|had|with)\b/i.test(q) && !/\bin\s+(?:grade|class|\d)/i.test(q)) {
      groupBy = 'class';
    }
    return {
      intent: 'attendance_summary',
      domain: 'attendance',
      normalizedQuestion,
      entities: { date, gradeNumber, section, threshold, direction, groupBy },
      databases: ['academic', 'attendance'],
      isCount,
    };
  }

  if (isFeeQuery) {
    return {
      intent: 'student_fees_summary',
      domain: 'finance',
      normalizedQuestion,
      entities: { gradeNumber, onlyPending: /\b(pending|overdue|unpaid|due|dues|owes|owe)\b/i.test(q), byClass: /\b(by\s+class|by\s+grade|class[- ]wise|grade[- ]wise)\b/i.test(q) },
      databases: ['academic', 'finance'],
      isCount,
    };
  }

  if (
    (/\b(how\s+many|total|count|number\s+of)\b/i.test(q) && /\b(students?|pupils?|enrolled|registered|enrollment)\b/i.test(q)) ||
    /\b(student\s+strength|current\s+enrollment|total\s+enrollment|student\s+headcount|enrollment\s+count)\b/i.test(q)
  ) {
    return {
      intent: 'student_count',
      domain: 'academic',
      normalizedQuestion,
      entities: { gradeNumber, section },
      databases: ['academic'],
      isCount: true,
    };
  }

  return {
    intent: 'general_school_query',
    domain: 'general',
    normalizedQuestion,
    entities: { gradeNumber, section, subject, date, month, threshold, examRef, limit },
    databases: [],
    isCount,
  };
}
