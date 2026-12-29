import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { recordOperationalEvent } from './queryCache.js';

let geminiClient = null;

export function isGeminiConfigured() {
  return Boolean(env.GEMINI_API_KEY && !env.GEMINI_API_KEY.includes('your-gemini-api-key'));
}

function getClient() {
  if (!isGeminiConfigured()) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return geminiClient;
}

const DEFAULT_TIMEOUT_MS = 12_000;
let rateLimitCooldownUntil = 0;

export function isGeminiInCooldown() {
  return Date.now() < rateLimitCooldownUntil;
}

export function resetGeminiCooldownForTest() {
  rateLimitCooldownUntil = 0;
}

function withTimeout(promise, ms = DEFAULT_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Gemini request timed out after ${ms}ms.`);
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function classifyGeminiError(err) {
  if (err?.code === 'TIMEOUT') {
    return { code: 'TIMEOUT', message: err.message };
  }
  const msg = String(err?.message || err || 'Gemini service error');
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg)) {
    return { code: 'RATE_LIMIT', message: 'Gemini rate limit reached. Falling back to local planner.' };
  }
  if (/401|403|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)) {
    return { code: 'INVALID_KEY', message: 'Gemini API key is invalid or unauthorized.' };
  }
  if (/404|NOT_FOUND/i.test(msg)) {
    return { code: 'MODEL_UNAVAILABLE', message: `Configured Gemini model (${env.GEMINI_MODEL}) is unavailable.` };
  }
  if (/503|UNAVAILABLE|high demand/i.test(msg)) {
    return { code: 'TEMPORARY_UNAVAILABLE', message: 'Gemini is temporarily experiencing high demand. Falling back.' };
  }
  return { code: 'SERVICE_ERROR', message: msg };
}

export async function withBoundedGeminiRetry(fn, { maxRetries = 1, baseDelayMs = 400 } = {}) {
  if (isGeminiInCooldown()) {
    const err = new Error('Gemini rate-limit cooldown active. Using deterministic fallback.');
    err.code = 'RATE_LIMIT';
    throw err;
  }
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (classified.code === 'RATE_LIMIT') {
        rateLimitCooldownUntil = Date.now() + 15_000;
        recordOperationalEvent('gemini_429');
        const wrapped = new Error(classified.message);
        wrapped.code = classified.code;
        throw wrapped;
      }
      if (classified.code === 'TEMPORARY_UNAVAILABLE' && attempt < maxRetries) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, baseDelayMs * attempt));
        continue;
      }
      const wrapped = new Error(classified.message);
      wrapped.code = classified.code;
      throw wrapped;
    }
  }
}

function formatContents(history = [], userPrompt) {
  const contents = history.slice(-6).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }],
  }));
  contents.push({ role: 'user', parts: [{ text: userPrompt }] });
  return contents;
}

/**
 * Generates a structured JSON query plan using Google's official @google/genai SDK.
 */
export async function generateStructuredPlanWithGemini({ systemPrompt, userPrompt, history = [] }) {
  const ai = getClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured.');
  }

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: env.GEMINI_MODEL,
        contents: formatContents(history, userPrompt),
        config: {
          systemInstruction: systemPrompt,
          temperature: 0,
          responseMimeType: 'application/json',
        },
      })
    );

    const text = response.text?.trim();
    if (!text) throw new Error('Gemini returned an empty plan.');
    return JSON.parse(text);
  } catch (err) {
    const classified = classifyGeminiError(err);
    const wrapped = new Error(classified.message);
    wrapped.code = classified.code;
    throw wrapped;
  }
}

/**
 * Streams a natural-language English response using Google's official @google/genai SDK.
 */
export async function streamTextWithGemini({ systemPrompt, userPrompt, onToken = () => {} }) {
  const ai = getClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured.');
  }

  try {
    const stream = await ai.models.generateContentStream({
      model: env.GEMINI_MODEL,
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      config: {
        systemInstruction: systemPrompt,
        temperature: 0.2,
      },
    });

    let fullText = '';
    for await (const chunk of stream) {
      const delta = chunk.text || '';
      if (delta) {
        fullText += delta;
        onToken(delta);
      }
    }
    return fullText.trim();
  } catch (err) {
    const classified = classifyGeminiError(err);
    const wrapped = new Error(classified.message);
    wrapped.code = classified.code;
    throw wrapped;
  }
}
