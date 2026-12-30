/**
 * LangGraph.js Controlled Agent Orchestrator (Phase E).
 *
 * Implements the explicit StateGraph workflow:
 * START -> retrieve_context -> identify_intent -> validate_domain_and_permissions
 *   -> [out_of_domain | clarification | school_data]
 *   -> determine_academic_year -> execute_agent_workflow -> verify_final_answer -> END
 *
 * Preserves existing orchestrateAgentRequest as the underlying tool-execution engine
 * and fallback, while adding explicit state transitions, academic-year propagation,
 * and node-level execution tracing.
 */

import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { getAgentMemory, updateAgentMemory } from './agentMemory.js';
import { detectIntent } from './intentDetector.js';
import { orchestrateAgentRequest } from './agentOrchestrator.js';
import { verifyAgentResult } from './agentVerifier.js';

const STRICT_OUT_OF_DOMAIN_MESSAGE =
  "I'm EduMind AI, designed to assist with school-related information and administration. I can help you with students, attendance, academics, faculty and fees.";

const AgentGraphState = Annotation.Root({
  question: Annotation({ reducer: (_a, b) => b, default: () => '' }),
  history: Annotation({ reducer: (_a, b) => b, default: () => [] }),
  userEmail: Annotation({ reducer: (_a, b) => b, default: () => null }),
  userRole: Annotation({ reducer: (_a, b) => b, default: () => 'admin' }),
  sessionId: Annotation({ reducer: (_a, b) => b, default: () => null }),
  directory: Annotation({ reducer: (_a, b) => b, default: () => ({ students: [], teachers: [] }) }),
  hasDbKeyword: Annotation({ reducer: (_a, b) => b, default: () => false }),
  onProgress: Annotation({ reducer: (_a, b) => b, default: () => () => {} }),
  memory: Annotation({ reducer: (_a, b) => b, default: () => null }),
  fallbackIntent: Annotation({ reducer: (_a, b) => b, default: () => null }),
  route: Annotation({ reducer: (_a, b) => b, default: () => 'school_data' }),
  academicYear: Annotation({ reducer: (_a, b) => b, default: () => null }),
  result: Annotation({ reducer: (_a, b) => b, default: () => null }),
  graphTrace: Annotation({
    reducer: (a, b) => [...(a || []), ...(Array.isArray(b) ? b : [b])],
    default: () => [],
  }),
});

function retrieveContextNode(state) {
  const memory = getAgentMemory(state.userEmail, state.sessionId);
  return { memory, graphTrace: ['retrieve_context'] };
}

function identifyIntentNode(state) {
  const fallbackIntent =
    state.fallbackIntent ||
    detectIntent(state.question, state.history, state.directory, state.memory);
  return { fallbackIntent, graphTrace: ['identify_intent'] };
}

function validateDomainNode(state) {
  const mem = state.memory;
  const intent = state.fallbackIntent;
  const hasActiveContext = Boolean(
    mem?.lastDomain ||
      mem?.lastStudentIds?.length ||
      mem?.lastEntity ||
      mem?.lastDate ||
      mem?.lastGradeNumber ||
      mem?.lastAcademicYear ||
      state.history.some((m) => /\d{4}-\d{2}-\d{2}/.test(m.content || ''))
  );
  const isContextFollowUp =
    hasActiveContext &&
    /\b(them|those|these|their|they|he|she|his|her|him|names?|compare|explain|why|last\s+month|november|december|only\s+grade|both\s+days|worse|that|this|improve|that\s+year)\b/i.test(
      state.question
    );
  const isSchoolDomain =
    intent?.intent !== 'general_school_query' ||
    Boolean(state.hasDbKeyword) ||
    isContextFollowUp;

  if (!isSchoolDomain) {
    return {
      route: 'out_of_domain',
      result: {
        mode: 'out-of-domain',
        intentCategory: 'out-of-domain',
        responseMode: 'out-of-domain',
        responseSource: 'domain-gate',
        toolExecuted: false,
        databaseExecuted: false,
        restricted: false,
        requiredDomains: [],
        accessedDomains: [],
        databasesUsed: [],
        joinKey: null,
        queries: [],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        showTable: false,
        answer: STRICT_OUT_OF_DOMAIN_MESSAGE,
      },
      graphTrace: ['validate_domain_and_permissions'],
    };
  }

  if (intent?.intent === 'clarification_needed' && intent.clarificationQuestion) {
    return {
      route: 'clarification',
      result: {
        mode: 'clarification',
        intentCategory: 'clarification',
        responseMode: 'clarification',
        responseSource: 'intent-clarifier',
        toolExecuted: false,
        databaseExecuted: false,
        restricted: false,
        requiredDomains: [],
        accessedDomains: [],
        databasesUsed: [],
        joinKey: null,
        queries: [],
        rowCount: 0,
        data: [],
        chart: { type: 'none' },
        showTable: false,
        answer: intent.clarificationQuestion,
      },
      graphTrace: ['validate_domain_and_permissions'],
    };
  }

  return { route: 'school_data', graphTrace: ['validate_domain_and_permissions'] };
}

function determineAcademicYearNode(state) {
  const yearInfo = state.fallbackIntent?.academicYear || null;
  if (yearInfo?.yearName) {
    updateAgentMemory(state.userEmail, state.sessionId, {
      lastAcademicYear: yearInfo.yearName,
      lastAcademicYearId: yearInfo.academicYearId || null,
    });
  }
  return {
    academicYear: yearInfo || {
      yearName: state.memory?.lastAcademicYear || '2026-2027',
      academicYearId: state.memory?.lastAcademicYearId || 3,
      mode: 'default_active',
      isYearComparison: false,
      comparisonYears: [],
    },
    graphTrace: ['determine_academic_year'],
  };
}

async function executeAgentWorkflowNode(state) {
  const result = await orchestrateAgentRequest({
    question: state.question,
    history: state.history,
    userEmail: state.userEmail,
    userRole: state.userRole,
    sessionId: state.sessionId,
    fallbackIntent: state.fallbackIntent,
    onProgress: state.onProgress,
  });
  return { result, graphTrace: ['execute_agent_workflow'] };
}

function verifyFinalAnswerNode(state) {
  if (!state.result) {
    return { graphTrace: ['verify_final_answer'] };
  }
  const verification = verifyAgentResult({
    question: state.question,
    toolExecutions: state.result.agentSteps || [],
    rows: state.result.data || [],
    answer: state.result.answer || '',
    userRole: state.userRole,
    restricted: Boolean(state.result.restricted),
    expectedAcademicYear: state.academicYear?.yearName || null,
    isYearComparison: Boolean(state.academicYear?.isYearComparison),
  });

  return {
    result: {
      ...state.result,
      academicYear: state.academicYear?.yearName || null,
      verification,
      graphTrace: [...(state.graphTrace || []), 'verify_final_answer'],
    },
    graphTrace: ['verify_final_answer'],
  };
}

const workflow = new StateGraph(AgentGraphState)
  .addNode('retrieve_context', retrieveContextNode)
  .addNode('identify_intent', identifyIntentNode)
  .addNode('validate_domain_and_permissions', validateDomainNode)
  .addNode('determine_academic_year', determineAcademicYearNode)
  .addNode('execute_agent_workflow', executeAgentWorkflowNode)
  .addNode('verify_final_answer', verifyFinalAnswerNode)
  .addEdge(START, 'retrieve_context')
  .addEdge('retrieve_context', 'identify_intent')
  .addEdge('identify_intent', 'validate_domain_and_permissions')
  .addConditionalEdges('validate_domain_and_permissions', (state) => state.route, {
    out_of_domain: END,
    clarification: END,
    school_data: 'determine_academic_year',
  })
  .addEdge('determine_academic_year', 'execute_agent_workflow')
  .addEdge('execute_agent_workflow', 'verify_final_answer')
  .addEdge('verify_final_answer', END);

export const eduMindGraph = workflow.compile();

/**
 * Executes the LangGraph-orchestrated agent workflow with safe fallback to
 * orchestrateAgentRequest if graph execution encounters an unexpected error.
 */
export async function runLangGraphAgent(params) {
  try {
    const finalState = await eduMindGraph.invoke({
      question: params.question,
      history: params.history || [],
      userEmail: params.userEmail || null,
      userRole: params.userRole || 'admin',
      sessionId: params.sessionId || null,
      directory: params.directory || { students: [], teachers: [] },
      hasDbKeyword: Boolean(params.hasDbKeyword),
      onProgress: params.onProgress || (() => {}),
      fallbackIntent: params.fallbackIntent || null,
    });
    if (finalState?.result) {
      return {
        ...finalState.result,
        graphTrace: finalState.result.graphTrace || finalState.graphTrace || [],
      };
    }
  } catch (err) {
    console.warn('[EduMind LangGraph] Falling back to direct orchestrator:', err.message);
  }
  return orchestrateAgentRequest(params);
}
