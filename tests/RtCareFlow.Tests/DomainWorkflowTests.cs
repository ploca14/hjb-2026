using Microsoft.Extensions.Configuration;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Legacy;

namespace RtCareFlow.Tests;

/// <summary>Pure domain rules: calendar, R&amp;V date, Recalculate (no database).</summary>
public class DomainWorkflowTests
{
    private static readonly CzechWorkingCalendar Calendar = new();

    // Recalculate does not touch the database, so the service can be built without one.
    private static readonly WorkflowService Workflow = new(null!, null!, Calendar,
        new AppClock(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["App:Today"] = "2026-09-11" }).Build(), TimeProvider.System));

    [Theory]
    [InlineData("2026-09-14", "2026-09-11")] // Monday → Friday
    [InlineData("2026-09-29", "2026-09-25")] // Tuesday after St. Wenceslas (Mon 28. 9.)
    [InlineData("2026-04-07", "2026-04-02")] // Tuesday after Easter: Mon 6. 4. and Good Friday 3. 4. are holidays
    [InlineData("2026-12-28", "2026-12-23")] // after Christmas 24.–26. 12.
    [InlineData("2026-09-16", "2026-09-15")] // ordinary weekday
    public void Record_and_verify_date_is_the_previous_working_day(string start, string expected) =>
        Assert.Equal(DateOnly.Parse(expected), Calendar.PreviousWorkingDay(DateOnly.Parse(start)));

    [Fact]
    public void Adding_working_days_skips_weekends_and_holidays()
    {
        Assert.Equal(new DateOnly(2026, 9, 14), Calendar.AddWorkingDays(new DateOnly(2026, 9, 11), 1));
        Assert.Equal(new DateOnly(2026, 9, 30), Calendar.AddWorkingDays(new DateOnly(2026, 9, 25), 2)); // skips 28. 9.
        Assert.Equal(new DateOnly(2026, 9, 11), Calendar.AddWorkingDays(new DateOnly(2026, 9, 11), 0));
    }

    [Fact]
    public void Easter_is_computed_for_several_years()
    {
        Assert.Equal(new DateOnly(2026, 4, 5), CzechWorkingCalendar.EasterSunday(2026));
        Assert.Equal(new DateOnly(2027, 3, 28), CzechWorkingCalendar.EasterSunday(2027));
        Assert.True(CzechWorkingCalendar.IsPublicHoliday(new DateOnly(2027, 3, 26))); // Good Friday
    }

    private static Series NewSeries(DateOnly? contouring, DateOnly? start, params Course[] courses)
    {
        var series = new Series { Number = 1, ContouringDate = contouring, StartDate = start };
        foreach (var def in WorkflowSteps.Definitions.Where(d => d.Scope == StepScope.Series))
            series.Steps.Add(new WorkflowStepState { Step = def.Step, Status = StepStatus.Pending });
        foreach (var course in courses)
        {
            series.Courses.Add(course);
            series.Steps.Add(new WorkflowStepState { Step = WorkflowStep.Verification, Course = course, Status = StepStatus.Pending });
        }
        return series;
    }

    [Fact]
    public void Recalculate_opens_the_first_unfinished_step_and_derives_dates()
    {
        var imrt = new Technique { Name = "IMRT", PlanningDays = 5, RequiresVerification = true };
        var series = NewSeries(new DateOnly(2026, 9, 9), new DateOnly(2026, 9, 21), new Course { Number = 1, Technique = imrt });
        series.Steps.Single(s => s.Step == WorkflowStep.CtSimulation).Status = StepStatus.Done;
        series.Steps.Single(s => s.Step == WorkflowStep.DataDownload).Status = StepStatus.Done;

        Workflow.Recalculate(series);

        Assert.Equal(new DateOnly(2026, 9, 18), series.RecordAndVerifyDate);
        Assert.Equal(StepStatus.Open, series.Steps.Single(s => s.Step == WorkflowStep.Contouring).Status);
        Assert.Equal(StepStatus.Pending, series.Steps.Single(s => s.Step == WorkflowStep.Planning).Status);
        Assert.Equal(new DateOnly(2026, 9, 9), series.Steps.Single(s => s.Step == WorkflowStep.Contouring).DueDate);
        // Contouring 9. 9. + 5 working days = 16. 9. (before R&V 18. 9.)
        Assert.Equal(new DateOnly(2026, 9, 16), series.Steps.Single(s => s.Step == WorkflowStep.Planning).DueDate);
        Assert.Equal(new DateOnly(2026, 9, 18), series.Steps.Single(s => s.Step == WorkflowStep.Verification).DueDate);
        Assert.Equal(new DateOnly(2026, 9, 21), series.Steps.Single(s => s.Step == WorkflowStep.Start).DueDate);
    }

    [Fact]
    public void Planning_due_date_is_capped_by_the_rv_date()
    {
        var imrt = new Technique { Name = "IMRT", PlanningDays = 5, RequiresVerification = true };
        var series = NewSeries(new DateOnly(2026, 9, 9), new DateOnly(2026, 9, 14), new Course { Number = 1, Technique = imrt });

        Workflow.Recalculate(series);

        Assert.Equal(new DateOnly(2026, 9, 11), series.Steps.Single(s => s.Step == WorkflowStep.Planning).DueDate);
    }

    [Fact]
    public void Verification_is_not_applicable_for_a_technique_without_qa_and_open_together_otherwise()
    {
        var conformal = new Technique { Name = "3DCRT", PlanningDays = 3, RequiresVerification = false };
        var imrt = new Technique { Name = "IMRT", PlanningDays = 5, RequiresVerification = true };
        var c1 = new Course { Number = 1, Technique = conformal };
        var c2 = new Course { Number = 2, Technique = imrt };
        var c3 = new Course { Number = 3, Technique = imrt };
        var series = NewSeries(new DateOnly(2026, 9, 9), new DateOnly(2026, 9, 21), c1, c2, c3);
        foreach (var s in series.Steps.Where(s => s.Step is < WorkflowStep.Verification)) s.Status = StepStatus.Done;

        Workflow.Recalculate(series);

        Assert.Equal(StepStatus.NotApplicable, series.Steps.Single(s => s.Course == c1).Status);
        Assert.Equal(StepStatus.Open, series.Steps.Single(s => s.Course == c2).Status);
        Assert.Equal(StepStatus.Open, series.Steps.Single(s => s.Course == c3).Status);
        Assert.Equal(StepStatus.Pending, series.Steps.Single(s => s.Step == WorkflowStep.RecordAndVerify).Status);
    }

    [Fact]
    public void Removing_the_start_date_clears_the_rv_date()
    {
        var series = NewSeries(null, new DateOnly(2026, 9, 14));
        Workflow.Recalculate(series);
        Assert.NotNull(series.RecordAndVerifyDate);

        series.StartDate = null;
        Workflow.Recalculate(series);
        Assert.Null(series.RecordAndVerifyDate);
    }
}

/// <summary>Legacy code parsing and script splitting (no database).</summary>
public class LegacyScriptTests
{
    [Theory]
    [InlineData("C1", 1)]
    [InlineData(" c12 ", 12)]
    [InlineData("C02", 2)]
    [InlineData("C0", null)]
    [InlineData("C1.1", null)]
    [InlineData("série 1", null)]
    public void Parses_series_codes(string code, int? expected) => Assert.Equal(expected, LegacyImporter.ParseSeriesCode(code));

    [Fact]
    public void Parses_course_codes()
    {
        Assert.Equal((1, 2), LegacyImporter.ParseCourseCode("C1.2"));
        Assert.Equal((2, 1), LegacyImporter.ParseCourseCode("c2.1"));
        Assert.Null(LegacyImporter.ParseCourseCode("C1"));
        Assert.Null(LegacyImporter.ParseCourseCode("C1.0"));
        Assert.Null(LegacyImporter.ParseCourseCode("1.1"));
    }

    [Fact]
    public void Splits_on_go_and_moves_to_the_legacy_schema()
    {
        const string script = "-- header\r\nSET IDENTITY_INSERT dbo.Kurz ON;\r\nGO\r\n\r\nINSERT INTO [dbo].Kurz (KurzID) VALUES (1);\r\ngo\r\n-- only a comment\r\nGO\r\n";
        var batches = LegacyScripts.ToBatches(script);
        Assert.Equal(2, batches.Count);
        Assert.Contains("SET IDENTITY_INSERT legacy.Kurz ON", batches[0]);
        Assert.Equal("INSERT INTO legacy.Kurz (KurzID) VALUES (1);", batches[1]);
    }
}
