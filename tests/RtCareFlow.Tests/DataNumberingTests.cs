using Microsoft.Extensions.DependencyInjection;
using RtCareFlow.App.Data;
using RtCareFlow.App.Domain;

namespace RtCareFlow.Tests;

/// <summary>Series/course numbering: default = next free number, override = any unused number ≥ 1.</summary>
[Collection(DataDatabaseCollection.Name)]
public class DataNumberingTests(DataTestDatabase database)
{
    private static async Task<int> NewPatientAsync(AppDbContext db)
    {
        var patient = new Patient
        {
            BirthNumber = Random.Shared.NextInt64(1_000_000_000, 9_999_999_999).ToString(),
            LastName = "Test", FirstName = "Numbering", CreatedAt = DateTime.UtcNow,
        };
        db.Patients.Add(patient);
        await db.SaveChangesAsync();
        return patient.Id;
    }

    [Fact]
    public async Task Series_number_defaults_to_next_free_and_allows_a_higher_override()
    {
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var workflow = scope.ServiceProvider.GetRequiredService<IWorkflowService>();
        var patientId = await NewPatientAsync(db);

        Assert.Equal(1, (await workflow.CreateSeriesAsync(patientId, new NewSeries(null, null, null, null, null))).Number);
        Assert.Equal(2, (await workflow.CreateSeriesAsync(patientId, new NewSeries(null, null, null, null, null))).Number);
        Assert.Equal(5, (await workflow.CreateSeriesAsync(patientId, new NewSeries(5, null, null, null, null))).Number);
        Assert.Equal(6, await workflow.NextSeriesNumberAsync(patientId));

        var taken = await Assert.ThrowsAsync<DomainException>(() => workflow.CreateSeriesAsync(patientId, new NewSeries(2, null, null, null, null)));
        Assert.Equal("NumberTaken", taken.Code);
        var invalid = await Assert.ThrowsAsync<DomainException>(() => workflow.CreateSeriesAsync(patientId, new NewSeries(0, null, null, null, null)));
        Assert.Equal("InvalidNumber", invalid.Code);
    }

    [Fact]
    public async Task Series_may_start_above_one()
    {
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var workflow = scope.ServiceProvider.GetRequiredService<IWorkflowService>();
        var patientId = await NewPatientAsync(db);

        Assert.Equal(3, (await workflow.CreateSeriesAsync(patientId, new NewSeries(3, null, null, null, null))).Number);
        // A lower unused number is allowed too (no gap check).
        Assert.Equal(1, (await workflow.CreateSeriesAsync(patientId, new NewSeries(1, null, null, null, null))).Number);
        Assert.Equal(4, await workflow.NextSeriesNumberAsync(patientId));
    }

    [Fact]
    public async Task Course_number_defaults_to_next_free_and_rejects_a_used_number()
    {
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var workflow = scope.ServiceProvider.GetRequiredService<IWorkflowService>();
        var series = await workflow.CreateSeriesAsync(await NewPatientAsync(db), new NewSeries(null, new DateOnly(2026, 9, 7), null, null, null));

        Assert.Equal(2, (await workflow.AddCourseAsync(series.Id, new NewCourse(2, null, null, null, null))).Number); // e.g. C1.2 first
        Assert.Equal(3, (await workflow.AddCourseAsync(series.Id, new NewCourse(null, null, null, null, null))).Number);
        var taken = await Assert.ThrowsAsync<DomainException>(() => workflow.AddCourseAsync(series.Id, new NewCourse(3, null, null, null, null)));
        Assert.Equal("NumberTaken", taken.Code);
    }

    [Fact]
    public async Task New_series_with_a_ct_date_opens_data_download_and_derives_the_rv_date()
    {
        await using var scope = database.Scope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var workflow = scope.ServiceProvider.GetRequiredService<IWorkflowService>();

        // Start Tuesday 29. 9. 2026 → Monday 28. 9. is a holiday → R&V Friday 25. 9.
        var series = await workflow.CreateSeriesAsync(await NewPatientAsync(db),
            new NewSeries(null, new DateOnly(2026, 9, 18), new DateOnly(2026, 9, 21), new DateOnly(2026, 9, 29), null));

        Assert.Equal(new DateOnly(2026, 9, 25), series.RecordAndVerifyDate);
        Assert.Equal(StepStatus.Done, series.Steps.Single(s => s.Step == WorkflowStep.CtSimulation).Status);
        var download = series.Steps.Single(s => s.Step == WorkflowStep.DataDownload);
        Assert.Equal(StepStatus.Open, download.Status);
        Assert.Equal(new DateOnly(2026, 9, 21), download.DueDate); // Friday CT + 1 working day = Monday
        Assert.Equal(StepStatus.Pending, series.Steps.Single(s => s.Step == WorkflowStep.Contouring).Status);
    }
}
