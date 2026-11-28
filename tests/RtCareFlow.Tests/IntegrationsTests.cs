using System.Net;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using RtCareFlow.App.Domain;
using RtCareFlow.App.Integrations;
using RtCareFlow.App.Integrations.Aria;

namespace RtCareFlow.Tests;

public class IntegrationsTests
{
    [Fact]
    public void Update_doctor_request_matches_aria_access_json()
    {
        var json = AriaJson.Serialize(AriaJson.UpdateDoctorAssignedToPatient("RT-CareFlow", "c", "DR017", true, true, "8611156316"));
        Assert.StartsWith("{\"__type\":\"UpdateDoctorAssignedToPatientRequest:http:\\/\\/services.varian.com\\/AriaWebConnect\\/Link\"", json);
        var node = JsonNode.Parse(json)!.AsObject();
        Assert.Null(node["Attributes"]);
        Assert.Null(node["TimeStamp"]);
        Assert.Equal("DR017", node["DoctorId"]!["Value"]!.GetValue<string>());
        Assert.Equal("8611156316", node["PatientId"]!["Value"]!.GetValue<string>());
        Assert.False(node["IsTimeStampCheckRequired"]!["Value"]!.GetValue<bool>());
        Assert.True(node["IsOncologist"]!["Value"]!.GetValue<bool>());
    }

    [Theory]
    [InlineData("Novák Jan", ", worker Novák Jan")]
    [InlineData("  ", "")]
    public async Task Aria_assignment_comment_includes_the_worker_name_when_available(string name, string expectedSuffix)
    {
        var actionAt = new DateTime(2026, 9, 17, 8, 15, 0, DateTimeKind.Utc);
        var notice = new AssignmentNotice("Contouring", new AssignmentPatient("9999990001", "Test", "Patient"),
            new AssignmentSeries(123, "C2"), ["C2.1"], new AssignmentWorker(17, "DR017", name, "Physician"), actionAt, 4711);
        var message = new OutboxMessage { Channel = OutboxChannel.AriaApi, Payload = OutboxJson.Serialize(notice) };
        using var handler = new AriaRequestCapture();
        using var http = new HttpClient(handler);
        var options = Options.Create(new AriaOptions());
        var dispatcher = new OutboxDispatcher(new AriaHttpGateway(http, options), new AriaBatchFileWriter(options),
            new SmtpEmailSender(Options.Create(new SmtpOptions())));

        await dispatcher.DispatchAsync(message, actionAt.AddSeconds(2), CancellationToken.None);

        var body = Assert.IsType<JsonObject>(handler.Body);
        Assert.Equal("DR017", AriaJson.Unwrap(body["DoctorId"])!.GetValue<string>());
        Assert.Equal("RT-CareFlow Contouring C2/C2.1 at 2026-09-17T08:15:00Z, sent 2026-09-17T08:15:02Z" + expectedSuffix,
            AriaJson.Unwrap(body["Comment"])!.GetValue<string>());
    }

    [Fact]
    public void Machine_change_text_covers_move_set_clear_no_actor_and_long_reason()
    {
        Assert.Equal("Kurz C1.1 přesunut z LU1 na LU3. Změnil(a) Nová Eva. Důvod: porucha",
            WorkflowNotifier.MachineChangeText("C1.1", "LU1", "LU3", "Nová Eva", " porucha "));
        Assert.Equal("Kurz C1.2 má nově přístroj LU2.", WorkflowNotifier.MachineChangeText("C1.2", null, "LU2", null, " "));
        Assert.Equal("Kurz C1.2 už nemá přístroj (byl LU2).", WorkflowNotifier.MachineChangeText("C1.2", "LU2", null, "", null));
        var text = WorkflowNotifier.MachineChangeText("C1.1", "LU1", "LU3", null, new string('x', 2000));
        Assert.EndsWith(new string('x', WorkflowNotifier.MaxReasonInText) + "…", text);
        Assert.True(text.Length < 1000); // Notification.Body is nvarchar(1000)
    }

    [Fact]
    public void Backoff_doubles_caps_and_ends_dead()
    {
        var o = new OutboxOptions();
        Assert.Equal(TimeSpan.FromSeconds(10), OutboxBackoff.Delay(1, o));
        Assert.Equal(TimeSpan.FromSeconds(40), OutboxBackoff.Delay(3, o));
        Assert.Equal(TimeSpan.FromMinutes(5), OutboxBackoff.Delay(9, o));

        var m = new OutboxMessage { Status = OutboxStatus.Pending };
        var now = new DateTime(2026, 9, 17, 8, 0, 0, DateTimeKind.Utc);
        OutboxBackoff.Fail(m, "boom", now, o);
        Assert.Equal(OutboxStatus.Failed, m.Status);
        Assert.Equal(1, m.Attempts);
        Assert.Equal(now.AddSeconds(10), m.NextAttemptAt);
        for (var i = 0; i < 9; i++) OutboxBackoff.Fail(m, "boom", now, o);
        Assert.Equal(OutboxStatus.Dead, m.Status);
        Assert.Null(m.NextAttemptAt);
    }

    [Fact]
    public void Assignment_notice_payload_uses_contract_field_names()
    {
        var n = new AssignmentNotice("Contouring", new AssignmentPatient("8611156316", "Bondarenko", "Jitka"), new AssignmentSeries(123, "C2"),
            ["C2.1"], new AssignmentWorker(17, "DR017", "Novák Jan", "Physician"), new DateTime(2026, 9, 17, 8, 15, 0, DateTimeKind.Utc), 4711);
        var json = JsonNode.Parse(OutboxJson.Serialize(n))!.AsObject();
        Assert.Equal("Contouring", json["action"]!.GetValue<string>());
        Assert.Equal("8611156316", json["patient"]!["birthNumber"]!.GetValue<string>());
        Assert.Equal("C2", json["series"]!["code"]!.GetValue<string>());
        Assert.Equal("DR017", json["worker"]!["externalId"]!.GetValue<string>());
        Assert.Equal(4711, json["eventId"]!.GetValue<long>());
        Assert.Equal("2026-09-17T08:15:00Z", json["actionAt"]!.GetValue<string>());
    }

    [Fact]
    public void Doctor_id_falls_back_to_user_id()
    {
        Assert.Equal("RTCF17", OutboxDispatcher.DoctorId(new AssignmentWorker(17, null, "x", "Physician")));
        Assert.Equal("DR017", OutboxDispatcher.DoctorId(new AssignmentWorker(17, " DR017 ", "x", "Physician")));
    }

    [Fact]
    public async Task Batch_file_has_contract_header_and_sent_at()
    {
        var folder = Path.Combine(Path.GetTempPath(), "rtcf-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var writer = new AriaBatchFileWriter(Microsoft.Extensions.Options.Options.Create(new AriaOptions { BatchFolder = folder }));
            var n = new AssignmentNotice("Planning", new AssignmentPatient("8611156316", "Bondarenko", "Jitka"), new AssignmentSeries(1, "C2"),
                ["C2.1", "C2.2"], new AssignmentWorker(5, null, "Fyzik Demo", "MedicalPhysicist"), new DateTime(2026, 9, 17, 8, 0, 0, DateTimeKind.Utc), 9);
            var path = await writer.WriteAsync(n, 42, new DateTime(2026, 9, 17, 8, 0, 3, DateTimeKind.Utc));
            Assert.Equal("rtcf-assignment-20260917080003-42.csv", Path.GetFileName(path));
            var lines = await File.ReadAllLinesAsync(path);
            Assert.Equal(AriaBatchFileWriter.Header, lines[0]);
            Assert.Equal("Planning;8611156316;Bondarenko;Jitka;C2;C2.1,C2.2;RTCF5;Fyzik Demo;MedicalPhysicist;2026-09-17T08:00:00Z;2026-09-17T08:00:03Z", lines[1]);
        }
        finally
        {
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
        }
    }

    [Fact]
    public void Email_address_falls_back_to_username()
    {
        Assert.Equal("lekar@rtcareflow.local", WorkflowNotifier.EmailAddress(new User { Id = 3, UserName = "lekar" }));
        Assert.Equal("user9@rtcareflow.local", WorkflowNotifier.EmailAddress(new User { Id = 9 }));
        Assert.Equal("a@b.cz", WorkflowNotifier.EmailAddress(new User { Id = 9, Email = "a@b.cz" }));
    }

    private sealed class AriaRequestCapture : HttpMessageHandler
    {
        public JsonNode? Body { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/" + AriaJson.ProcessPath, request.RequestUri?.AbsolutePath);
            Body = JsonNode.Parse(await request.Content!.ReadAsStringAsync(ct));
            return new(HttpStatusCode.OK) { Content = new StringContent("{}") };
        }
    }
}
