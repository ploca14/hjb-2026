import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useIrisStatus } from "@/components/iris-status";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/integrations/trpc/react";

export const Route = createFileRoute("/patients/")({ component: Patients });

function Patients() {
  const trpc = useTRPC();
  const status = useIrisStatus();
  const [name, setName] = useState("");
  const patients = useQuery({
    ...trpc.iris.patients.queryOptions({ name: name || undefined }),
    enabled: status.data?.available === true,
  });

  if (status.data?.available === false) {
    return (
      <p className="text-muted-foreground">IRIS is not running. Start it with `pnpm iris:up`.</p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-semibold text-2xl">Patients</h1>
        <Input
          className="max-w-xs"
          placeholder="Search by name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {patients.isLoading && <Skeleton className="h-40 w-full" />}
      {patients.error && <p className="text-destructive">{patients.error.message}</p>}
      <div className="grid gap-2">
        {patients.data?.patients.map((p) => (
          <Link key={p.id} to="/patients/$id" params={{ id: p.id }}>
            <Card className="py-3 transition-colors hover:bg-accent">
              <CardContent className="flex justify-between">
                <span className="font-medium">{p.name}</span>
                <span className="text-muted-foreground text-sm">
                  {p.gender} · {p.birthDate}
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
