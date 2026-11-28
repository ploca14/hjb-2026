using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using RtCareFlow.App.Dashboard;
using RtCareFlow.App.Events;

namespace RtCareFlow.Tests;

/// <summary>Import → ARIA: /api/dashboard/patient-activity replaces the appointment export the LU dashboard reads.</summary>
[Collection("api")]
public class PatientActivityUploadApiTests(ApiFactory app)
{
    private const string Header =
        "AppointmentDateTime,ActivityStartDateTime,ActivityEndDateTime,ActivityNameENU1,DimPatientID,PatientFirstName,AppointmentStatus,AppointmentStatus1,MachineId,ctrPrimaryOncologistSer";
    private const string CsvEndpoint = "/api/v1/dashboard/patient-activities/csv";

    private static HttpRequestMessage CsvRequest(string csv, string? key = ApiFactory.AriaApiKey, string mediaType = "text/csv")
    {
        var request = new HttpRequestMessage(HttpMethod.Post, CsvEndpoint) { Content = new StringContent(csv, Encoding.UTF8, mediaType) };
        if (key is not null) request.Headers.Add("X-Api-Key", key);
        return request;
    }

    private static MultipartFormDataContent Form(string fileName, string text)
    {
        var file = new ByteArrayContent(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(text)).ToArray());
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        return new MultipartFormDataContent { { file, "file", fileName } };
    }

    private static async Task<string> ProblemTitle(HttpResponseMessage res, HttpStatusCode expected)
    {
        var body = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == expected, $"Expected {expected}, got {(int)res.StatusCode}: {body}");
        return JsonDocument.Parse(body).RootElement.GetProperty("title").GetString()!;
    }

    [Fact]
    public async Task Upload_replaces_the_dashboard_data_until_reset()
    {
        var fyzik = await app.LoginAsync("fyzik");
        await fyzik.DeleteAsync("/api/dashboard/patient-activity"); // start on the pack's data whatever ran before

        var before = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
        Assert.Equal(PatientActivityOrigin.Pack, before.Origin);
        Assert.Equal("PatientActivity.csv", before.FileName);

        // Days far from the pack's data, so the dashboard numbers can only come from this file.
        var csv = $"{Header}\r\n" +
                  "1/8/2030 7:00:00 AM,1/8/2030 7:01:00 AM,1/8/2030 7:11:00 AM,2_Daily Treatment,901,A,Completed,Completed,TrueBeam_LU1,1\r\n" +
                  "1/8/2030 8:00:00 AM,,,1_New Start,902,B,Open,Open,TrueBeam_LU1,1\r\n" +
                  "nevim,,,2_Daily Treatment,903,C,Open,Open,TrueBeam_LU1,1\r\n";
        var upload = await ApiFactory.Read<PatientActivityImportDto>(
            await fyzik.PostAsync("/api/dashboard/patient-activity", Form("aria-leden.csv", csv)));
        Assert.Equal((PatientActivityImportAction.Upload, "aria-leden.csv", 2, 1), (upload.Action, upload.FileName, upload.Rows, upload.Skipped));
        Assert.Equal((new DateOnly(2030, 1, 8), new DateOnly(2030, 1, 8)), (upload.FirstDay, upload.LastDay));
        Assert.False(string.IsNullOrEmpty(upload.By));

        var source = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
        Assert.Equal((PatientActivityOrigin.Upload, "aria-leden.csv", 2), (source.Origin, source.FileName, source.Rows));
        Assert.Equal(upload.Id, source.History[0].Id);
        Assert.Equal(upload.By, source.UploadedBy);

        // The dashboard computes from the upload at once, activity column "ActivityNameENU1" included.
        var day = await ApiFactory.Read<MachineDashboardDto>(await fyzik.GetAsync("/api/dashboard/machines?date=2030-01-08"));
        var cells = day.Cells.Where(c => c.Day == new DateOnly(2030, 1, 8)).ToList();
        Assert.Equal((2, 1), (cells.Sum(c => c.TreatedPatients), cells.Sum(c => c.NewSetups)));

        var events = await app.EventsAsync(q => q.Where(e => e.Type == EventTypes.PatientActivityImported && e.Id == upload.Id));
        Assert.Equal(app.Ids.Fyzik, Assert.Single(events).UserId);
        Assert.DoesNotContain("901", events[0].Payload); // counts and dates only

        // Back to the pack's data; a second reset has nothing to undo.
        var reset = await ApiFactory.Read<PatientActivityImportDto>(await fyzik.DeleteAsync("/api/dashboard/patient-activity"));
        Assert.Equal(PatientActivityImportAction.Reset, reset.Action);
        var after = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
        Assert.Equal((PatientActivityOrigin.Pack, before.Rows), (after.Origin, after.Rows));
        Assert.Equal([PatientActivityImportAction.Reset, PatientActivityImportAction.Upload], after.History.Take(2).Select(h => h.Action));
        Assert.Contains("ze zadání", await ProblemTitle(await fyzik.DeleteAsync("/api/dashboard/patient-activity"), HttpStatusCode.Conflict));
    }

    [Fact]
    public async Task Wrong_files_are_refused_and_the_data_stays()
    {
        var fyzik = await app.LoginAsync("fyzik");
        var before = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));

        var ct = await ProblemTitle(await fyzik.PostAsync("/api/dashboard/patient-activity",
            Form("ct.csv", "PatientId;LastName;FirstName;CourseId;CtSimDate\r\n8611156316;Nová;Jana;C1.1;17.09.2026\r\n")), HttpStatusCode.BadRequest);
        Assert.Contains("záložce CT simulace", ct);
        Assert.Contains(".csv", await ProblemTitle(await fyzik.PostAsync("/api/dashboard/patient-activity", Form("x.txt", Header)), HttpStatusCode.BadRequest));

        // And the other way round: an ARIA export dropped on the CT upload points to the ARIA tab.
        var aria = await ProblemTitle(await fyzik.PostAsync("/api/intake/upload",
            Form("PatientActivity.csv", $"{Header}\r\n1/8/2030 7:00:00 AM,,,2_Daily Treatment,901,A,Open,Open,TrueBeam_LU1,1\r\n")), HttpStatusCode.BadRequest);
        Assert.Contains("záložce ARIA", aria);

        var after = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
        Assert.Equal((before.Origin, before.Rows), (after.Origin, after.Rows));
    }

    [Fact]
    public async Task Only_intake_confirm_may_replace_the_data()
    {
        var lekar = await app.LoginAsync("lekar"); // intake.read, not intake.confirm
        Assert.Equal(HttpStatusCode.OK, (await lekar.GetAsync("/api/dashboard/patient-activity")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,
            (await lekar.PostAsync("/api/dashboard/patient-activity", Form("a.csv", Header))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await lekar.DeleteAsync("/api/dashboard/patient-activity")).StatusCode);
    }

    [Fact]
    public async Task Aria_can_replace_the_export_with_a_csv_and_invalid_uploads_leave_it_active()
    {
        using var aria = app.CreateClient();
        using var fyzik = await app.LoginAsync("fyzik");
        var csv = $"\uFEFF{Header}\r\n" +
                  "1/8/2030 7:00:00 AM,,,2_Daily Treatment,DEMO-ARIA-1,Sample,Completed,Completed,TrueBeam_LU1,1\r\n" +
                  "1/8/2030 8:00:00 AM,,,1_New Start,DEMO-ARIA-2,Sample,Open,Open,TrueBeam_LU1,1\r\n" +
                  "unreadable,,,2_Daily Treatment,DEMO-ARIA-3,Sample,Open,Open,TrueBeam_LU1,1\r\n";
        using var request = CsvRequest(csv);
        var upload = await ApiFactory.Read<PatientActivityImportDto>(await aria.SendAsync(request), HttpStatusCode.Accepted);
        try
        {
            var date = new DateOnly(2030, 1, 8);
            Assert.Equal((2, 1, "system:aria", date, date), (upload.Rows, upload.Skipped, upload.By, upload.FirstDay, upload.LastDay));

            var record = Assert.Single(await app.EventsAsync(q => q.Where(e => e.Id == upload.Id)));
            Assert.Equal(EventTypes.PatientActivityImported, record.Type);
            Assert.Null(record.UserId);
            Assert.DoesNotContain("DEMO-ARIA-", record.Payload);

            using var invalid = CsvRequest("invalid,header\n");
            Assert.Equal(HttpStatusCode.BadRequest, (await aria.SendAsync(invalid)).StatusCode);
            var source = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
            Assert.Equal(upload.Id, source.History[0].Id);

            using var retry = CsvRequest(csv);
            Assert.Equal(HttpStatusCode.Accepted, (await aria.SendAsync(retry)).StatusCode);
            var dashboard = await ApiFactory.Read<MachineDashboardDto>(await fyzik.GetAsync("/api/dashboard/machines?date=2030-01-08"));
            var cell = Assert.Single(dashboard.Cells, c => c.Day == date && c.Machine == "LU1");
            Assert.Equal((2, 1), (cell.TreatedPatients, cell.NewSetups));
            var current = await ApiFactory.Read<PatientActivitySourceDto>(await fyzik.GetAsync("/api/dashboard/patient-activity"));
            Assert.Equal(2, current.Rows);
        }
        finally
        {
            await fyzik.DeleteAsync("/api/dashboard/patient-activity");
        }
    }

    [Fact]
    public async Task Aria_csv_requires_an_api_key_and_the_csv_media_type_and_enforces_the_size_limit()
    {
        using var aria = app.CreateClient();
        using var missingKey = CsvRequest(Header, key: null);
        using var wrongKey = CsvRequest(Header, key: "wrong-key");
        using var wrongMedia = CsvRequest(Header, mediaType: "application/json");
        using var tooLarge = CsvRequest(Header);
        tooLarge.Content!.Headers.ContentLength = PatientActivityCsv.MaxUploadBytes + 1;

        Assert.Equal(HttpStatusCode.Unauthorized, (await aria.SendAsync(missingKey)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await aria.SendAsync(wrongKey)).StatusCode);
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, (await aria.SendAsync(wrongMedia)).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await aria.SendAsync(tooLarge)).StatusCode);
    }
}
