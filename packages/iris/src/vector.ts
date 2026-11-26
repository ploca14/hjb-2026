// Vector search on IRIS: a table with a VECTOR column, queried with VECTOR_COSINE.
// Embeddings are computed in @hjb/ai (embed / embedMany) and passed in as number[].
import { z } from "zod";
import { sql } from "./sql";

const IDENT = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)?$/;

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid IRIS table name: ${name}`);
  return name;
}

const toVector = (v: number[]) => `[${v.join(",")}]`;

export interface VectorDoc {
  id: string;
  source: string;
  text: string;
  /** Free-form JSON, e.g. { patientId: "..." } for filtering after the search. */
  meta?: Record<string, unknown>;
}

const hitSchema = z.object({
  DocId: z.string(),
  Source: z.string().nullable(),
  Text: z.union([z.string(), z.number()]).nullable(),
  // Atelier returns JSON-looking strings already parsed, so Meta may arrive as an object.
  Meta: z.union([z.string(), z.record(z.string(), z.unknown())]).nullable(),
  Score: z.coerce.number(),
});

/**
 * A named vector store table, e.g. `vectorStore("App.Chunks", 1536)`.
 * `dimensions` must match the embedding model (text-embedding-3-small = 1536).
 */
export function vectorStore(table: string, dimensions: number) {
  const t = ident(table);

  return {
    table: t,

    async ensure() {
      const [schemaName, tableName] = t.includes(".") ? t.split(".") : ["SQLUser", t];
      const rows = await sql(
        "SELECT COUNT(*) AS N FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
        [schemaName!, tableName!],
      );
      if (Number(rows[0]?.N ?? 0) > 0) return;
      await sql(
        `CREATE TABLE ${t} (DocId VARCHAR(200) PRIMARY KEY, Source VARCHAR(500), Text VARCHAR(30000), Meta VARCHAR(5000), Embedding VECTOR(DOUBLE, ${dimensions}))`,
      );
    },

    async upsert(doc: VectorDoc, embedding: number[]) {
      if (embedding.length !== dimensions) {
        throw new Error(`Expected ${dimensions} dimensions, got ${embedding.length}`);
      }
      await sql(`DELETE FROM ${t} WHERE DocId = ?`, [doc.id]);
      await sql(
        `INSERT INTO ${t} (DocId, Source, Text, Meta, Embedding) VALUES (?, ?, ?, ?, TO_VECTOR(?, DOUBLE))`,
        [doc.id, doc.source, doc.text, JSON.stringify(doc.meta ?? {}), toVector(embedding)],
      );
    },

    /** Top-k most similar docs, highest cosine similarity first. */
    async search(embedding: number[], k = 5, options: { sourceLike?: string } = {}) {
      const where = options.sourceLike ? "WHERE Source LIKE ?" : "";
      const params = [toVector(embedding), ...(options.sourceLike ? [options.sourceLike] : [])];
      const rows = await sql(
        `SELECT TOP ${Math.trunc(k)} DocId, Source, Text, Meta, VECTOR_COSINE(Embedding, TO_VECTOR(?, DOUBLE)) AS Score FROM ${t} ${where} ORDER BY Score DESC`,
        params,
      );
      return rows.map((r) => {
        const hit = hitSchema.parse(r);
        return {
          id: hit.DocId,
          source: hit.Source ?? "",
          text: String(hit.Text ?? ""),
          meta:
            typeof hit.Meta === "string"
              ? (JSON.parse(hit.Meta) as Record<string, unknown>)
              : (hit.Meta ?? {}),
          score: hit.Score,
        };
      });
    },

    async count() {
      const rows = await sql(`SELECT COUNT(*) AS N FROM ${t}`);
      return Number(rows[0]?.N ?? 0);
    },

    async clear() {
      await sql(`DELETE FROM ${t}`);
    },
  };
}
