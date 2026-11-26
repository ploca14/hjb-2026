import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useTRPC } from "@/integrations/trpc/react";

export const Route = createFileRoute("/patients/$id")({ component: PatientDetail });

function PatientDetail() {
  const { id } = Route.useParams();
  const trpc = useTRPC();
  const { data, isLoading, error } = useQuery(trpc.iris.patient.queryOptions({ id }));

  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-semibold text-2xl">{data.name}</h1>
        <p className="text-muted-foreground text-sm">
          {data.gender} · born {data.birthDate}
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Conditions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {data.conditions.map((c, i) => (
              <div key={`${c.name}-${i}`} className="flex justify-between gap-2">
                <span>{c.name}</span>
                {c.active && <Badge variant="secondary">active</Badge>}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Medications</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {data.medications.map((m, i) => (
              <div key={`${m.name}-${i}`} className="flex justify-between gap-2">
                <span>{m.name}</span>
                <span className="text-muted-foreground">{m.status}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Recent observations</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {data.observations.map((o, i) => (
              <div key={`${o.name}-${i}`} className="flex justify-between gap-2">
                <span>{o.name}</span>
                <span className="text-muted-foreground">
                  {o.value} · {o.date?.slice(0, 10)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
