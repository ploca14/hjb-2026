// The /api/chat handler: streaming chat with tools over IRIS data. Used by apps/web (useChat) and
// usable from Expo the same way (it is a plain POST endpoint speaking the AI SDK UI message stream).
import { model } from "@hjb/ai";
import { irisAvailable } from "@hjb/iris";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { searchKnowledge } from "./knowledge";
import { listPatients, patientSummary } from "./patients";

const SYSTEM = `You are a helpful clinical assistant for hospital staff.
Answer in the user's language. Be concise. Never invent patient data; use the tools.
Cite which patient or document each fact comes from.`;

const tools = {
  findPatients: tool({
    description: "Search patients in the hospital FHIR server by (part of) their name.",
    inputSchema: z.object({ name: z.string().optional(), limit: z.number().max(50).default(10) }),
    execute: (input) => listPatients(input),
  }),
  getPatientSummary: tool({
    description: "Get conditions, medications and recent observations for one patient by id.",
    inputSchema: z.object({ id: z.string() }),
    execute: ({ id }) => patientSummary(id),
  }),
  searchKnowledge: tool({
    description: "Semantic search over indexed documents (guidelines, reports, notes).",
    inputSchema: z.object({ query: z.string(), k: z.number().max(10).default(5) }),
    execute: ({ query, k }) => searchKnowledge(query, k),
  }),
};

export type ChatTools = typeof tools;

export async function handleChat(request: Request): Promise<Response> {
  const { messages }: { messages: UIMessage[] } = await request.json();
  const iris = await irisAvailable();

  const result = streamText({
    model: model(),
    system: iris ? SYSTEM : `${SYSTEM}\nIRIS is not running, so patient tools are unavailable.`,
    messages: await convertToModelMessages(messages),
    tools: iris ? tools : {},
    stopWhen: isStepCount(8),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      // Show the real error in the UI (missing API key, IRIS down...). Fine for a hackathon demo.
      onError: (error) => {
        console.error("chat:", error);
        return error instanceof Error ? error.message : String(error);
      },
    }),
  });
}
