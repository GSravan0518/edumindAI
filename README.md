# EduMind AI — Intelligent School Management System with Multi-Relational Database Integration

EduMind AI is a full-stack school management platform and natural-language AI chatbot that integrates **three independent relational databases** (`PostgreSQL` + `MySQL` + `PostgreSQL`), routes natural-language questions to the appropriate database(s), generates and validates read-only SQL, executes queries across engines, joins cross-database results, and renders interactive tables and charts.

## Architecture Overview

- **Frontend (`frontend/`)**: React + Vite, JavaScript, Tailwind CSS, Axios, React Router, Lucide React, Recharts
- **Backend (`backend/`)**: Node.js, Express.js, `pg`, `mysql2`, OpenAI API (`openai`), `zod`, `helmet`, `bcrypt`, `jsonwebtoken`
- **Databases (`databases/`)**:
  1. `school_academic_db` (PostgreSQL, port `5432`) — `students`, `teachers`, `classes`, `sections`, `subjects`, `teacher_subjects`, `exams`, `marks`
  2. `school_finance_db` (MySQL 8.0, port `3306`) — `fee_categories`, `fee_structures`, `student_fees`, `payments`, `discounts`
  3. `school_attendance_db` (PostgreSQL, port `5433`) — `attendance_sessions`, `student_attendance`, `teacher_attendance`, `leave_requests`

## Quick Start (Local Development)

### 1. Start the 3 Databases with Docker Compose

Ensure Docker Desktop is running, then from the repository root:

```bash
docker compose up -d
```

This automatically initializes all schemas (`01_schema.sql`) and realistic seed data (`02_seed.sql`) for all three databases.

### 2. Configure and Start the Backend

```bash
cd backend
cp .env.example .env
# Add your OPENAI_API_KEY in .env (optional: a local fallback planner is included for core queries)
npm install
npm run dev
```

Backend runs on `http://localhost:5000`. Health check: `GET http://localhost:5000/api/health`.

### 3. Configure and Start the Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`.

### Demo Credentials

- **Admin**: `admin@edumind.edu` / `Admin@123`
- **Teacher**: `teacher@edumind.edu` / `Teacher@123`
- **Accountant**: `accountant@edumind.edu` / `Finance@123`

## Example Multi-Database AI Query

Ask in **EduMind AI Chat**:

> *"Find students who have attendance below 75%, pending fees, and scored below 40 in Mathematics."*

1. **AI Planner** routes the query to `academic`, `finance`, and `attendance` with `joinKey: "student_id"`.
2. **SQL Validator** (`backend/src/services/sqlValidator.js`) verifies each query is single-statement, read-only (`SELECT`/`WITH`), free of comments/DML/DDL, and only references valid tables in that database.
3. **Query Orchestrator** (`backend/src/services/queryOrchestrator.js`) executes all 3 queries in parallel and performs an in-memory relational inner join on `student_id`.
4. **Seeded Matches**: Students **Aarav Sharma** (ID 3), **Rohan Verma** (ID 7), and **Kabir Patel** (ID 12) match all three criteria.

## Testing

```bash
cd backend
npm test
```

```bash
cd frontend
npm run build
```

## Deployment

- **Frontend (Vercel)**: Import `frontend/` as the root directory in Vercel (`frontend/vercel.json` handles SPA routing). Set `VITE_API_URL` to your deployed backend URL (e.g., `https://edumind-ai-backend.onrender.com/api`).
- **Backend (Render)**: Use the included `render.yaml` blueprint. Set `ACADEMIC_DB_URL`, `FINANCE_DB_URL`, `ATTENDANCE_DB_URL`, `OPENAI_API_KEY`, and `FRONTEND_URL` in Render environment variables.

## Gemini AI & Security Configuration

- `AI_PROVIDER=gemini` (`gemini` | `openai` | `auto`)
- `GEMINI_API_KEY` — Official `@google/genai` SDK key (kept strictly in `backend/.env` / server env vars)
- `GEMINI_MODEL=gemini-3.5-flash-lite`
- **English-Only Guardrail**: Non-English scripts/requests are rejected politely in English.
- **RBAC & Sensitive-Data Masking**: `teacher` role masks financial/DOB/contact fields; `accountant` role masks exam marks/DOB; `admin` has full access.
- **Audit & Observability**: `GET /api/chat/audit` and `GET /api/chat/metrics` (admin-only).

## Chat & Streaming API Endpoints

- `POST /api/chat` — Standard JSON natural-language query
- `POST /api/chat/stream` — Server-Sent Events (`progress`, `token`, `result`, `error`)
- `GET /api/chat/history` / `DELETE /api/chat/history/:sessionId` — Server-persisted user conversation history
- `GET /api/chat/metrics` / `GET /api/chat/audit` — Admin observability & audit logs

## Non-Destructive Migrations

Apply extended school modules (`assignments`, `library`, `transport`, `discipline`, `school_events`, `scholarships`) without altering existing data:
- `databases/migrations/001_academic_extended_modules.sql` (`school_academic_db`)
- `databases/migrations/002_finance_scholarships.sql` (`school_finance_db`)

## Database Backup & Recovery

```bash
# Backup
pg_dump -U academic_user -d school_academic_db > backup_academic.sql
pg_dump -U attendance_user -d school_attendance_db > backup_attendance.sql
mysqldump -u finance_user -p school_finance_db > backup_finance.sql

# Restore
psql -U academic_user -d school_academic_db < backup_academic.sql
psql -U attendance_user -d school_attendance_db < backup_attendance.sql
mysql -u finance_user -p school_finance_db < backup_finance.sql
```
