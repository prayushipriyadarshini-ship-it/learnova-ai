import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  DoubtMessage,
  DoubtStep,
  FlashcardItem,
  LearnAheadPrerequisite,
  MindMapNode,
  PracticeMode,
  ProgressPriority,
  QuizDifficulty,
  SkillLevel,
  WeakTopicStat,
} from '../src/shared/types.ts';
import type { StoredQuizQuestion } from './db.ts';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';

const GEMINI_TIMEOUT_MS = 55000;

export class GeminiRequestError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'GeminiRequestError';
    this.status = status;
  }
}

class InvalidAiOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAiOutputError';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new GeminiRequestError(
          `Request timed out after ${Math.round(ms / 1000)} seconds while ${label}. Please try again.`,
          504
        )
      );
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    console.error('[Gemini Error] GEMINI_API_KEY is missing or set to placeholder.');
    throw new GeminiRequestError(
      'GEMINI_API_KEY is missing. Please add a valid API key in the Settings > Secrets panel.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): GeminiRequestError {
  if (err instanceof GeminiRequestError) {
    return err;
  }
  if (err instanceof InvalidAiOutputError) {
    return new GeminiRequestError(err.message, 502);
  }
  const anyErr = err as { status?: number; code?: string | number; name?: string; message?: string; stack?: string; cause?: unknown };
  console.error('[Gemini Error]', {
    name: anyErr?.name,
    message: anyErr?.message ?? String(err),
    status: anyErr?.status,
    code: anyErr?.code,
    cause: anyErr?.cause,
    stack: anyErr?.stack,
  });

  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (raw.includes('GEMINI_API_KEY is missing') || raw.includes('GEMINI_API_KEY is not configured')) {
    return new GeminiRequestError(
      'GEMINI_API_KEY is missing. Please add a valid API key in the Settings > Secrets panel.',
      503
    );
  }
  if (
    raw.includes('API_KEY_INVALID') ||
    raw.includes('PERMISSION_DENIED') ||
    anyErr?.status === 401 ||
    anyErr?.status === 403 ||
    raw.includes('403')
  ) {
    return new GeminiRequestError(
      'The Gemini API key was rejected or is invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
      503
    );
  }
  if (
    raw.includes('RESOURCE_EXHAUSTED') ||
    anyErr?.status === 429 ||
    raw.includes('429') ||
    lower.includes('quota')
  ) {
    return new GeminiRequestError(
      'Gemini API quota limit reached. Please wait a minute or check your billing/quota in Settings > Secrets.',
      429
    );
  }
  if (
    anyErr?.name === 'AbortError' ||
    anyErr?.status === 504 ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout')
  ) {
    return new GeminiRequestError(
      'The AI request timed out before finishing. Please try again.',
      504
    );
  }
  if (
    lower.includes('password') ||
    lower.includes('encrypted') ||
    lower.includes('no pages') ||
    lower.includes('corrupt') ||
    lower.includes('damaged') ||
    lower.includes('unable to process') ||
    lower.includes('invalid pdf') ||
    lower.includes('document has no') ||
    lower.includes('failed to decode')
  ) {
    return new GeminiRequestError(
      'This PDF appears to be password-protected or damaged. Please unlock or re-export it and try again.',
      400
    );
  }
  if (raw.includes('NOT_FOUND') || anyErr?.status === 404 || raw.includes('404')) {
    return new GeminiRequestError(
      `The configured Gemini model (${GEMINI_MODEL}) was not found or is unavailable.`,
      502
    );
  }
  if (lower.includes('fetch failed') || lower.includes('econnreset') || lower.includes('enotfound')) {
    return new GeminiRequestError(
      'Could not reach the Gemini API due to a network error. Please try again.',
      502
    );
  }
  return new GeminiRequestError(`AI request failed: ${raw.slice(0, 240)}`, 502);
}

async function runWithRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (err instanceof InvalidAiOutputError) {
        throw formatGeminiError(err);
      }
      if (err instanceof GeminiRequestError && err.status < 500 && err.status !== 429) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const retryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('overloaded');
      if (!retryable || attempt === retries) {
        throw formatGeminiError(err);
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw formatGeminiError(lastError);
}

function parseJsonSafe<T>(text: string | undefined, fallbackHint: string): T {
  if (!text) {
    throw new InvalidAiOutputError(`The AI returned an empty response while generating ${fallbackHint}.`);
  }
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new InvalidAiOutputError(`The AI returned invalid JSON while generating ${fallbackHint}.`);
  }
}

function truncateContent(content: string, maxChars = 48000): string {
  if (content.length <= maxChars) return content;
  return `${content.slice(0, maxChars)}\n\n[Note: Material truncated for length.]`;
}

export async function analyzeTextMaterial(params: {
  title?: string;
  content: string;
}): Promise<{ title: string; summary: string; topics: string[] }> {
  const ai = getAiClient();
  const sample = truncateContent(params.content, 24000);

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You organize college study notes. Return concise, accurate JSON strictly derived from the provided notes.',
      input: `Read these study notes and provide:
- title: a clear, short academic title (3 to 7 words)
- summary: a crisp 2-sentence overview of what the notes cover
- topics: an array of 3 to 6 distinct core topic names covered in the notes

${params.title ? `Preferred title hint: ${params.title}\n\n` : ''}Notes:
${sample}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            topics: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['title', 'summary', 'topics'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{ title: string; summary: string; topics: string[] }>(
      interaction.output_text,
      'material summary'
    );
    return {
      title: params.title?.trim() || parsed.title?.trim() || 'Untitled Study Notes',
      summary: parsed.summary?.trim() || '',
      topics: Array.isArray(parsed.topics)
        ? parsed.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
        : [],
    };
  });
}

export async function extractBinaryMaterial(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  titleHint?: string;
  isPdf: boolean;
}): Promise<{ title: string; summary: string; topics: string[]; extractedText: string }> {
  const ai = getAiClient();
  const base64 = params.buffer.toString('base64');

  const fileBlock = params.isPdf
    ? { type: 'document' as const, mime_type: 'application/pdf', data: base64 }
    : { type: 'image' as const, mime_type: params.mimeType, data: base64 };

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You accurately transcribe and structure uploaded college lecture PDFs, textbook pages, and handwritten or photographed notes into clean plain text study material.',
      input: [
        fileBlock,
        {
          type: 'text',
          text: `Extract the full study content from this file ("${params.filename}")${
            params.titleHint ? ` with preferred title "${params.titleHint}"` : ''
          }.
Return JSON with:
- title: short clear title (3 to 7 words)
- summary: crisp 2-sentence overview
- topics: 3 to 6 distinct topic names covered
- extractedText: comprehensive, clean plain text transcript preserving all key definitions, formulas, headings, bullet points, lists, and explanations.`,
        },
      ],
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            topics: { type: 'array', items: { type: 'string' } },
            extractedText: { type: 'string' },
          },
          required: ['title', 'summary', 'topics', 'extractedText'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{
      title: string;
      summary: string;
      topics: string[];
      extractedText: string;
    }>(interaction.output_text, 'uploaded file extraction');

    const extractedText = parsed.extractedText?.trim() || '';
    if (extractedText.length < 15) {
      throw new Error(
        'Could not extract enough readable text from this file. Please upload a clearer PDF, image, or paste your notes directly.'
      );
    }

    return {
      title: params.titleHint?.trim() || parsed.title?.trim() || params.filename,
      summary: parsed.summary?.trim() || '',
      topics: Array.isArray(parsed.topics)
        ? parsed.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
        : [],
      extractedText,
    };
  });
}

function practiceModeInstruction(mode: PracticeMode): string {
  switch (mode) {
    case 'numerical':
      return 'Focus on numerical and quantitative problem-solving questions with realistic values and concise calculation steps in the explanation.';
    case 'coding':
      return 'Focus on programming logic, code tracing, data structures, debugging, or algorithm complexity questions tailored to the material.';
    case 'case':
      return 'Focus on realistic scenario-based and case-study application questions grounded in the material.';
    default:
      return 'Focus on conceptual clarity, definitions, relationships, and applied understanding.';
  }
}

export async function generateQuizFromMaterial(params: {
  title: string;
  content: string;
  difficulty: QuizDifficulty;
  questionCount: number;
  practiceMode?: PracticeMode;
  isMedical?: boolean;
}): Promise<{ title: string; questions: StoredQuizQuestion[] }> {
  const ai = getAiClient();
  const count = Math.min(20, Math.max(3, Math.round(params.questionCount)));
  const content = truncateContent(params.content, 40000);
  const mode: PracticeMode = params.practiceMode ?? 'concept';
  const medicalRule = params.isMedical
    ? '\n- MEDICAL SAFETY: This is for a Medical & Health learner. Every explanation must end with "Please verify with your textbook."'
    : '';

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a college professor writing rigorous, fair AI-practice multiple-choice quizzes strictly grounded in the supplied study material. Never present questions as previous-year exam papers. Never invent facts outside the material unless providing clarifying context in explanations.',
      input: `Create a ${params.difficulty}-difficulty AI practice quiz with exactly ${count} multiple-choice questions from the study material titled "${params.title}".

Practice Style: ${practiceModeInstruction(mode)}

Rules:
- Each question must have exactly 4 distinct options.
- correctIndex is the 0-based integer index (0, 1, 2, or 3) of the single right option.
- Vary correctIndex evenly across 0, 1, 2, and 3.
- topic must be a short, reusable concept name (2 to 4 words) so topic accuracy can be tracked across quizzes.
- explanation must clearly explain why the correct option is right in 1 to 2 simple sentences.
- Never claim any question is a previous-year question (PYQ).
- Match difficulty:
  - easy: direct recall and definitions
  - medium: understanding and simple application
  - hard: analysis, comparisons, and multi-step scenarios${medicalRule}

Study Material:
${content}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topic: { type: 'string' },
                  question: { type: 'string' },
                  options: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  correctIndex: { type: 'integer' },
                  explanation: { type: 'string' },
                },
                required: ['topic', 'question', 'options', 'correctIndex', 'explanation'],
              },
            },
          },
          required: ['title', 'questions'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{
      title: string;
      questions: Array<{
        topic: string;
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>(interaction.output_text, 'quiz');

    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      throw new Error('Could not generate valid questions from this material. Please try again.');
    }

    const sanitized: StoredQuizQuestion[] = parsed.questions.slice(0, count).map((q) => {
      const options = Array.isArray(q.options)
        ? q.options.map((opt) => String(opt).trim()).slice(0, 4)
        : [];
      while (options.length < 4) {
        options.push(`Option ${options.length + 1}`);
      }
      const rawIdx = Number(q.correctIndex);
      const correctIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;

      const baseExplanation = String(q.explanation || '').trim();
      const explanation =
        params.isMedical && !baseExplanation.toLowerCase().includes('verify with your textbook')
          ? `${baseExplanation}${baseExplanation.endsWith('.') ? '' : '.'} Verify with your textbook.`
          : baseExplanation;

      return {
        id: crypto.randomUUID(),
        topic: String(q.topic || 'General Concept').trim().slice(0, 60),
        question: String(q.question || '').trim(),
        options,
        correctIndex,
        explanation,
      };
    });

    return {
      title: parsed.title?.trim() || `${params.title} Quiz`,
      questions: sanitized,
    };
  });
}

function validateFlashcardsArray(raw: unknown): Array<{ front: string; back: string }> {
  if (!Array.isArray(raw)) {
    throw new InvalidAiOutputError('The AI did not return a JSON array of flashcards.');
  }
  if (raw.length !== 10) {
    throw new InvalidAiOutputError(`Expected exactly 10 flashcards, but the AI returned ${raw.length}.`);
  }
  const validated: Array<{ front: string; back: string }> = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new InvalidAiOutputError(`Flashcard ${i + 1} is not a valid object.`);
    }
    const front = typeof (item as { front?: unknown }).front === 'string'
      ? (item as { front: string }).front.trim()
      : '';
    const back = typeof (item as { back?: unknown }).back === 'string'
      ? (item as { back: string }).back.trim()
      : '';
    if (!front || !back) {
      throw new InvalidAiOutputError(`Flashcard ${i + 1} is missing a non-empty "front" or "back".`);
    }
    validated.push({ front, back });
  }
  return validated;
}

export async function generateFlashcardsFromMaterial(params: {
  title: string;
  content: string;
  sourceType?: string;
}): Promise<FlashcardItem[]> {
  const trimmedContent = (params.content ?? '').trim();
  if (trimmedContent.length < 20) {
    const kind = params.sourceType === 'pdf' ? 'PDF' : 'study material';
    throw new GeminiRequestError(
      `This ${kind} does not contain enough readable text to generate flashcards. Please re-upload a clearer file or paste your notes.`,
      400
    );
  }

  const ai = getAiClient();
  const content = truncateContent(trimmedContent, 40000);
  const cardTopic = params.title.trim().slice(0, 48) || 'Study Notes';

  let lastValidationError: InvalidAiOutputError | null = null;

  for (let validationAttempt = 0; validationAttempt < 2; validationAttempt++) {
    const retryNote =
      validationAttempt === 1
        ? '\n\nIMPORTANT: Your previous response was invalid. Return strictly a JSON array of exactly 10 objects, each with non-empty string "front" and "back" fields and nothing else.'
        : '';

    try {
      const validatedCards = await runWithRetry(
        async () => {
          const interaction = await withTimeout(
            ai.interactions.create({
              model: GEMINI_MODEL,
              system_instruction:
                'You create crisp, active-recall college flashcards strictly grounded in the provided study material. Always return a JSON array of exactly 10 objects with "front" and "back" string fields.',
              input: `Generate exactly 10 high-value flashcards from the study material titled "${params.title}".
Rules:
- Return a JSON array with exactly 10 objects.
- Each object must have exactly two fields: "front" and "back".
- front: clear, focused question, term, or prompt (max 140 chars)
- back: concise, memorable answer or explanation in plain words (max 260 chars)
- Cover a wide spread of concepts from the material.${retryNote}

Study Material:
${content}`,
              generation_config: { thinking_level: 'minimal' },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      front: { type: 'string' },
                      back: { type: 'string' },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              store: false,
            }),
            GEMINI_TIMEOUT_MS,
            'generating flashcards'
          );

          const parsed = parseJsonSafe<unknown>(interaction.output_text, 'flashcards');
          return validateFlashcardsArray(parsed);
        },
        1
      );

      return validatedCards.map((card) => ({
        id: crypto.randomUUID(),
        topic: cardTopic,
        front: card.front,
        back: card.back,
        status: 'new' as const,
      }));
    } catch (err) {
      if (
        err instanceof GeminiRequestError &&
        err.status === 502 &&
        validationAttempt === 0 &&
        /empty response|json|array|expected exactly 10|flashcard \d+/i.test(err.message)
      ) {
        lastValidationError = new InvalidAiOutputError(err.message);
        console.warn('[Flashcards] Invalid AI output on attempt 1, retrying once:', err.message);
        continue;
      }
      throw formatGeminiError(err);
    }
  }

  throw formatGeminiError(
    lastValidationError ?? new InvalidAiOutputError('Could not generate 10 valid flashcards after retrying.')
  );
}

export async function answerDoubtFromMaterial(params: {
  title: string;
  content: string;
  question: string;
  history: DoubtMessage[];
  isMedical?: boolean;
}): Promise<{
  summary: string;
  steps: DoubtStep[];
  materialReference: string;
  quickTip: string;
}> {
  const ai = getAiClient();
  const content = truncateContent(params.content, 40000);
  const recentHistory = params.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content}`)
    .join('\n');
  const medicalLine = params.isMedical
    ? '\n- MEDICAL SAFETY: End the summary with "Please verify with your textbook."'
    : '';

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a patient college tutor explaining concepts strictly from the selected study material. Write in simple, friendly words and break every answer into numbered logical steps. If a detail is not in the material, clearly say "This is not in your uploaded material." and only share what the material supports.',
      input: `Selected Material Title: "${params.title}"

Material Content:
${content}

${recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : ''}Student Question:
${params.question}

Return structured JSON with:
- summary: direct 1-2 sentence answer in simple words (if absent from notes, state clearly it is not in the uploaded material)${medicalLine}
- steps: 2 to 5 clear step-by-step objects with "heading" and "explanation"
- materialReference: brief quote or pointer to the relevant part of the notes (or note if not explicitly mentioned)
- quickTip: one short memory aid or exam tip`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  heading: { type: 'string' },
                  explanation: { type: 'string' },
                },
                required: ['heading', 'explanation'],
              },
            },
            materialReference: { type: 'string' },
            quickTip: { type: 'string' },
          },
          required: ['summary', 'steps', 'materialReference', 'quickTip'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{
      summary: string;
      steps: DoubtStep[];
      materialReference: string;
      quickTip: string;
    }>(interaction.output_text, 'doubt explanation');

    const baseSummary = String(parsed.summary || '').trim();
    const summary =
      params.isMedical && !baseSummary.toLowerCase().includes('verify with your textbook')
        ? `${baseSummary}${baseSummary.endsWith('.') ? '' : '.'} Verify with your textbook.`
        : baseSummary;

    return {
      summary,
      steps: Array.isArray(parsed.steps)
        ? parsed.steps.map((s) => ({
            heading: String(s.heading || 'Step').trim(),
            explanation: String(s.explanation || '').trim(),
          }))
        : [],
      materialReference: String(parsed.materialReference || '').trim(),
      quickTip: String(parsed.quickTip || '').trim(),
    };
  });
}

function attachNodeIds(node: Omit<MindMapNode, 'id'> & { children?: Array<any> }): MindMapNode {
  return {
    id: crypto.randomUUID(),
    label: String(node.label || 'Topic').trim().slice(0, 70),
    summary: node.summary ? String(node.summary).trim().slice(0, 220) : undefined,
    children: Array.isArray(node.children)
      ? node.children.slice(0, 6).map((child) => attachNodeIds(child))
      : [],
  };
}

export async function generateMindMapFromMaterial(params: {
  title: string;
  content: string;
}): Promise<MindMapNode> {
  const ai = getAiClient();
  const content = truncateContent(params.content, 40000);

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You distill college study material into clear hierarchical mind maps. Every label should be crisp and scannable (2 to 5 words).',
      input: `Build a hierarchical mind map for "${params.title}" using the material below.
Structure rules:
- Root node: the main subject
- Level 1: 4 to 6 primary branches (major themes/chapters)
- Level 2: 2 to 4 sub-topics under each primary branch
- Level 3: 1 to 3 concise key points, formulas, or examples under key sub-topics
- Include a short 1-sentence "summary" on every node explaining it clearly.

Study Material:
${content}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            summary: { type: 'string' },
            children: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  summary: { type: 'string' },
                  children: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        label: { type: 'string' },
                        summary: { type: 'string' },
                        children: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              label: { type: 'string' },
                              summary: { type: 'string' },
                            },
                            required: ['label', 'summary'],
                          },
                        },
                      },
                      required: ['label', 'summary', 'children'],
                    },
                  },
                },
                required: ['label', 'summary', 'children'],
              },
            },
          },
          required: ['label', 'summary', 'children'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<Omit<MindMapNode, 'id'>>(interaction.output_text, 'mind map');
    return attachNodeIds(parsed);
  });
}

export interface GeneratedProgressTopic {
  topic: string;
  priority: ProgressPriority;
  suggestedMinutes: number;
  steps: string[];
}

export async function generateProgressPlan(params: {
  displayName: string;
  materials: Array<{ title: string; content: string }>;
  weakTopics: WeakTopicStat[];
}): Promise<GeneratedProgressTopic[]> {
  const ai = getAiClient();

  const perMaterialLimit = Math.max(4000, Math.floor(38000 / Math.max(1, params.materials.length)));
  const materialsBlock =
    params.materials.length > 0
      ? params.materials
          .map(
            (m, i) =>
              `=== MATERIAL ${i + 1}: ${m.title} ===\n${truncateContent(m.content, perMaterialLimit)}`
          )
          .join('\n\n')
      : 'No uploaded materials yet.';

  const quizBlock =
    params.weakTopics.length > 0
      ? params.weakTopics
          .map((t) => `- ${t.topic}: ${t.accuracy}% accuracy (${t.correct}/${t.total} correct)`)
          .join('\n')
      : 'No quiz answers recorded yet.';

  return runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a focused college study coach. Produce ONE deduplicated list of real topics from the provided study materials and quiz results. Never invent topics that are not present in the materials or quiz results. Work out priority and suggested study minutes honestly from how often a topic appears in the material, how much of the material it covers, and the student quiz accuracy. Never put accuracy percentages, scores, or other numbers inside the revision steps.',
      input: `Analyze the uploaded study materials and quiz accuracy for ${params.displayName}.

Student quiz accuracy by topic:
${quizBlock}

Uploaded study materials:
${materialsBlock}

Instructions:
1. Build ONE deduplicated list of topics (merge duplicates/synonyms so each topic appears ONLY ONCE). Prefer exact topic names from the quiz results when a quiz topic matches a material section, so they match cleanly.
2. Include the important topics actually covered in the uploaded materials (even if not quizzed yet) and all quizzed topics. Keep the list concise (typically 4 to 10 topics).
3. For each topic, set:
   - priority: "high", "medium", or "low" — give higher priority to topics that appear often / cover a large share of the material AND/OR have low quiz accuracy.
   - suggestedMinutes: integer between 10 and 60 — more minutes for frequent, long, or low-accuracy topics.
   - steps: an array of 2 or 3 short, practical revision steps specifically for that topic (each 1 concise sentence). CRITICAL: Do NOT include percentages, accuracy figures, scores, counts, or minute numbers inside the steps.
4. Order the array highest priority first, then higher suggestedMinutes first.`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            topics: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topic: { type: 'string' },
                  priority: { type: 'string' },
                  suggestedMinutes: { type: 'integer' },
                  steps: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                },
                required: ['topic', 'priority', 'suggestedMinutes', 'steps'],
              },
            },
          },
          required: ['topics'],
        },
      },
      store: false,
    });

    const parsed = parseJsonSafe<{
      topics: Array<{
        topic: string;
        priority: string;
        suggestedMinutes: number;
        steps: string[];
      }>;
    }>(interaction.output_text, 'progress plan');

    if (!Array.isArray(parsed.topics)) {
      return [];
    }

    const seen = new Set<string>();
    const result: GeneratedProgressTopic[] = [];

    for (const raw of parsed.topics) {
      const cleanTopic = String(raw.topic || '').trim();
      const key = cleanTopic.toLowerCase().replace(/\s+/g, ' ');
      if (!cleanTopic || seen.has(key)) continue;
      seen.add(key);

      const priority: ProgressPriority =
        raw.priority === 'high' || raw.priority === 'medium' || raw.priority === 'low'
          ? raw.priority
          : 'medium';

      const minutesRaw = Number(raw.suggestedMinutes);
      const suggestedMinutes = Number.isFinite(minutesRaw)
        ? Math.max(10, Math.min(90, Math.round(minutesRaw / 5) * 5))
        : priority === 'high'
        ? 30
        : priority === 'medium'
        ? 20
        : 10;

      const cleanSteps = Array.isArray(raw.steps)
        ? raw.steps
            .map((s) =>
              String(s || '')
                .replace(/\b\d+\s*%/g, '')
                .replace(/\(\s*\d+\s*\/\s*\d+\s*\)/g, '')
                .replace(/\s{2,}/g, ' ')
                .trim()
            )
            .filter(Boolean)
            .slice(0, 3)
        : [];

      if (cleanSteps.length === 0) {
        cleanSteps.push(
          `Re-read the main explanation and definitions for ${cleanTopic} in your notes.`,
          `Summarize ${cleanTopic} from memory and check any gaps against your material.`
        );
      }

      result.push({
        topic: cleanTopic,
        priority,
        suggestedMinutes,
        steps: cleanSteps,
      });
    }

    return result.slice(0, 12);
  });
}

// ---------- COLLEGE SPACES, SKILLS, LEARN AHEAD, EXAM MODE & WEEKLY CHALLENGE ----------

export async function suggestSubjectsForCourse(params: {
  course: string;
  branch: string;
  semester: string;
}): Promise<Array<{ name: string; focusArea: string }>> {
  const ai = getAiClient();
  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You are an academic curriculum advisor. Suggest real, standard college subjects for the specified degree, branch, and semester. Keep names concise and authentic.',
        input: `Suggest 6 realistic core subjects for a student enrolled in:
- Course: ${params.course}
- Branch / Specialisation: ${params.branch}
- Year / Semester: ${params.semester}

Return JSON with "subjects", an array of 5 to 7 objects having "name" (2-5 words) and "focusArea" (short 6-12 word description).`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              subjects: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    focusArea: { type: 'string' },
                  },
                  required: ['name', 'focusArea'],
                },
              },
            },
            required: ['subjects'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'suggesting subjects'
    );

    const parsed = parseJsonSafe<{ subjects: Array<{ name: string; focusArea: string }> }>(
      interaction.output_text,
      'subject suggestions'
    );
    if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
      throw new InvalidAiOutputError('Could not suggest subjects for this course. Please try again.');
    }
    return parsed.subjects
      .map((s) => ({
        name: String(s.name || '').trim().slice(0, 70),
        focusArea: String(s.focusArea || '').trim().slice(0, 120),
      }))
      .filter((s) => s.name.length > 0)
      .slice(0, 8);
  });
}

export async function extractBinaryMaterialFromUri(params: {
  fileUri: string;
  mimeType: string;
  filename: string;
  titleHint?: string;
  isPdf: boolean;
  partLabel?: string;
}): Promise<{ title: string; summary: string; topics: string[]; extractedText: string }> {
  const ai = getAiClient();
  const fileBlock = params.isPdf
    ? { type: 'document' as const, mime_type: 'application/pdf', uri: params.fileUri }
    : { type: 'image' as const, mime_type: params.mimeType, uri: params.fileUri };

  const partNote = params.partLabel ? ` (${params.partLabel})` : '';
  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You accurately transcribe and structure uploaded college lecture PDFs, syllabi, question banks, textbook pages, and handwritten or photographed notes into clean plain text study material.',
        input: [
          fileBlock,
          {
            type: 'text',
            text: `Extract the full study content from this file ("${params.filename}"${partNote})${
              params.titleHint ? ` with preferred title "${params.titleHint}"` : ''
            }.
Return JSON with:
- title: short clear title (3 to 7 words)
- summary: crisp 2-sentence overview
- topics: 3 to 6 distinct topic names covered
- extractedText: comprehensive, clean plain text transcript preserving all key definitions, units, subtopics, formulas, headings, bullet points, lists, questions, and explanations.`,
          },
        ],
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              topics: { type: 'array', items: { type: 'string' } },
              extractedText: { type: 'string' },
            },
            required: ['title', 'summary', 'topics', 'extractedText'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      `reading file${partNote}`
    );

    const parsed = parseJsonSafe<{
      title?: string;
      summary?: string;
      topics?: string[];
      extractedText?: string;
    }>(interaction.output_text, 'uploaded file content');

    return {
      title: params.titleHint?.trim() || String(parsed.title || params.filename).trim().slice(0, 90),
      summary: String(parsed.summary || '').trim(),
      topics: Array.isArray(parsed.topics)
        ? parsed.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
        : [],
      extractedText: String(parsed.extractedText || '').trim(),
    };
  });
}

export async function extractSubjectsFromSyllabus(params: {
  buffer?: Buffer;
  fileUri?: string;
  mimeType?: string;
  filename?: string;
  text?: string;
  isPdf?: boolean;
  semesterHint?: string;
}): Promise<Array<{ name: string; focusArea: string }>> {
  const ai = getAiClient();
  const hasUri = Boolean(params.fileUri && params.mimeType);
  const hasBinary = Boolean(params.buffer && params.mimeType);

  const fileBlock = hasUri
    ? params.isPdf
      ? { type: 'document' as const, mime_type: 'application/pdf', uri: params.fileUri! }
      : { type: 'image' as const, mime_type: params.mimeType!, uri: params.fileUri! }
    : hasBinary
    ? params.isPdf
      ? { type: 'document' as const, mime_type: 'application/pdf', data: params.buffer!.toString('base64') }
      : { type: 'image' as const, mime_type: params.mimeType!, data: params.buffer!.toString('base64') }
    : null;

  const promptText = `Extract the actual subjects/courses listed in this syllabus${
    params.semesterHint ? ` (focus on ${params.semesterHint} if multiple semesters appear)` : ''
  }. Do not invent subjects not present in the syllabus.
Return JSON with "subjects": an array of objects containing "name" (exact short subject name) and "focusArea" (brief 5-12 word summary of the units/topics shown).`;

  const input = fileBlock
    ? [fileBlock, { type: 'text' as const, text: promptText }]
    : `${promptText}\n\nSyllabus Text:\n${truncateContent(params.text || '', 30000)}`;

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You extract subject lists accurately from uploaded college syllabus files. Only include subjects visible in the provided syllabus.',
        input,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              subjects: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    focusArea: { type: 'string' },
                  },
                  required: ['name', 'focusArea'],
                },
              },
            },
            required: ['subjects'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'reading syllabus'
    );

    const parsed = parseJsonSafe<{ subjects: Array<{ name: string; focusArea: string }> }>(
      interaction.output_text,
      'syllabus subjects'
    );
    if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
      throw new InvalidAiOutputError(
        'Could not find clear subjects in this syllabus. Try uploading a clearer file or adding subjects manually.'
      );
    }
    return parsed.subjects
      .map((s) => ({
        name: String(s.name || '').trim().slice(0, 75),
        focusArea: String(s.focusArea || '').trim().slice(0, 120),
      }))
      .filter((s) => s.name.length > 0)
      .slice(0, 12);
  });
}

export async function extractUnitsFromSubjectSyllabus(params: {
  subjectName: string;
  content: string;
}): Promise<Array<{ unitNumber: number; name: string; subtopics: string[] }>> {
  const ai = getAiClient();
  const sample = truncateContent(params.content, 48000);
  if (!sample.trim() || sample.trim().length < 20) return [];

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You read a single subject syllabus and extract its exact ordered Units (or Modules/Chapters) along with concise subtopics strictly present in the document. Never invent units or subtopics not present in the syllabus.',
        input: `Subject: "${params.subjectName}"

Read this syllabus text and extract all Units (if the syllabus uses "Module", "Chapter", "Part", or numbered sections, map each cleanly as a Unit).
For each unit return:
- unitNumber: positive integer (1, 2, 3...)
- name: concise clean unit title (2 to 8 words, without redundant "Unit 1:" prefix if possible)
- subtopics: 2 to 15 concise subtopic names (2 to 8 words each) strictly from that unit.

Syllabus:
${sample}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              units: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    unitNumber: { type: 'integer' },
                    name: { type: 'string' },
                    subtopics: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['unitNumber', 'name', 'subtopics'],
                },
              },
            },
            required: ['units'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'extracting units from syllabus'
    );

    const parsed = parseJsonSafe<{
      units?: Array<{ unitNumber?: number; name?: string; subtopics?: unknown[] }>;
    }>(interaction.output_text, 'syllabus units');

    const rawUnits = Array.isArray(parsed.units) ? parsed.units : [];
    const seenNames = new Set<string>();
    const out: Array<{ unitNumber: number; name: string; subtopics: string[] }> = [];

    for (let i = 0; i < rawUnits.length; i++) {
      const u = rawUnits[i];
      const name = String(u.name ?? '').replace(/^(unit|module|chapter)\s*\d+\s*[:.\-–—]\s*/i, '').trim().slice(0, 90);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      const numRaw = Number(u.unitNumber);
      const unitNumber = Number.isInteger(numRaw) && numRaw > 0 ? numRaw : out.length + 1;

      const subSeen = new Set<string>();
      const subtopics: string[] = [];
      if (Array.isArray(u.subtopics)) {
        for (const s of u.subtopics) {
          const clean = String(s ?? '').trim().slice(0, 80);
          const sk = clean.toLowerCase();
          if (clean.length >= 2 && !subSeen.has(sk)) {
            subSeen.add(sk);
            subtopics.push(clean);
          }
          if (subtopics.length >= 16) break;
        }
      }
      out.push({ unitNumber, name, subtopics });
      if (out.length >= 20) break;
    }

    return out.sort((a, b) => a.unitNumber - b.unitNumber);
  });
}

export type PlacementQuestionItem = StoredQuizQuestion & {
  difficulty: 'easy' | 'medium' | 'hard';
  codeSnippet?: string;
};

export function hashPlacementQuestion(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

const PLACEMENT_SKILL_GUIDES: Record<string, string> = {
  c: 'Focus on C programming placement/interview style: pointer arithmetic, arrays & strings, memory layout, structs/unions, recursion, bit manipulation, undefined/tricky C behavior, and short C code output & debugging snippets.',
  'c-dsa': 'Focus on Data Structures & Algorithms implemented in C: pointer-based linked lists, stacks/queues using arrays & dynamic memory, binary trees/heaps/graphs, sorting & searching dry runs, malloc/free leaks, time & space complexity, and short C DSA code output/debugging snippets.',
  python: 'Focus on Python placement/interview style: mutability, slicing, list/dict comprehensions, generators/decorators, scoping, OOP/dunder methods, exception flow, and short Python code output & debugging snippets.',
  'python-dsa': 'Focus on Data Structures & Algorithms in Python: Big-O of Python lists/dicts/sets/deque/heapq, two pointers, sliding window, recursion & memoization, trees/graphs BFS/DFS, dynamic programming transitions, and short Python DSA code output/debugging snippets.',
  java: 'Focus on Java placement/interview style: OOP & polymorphism, String immutability, Collections Framework, generics, exception handling, streams/lambdas, multithreading basics, and short Java code output & debugging snippets.',
  'java-dsa': 'Focus on Data Structures & Algorithms in Java: Java Collections time complexities (ArrayList, LinkedList, HashMap, TreeMap, PriorityQueue, ArrayDeque), Comparable/Comparator, trees/graphs/DP dry runs, recursion stack limits, and short Java DSA code output/debugging snippets.',
  dsa: 'Focus on DSA placement/interview style: time & space complexity, dry-run tracing on arrays/stacks/queues/trees/graphs, choosing the optimal data structure, recursion & DP state transitions, and subtle edge cases.',
  aptitude: 'Focus on quantitative aptitude & logical reasoning placement test style: percentages, profit & loss, ratios, time-speed-distance, work & pipes, permutations/combinations/probability, number series, syllogisms, and seating/puzzle logic. No code snippets unless needed.',
  web: 'Focus on Web Development placement/interview style: semantic HTML, CSS Flexbox/Grid & specificity, JavaScript closures/event loop/promises/hoisting output snippets, React state/re-render debugging, REST APIs, and browser security (CORS/XSS/CSRF).',
  git: 'Focus on Git placement/interview style: branching, merge vs rebase, reset vs revert vs checkout, stash/cherry-pick, conflict resolution, detached HEAD, and interpreting short Git command sequences.',
  sql: 'Focus on SQL placement/interview style: SELECT execution order, INNER/LEFT/SELF JOIN outputs, GROUP BY/HAVING, NULL behavior, subqueries & CTEs, window functions, indexing/normalization, and debugging SQL queries.',
  'ai-ml': 'Focus on AI/ML placement/interview style: supervised vs unsupervised learning, overfitting/regularization/bias-variance, precision/recall/F1/ROC calculations, data leakage debugging, gradient descent, and modern LLM/RAG fundamentals.',
  'data-science': 'Focus on Data Science placement/interview style: descriptive stats & distributions, probability & Bayes theorem, hypothesis testing/p-values, correlation vs causation, handling missing data/outliers, and short Pandas/SQL analysis scenarios.',
  cloud: 'Focus on Cloud Computing placement/interview style: IAM & least privilege, VPC/subnets/load balancing, auto-scaling & high availability, compute/storage/DB service trade-offs, serverless vs containers, and cloud cost/reliability troubleshooting.',
  security: 'Focus on Cybersecurity placement/interview style: CIA triad, OWASP Top 10 (SQLi/XSS/CSRF/IDOR), password hashing/salting vs encryption, TLS/PKI, authentication/MFA, log/incident analysis, and spotting vulnerable code/config snippets.',
  linux: 'Focus on Linux placement/interview style: filesystem paths & navigation, permissions (chmod/chown/umask), pipes/redirects/grep/awk/sed command output, processes/signals/systemd, SSH, and shell scripting debugging.',
  networks: 'Focus on Computer Networks placement/interview style: OSI & TCP/IP layers, IPv4 subnetting/CIDR calculations, TCP 3-way handshake & congestion control, UDP vs TCP, DNS/HTTP/HTTPS status codes, routing, and network troubleshooting.',
  communication: 'Focus on workplace & placement interview communication style: realistic email/message tone choices, STAR behavioral interview responses, handling disagreement with teammates/managers, presentation Q&A, group discussion etiquette, and clarifying ambiguous requirements. No code snippets.',
};

const PLACEMENT_LEVEL_GUIDES: Record<'easy' | 'medium' | 'hard', string> = {
  easy: 'Easy level: fundamentals, clear definitions, direct single-step concepts, and straightforward beginner interview checks.',
  medium: 'Medium level: applied scenarios, code/command output prediction, debugging small bugs, or 2-step numerical/reasoning problems.',
  hard: 'Hard level: multi-step problem solving, subtle edge cases, tricky technical interview traps, trade-off analysis, or complex reasoning.',
};

export async function generateLearnAheadPlan(params: {
  course: string;
  branch: string;
  currentSemester: string;
  targetSemester: string;
  subjects: string[];
  isMedical?: boolean;
}): Promise<{
  overview: string;
  prerequisites: LearnAheadPrerequisite[];
  coreTopics: string[];
  starterTip: string;
  readinessQuiz: StoredQuizQuestion[];
}> {
  const ai = getAiClient();
  const medicalRule = params.isMedical
    ? ' End every quiz explanation with "Verify with your textbook."'
    : '';

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You help ambitious college students preview a later semester safely. Show clear prerequisites ("what to learn first") and an encouraging, non-blocking readiness check. Never claim questions are previous-year questions.',
        input: `A student studying ${params.course} (${params.branch}), currently in ${params.currentSemester}, wants to preview ${params.targetSemester}.${
          params.subjects.length ? ` Current subjects: ${params.subjects.join(', ')}.` : ''
        }

Return JSON with:
- overview: 2 crisp sentences summarizing what ${params.targetSemester} builds toward
- prerequisites: 4 to 5 objects with "topic", "reason" (why to learn it first), and "priority" ("essential" or "helpful")
- coreTopics: 5 to 6 concise upcoming topics from ${params.targetSemester}
- starterTip: 1 practical tip for starting smoothly
- readinessQuiz: exactly 5 AI practice MCQs checking prerequisite readiness (each with topic, question, 4 options, correctIndex 0..3, explanation).${medicalRule}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overview: { type: 'string' },
              prerequisites: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    reason: { type: 'string' },
                    priority: { type: 'string' },
                  },
                  required: ['topic', 'reason', 'priority'],
                },
              },
              coreTopics: { type: 'array', items: { type: 'string' } },
              starterTip: { type: 'string' },
              readinessQuiz: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['topic', 'question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['overview', 'prerequisites', 'coreTopics', 'starterTip', 'readinessQuiz'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'building learn-ahead preview'
    );

    const parsed = parseJsonSafe<{
      overview: string;
      prerequisites: Array<{ topic: string; reason: string; priority: string }>;
      coreTopics: string[];
      starterTip: string;
      readinessQuiz: Array<{
        topic: string;
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>(interaction.output_text, 'learn ahead plan');

    const prerequisites: LearnAheadPrerequisite[] = Array.isArray(parsed.prerequisites)
      ? parsed.prerequisites
          .map((p) => ({
            topic: String(p.topic || '').trim().slice(0, 70),
            reason: String(p.reason || '').trim().slice(0, 160),
            priority: (p.priority === 'essential' ? 'essential' : 'helpful') as 'essential' | 'helpful',
          }))
          .filter((p) => p.topic.length > 0)
          .slice(0, 6)
      : [];

    const readinessQuiz: StoredQuizQuestion[] = Array.isArray(parsed.readinessQuiz)
      ? parsed.readinessQuiz.slice(0, 5).map((q) => {
          const options = Array.isArray(q.options)
            ? q.options.map((o) => String(o).trim()).slice(0, 4)
            : [];
          while (options.length < 4) options.push(`Option ${options.length + 1}`);
          const rawIdx = Number(q.correctIndex);
          const correctIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;
          const baseExp = String(q.explanation || '').trim();
          const explanation =
            params.isMedical && !baseExp.toLowerCase().includes('verify with your textbook')
              ? `${baseExp}${baseExp.endsWith('.') ? '' : '.'} Verify with your textbook.`
              : baseExp;
          return {
            id: crypto.randomUUID(),
            topic: String(q.topic || 'Prerequisite').trim().slice(0, 60),
            question: String(q.question || '').trim(),
            options,
            correctIndex,
            explanation,
          };
        })
      : [];

    return {
      overview: String(parsed.overview || '').trim(),
      prerequisites,
      coreTopics: Array.isArray(parsed.coreTopics)
        ? parsed.coreTopics.map((c) => String(c).trim()).filter(Boolean).slice(0, 8)
        : [],
      starterTip: String(parsed.starterTip || '').trim(),
      readinessQuiz,
    };
  });
}

export async function generateWeeklyChallengeQuiz(params: {
  branch: string;
  semester: string;
  weekKey: string;
  subjects: string[];
  isMedical?: boolean;
}): Promise<{ title: string; questions: StoredQuizQuestion[] }> {
  const ai = getAiClient();
  const medicalRule = params.isMedical
    ? ' End every explanation with "Verify with your textbook."'
    : '';
  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You create fair, engaging weekly AI practice quiz challenges for a college branch and semester. Never describe any question as a previous-year question.',
        input: `Create an 8-question weekly AI practice challenge for:
- Branch: ${params.branch}
- Semester: ${params.semester}
- Week: ${params.weekKey}${
          params.subjects.length ? `\n- Core subjects: ${params.subjects.join(', ')}` : ''
        }

Rules:
- Exactly 8 distinct multiple-choice questions across core concepts of this branch & semester.
- 4 options per question, correctIndex 0..3 varied evenly.
- Short 2-4 word topic name and concise 1-2 sentence explanation.${medicalRule}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['topic', 'question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['title', 'questions'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'generating weekly challenge'
    );

    const parsed = parseJsonSafe<{
      title: string;
      questions: Array<{
        topic: string;
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>(interaction.output_text, 'weekly challenge');

    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      throw new InvalidAiOutputError('Could not generate the weekly challenge. Please try again.');
    }

    const sanitized: StoredQuizQuestion[] = parsed.questions.slice(0, 8).map((q) => {
      const options = Array.isArray(q.options)
        ? q.options.map((o) => String(o).trim()).slice(0, 4)
        : [];
      while (options.length < 4) options.push(`Option ${options.length + 1}`);
      const rawIdx = Number(q.correctIndex);
      const correctIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;
      const baseExp = String(q.explanation || '').trim();
      const explanation =
        params.isMedical && !baseExp.toLowerCase().includes('verify with your textbook')
          ? `${baseExp}${baseExp.endsWith('.') ? '' : '.'} Verify with your textbook.`
          : baseExp;
      return {
        id: crypto.randomUUID(),
        topic: String(q.topic || params.branch).trim().slice(0, 60),
        question: String(q.question || '').trim(),
        options,
        correctIndex,
        explanation,
      };
    });

    return {
      title: parsed.title?.trim() || `${params.branch} · ${params.weekKey} Challenge`,
      questions: sanitized,
    };
  });
}

// ---------- UNIT-WISE STUDY HELPERS ----------

export async function extractModuleSubtopics(params: {
  moduleName: string;
  content: string;
  sourceRole: 'syllabus' | 'notes';
}): Promise<string[]> {
  const ai = getAiClient();
  const sample = truncateContent(params.content, 24000);
  if (!sample.trim() || sample.trim().length < 20) return [];

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You extract clean, concise subtopic names strictly from a single college unit document. Never invent topics not mentioned in the text.',
        input: `Extract the distinct subtopics covered in unit "${params.moduleName}" from this ${
          params.sourceRole === 'syllabus' ? 'unit syllabus' : 'unit notes'
        }.

Rules:
- Return 3 to 12 concise subtopics (2 to 7 words each).
- Keep the exact conceptual scope of the document; do not invent outside topics.

Document:
${sample}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              subtopics: { type: 'array', items: { type: 'string' } },
            },
            required: ['subtopics'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'extracting unit subtopics'
    );

    const parsed = parseJsonSafe<{ subtopics?: unknown[] }>(interaction.output_text, 'unit subtopics');
    if (!Array.isArray(parsed.subtopics)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of parsed.subtopics) {
      const clean = String(raw ?? '').trim().slice(0, 80);
      const key = clean.toLowerCase();
      if (clean.length >= 2 && !seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
      if (out.length >= 12) break;
    }
    return out;
  });
}

export async function matchPreviousPaperToModules(params: {
  paperText: string;
  subjectName: string;
  modules: Array<{ id: string; moduleNumber: number; name: string; subtopics: string[] }>;
}): Promise<
  Array<{
    question: string;
    marksOrSection: string;
    matchedModuleId: string | null;
    matchedModuleName: string;
    matchedTopic: string;
    matchNote: string;
  }>
> {
  const ai = getAiClient();
  const sample = truncateContent(params.paperText, 36000);
  const unitsDesc =
    params.modules.length > 0
      ? params.modules
          .map(
            (m) =>
              `- id: "${m.id}" | Unit ${m.moduleNumber}: ${m.name}${
                m.subtopics.length ? ` | Subtopics: ${m.subtopics.join(', ')}` : ''
              }`
          )
          .join('\n')
      : '(No units added yet for this subject — set matchedModuleId to "" and matchedModuleName to "Unassigned")';

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You read a subject-level previous question paper and match every question strictly to the provided list of units and topics. Never invent questions that are not in the paper.',
        input: `Subject: ${params.subjectName}

Available units:
${unitsDesc}

Previous question paper text:
${sample}

Extract up to 25 distinct questions from the paper and map each to the best matching unit from the list above.
- If a question clearly fits a unit, use that exact unit's "id" and "name".
- If it does not clearly fit any listed unit (or none are listed), set matchedModuleId to "" and matchedModuleName to "Unassigned".
- Provide matchedTopic (short topic name from the question/syllabus), marksOrSection (e.g. "Part A · 2 marks" or "" if absent), and a short matchNote explaining why it maps there.`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    marksOrSection: { type: 'string' },
                    matchedModuleId: { type: 'string' },
                    matchedModuleName: { type: 'string' },
                    matchedTopic: { type: 'string' },
                    matchNote: { type: 'string' },
                  },
                  required: ['question', 'marksOrSection', 'matchedModuleId', 'matchedModuleName', 'matchedTopic', 'matchNote'],
                },
              },
            },
            required: ['questions'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'matching previous paper questions to units'
    );

    const parsed = parseJsonSafe<{
      questions?: Array<{
        question?: string;
        marksOrSection?: string;
        matchedModuleId?: string;
        matchedModuleName?: string;
        matchedTopic?: string;
        matchNote?: string;
      }>;
    }>(interaction.output_text, 'previous paper unit mapping');

    const validIds = new Map(params.modules.map((m) => [m.id, m.name]));
    const rows = Array.isArray(parsed.questions) ? parsed.questions : [];
    return rows
      .filter((r) => String(r.question ?? '').trim().length >= 5)
      .slice(0, 25)
      .map((r) => {
        const rawModId = String(r.matchedModuleId ?? '').trim();
        const isMatched = validIds.has(rawModId);
        return {
          question: String(r.question ?? '').trim().slice(0, 400),
          marksOrSection: String(r.marksOrSection ?? '').trim().slice(0, 60),
          matchedModuleId: isMatched ? rawModId : null,
          matchedModuleName: isMatched ? validIds.get(rawModId)! : 'Unassigned',
          matchedTopic: String(r.matchedTopic ?? 'General').trim().slice(0, 80) || 'General',
          matchNote: String(r.matchNote ?? '').trim().slice(0, 180),
        };
      });
  });
}

function buildUnitSourceBlock(params: {
  notesContent: string;
  questionBankContent: string;
}): string {
  const parts: string[] = [];
  if (params.notesContent.trim()) {
    parts.push(`=== UNIT NOTES ===\n${truncateContent(params.notesContent, 26000)}`);
  }
  if (params.questionBankContent.trim()) {
    parts.push(`=== UNIT QUESTION BANK ===\n${truncateContent(params.questionBankContent, 20000)}`);
  }
  return parts.join('\n\n');
}

export async function generateModuleQuiz(params: {
  subjectName: string;
  moduleName: string;
  subtopic: string | null;
  notesContent: string;
  questionBankContent: string;
  difficulty: QuizDifficulty;
  questionCount: number;
  practiceMode: PracticeMode;
  isMedical?: boolean;
}): Promise<{
  covered: boolean;
  coverageMessage?: string;
  title?: string;
  questions?: StoredQuizQuestion[];
}> {
  const ai = getAiClient();
  const sourceBlock = buildUnitSourceBlock(params);
  const count = Math.max(3, Math.min(10, params.questionCount));
  const targetLabel = params.subtopic ? `subtopic "${params.subtopic}"` : 'the whole unit';
  const medicalRule = params.isMedical
    ? ' End every explanation with "Verify with your textbook."'
    : '';

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You generate AI practice quizzes strictly from the single selected unit\'s notes and question bank. NEVER use outside knowledge or other units. If the requested subtopic is NOT actually covered in the provided text, set covered=false and explain clearly. Never label AI questions as previous-year questions.',
        input: `Subject: ${params.subjectName}
Unit: ${params.moduleName}
Requested scope: ${targetLabel}
Difficulty: ${params.difficulty}
Practice style: ${params.practiceMode}
Requested question count: ${count}

First check if the provided unit notes and question bank actually cover ${targetLabel}.
- If NOT covered (or only briefly named with no usable facts), set covered: false, leave questions empty [], and set coverageMessage to a clear plain-language explanation like "This unit's uploaded notes and question bank do not cover '<subtopic>'."
- If covered, set covered: true, create ${count} distinct multiple-choice AI practice questions derived ONLY from the text below, with 4 options each, correctIndex 0..3 varied evenly, topic matching the subtopic/unit, and a concise 1-2 sentence explanation.${medicalRule}

${sourceBlock}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              covered: { type: 'boolean' },
              coverageMessage: { type: 'string' },
              title: { type: 'string' },
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['topic', 'question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['covered', 'coverageMessage', 'title', 'questions'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'generating unit quiz'
    );

    const parsed = parseJsonSafe<{
      covered?: boolean;
      coverageMessage?: string;
      title?: string;
      questions?: Array<{
        topic?: string;
        question?: string;
        options?: string[];
        correctIndex?: number;
        explanation?: string;
      }>;
    }>(interaction.output_text, 'unit quiz');

    if (parsed.covered === false || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return {
        covered: false,
        coverageMessage:
          parsed.coverageMessage?.trim() ||
          (params.subtopic
            ? `This unit's uploaded notes and question bank do not cover "${params.subtopic}".`
            : `This unit's uploaded notes and question bank do not have enough content to generate a quiz.`),
      };
    }

    const sanitized: StoredQuizQuestion[] = parsed.questions.slice(0, count).map((q) => {
      const options = Array.isArray(q.options)
        ? q.options.map((o) => String(o).trim()).slice(0, 4)
        : [];
      while (options.length < 4) options.push(`Option ${options.length + 1}`);
      const rawIdx = Number(q.correctIndex);
      const correctIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;
      const baseExp = String(q.explanation || '').trim();
      const explanation =
        params.isMedical && !baseExp.toLowerCase().includes('verify with your textbook')
          ? `${baseExp}${baseExp.endsWith('.') ? '' : '.'} Verify with your textbook.`
          : baseExp;
      return {
        id: crypto.randomUUID(),
        topic: String(q.topic || params.subtopic || params.moduleName).trim().slice(0, 80),
        question: String(q.question || '').trim(),
        options,
        correctIndex,
        explanation,
      };
    });

    return {
      covered: true,
      title:
        parsed.title?.trim() ||
        `${params.moduleName} — ${params.subtopic || 'Whole unit'} (AI practice)`,
      questions: sanitized,
    };
  });
}

export async function generateModuleFlashcards(params: {
  subjectName: string;
  moduleName: string;
  subtopic: string | null;
  notesContent: string;
  questionBankContent: string;
}): Promise<{ covered: boolean; coverageMessage?: string; cards?: FlashcardItem[] }> {
  const ai = getAiClient();
  const sourceBlock = buildUnitSourceBlock(params);
  const targetLabel = params.subtopic ? `subtopic "${params.subtopic}"` : 'the whole unit';

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You create concise study flashcards strictly from the single selected unit\'s notes and question bank. NEVER use outside knowledge. If the requested subtopic is NOT covered in the provided text, set covered=false.',
        input: `Subject: ${params.subjectName}
Unit: ${params.moduleName}
Requested scope: ${targetLabel}

First check if the unit notes and question bank below actually cover ${targetLabel}.
- If NOT covered, return covered: false, cards: [], and a clear coverageMessage explaining what is missing.
- If covered, return covered: true and 8 to 10 active-recall flashcards strictly grounded in the text below. Each card has front (prompt/term/question), back (clear answer/definition), and topic.

${sourceBlock}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              covered: { type: 'boolean' },
              coverageMessage: { type: 'string' },
              cards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    front: { type: 'string' },
                    back: { type: 'string' },
                  },
                  required: ['topic', 'front', 'back'],
                },
              },
            },
            required: ['covered', 'coverageMessage', 'cards'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'generating unit flashcards'
    );

    const parsed = parseJsonSafe<{
      covered?: boolean;
      coverageMessage?: string;
      cards?: Array<{ topic?: string; front?: string; back?: string }>;
    }>(interaction.output_text, 'unit flashcards');

    if (parsed.covered === false || !Array.isArray(parsed.cards) || parsed.cards.length === 0) {
      return {
        covered: false,
        coverageMessage:
          parsed.coverageMessage?.trim() ||
          (params.subtopic
            ? `This unit's uploaded notes and question bank do not cover "${params.subtopic}".`
            : `This unit's uploaded notes and question bank do not have enough content for flashcards.`),
      };
    }

    const cards: FlashcardItem[] = parsed.cards
      .filter((c) => String(c.front ?? '').trim() && String(c.back ?? '').trim())
      .slice(0, 10)
      .map((c) => ({
        id: crypto.randomUUID(),
        topic: String(c.topic || params.subtopic || params.moduleName).trim().slice(0, 80),
        front: String(c.front ?? '').trim(),
        back: String(c.back ?? '').trim(),
        status: 'new',
      }));

    if (cards.length === 0) {
      return {
        covered: false,
        coverageMessage: `Could not find enough grounded facts for "${params.subtopic || params.moduleName}".`,
      };
    }

    return { covered: true, cards };
  });
}

export async function generateModuleMindMap(params: {
  subjectName: string;
  moduleName: string;
  subtopic: string | null;
  notesContent: string;
  questionBankContent: string;
}): Promise<{ covered: boolean; coverageMessage?: string; tree?: MindMapNode }> {
  const ai = getAiClient();
  const sourceBlock = buildUnitSourceBlock(params);
  const targetLabel = params.subtopic ? `subtopic "${params.subtopic}"` : 'the whole unit';

  return runWithRetry(async () => {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You create clean hierarchical mind maps strictly from the single selected unit\'s notes and question bank. NEVER use outside knowledge. If the requested subtopic is NOT covered in the provided text, set covered=false.',
        input: `Subject: ${params.subjectName}
Unit: ${params.moduleName}
Requested scope: ${targetLabel}

First check if the unit notes and question bank below actually cover ${targetLabel}.
- If NOT covered, return covered: false, coverageMessage explaining what is missing, and branches: [].
- If covered, return covered: true, rootLabel (concise title), rootSummary (1 sentence), and 3 to 5 branches, each with label, summary, and 2 to 4 children (label, summary). Ground every node strictly in the text below.

${sourceBlock}`,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              covered: { type: 'boolean' },
              coverageMessage: { type: 'string' },
              rootLabel: { type: 'string' },
              rootSummary: { type: 'string' },
              branches: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    summary: { type: 'string' },
                    children: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string' },
                          summary: { type: 'string' },
                        },
                        required: ['label', 'summary'],
                      },
                    },
                  },
                  required: ['label', 'summary', 'children'],
                },
              },
            },
            required: ['covered', 'coverageMessage', 'rootLabel', 'rootSummary', 'branches'],
          },
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS,
      'generating unit mind map'
    );

    const parsed = parseJsonSafe<{
      covered?: boolean;
      coverageMessage?: string;
      rootLabel?: string;
      rootSummary?: string;
      branches?: Array<{
        label?: string;
        summary?: string;
        children?: Array<{ label?: string; summary?: string }>;
      }>;
    }>(interaction.output_text, 'unit mind map');

    if (parsed.covered === false || !Array.isArray(parsed.branches) || parsed.branches.length === 0) {
      return {
        covered: false,
        coverageMessage:
          parsed.coverageMessage?.trim() ||
          (params.subtopic
            ? `This unit's uploaded notes and question bank do not cover "${params.subtopic}".`
            : `This unit's uploaded notes and question bank do not have enough content for a mind map.`),
      };
    }

    const tree: MindMapNode = {
      id: crypto.randomUUID(),
      label: String(parsed.rootLabel || params.subtopic || params.moduleName).trim().slice(0, 64),
      summary: String(parsed.rootSummary || '').trim().slice(0, 220),
      children: parsed.branches.slice(0, 6).map((b) => ({
        id: crypto.randomUUID(),
        label: String(b.label || 'Branch').trim().slice(0, 56),
        summary: String(b.summary || '').trim().slice(0, 220),
        children: (Array.isArray(b.children) ? b.children : []).slice(0, 5).map((c) => ({
          id: crypto.randomUUID(),
          label: String(c.label || 'Point').trim().slice(0, 56),
          summary: String(c.summary || '').trim().slice(0, 220),
        })),
      })),
    };

    return { covered: true, tree };
  });
}

export async function generateSkillPlacementQuiz(params: {
  skillId: string;
  skillTitle: string;
  tagline: string;
  level: 'easy' | 'medium' | 'hard';
  questionCount?: number;
  excludedQuestions?: string[];
  excludedHashes?: Set<string>;
}): Promise<PlacementQuestionItem[]> {
  const ai = getAiClient();
  const targetCount = Math.max(1, Math.min(10, params.questionCount ?? 10));
  const skillGuide =
    PLACEMENT_SKILL_GUIDES[params.skillId] ||
    `Focus on practical ${params.skillTitle} placement-test and technical-interview questions.`;
  const levelGuide = PLACEMENT_LEVEL_GUIDES[params.level];
  const seenHashes = new Set<string>(params.excludedHashes ?? []);
  const exclusionList: string[] = (params.excludedQuestions ?? []).slice(0, 60);
  const accepted: PlacementQuestionItem[] = [];

  const fetchBatch = async (needed: number) => {
    const excludeBlock =
      exclusionList.length > 0
        ? `\nDO NOT repeat, paraphrase, or ask similar versions of any of these previously answered questions:\n${exclusionList
            .slice(-50)
            .map((s, i) => `${i + 1}. ${s.slice(0, 140)}`)
            .join('\n')}`
        : '';

    const runOnce = async (isRetry: boolean) => {
      const retryNote = isRetry
        ? '\nIMPORTANT: Your previous response was not valid JSON. Return ONLY valid JSON with all newlines inside strings escaped as \\n and double quotes escaped as \\".'
        : '';
      const interaction = await withTimeout(
        ai.interactions.create({
          model: GEMINI_MODEL,
          system_instruction:
            'You design AI-generated placement-style multiple-choice practice questions inspired by company placement tests and technical interviews. NEVER claim questions come from any specific real company or previous-year exam. Always escape newlines as \\n and quotes as \\" inside JSON strings.',
          input: `Generate exactly ${needed} unique, original AI-generated placement-style MCQs for the skill "${params.skillTitle}" (${params.tagline}) at difficulty "${params.level.toUpperCase()}".

Difficulty guide:
${levelGuide}

Skill style guide:
${skillGuide}

Rules:
- Vary subtopics across the questions so the set feels balanced and realistic.
- When a question involves code output, debugging, SQL queries, or shell commands, put the short snippet (max 12 lines) in "codeSnippet" with newlines escaped as \\n and keep "question" crisp. Otherwise set "codeSnippet" to "".
- Exactly 4 distinct, plausible options per question (no "All of the above" clichés unless mathematically natural).
- Double-check every calculation, code trace, and logic step so correctIndex (0..3) is 100% accurate, and vary correctIndex across 0..3.
- Include a clear 1-3 sentence explanation justifying the correct answer and briefly explaining the key trap if relevant.
- Never mention company names as if the question is from a real past exam.${excludeBlock}${retryNote}

Return ONLY a valid JSON object with no markdown fences and no extra commentary, matching this exact shape:
{
  "questions": [
    {
      "topic": "Short subtopic label",
      "question": "Crisp question text",
      "codeSnippet": "",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-3 sentence explanation"
    }
  ]
}`,
          store: false,
        }),
        GEMINI_TIMEOUT_MS,
        'generating placement practice quiz'
      );

      return parseJsonSafe<{
        questions?: Array<{
          topic?: string;
          question?: string;
          codeSnippet?: string;
          options?: string[];
          correctIndex?: number;
          explanation?: string;
        }>;
      }>(interaction.output_text, 'placement practice quiz');
    };

    const parsed = await runWithRetry(async () => {
      try {
        return await runOnce(false);
      } catch (err) {
        if (err instanceof InvalidAiOutputError) {
          return await runOnce(true);
        }
        throw err;
      }
    });

    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      throw new InvalidAiOutputError('Could not generate placement practice questions right now.');
    }

    for (const q of parsed.questions) {
      if (accepted.length >= targetCount) break;
      const questionText = String(q.question || '').trim();
      if (!questionText) continue;
      const snippet = String(q.codeSnippet || '').trim();
      const fingerprint = snippet ? `${questionText}\n${snippet}` : questionText;
      const hash = hashPlacementQuestion(fingerprint);
      const textOnlyHash = hashPlacementQuestion(questionText);
      if (seenHashes.has(hash) || seenHashes.has(textOnlyHash)) continue;

      const options = Array.isArray(q.options)
        ? q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
        : [];
      const distinctOptions = new Set(options.map((o) => o.toLowerCase()));
      if (options.length < 4 || distinctOptions.size < 4) continue;
      const explanation = String(q.explanation || '').trim();
      if (!explanation) continue;
      const rawIdx = Number(q.correctIndex);
      const correctIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;

      seenHashes.add(hash);
      seenHashes.add(textOnlyHash);
      exclusionList.push(questionText);
      accepted.push({
        id: crypto.randomUUID(),
        topic: String(q.topic || params.skillTitle).trim().slice(0, 60),
        question: questionText,
        ...(snippet ? { codeSnippet: snippet } : {}),
        options,
        correctIndex,
        explanation: String(q.explanation || '').trim(),
        difficulty: params.level,
      });
    }
  };

  // Up to 2 passes so filtering duplicates still yields a full 10-question set
  await fetchBatch(targetCount);
  if (accepted.length < targetCount) {
    await fetchBatch(targetCount - accepted.length + 2);
  }
  if (accepted.length === 0) {
    throw new InvalidAiOutputError('Could not generate fresh non-repeating questions. Please try again.');
  }

  return accepted.slice(0, targetCount);
}


