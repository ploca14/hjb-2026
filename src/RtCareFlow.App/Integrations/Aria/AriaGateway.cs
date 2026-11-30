using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;

namespace RtCareFlow.App.Integrations.Aria;

/// <summary>A failed ARIA call. Message is ARIA's own error text (no patient data added by us).</summary>
public sealed class AriaException(string message) : Exception(message);

public sealed record AriaAssignedDoctor(string? DoctorId, bool? IsOncologist, bool? IsPrimary, string? Comment, string? TimeStamp);

/// <summary>Varian ARIA Access REST gateway (JSON: "__type", {"Value": …} wrappers, ApiKey + Basic auth).</summary>
public interface IAriaGateway
{
    Task UpdateDoctorAssignedToPatientAsync(string patientId, string doctorId, bool isOncologist, bool isPrimary, string comment,
        CancellationToken ct = default);

    Task<IReadOnlyList<AriaAssignedDoctor>> GetDoctorsAssignedToPatientAsync(string patientId, bool isOncologist, CancellationToken ct = default);
}

public static class AriaJson
{
    public const string LinkNamespace = "http://services.varian.com/AriaWebConnect/Link";
    public const string ProcessPath = "Gateway/Service.svc/interop/rest/Process";

    public static JsonObject V(object? value) => new() { ["Value"] = JsonValue.Create(value) };

    public static string Type(string requestName) => $"{requestName}:{LinkNamespace}";

    /// <summary>Serialises like the WCF gateway does ("http:\/\/…" in __type).</summary>
    public static string Serialize(JsonObject obj) =>
        obj.ToJsonString().Replace(LinkNamespace, LinkNamespace.Replace("/", "\\/"));

    public static JsonObject UpdateDoctorAssignedToPatient(string areaName, string comment, string doctorId, bool isOncologist,
        bool isPrimary, string patientId) => new()
    {
        ["__type"] = Type("UpdateDoctorAssignedToPatientRequest"),
        ["Attributes"] = null,
        ["AreaName"] = V(areaName),
        ["Comment"] = V(comment),
        ["DoctorId"] = V(doctorId),
        ["IsOncologist"] = V(isOncologist),
        ["IsPrimary"] = V(isPrimary),
        ["IsTimeStampCheckRequired"] = V(false),
        ["PatientId"] = V(patientId),
        ["TimeStamp"] = null,
    };

    /// <summary>Reads {"Value": x} or a bare value.</summary>
    public static JsonNode? Unwrap(JsonNode? node) => node is JsonObject o && o.ContainsKey("Value") ? o["Value"] : node;
}

public sealed class AriaHttpGateway(HttpClient http, IOptions<AriaOptions> options) : IAriaGateway
{
    public async Task UpdateDoctorAssignedToPatientAsync(string patientId, string doctorId, bool isOncologist, bool isPrimary,
        string comment, CancellationToken ct = default)
    {
        var body = AriaJson.UpdateDoctorAssignedToPatient(options.Value.AreaName, comment, doctorId, isOncologist, isPrimary, patientId);
        await SendAsync(body, ct);
    }

    public async Task<IReadOnlyList<AriaAssignedDoctor>> GetDoctorsAssignedToPatientAsync(string patientId, bool isOncologist,
        CancellationToken ct = default)
    {
        var body = new JsonObject
        {
            ["__type"] = AriaJson.Type("GetDoctorsAssignedToPatientRequest"),
            ["Attributes"] = null,
            ["IsOncologist"] = AriaJson.V(isOncologist),
            ["PatientId"] = AriaJson.V(patientId),
        };
        var response = await SendAsync(body, ct);
        var list = new List<AriaAssignedDoctor>();
        if (response?["AssignedDoctors"] is JsonArray arr)
        {
            foreach (var d in arr.OfType<JsonObject>())
            {
                list.Add(new AriaAssignedDoctor(
                    AriaJson.Unwrap(d["DoctorId"])?.GetValue<string>(),
                    AriaJson.Unwrap(d["IsOncologist"])?.GetValue<bool>(),
                    AriaJson.Unwrap(d["IsPrimary"])?.GetValue<bool>(),
                    AriaJson.Unwrap(d["Comment"])?.GetValue<string>(),
                    AriaJson.Unwrap(d["TimeStamp"])?.GetValue<string>()));
            }
        }
        return list;
    }

    private async Task<JsonObject?> SendAsync(JsonObject body, CancellationToken ct)
    {
        var o = options.Value;
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(new Uri(o.BaseUrl.TrimEnd('/') + "/"), AriaJson.ProcessPath));
        request.Headers.Add("ApiKey", o.ApiKey);
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic",
            Convert.ToBase64String(Encoding.UTF8.GetBytes($"{o.UserName}:{o.Password}")));
        request.Content = new StringContent(AriaJson.Serialize(body), Encoding.UTF8, "application/json");

        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, ct);
        }
        catch (HttpRequestException ex)
        {
            // The TLS cause (e.g. an untrusted certificate chain) is in the inner exception, not in "see inner exception".
            throw new AriaException($"ARIA nedostupná: {ex.Message}{(ex.InnerException is { } inner ? $" → {inner.Message}" : "")}");
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new AriaException("ARIA neodpověděla včas (timeout).");
        }

        using (response)
        {
            var text = await response.Content.ReadAsStringAsync(ct);
            JsonObject? json = null;
            try { json = JsonNode.Parse(text) as JsonObject; } catch (JsonException) { }

            var type = json?["__type"]?.GetValue<string>() ?? "";
            var isError = !response.IsSuccessStatusCode || type.StartsWith("ApplicationError", StringComparison.Ordinal)
                || type.StartsWith("GatewayError", StringComparison.Ordinal) || type.StartsWith("Error", StringComparison.Ordinal);
            if (isError)
            {
                var message = json?["Message"]?.GetValue<string>();
                throw new AriaException($"ARIA {(int)response.StatusCode}: {message ?? response.ReasonPhrase ?? "chyba"}");
            }
            return json;
        }
    }
}
