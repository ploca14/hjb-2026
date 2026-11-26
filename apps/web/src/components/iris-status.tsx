import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { useTRPC } from "@/integrations/trpc/react";

export function useIrisStatus() {
  const trpc = useTRPC();
  return useQuery({ ...trpc.iris.status.queryOptions(), refetchInterval: 15_000 });
}

export function IrisStatus() {
  const { data } = useIrisStatus();
  if (!data) return <Badge variant="outline">IRIS …</Badge>;
  return data.available ? (
    <Badge>IRIS connected</Badge>
  ) : (
    <Badge variant="destructive">IRIS offline · pnpm iris:up</Badge>
  );
}
