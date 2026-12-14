import {
  GoogleGenAI,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
} from '@google/genai';
import { config } from '../config.ts';

export const ALLOWED_TEXT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export interface GeminiClientInterface {
  isConfigured(): boolean;
  generateText(params: {
    model?: string;
    systemInstruction?: string;
    prompt: string;
  }): Promise<string>;
  generateWithTools(params: {
    model?: string;
    systemInstruction: string;
    contents: Content[];
    tools: FunctionDeclaration[];
  }): Promise<GenerateContentResponse>;
  embedText(text: string): Promise<number[] | null>;
}

export class GeminiService implements GeminiClientInterface {
  private apiKey: string;
  private defaultModel: string;
  private embeddingModel: string;
  private ai: GoogleGenAI | null = null;

  constructor(
    apiKey: string = config.geminiApiKey,
    defaultModel: string = config.geminiModel,
    embeddingModel: string = config.geminiEmbeddingModel
  ) {
    this.apiKey = apiKey;
    this.defaultModel = ALLOWED_TEXT_MODELS.includes(defaultModel as (typeof ALLOWED_TEXT_MODELS)[number])
      ? defaultModel
      : 'gemini-4-hydrogen';
    this.embeddingModel = embeddingModel || 'gemini-embedding-2';

    if (this.isConfigured()) {
      this.ai = new GoogleGenAI({
        apiKey: this.apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
  }

  isConfigured(): boolean {
    return Boolean(
      this.apiKey &&
        this.apiKey.length > 0 &&
        this.apiKey !== 'MY_GEMINI_API_KEY'
    );
  }

  private getClient(): GoogleGenAI {
    if (!this.ai || !this.isConfigured()) {
      throw new Error('AI_UNAVAILABLE: Live Gemini AI is not configured. Please set GEMINI_API_KEY in Settings > Secrets.');
    }
    return this.ai;
  }

  private resolveModel(requested?: string): string {
    if (requested && ALLOWED_TEXT_MODELS.includes(requested as (typeof ALLOWED_TEXT_MODELS)[number])) {
      return requested;
    }
    return this.defaultModel;
  }

  private isTransientError(err: unknown): boolean {
    const raw = err instanceof Error ? err.message : String(err);
    return (
      raw.includes('503') ||
      raw.includes('UNAVAILABLE') ||
      raw.includes('high demand') ||
      raw.includes('500') ||
      raw.includes('INTERNAL') ||
      raw.includes('ETIMEDOUT') ||
      raw.includes('ECONNRESET')
    );
  }

  private async executeWithRetryAndFallback<T>(
    requestedModel: string | undefined,
    runner: (model: string) => Promise<T>
  ): Promise<T> {
    const primary = this.resolveModel(requestedModel);
    const modelsToTry =
      primary === 'gemini-3.5-flash-lite'
        ? [primary]
        : [primary, 'gemini-3.5-flash-lite'];

    let lastErr: unknown;

    for (const model of modelsToTry) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await runner(model);
        } catch (err) {
          lastErr = err;
          if (!this.isTransientError(err)) {
            throw err;
          }
          if (attempt === 0) {
            const delayMs = 450 + Math.floor(Math.random() * 250);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
      }
    }

    throw lastErr;
  }

  async generateText(params: {
    model?: string;
    systemInstruction?: string;
    prompt: string;
  }): Promise<string> {
    const client = this.getClient();
    const response = await this.executeWithRetryAndFallback(params.model, (model) =>
      client.models.generateContent({
        model,
        contents: params.prompt,
        config: params.systemInstruction
          ? { systemInstruction: params.systemInstruction }
          : undefined,
      })
    );
    return (response.text || '').trim();
  }

  async generateWithTools(params: {
    model?: string;
    systemInstruction: string;
    contents: Content[];
    tools: FunctionDeclaration[];
  }): Promise<GenerateContentResponse> {
    const client = this.getClient();
    return this.executeWithRetryAndFallback(params.model, (model) =>
      client.models.generateContent({
        model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          tools: params.tools.length > 0 ? [{ functionDeclarations: params.tools }] : undefined,
        },
      })
    );
  }

  async embedText(text: string): Promise<number[] | null> {
    if (!this.isConfigured()) return null;
    try {
      const client = this.getClient();
      const result = await client.models.embedContent({
        model: this.embeddingModel,
        contents: text,
      });
      const values = result.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        return values;
      }
      return null;
    } catch {
      return null;
    }
  }
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('AI_UNAVAILABLE:')) {
    return { status: 503, message: raw.replace('AI_UNAVAILABLE:', '').trim() };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      status: 502,
      message: 'Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota exceeded. Please wait a moment and try again.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      message:
        'Gemini is temporarily experiencing high demand across fallback models. Please try your request again in a few seconds.',
    };
  }
  return {
    status: 502,
    message: `Gemini request failed: ${raw.slice(0, 200)}`,
  };
}
