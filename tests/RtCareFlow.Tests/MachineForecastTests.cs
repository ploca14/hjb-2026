using System.Globalization;
using RtCareFlow.App.Dashboard;
using RtCareFlow.App.Domain;

namespace RtCareFlow.Tests;

public class MachineForecastTests
{
    private static readonly IWorkingCalendar Calendar = new CzechWorkingCalendar();
    private static readonly DateOnly Mon = new(2026, 11, 30), Tue = new(2026, 12, 1), Wed = new(2026, 12, 2), Thu = new(2026, 12, 3);

    private static PatientActivity Act(DateOnly day, string time, string activity, string patient, string machine, string status, int minutes = 0)
    {
        var at = day.ToDateTime(TimeOnly.Parse(time, CultureInfo.InvariantCulture));
        return new PatientActivity(at, minutes > 0 ? at : null, minutes > 0 ? at.AddMinutes(minutes) : null, activity, patient, status, machine);
    }

    // Mon (done): LU1 p1 daily 10 min, p2 new start 20 min, p3 new start CT 10 min (their last day).
    //             LU2 p4 + p5 new start 20 min each; LU3 p6 daily (last day).
    // Tue (open, the horizon): LU1 p1 + p2 daily, LU2 p4 + p5 daily.
    private static readonly PatientActivity[] Rows =
    [
        Act(Mon, "07:00", "2_Daily Treatment", "1", "LU1", "Completed", 10),
        Act(Mon, "07:20", "1_New Start", "2", "LU1", "Completed", 20),
        Act(Mon, "07:50", "0_New Start CT", "3", "LU1", "Completed", 10),
        Act(Mon, "07:00", "1_New Start", "4", "LU2", "Completed", 20),
        Act(Mon, "07:30", "1_New Start", "5", "LU2", "Completed", 20),
        Act(Mon, "07:00", "2_Daily Treatment", "6", "LU3", "Completed", 10),
        Act(Tue, "07:00", "2_Daily Treatment", "1", "LU1", "Open"),
        Act(Tue, "07:20", "2_Daily Treatment", "2", "LU1", "Open"),
        Act(Tue, "07:00", "2_Daily Treatment", "4", "LU2", "Open"),
        Act(Tue, "07:30", "2_Daily Treatment", "5", "LU2", "Open"),
    ];

    private static ForecastOptions Options() => new()
    {
        Groups = new() { ["G1"] = ["LU1", "LU2"], ["Flexi"] = ["Flexitron"] },
        Shifts = new() { ["LU1"] = "07:00-08:00" },
        MachineNewPatientLimit = new() { ["LU2"] = 1 },
        ChangeoverMinutes = 5,
    };

    private static ForecastModel Model(ForecastOptions? o = null) => MachineForecastCalculator.Fit(Rows, null, o ?? Options());

    [Fact]
    public void Rebalance_preserves_bookings_and_start_dates_and_respects_the_destination_limit()
    {
        var model = Model();
        var pipeline = new[] { new PipelineStart("LU1", Tue), new PipelineStart("LU1", Wed),
            new PipelineStart("LU1", Wed), new PipelineStart("LU1", Wed) };
        var candidates = pipeline.Select((_, index) => new RebalanceCandidate(index, index + 1, index + 1, "C1.1")).ToList();
        var active = new Dictionary<string, int> { ["LU1"] = 1, ["LU2"] = 2, ["LU3"] = 3 };

        var preview = MachineRebalance.Preview(model, Calendar, "G1", [Tue, Wed, Thu], pipeline, candidates, active, CancellationToken.None);

        Assert.Equal(3, preview.EligibleCourses);
        var move = Assert.Single(preview.Moves);
        Assert.Equal((2, "LU1", "LU2", Wed), (move.SeriesId, move.From, move.To, move.StartDate));
        Assert.Equal((2, 1, 2), (move.CourseId, move.FromMachineId, move.ToMachineId));
        Assert.Equal(["LU1", "LU2"], preview.Loads.Select(l => l.Machine));
        Assert.All(preview.Loads, load => Assert.Equal(load.Before[0], load.After[0]));
        Assert.True(preview.Loads.Max(l => l.AfterPeak) < preview.Loads.Max(l => l.BeforePeak));
        Assert.True(preview.Loads[0].After[2] < preview.Loads[0].Before[2]);
        Assert.All(pipeline, p => Assert.Equal("LU1", p.Machine));

        var noDestination = MachineRebalance.Preview(model, Calendar, "G1", [Wed, Thu], pipeline, candidates,
            new Dictionary<string, int> { ["LU1"] = 1, ["LU3"] = 3 }, CancellationToken.None);
        Assert.Equal(0, noDestination.EligibleCourses);
        Assert.Empty(noDestination.Moves);
    }

    [Fact]
    public void Session_minutes_are_medians_per_activity_and_config_wins()
    {
        var m = Model();
        Assert.Equal(10, m.MinutesOf("2_Daily Treatment"));
        Assert.Equal(20, m.MinutesOf("1_New Start"));
        Assert.Equal(10, m.MinutesOf("90_TBI"));                 // unknown → the daily treatment's minutes
        var o = Options();
        o.ActivityMinutes["1_New Start"] = 30;
        Assert.Equal(30, Model(o).MinutesOf("1_New Start"));
        Assert.Equal("Config", Model(o).ActivityMinutes["1_New Start"].Source);
    }

    [Fact]
    public void Booked_day_counts_minutes_shift_utilisation_and_only_flagged_new_patients()
    {
        var cell = MachineForecastCalculator.Cell(Model(), [], Calendar, "LU1", Mon);
        Assert.False(cell.IsEstimate);
        Assert.Equal(3, cell.Patients);
        Assert.Equal(10 + 20 + 10 + 3 * 5, cell.Minutes);         // sessions + changeover per patient
        Assert.Equal(60, cell.ShiftMinutes);                     // configured 07:00–08:00
        Assert.Equal(Math.Round(55.0 / 60, 3), cell.Utilisation);
        Assert.Equal(1, cell.NewPatients);                       // 0_New Start CT isn't flagged by default

        var o = Options();
        o.NewPatientActivities = ["1_New Start", "0_New Start CT"];
        Assert.Equal(2, MachineForecastCalculator.Cell(Model(o), [], Calendar, "LU1", Mon).NewPatients);
    }

    [Fact]
    public void Above_the_soft_limit_the_day_is_challenging_not_blocked()
    {
        var lu2 = MachineForecastCalculator.Cell(Model(), [], Calendar, "LU2", Mon);
        Assert.Equal(2, lu2.NewPatients);
        Assert.Equal(1, lu2.NewPatientLimit);
        Assert.True(lu2.IsChallenging);
        Assert.False(MachineForecastCalculator.Cell(Model(), [], Calendar, "LU1", Mon).IsChallenging);   // default limit 5
    }

    [Fact]
    public void Groups_come_from_config_and_shifts_default_to_the_export()
    {
        var m = Model();
        Assert.Equal(["LU1", "LU2", "Flexitron", "LU3"], m.Machines.Select(x => x.Machine));
        Assert.Equal("G1", m.Machine("LU2")!.Group);
        Assert.Equal("LU3", m.Machine("LU3")!.Group);            // not configured → its own group
        Assert.False(m.Machine("Flexitron")!.HasData);
        // One colour index per group, groups with data first: G1 0, LU3 1, the empty Flexi group last.
        Assert.Equal([0, 0, 2, 1], m.Machines.Select(x => x.GroupIndex));
        var lu2 = m.Machine("LU2")!;
        Assert.Equal("History", lu2.ShiftSource);
        Assert.Equal(new TimeOnly(7, 0), lu2.ShiftStart);        // Mon 7:00 → 7:50, rounded to 15 min
        Assert.Equal(new TimeOnly(7, 45), lu2.ShiftEnd);
    }

    [Fact]
    public void After_the_horizon_patients_finish_at_their_rate_and_pipeline_starts_join()
    {
        var m = Model();
        Assert.Equal(1.0 / 3, m.PooledRate, 6);                  // 2 exits over 6 patient-days before Tue
        var wed = MachineForecastCalculator.Cell(m, [], Calendar, "LU1", Wed);
        Assert.True(wed.IsEstimate);
        Assert.Equal(1.3, wed.Continuing);                       // 2 × (2/3)
        Assert.Equal(20, wed.Minutes);                           // 1.33 × (10 + 5)

        PipelineStart[] pipeline = [new("LU1", Wed), new("LU1", Tue)];
        var withStart = MachineForecastCalculator.Cell(m, pipeline, Calendar, "LU1", Wed);
        Assert.Equal(1, withStart.Pipeline);                     // the Tue start is inside the export's bookings
        Assert.Equal(1, withStart.NewPatients);
        Assert.Equal(20 + 25, withStart.Minutes);                // + a new patient's first session (20 + 5)
    }

    [Fact]
    public void Stereotactic_patients_get_their_own_faster_exit_rate()
    {
        // 16 working days: 20 standard patients every day, and every day two stereotactic patients for 3 days.
        var days = MachineForecastCalculator.WorkingDays(Calendar, new DateOnly(2026, 11, 2), 16);
        var rows = new List<PatientActivity>();
        foreach (var (d, i) in days.Select((d, i) => (d, i)))
        {
            for (var p = 0; p < 20; p++) rows.Add(Act(d, "07:00", "2_Daily Treatment", $"s{p}", "LU1", "Completed", 10));
            for (var k = 0; k < 2; k++)
                for (var j = 0; j < 3 && i + j < days.Count; j++)
                    rows.Add(Act(days[i + j], "08:00", "10_SBRT", $"x{i}-{k}", "LU1", "Completed", 17));
        }
        var m = MachineForecastCalculator.Fit(rows, null, new ForecastOptions { BacktestDays = 8 });
        Assert.True(m.Backtest.SegmentedError < m.Backtest.PooledError, $"{m.Backtest}");
        Assert.True(m.Segments[PatientCategory.Stereotactic].ExitRate > m.Segments[PatientCategory.Standard].ExitRate * 5);
        Assert.True(m.CourseDays(PatientCategory.Stereotactic) <= 4, $"stereo {m.Segments[PatientCategory.Stereotactic]} days {m.CourseDays(PatientCategory.Stereotactic)} pooled {m.PooledRate}");
        Assert.NotNull(m.Backtest.SegmentedError);
        Assert.True(m.Backtest.SegmentedError < m.Backtest.PooledError);
        Assert.Equal("Segmented", m.Method);
    }

    [Fact]
    public void Technique_maps_to_a_patient_category()
    {
        var o = new ForecastOptions();
        Assert.Equal(PatientCategory.Stereotactic, o.CategoryOfTechnique("SBRT"));
        Assert.Equal(PatientCategory.Tbi, o.CategoryOfTechnique("tbi"));
        Assert.Equal(PatientCategory.Standard, o.CategoryOfTechnique("IMRT"));
        o.TechniqueCategories["IMRT"] = PatientCategory.NonStandard;
        Assert.Equal(PatientCategory.NonStandard, o.CategoryOfTechnique("IMRT"));
    }

    [Fact]
    public void Suggestion_recommends_the_least_loaded_machine_per_group()
    {
        (int, string)[] machines = [(1, "LU1"), (2, "LU2"), (3, "LU3"), (10, "Flexitron")];
        var items = MachineForecastCalculator.Suggest(Model(), [], Calendar, machines, Wed, 2, PatientCategory.Standard);
        var lu1 = items.Single(i => i.Name == "LU1");
        var lu2 = items.Single(i => i.Name == "LU2");
        Assert.True(lu1.AverageUtilisation < lu2.AverageUtilisation);   // LU2's shift is shorter (7:00–7:45)
        Assert.True(lu1.IsRecommended);
        Assert.False(lu2.IsRecommended);
        Assert.False(items.Single(i => i.Name == "LU3").IsRecommended); // alone in its group
        Assert.Null(items.Single(i => i.Name == "Flexitron").AverageUtilisation);
    }

    [Fact]
    public void Suggestion_flags_a_challenging_start_and_finds_a_calmer_day()
    {
        (int, string)[] machines = [(2, "LU2")];
        var lu2 = MachineForecastCalculator.Suggest(Model(), [], Calendar, machines, Mon, 2, PatientCategory.Standard).Single();
        Assert.Equal(3, lu2.NewPatientsOnStart);                 // two booked + this one, limit 1
        Assert.True(lu2.IsChallengingStart);
        Assert.Equal(Tue, lu2.EarliestCalmStart);
    }

    [Fact]
    public void Forecast_balances_within_groups()
    {
        var dto = MachineForecastCalculator.Forecast(Model(), [], Calendar, Mon, Mon, 3, Options());
        Assert.Equal([Mon, Tue, Wed], dto.Days);
        var g1 = dto.Groups.Single(g => g.Name == "G1");
        Assert.Equal(["LU1", "LU2"], g1.Machines);
        Assert.NotNull(g1.MostLoaded);
        var flexi = dto.Groups.Single(g => g.Name == "Flexi");
        Assert.Null(flexi.MostLoaded);                           // no data → nothing to balance
        Assert.True(flexi.IsBalanced);
        Assert.All(dto.Cells.Where(c => c.Machine == "Flexitron"), c => Assert.False(c.HasData));
    }

    [Fact]
    public void Working_days_skip_weekends_and_holidays()
    {
        Assert.Equal([Mon, Tue, Wed], MachineForecastCalculator.WorkingDays(Calendar, new DateOnly(2026, 11, 28), 3));
        Assert.Equal(1, MachineForecastCalculator.WorkingDaysBetween(Calendar, new DateOnly(2026, 12, 23), new DateOnly(2026, 12, 28)));
        Assert.Equal(Thu, MachineForecastCalculator.WorkingDays(Calendar, Thu, 1)[0]);
    }

    [Fact]
    public void Export_machines_match_by_external_id_then_by_name()
    {
        var row = MachineDashboardCalculator.Parse([
            "AppointmentDateTime,ActivityStartDateTime,ActivityEndDateTime,ActivityNameENU,DimPatientID,PatientFirstName,AppointmentStatus,AppointmentStatus1,MachineId,ctrPrimaryOncologistSer",
            "11/30/2026 7:00:00 AM,,,2_Daily Treatment,1,A,Open,Open,TrueBeam_LU3,1",
        ]).Single();
        Assert.Equal("LU3", row.Machine);
        Assert.Equal("TrueBeam_LU3", row.MachineExternalId);

        // ExternalId wins, even over a machine whose name is the short id.
        var byId = MachineMatcher.Build([("LU3", null, true), ("Linac 3", "truebeam_lu3", true)]);
        Assert.Equal(new MachineMatcher.Match("Linac 3", MachineMatcher.ByExternalId), byId(row));

        // Without ExternalIds: by name, the active machine of two with the same name.
        var byName = MachineMatcher.Build([("LU3", null, false), ("LU3", null, true)]);
        Assert.Equal(new MachineMatcher.Match("LU3", MachineMatcher.ByName), byName(row));

        // A machine with an ExternalId isn't matched by its name; nothing matches → the full export id, never our LU3.
        var none = MachineMatcher.Build([("LU3", "Halcyon_A", true)]);
        Assert.Equal(new MachineMatcher.Match("TrueBeam_LU3", MachineMatcher.None), none(row));
    }

    [Fact]
    public void As_of_is_never_before_the_export()
    {
        var m = Model();
        Assert.Equal(Tue, m.ExportDate);
        Assert.Equal(Tue, m.AsOf(new DateOnly(2026, 9, 11)));
        Assert.Equal(Thu, m.AsOf(Thu));
    }
}
