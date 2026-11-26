import { embed, embedMany } from "ai";
import { embeddingModel } from "./models";

export { EMBEDDING_DIMENSIONS, embeddingModel, model, registry } from "./models";

export async function embedText(value: string): Promise<number[]> {
  const { embedding } = await embed({ model: embeddingModel(), value });
  return embedding;
}

export async function embedTexts(values: string[]): Promise<number[][]> {
  const { embeddings } = await embedMany({ model: embeddingModel(), values, maxParallelCalls: 4 });
  return embeddings;
}

/** Naive chunker for RAG: splits on paragraph/sentence boundaries into ~maxChars pieces. */
export function chunkText(text: string, maxChars = 1200, overlap = 150): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + maxChars, clean.length);
    if (end < clean.length) {
      const cut = clean.lastIndexOf(". ", end);
      if (cut > start + maxChars / 2) end = cut + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
