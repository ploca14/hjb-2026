// Starter home page: shows the tRPC + SQLite loop (notes) and IRIS status. Replace with the real app.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { IrisStatus } from "@/components/iris-status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useTRPC } from "@/integrations/trpc/react";

export const Route = createFileRoute("/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(context.trpc.notes.list.queryOptions()),
  component: Home,
});

function Home() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const notes = useQuery(trpc.notes.list.queryOptions());
  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.notes.list.queryKey() });
  const create = useMutation(trpc.notes.create.mutationOptions({ onSuccess: invalidate }));
  const remove = useMutation(trpc.notes.delete.mutationOptions({ onSuccess: invalidate }));
  const [title, setTitle] = useState("");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-semibold text-3xl tracking-tight">Starter is running</h1>
        <IrisStatus />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Notes (tRPC + SQLite)</CardTitle>
            <CardDescription>packages/api/src/routers/notes.ts</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!title.trim()) return;
                create.mutate({ title });
                setTitle("");
              }}
            >
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="New note"
              />
              <Button type="submit" disabled={create.isPending}>
                Add
              </Button>
            </form>
            <ul className="space-y-1">
              {notes.data?.map((n) => (
                <li key={n.id} className="flex items-center justify-between text-sm">
                  <span>{n.title}</span>
                  <Button variant="ghost" size="sm" onClick={() => remove.mutate({ id: n.id })}>
                    ×
                  </Button>
                </li>
              ))}
              {notes.data?.length === 0 && (
                <li className="text-muted-foreground text-sm">No notes yet.</li>
              )}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>IRIS FHIR + AI</CardTitle>
            <CardDescription>packages/iris, packages/api/src/chat.ts</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <Link to="/patients" className="underline">
                Patients
              </Link>{" "}
              reads Synthea demo patients from the IRIS FHIR server.
            </p>
            <p>
              <Link to="/chat" className="underline">
                Chat
              </Link>{" "}
              is a streaming assistant with tools over the same data.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
