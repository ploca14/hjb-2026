using RtCareFlow.App.Domain;

namespace RtCareFlow.App.Dashboard;

public sealed record RebalanceCandidate(int PipelineIndex, int CourseId, int SeriesId, string CourseCode);

public sealed record MachineRebalanceDto(string Group, IReadOnlyList<DateOnly> Days, int EligibleCourses,
    IReadOnlyList<MachineRebalanceMoveDto> Moves, IReadOnlyList<MachineRebalanceLoadDto> Loads, string Revision = "");

public sealed record MachineRebalanceMoveDto(int CourseId, int SeriesId, string CourseCode, string From, string To,
    DateOnly StartDate, int FromMachineId, int ToMachineId);

public sealed record ApplyMachineRebalanceRequest(string Group, DateOnly? From, int? Days, string Revision);
public sealed record ApplyMachineRebalanceDto(int Applied);

public sealed record MachineRebalanceLoadDto(string Machine, double BeforePeak, double AfterPeak,
    IReadOnlyList<double> Before, IReadOnlyList<double> After);

public static class MachineRebalance
{
    public static MachineRebalanceDto Preview(ForecastModel model, IWorkingCalendar calendar, string group,
        IReadOnlyList<DateOnly> days, IReadOnlyList<PipelineStart> pipeline, IReadOnlyList<RebalanceCandidate> candidates,
        IReadOnlyDictionary<string, int> activeMachines, CancellationToken ct)
    {
        var machines = model.Machines.Where(m => m.Group == group && m.HasData && m.ShiftMinutes > 0)
            .Select(m => m.Machine).ToList();
        var destinations = machines.Where(activeMachines.ContainsKey).ToList();
        var working = pipeline.ToArray();
        MachineForecastCellDto[] Cells(string machine)
        {
            var machineLoad = working.Where(p => p.Machine == machine).ToList();
            return days.Select(day => MachineForecastCalculator.Cell(model, machineLoad, calendar, machine, day)).ToArray();
        }

        var current = machines.ToDictionary(m => m, Cells);
        var before = new Dictionary<string, MachineForecastCellDto[]>(current);
        var options = candidates.Select(candidate =>
        {
            var source = working[candidate.PipelineIndex];
            var targets = destinations.Where(m => m != source.Machine && AfterBookings(model, m, source.Start)).ToList();
            return (Candidate: candidate, Source: source, Targets: targets);
        }).Where(x => destinations.Contains(x.Source.Machine) && days.Contains(x.Source.Start)
            && AfterBookings(model, x.Source.Machine, x.Source.Start) && x.Targets.Count > 0).ToList();

        var eligible = options.Count;
        var moves = new List<MachineRebalanceMoveDto>();
        var score = Score(current.Values, days.Count);
        while (options.Count > 0)
        {
            Move? best = null;
            var bestScore = score;
            foreach (var (candidate, source, targets) in options)
            {
                ct.ThrowIfCancellationRequested();
                var originalSource = current[source.Machine];
                foreach (var target in targets)
                {
                    working[candidate.PipelineIndex] = source with { Machine = target };
                    var targetCells = Cells(target);
                    var originalTarget = current[target];
                    if (!IncreasesOverload(originalTarget, targetCells))
                    {
                        var sourceCells = Cells(source.Machine);
                        current[source.Machine] = sourceCells;
                        current[target] = targetCells;
                        var trial = Score(current.Values, days.Count);
                        current[source.Machine] = originalSource;
                        current[target] = originalTarget;
                        if (trial.CompareTo(bestScore) < 0)
                        {
                            best = new Move(candidate, source, target, sourceCells, targetCells);
                            bestScore = trial;
                        }
                    }
                }
                working[candidate.PipelineIndex] = source;
            }

            if (best is null) break;
            working[best.Candidate.PipelineIndex] = best.Source with { Machine = best.Target };
            current[best.Source.Machine] = best.SourceCells;
            current[best.Target] = best.TargetCells;
            score = bestScore;
            moves.Add(new MachineRebalanceMoveDto(best.Candidate.CourseId, best.Candidate.SeriesId, best.Candidate.CourseCode,
                best.Source.Machine, best.Target, best.Source.Start, activeMachines[best.Source.Machine], activeMachines[best.Target]));
            options.RemoveAll(x => x.Candidate == best.Candidate);
        }

        return new MachineRebalanceDto(group, days, eligible, moves, machines.Select(machine =>
        {
            var oldLoad = before[machine].Select(c => c.Utilisation).ToList();
            var newLoad = current[machine].Select(c => c.Utilisation).ToList();
            return new MachineRebalanceLoadDto(machine, oldLoad.Max(), newLoad.Max(), oldLoad, newLoad);
        }).ToList());
    }

    private static bool AfterBookings(ForecastModel model, string machine, DateOnly start) =>
        !model.BookedUntil.TryGetValue(machine, out var horizon) || start > horizon;

    private static bool IncreasesOverload(MachineForecastCellDto[] before, MachineForecastCellDto[] after) =>
        after.Where((cell, i) => cell.IsChallenging && cell.NewPatients > before[i].NewPatients).Any();

    private static (double Peak, double Variance) Score(IEnumerable<MachineForecastCellDto[]> cells, int dayCount)
    {
        var loads = cells.ToList();
        if (loads.Count == 0) return (0, 0);
        double peak = 0, variance = 0;
        for (var day = 0; day < dayCount; day++)
        {
            var mean = loads.Average(row => row[day].Utilisation);
            foreach (var row in loads)
            {
                var value = row[day].Utilisation;
                peak = Math.Max(peak, value);
                variance += (value - mean) * (value - mean);
            }
        }
        return (peak, Math.Round(variance, 9));
    }

    private sealed record Move(RebalanceCandidate Candidate, PipelineStart Source, string Target,
        MachineForecastCellDto[] SourceCells, MachineForecastCellDto[] TargetCells);
}
