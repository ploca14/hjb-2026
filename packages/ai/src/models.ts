// Model registry. Pick models with "provider:model" strings (AI_MODEL / EMBEDDING_MODEL in .env),
// e.g. "anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5", "openai:text-embedding-3-small".
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { env } from "@hjb/env";
import { createProviderRegistry } from "ai";

export const registry = createProviderRegistry({
  anthropic: createAnthropic({ apiKey: env.ANTHROPIC_API_KEY }),
  openai: createOpenAI({ apiKey: env.OPENAI_API_KEY }),
});

type ModelId = Parameters<typeof registry.languageModel>[0];
type EmbeddingId = Parameters<typeof registry.embeddingModel>[0];

/** Language model, defaults to AI_MODEL. Use a faster one for cheap steps: model("anthropic:claude-haiku-5-5"). */
export function model(id: string = env.AI_MODEL) {
  return registry.languageModel(id as ModelId);
}

export function embeddingModel(id: string = env.EMBEDDING_MODEL) {
  return registry.embeddingModel(id as EmbeddingId);
}

/** Output size of EMBEDDING_MODEL. Must match the VECTOR column in IRIS. */
export const EMBEDDING_DIMENSIONS = 1536;
