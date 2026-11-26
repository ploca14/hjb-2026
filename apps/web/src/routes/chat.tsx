import { useChat } from "@ai-sdk/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Streamdown } from "streamdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/chat")({ component: Chat });

function Chat() {
  const { messages, sendMessage, status, error } = useChat();
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";

  const submit = () => {
    if (!input.trim() || busy) return;
    sendMessage({ text: input });
    setInput("");
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="font-semibold text-2xl">Chat</h1>
      <div className="space-y-4">
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "ml-auto max-w-[80%]" : "max-w-full"}>
            <div
              className={
                m.role === "user" ? "rounded-lg bg-primary px-3 py-2 text-primary-foreground" : ""
              }
            >
              {m.parts.map((part, i) => {
                const key = `${m.id}-${i}`;
                if (part.type === "text") {
                  return m.role === "user" ? (
                    <p key={key} className="whitespace-pre-wrap">
                      {part.text}
                    </p>
                  ) : (
                    <Streamdown key={key}>{part.text}</Streamdown>
                  );
                }
                if (part.type.startsWith("tool-")) {
                  return (
                    <details key={key} className="my-1 text-muted-foreground text-xs">
                      <summary>🔧 {part.type.slice(5)}</summary>
                      <pre className="overflow-x-auto">{JSON.stringify(part, null, 2)}</pre>
                    </details>
                  );
                }
                return null;
              })}
            </div>
          </div>
        ))}
        {error && <p className="text-destructive text-sm">{error.message}</p>}
      </div>
      <form
        className="sticky bottom-4 flex gap-2 bg-background"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Which patients have diabetes? Summarise the last one."
          rows={2}
        />
        <Button type="submit" disabled={busy}>
          Send
        </Button>
      </form>
    </div>
  );
}
