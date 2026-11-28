using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Events;
using RtCareFlow.App.Intake;

namespace RtCareFlow.Tests;

/// <summary>POST /api/intake/upload: a user uploads a CSV batch on the Import page (same format as the intake folder).</summary>
[Collection("api")]
public class IntakeUploadApiTests(ApiFactory app)
{
    private const string Header = "PatientId,LastName,FirstName,CourseId,CtSimDate";

    private static MultipartFormDataContent Form(string fileName, byte[] bytes)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        return new MultipartFormDataContent { { file, "file", fileName } };
    }

    private static MultipartFormDataContent Form(string fileName, string text, bool bom = false) =>
        Form(fileName, (bom ? Encoding.UTF8.GetPreamble() : []).Concat(Encoding.UTF8.GetBytes(text)).ToArray());

    private static async Task<string> ProblemTitle(HttpResponseMessage res, HttpStatusCode expected)
    {
        var body = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == expected, $"Expected {expected}, got {(int)res.StatusCode}: {body}");
        return JsonDocument.Parse(body).RootElement.GetProperty("title").GetString()!;
    }

    private static string Unique(string name) => $"{name}-{Guid.NewGuid():N}"[..30] + ".csv";

    [Fact]
    public async Task Upload_queues_valid_rows_reports_rejected_ones_and_is_idempotent()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var (a, b) = (ApiFactory.NewBirthNumber(), ApiFactory.NewBirthNumber());
        var fileName = Unique("ct-rucne");
        var csv = $"{Header}\r\n{a},Testová,Alena,C1.1,17.09.2026\r\n{b},Zkušební,Petr,C2.1,18.09.2026\r\n12ab,,Jan,C2,zítra\r\n";

        var first = await ApiFactory.Read<IntakeUploadResultDto>(await fyzik.PostAsync("/api/intake/upload", Form(fileName, csv, bom: true)));

        Assert.Equal((2, 0, 1), (first.RowsQueued, first.RowsDuplicate, first.RowsRejected));
        var rejected = Assert.Single(first.Rows);
        Assert.Equal((4, IntakeCsvRowOutcome.Rejected), (rejected.Line, rejected.Outcome));
        Assert.Contains("Rodné číslo musí mít 9–10 číslic.", rejected.Errors);
        Assert.DoesNotContain(rejected.Errors, e => e.Contains("12ab")); // reasons never echo the values

        var batch = first.Batch;
        Assert.Equal((fileName, IntakeSource.Upload, 3, 2), (batch.FileName, batch.Source, batch.RowsRead, batch.RowsAccepted));
        Assert.Equal(IntakeBatchStatus.Failed, batch.Status); // same rule as the folder: any bad row marks the batch
        Assert.Contains("Řádek 4", batch.Error);
        Assert.False(string.IsNullOrEmpty(batch.UploadedByName));

        // The rows wait in the queue like any other intake, tagged as an upload.
        var pending = await ApiFactory.Read<List<IntakeRecordDto>>(await fyzik.GetAsync("/api/intake?status=Pending"));
        var queued = pending.Where(r => r.BatchId == batch.Id).ToList();
        Assert.Equal(2, queued.Count);
        Assert.All(queued, r => Assert.Equal((IntakeSource.Upload, "csv-upload", fileName), (r.Source, r.SourceSystem, r.RequestId)));
        Assert.Equal(IntakeProposal.NewPatientAndSeries, queued.Single(r => r.BirthNumber == a).Proposal);

        // The batch list shows who uploaded it; the received events name the user, not system:intake.
        var batches = await ApiFactory.Read<List<IntakeBatchDto>>(await fyzik.GetAsync("/api/intake/batches"));
        Assert.Equal(batch.UploadedByName, batches.Single(x => x.Id == batch.Id).UploadedByName);
        var ids = queued.Select(r => r.Id).ToList();
        var events = await app.EventsAsync(q => q.Where(e => e.Type == EventTypes.IntakeReceived && e.EntityType == nameof(IntakeRecord) && ids.Contains(e.EntityId)));
        Assert.Equal(2, events.Count);
        Assert.All(events, e => Assert.Equal(app.Ids.Fyzik, e.UserId));

        // Uploading the same file again queues nothing twice.
        var again = await ApiFactory.Read<IntakeUploadResultDto>(await fyzik.PostAsync("/api/intake/upload", Form(fileName, csv)));
        Assert.Equal((0, 2, 1), (again.RowsQueued, again.RowsDuplicate, again.RowsRejected));
        Assert.Equal(ids.Order(), again.Rows.Where(r => r.Outcome == IntakeCsvRowOutcome.Duplicate).Select(r => r.IntakeId!.Value).Order());
        Assert.Equal(2, await app.DbAsync(db => db.IntakeRecords.CountAsync(r => r.BirthNumber == a || r.BirthNumber == b)));

        // An uploaded batch can't be retried from failed/ (the file was never stored there).
        Assert.Contains("nahrajte", await ProblemTitle(await fyzik.PostAsync($"/api/intake/batches/{batch.Id}/retry", null), HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Semicolon_file_like_the_packs_samples_is_queued()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var (a, b) = (ApiFactory.NewBirthNumber(), ApiFactory.NewBirthNumber());
        var fileName = Unique("strednik");
        // The pack's format (5. pacienti z externich systemu/*.csv): ';', dd.MM.yyyy, no BOM; plus a short row.
        var csv = $"PatientId;LastName;FirstName;CourseId;CtSimDate\n{a};Kowalski;Zdeněk;C2.1;17.09.2026\n{b};Molnár;Ludmila;C1.1;17.09.2026\n{b};Molnár\n";

        var result = await ApiFactory.Read<IntakeUploadResultDto>(await fyzik.PostAsync("/api/intake/upload", Form(fileName, csv)));

        Assert.Equal((2, 0, 1), (result.RowsQueued, result.RowsDuplicate, result.RowsRejected));
        Assert.Equal(["Řádek nemá 5 sloupců oddělených středníkem."], Assert.Single(result.Rows).Errors);
        var queued = await app.DbAsync(db => db.IntakeRecords.Where(r => r.BatchId == result.Batch.Id).OrderBy(r => r.Id).ToListAsync());
        Assert.Equal([(a, "Kowalski", "Zdeněk", "C2.1"), (b, "Molnár", "Ludmila", "C1.1")],
            queued.Select(r => (r.BirthNumber, r.LastName, r.FirstName, r.CourseCode)));
        Assert.All(queued, r => Assert.Equal(new DateOnly(2026, 9, 17), r.CtSimulationDate));
    }

    [Theory]
    [InlineData("PatientId,LastName,FirstName,CourseId\n9900000001,Test,Pacient,C1.1\n", "chybí sloupec CtSimDate")]
    [InlineData("", "prázdný")]
    [InlineData("PatientId,LastName,FirstName,CourseId,CtSimDate\n\n", "žádné řádky")]
    public async Task Unreadable_files_get_a_czech_400(string csv, string expected)
    {
        var admin = await app.LoginAsync("admin");
        Assert.Contains(expected, await ProblemTitle(await admin.PostAsync("/api/intake/upload", Form("vadny.csv", csv)), HttpStatusCode.BadRequest));
    }

    [Fact]
    public async Task Non_utf8_and_non_csv_files_are_refused()
    {
        var admin = await app.LoginAsync("admin");
        var cp1250 = Encoding.UTF8.GetBytes(Header + "\n9900000001,Nov").Concat(new byte[] { 0xE1, 0x6B }).Concat(Encoding.UTF8.GetBytes(",Jan,C1.1,17.09.2026\n")).ToArray();
        Assert.Contains("UTF-8", await ProblemTitle(await admin.PostAsync("/api/intake/upload", Form("excel.csv", cp1250)), HttpStatusCode.BadRequest));
        Assert.Contains(".csv", await ProblemTitle(await admin.PostAsync("/api/intake/upload", Form("data.xlsx", Header)), HttpStatusCode.BadRequest));
    }

    [Fact]
    public async Task Oversized_file_is_refused()
    {
        var admin = await app.LoginAsync("admin");
        var row = $"\n{ApiFactory.NewBirthNumber()},Testová,Alena,C1.1,17.09.2026";
        var big = new StringBuilder(Header);
        while (big.Length <= IntakeCsv.MaxUploadBytes) big.Append(row);
        var fileName = Unique("velky");

        Assert.Contains(IntakeCsv.MaxUploadLabel, await ProblemTitle(await admin.PostAsync("/api/intake/upload", Form(fileName, big.ToString())), HttpStatusCode.BadRequest));
        Assert.False(await app.DbAsync(db => db.IntakeBatches.AnyAsync(x => x.FileName == fileName)));
    }

    [Fact]
    public async Task Upload_needs_intake_confirm()
    {
        var csv = $"{Header}\n{ApiFactory.NewBirthNumber()},Test,Pacient,C1.1,17.09.2026\n";
        Assert.Equal(HttpStatusCode.Unauthorized, (await app.CreateClient().PostAsync("/api/intake/upload", Form("a.csv", csv))).StatusCode);
        // lekar has intake.read (sees the queue) but not intake.confirm.
        var lekar = await app.LoginAsync("lekar");
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.PostAsync("/api/intake/upload", Form("a.csv", csv))).StatusCode);
        var none = await app.NoPermissionClientAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await none.PostAsync("/api/intake/upload", Form("a.csv", csv))).StatusCode);
    }
}
