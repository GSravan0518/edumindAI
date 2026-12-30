/**
 * Controlled Memory Manager for the EduMind AI Agent.
 *
 * Isolates conversation state strictly by authenticated user email + sessionId,
 * expires entries after 30 minutes, and stores only entity references, active
 * filters, and metadata (never stale numeric snapshots that must be re-queried).
 */

import { getConversationContext, updateConversationContext, clearConversationContext } from './contextManager.js';

export function getAgentMemory(userEmail, sessionId) {
  const ctx = getConversationContext(userEmail, sessionId);
  if (!ctx) {
    return {
      conversationId: sessionId || null,
      userEmail: userEmail || null,
      lastEntity: null,
      lastNotFoundName: null,
      lastGradeNumber: null,
      lastSubject: null,
      lastDate: null,
      previousDate: null,
      lastWorseDate: null,
      lastComparedDates: null,
      lastExamName: null,
      lastAcademicYear: null,
      lastAcademicYearId: null,
      lastDomain: null,
      lastMonth: null,
      lastMetric: null,
      lastComparisonPeriod: null,
      lastTool: null,
      lastResultIds: [],
      lastDirection: null,
      lastGroupBy: null,
      lastStatusFilter: null,
      lastTiedGrades: null,
      lastStudentIds: [],
      lastResultLabel: null,
      activeFilters: {},
      recentTurnsSummary: [],
    };
  }
  return {
    conversationId: sessionId || null,
    userEmail: userEmail || null,
    lastEntity: ctx.lastEntity || null,
    lastNotFoundName: ctx.lastNotFoundName || null,
    lastGradeNumber: ctx.lastGradeNumber || null,
    lastSubject: ctx.lastSubject || null,
    lastDate: ctx.lastDate || null,
    previousDate: ctx.previousDate || null,
    lastWorseDate: ctx.lastWorseDate || null,
    lastComparedDates: Array.isArray(ctx.lastComparedDates) ? ctx.lastComparedDates : null,
    lastExamName: ctx.lastExamName || null,
    lastAcademicYear: ctx.lastAcademicYear || null,
    lastAcademicYearId: ctx.lastAcademicYearId || null,
    lastDomain: ctx.lastDomain || null,
    lastMonth: ctx.lastMonth || null,
    lastMetric: ctx.lastMetric || null,
    lastComparisonPeriod: ctx.lastComparisonPeriod || null,
    lastTool: ctx.lastTool || null,
    lastResultIds: Array.isArray(ctx.lastResultIds) ? ctx.lastResultIds : Array.isArray(ctx.lastStudentIds) ? ctx.lastStudentIds : [],
    lastDirection: ctx.lastDirection || null,
    lastGroupBy: ctx.lastGroupBy || null,
    lastStatusFilter: ctx.lastStatusFilter || null,
    lastTiedGrades: Array.isArray(ctx.lastTiedGrades) ? ctx.lastTiedGrades : null,
    lastStudentIds: Array.isArray(ctx.lastStudentIds) ? ctx.lastStudentIds : [],
    lastResultLabel: ctx.lastResultLabel || null,
    activeFilters: ctx.activeFilters || {},
    recentTurnsSummary: ctx.recentTurnsSummary || [],
  };
}

export function updateAgentMemory(userEmail, sessionId, patch = {}) {
  const nextPatch = { ...patch };
  if (nextPatch.lastDate) {
    const current = getConversationContext(userEmail, sessionId);
    if (current?.lastDate && current.lastDate !== nextPatch.lastDate && !nextPatch.previousDate) {
      nextPatch.previousDate = current.lastDate;
    }
  }
  return updateConversationContext(userEmail, sessionId, nextPatch);
}

export function clearAgentMemory(userEmail, sessionId) {
  return clearConversationContext(userEmail, sessionId);
}
