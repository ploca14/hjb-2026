// RAG on IRIS vector search: embed with @hjb/ai, store and search in an IRIS VECTOR table.
import { chunkText, EMBEDDING_DIMENSIONS, embedText, embedTexts } from "@hjb/ai";
import { vectorStore } from "@hjb/iris";

export const knowledge = vectorStore("App.Knowledge", EMBEDDING_DIMENSIONS);

export async function indexDocument(doc: { id: string; source: string; text: string }) {
  await knowledge.ensure();
  const chunks = chunkText(doc.text);
  const vectors = await embedTexts(chunks);
  for (const [i, chunk] of chunks.entries()) {
    await knowledge.upsert(
      { id: `${doc.id}#${i}`, source: doc.source, text: chunk, meta: { docId: doc.id } },
      vectors[i]!,
    );
  }
  return { chunks: chunks.length };
}

export async function searchKnowledge(query: string, k = 5) {
  await knowledge.ensure();
  return knowledge.search(await embedText(query), k);
}
