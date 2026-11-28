using System.Globalization;
using System.Text.Json.Nodes;

namespace RtCareFlow.FakeAria;

/// <summary>Result of a gateway call: HTTP status + ARIA JSON body + a one-line summary for the console.</summary>
public sealed record AriaResult(int Status, JsonObject Body, string Summary)
{
    public const string LinkNs = "http://services.varian.com/AriaWebConnect/Link";
    public const string GatewayNs = "http://services.varian.com/Foundation/SF/Gateway";

    public static AriaResult Ok(string responseType, JsonObject? fields, string summary)
    {
        var body = new JsonObject { ["__type"] = $"{responseType}:{LinkNs}", ["Attributes"] = null };
        if (fields is not null) foreach (var (k, v) in fields.ToList()) { fields.Remove(k); body[k] = v; }
        return new AriaResult(200, body, summary);
    }

    /// <summary>Business rule error; Message is the reference guide's text, word for word.</summary>
    public static AriaResult AppError(string message) => new(400, new JsonObject
    {
        ["__type"] = $"ApplicationError:{GatewayNs}", ["Attributes"] = null, ["Message"] = message, ["StackTrace"] = null,
        ["Code"] = "ApplicationError", ["Details"] = null,
    }, "✗ " + message);

    public static AriaResult GatewayError(int status, string code, string message) => new(status, new JsonObject
    {
        ["__type"] = $"GatewayError:{GatewayNs}", ["Attributes"] = null, ["Message"] = message, ["StackTrace"] = null, ["Code"] = code,
    }, "✗ " + message);
}

/// <summary>The four ARIA Access requests RT-CareFlow needs. Field names from AriaWebAPI_ServiceAll.xml.</summary>
public sealed class AriaHandlers(AriaState state, FakeAriaOptions options)
{
    private static JsonObject V(object? value) => new() { ["Value"] = JsonValue.Create(value) };

    private static string? Str(JsonObject req, string name)
    {
        var node = req[name];
        if (node is JsonObject o) node = o["Value"];
        if (node is null) return null;
        var s = node.GetValueKind() == System.Text.Json.JsonValueKind.String ? node.GetValue<string>() : node.ToJsonString();
        return string.IsNullOrWhiteSpace(s) ? null : s.Trim();
    }

    private static bool? Bool(JsonObject req, string name)
    {
        var node = req[name];
        if (node is JsonObject o) node = o["Value"];
        return node?.GetValueKind() switch
        {
            System.Text.Json.JsonValueKind.True => true,
            System.Text.Json.JsonValueKind.False => false,
            System.Text.Json.JsonValueKind.String => bool.TryParse(node.GetValue<string>(), out var b) ? b : null,
            _ => null,
        };
    }

    public AriaResult Handle(string requestType, JsonObject req) => requestType switch
    {
        "UpdateDoctorAssignedToPatientRequest" => UpdateDoctorAssignedToPatient(req),
        "GetDoctorsAssignedToPatientRequest" => GetDoctorsAssignedToPatient(req),
        "GetPatientCoursesAndPlanSetupsRequest" => GetPatientCoursesAndPlanSetups(req),
        "GetMachineAppointmentsRequest" => GetMachineAppointments(req),
        _ => AriaResult.GatewayError(400, "UnsupportedRequest", $"Request type '{requestType}' is not supported by this ARIA simulator."),
    };

    /// <summary>Patient lookup with the guide's error texts; null = OK.</summary>
    private AriaResult? CheckPatient(string patientId, bool allowRegister)
    {
        if (!state.Patients.TryGetValue(patientId, out var p))
        {
            if (allowRegister && options.AutoRegisterBirthNumbers && patientId.Length is 9 or 10 && patientId.All(char.IsAsciiDigit))
            {
                state.Patients[patientId] = new AriaPatient { Id = patientId, Source = "auto (CT simulátor)" };
                return null;
            }
            return AriaResult.AppError("No Patient Record exists for patient with specified ID1.");
        }
        return p.IsActive ? null : AriaResult.AppError("Patient associated with specified ID1 not active.");
    }

    private AriaResult UpdateDoctorAssignedToPatient(JsonObject req)
    {
        var patientId = Str(req, "PatientId");
        var doctorId = Str(req, "DoctorId");
        var isPrimary = Bool(req, "IsPrimary");
        var isOncologist = Bool(req, "IsOncologist");
        var checkTimeStamp = Bool(req, "IsTimeStampCheckRequired") ?? true; // guide: default True
        var timeStamp = Str(req, "TimeStamp");

        if (patientId is null) return AriaResult.AppError("Patient Id is mandatory field.");
        if (doctorId is null) return AriaResult.AppError("Doctor Id is mandatory field.");
        if (isPrimary is null) return AriaResult.AppError("Primary Flag Id is mandatory field.");
        if (isOncologist is null) return AriaResult.AppError("Oncologist Flag is mandatory field.");
        if (checkTimeStamp && timeStamp is null) return AriaResult.AppError("TimeStamp is mandatory field.");
        if (doctorId.Length > 16) return AriaResult.AppError("DoctorId length can not be greater than 16.");
        if (patientId.Length > 25) return AriaResult.AppError("PatientId length can not be greater than 25.");

        lock (state.Sync)
        {
            if (CheckPatient(patientId, allowRegister: true) is { } patientError) return patientError;

            if (!state.Doctors.TryGetValue(doctorId, out var doctor))
            {
                if (!options.AutoRegisterDoctors)
                    return AriaResult.AppError("Oncologist associated with specified doctor ID is not active, or not designated as an oncologist.");
                doctor = state.Doctors[doctorId] = new AriaDoctor { Id = doctorId, IsOncologist = isOncologist.Value, Source = "auto" };
            }
            if (isOncologist.Value && (!doctor.IsOncologist || !doctor.IsActive))
                return AriaResult.AppError("Oncologist associated with specified doctor ID is not active, or not designated as an oncologist.");
            if (!isOncologist.Value && doctor.IsOncologist)
                return AriaResult.AppError("The keydata (PatientID1+Referring PhysicianID) is not valid during an update.");

            var existing = state.Assignments.FirstOrDefault(a =>
                a.PatientId.Equals(patientId, StringComparison.OrdinalIgnoreCase) && a.DoctorId.Equals(doctorId, StringComparison.OrdinalIgnoreCase));
            if (checkTimeStamp && existing is not null && existing.TimeStamp != timeStamp)
                return AriaResult.AppError("For updates, data was modified by another source.");

            if (isPrimary.Value)
            {
                // A new primary oncologist / referring physician demotes the previous primary of the same kind.
                foreach (var other in state.Assignments.Where(a => a.PatientId.Equals(patientId, StringComparison.OrdinalIgnoreCase)
                                                                   && a.IsOncologist == isOncologist.Value && a.IsPrimary && a != existing))
                    other.IsPrimary = false;
            }
            existing ??= AddAssignment(patientId, doctorId);
            existing.IsOncologist = isOncologist.Value;
            existing.IsPrimary = isPrimary.Value;
            existing.Comment = Str(req, "Comment") ?? existing.Comment;
            existing.AreaName = Str(req, "AreaName") ?? "AWC:UpdateDoctorToPatient";
            existing.TimeStamp = AriaState.NewTimeStamp();
            existing.UpdatedAt = DateTime.UtcNow;
        }
        return AriaResult.Ok("UpdateDoctorAssignedToPatientResponse", null,
            $"✓ {doctorId} → pacient {patientId} ({(isOncologist.Value ? "onkolog" : "odesílající")}{(isPrimary.Value ? ", primární" : "")})");
    }

    private AriaAssignment AddAssignment(string patientId, string doctorId)
    {
        var a = new AriaAssignment { PatientId = patientId, DoctorId = doctorId };
        state.Assignments.Add(a);
        return a;
    }

    private AriaResult GetDoctorsAssignedToPatient(JsonObject req)
    {
        var patientId = Str(req, "PatientId");
        var isOncologist = Bool(req, "IsOncologist");
        if (patientId is null) return AriaResult.AppError("Patient Id is mandatory field.");
        if (isOncologist is null) return AriaResult.AppError("Oncologist Flag is mandatory field.");
        lock (state.Sync)
        {
            if (CheckPatient(patientId, allowRegister: false) is { } error) return error;
            var doctors = new JsonArray();
            foreach (var a in state.Assignments.Where(a => a.PatientId.Equals(patientId, StringComparison.OrdinalIgnoreCase) && a.IsOncologist == isOncologist))
            {
                doctors.Add(new JsonObject
                {
                    ["Comment"] = V(a.Comment), ["DoctorId"] = V(a.DoctorId), ["IsOncologist"] = V(a.IsOncologist),
                    ["IsPrimary"] = V(a.IsPrimary), ["PatientId"] = V(a.PatientId), ["TimeStamp"] = V(a.TimeStamp),
                });
            }
            return AriaResult.Ok("GetDoctorsAssignedToPatientResponse", new JsonObject { ["AssignedDoctors"] = doctors },
                $"✓ {doctors.Count} lékař(ů) pro pacienta {patientId}");
        }
    }

    private static readonly string[] TreatmentTypes = ["All", "Linac", "Brachy", "Proton", "Other"];

    private AriaResult GetPatientCoursesAndPlanSetups(JsonObject req)
    {
        var patientId = Str(req, "PatientId");
        var treatmentType = Str(req, "TreatmentType");
        if (patientId is null) return AriaResult.AppError("Patient Id is mandatory field.");
        if (treatmentType is null) return AriaResult.AppError("Treatment type is mandatory field.");
        lock (state.Sync)
        {
            if (CheckPatient(patientId, allowRegister: false) is { } error) return error;
            var courses = new JsonArray();
            // The pack's courses are all external-beam (Linac).
            var match = treatmentType.Equals("All", StringComparison.OrdinalIgnoreCase) || treatmentType.Equals("Linac", StringComparison.OrdinalIgnoreCase);
            if (match && TreatmentTypes.Contains(treatmentType, StringComparer.OrdinalIgnoreCase))
            {
                foreach (var c in state.Courses.Where(c => c.PatientId == patientId).OrderBy(c => c.CourseId))
                {
                    courses.Add(new JsonObject
                    {
                        ["Comment"] = V(null), ["CompletedBy"] = V(null), ["CompletedDateTime"] = V(null),
                        ["CourseId"] = V(c.CourseId), ["Intent"] = V("Curative"), ["PatientId"] = V(patientId),
                        ["PatientPlanSetups"] = new JsonArray(new JsonObject
                        {
                            ["ApprovalStatus"] = V(c.Planned ? "PlanningApproved" : "UnApproved"),
                            ["ApprovedBy"] = V(c.Planned ? "fyzik" : null),
                            ["ApprovedDateTime"] = V(null),
                            ["TreatmentType"] = V("Linac"),
                        }),
                        ["StartDateTime"] = V(c.StartDate?.ToDateTime(new TimeOnly(7, 0)).ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture)),
                    });
                }
            }
            return AriaResult.Ok("GetPatientCoursesAndPlanSetupsResponse", new JsonObject { ["PatientCourses"] = courses },
                $"✓ {courses.Count} kurz(ů) pro pacienta {patientId}");
        }
    }

    private AriaResult GetMachineAppointments(JsonObject req)
    {
        var department = Str(req, "DepartmentName");
        var hospital = Str(req, "HospitalName");
        var machineId = Str(req, "MachineId");
        if (department is null) return AriaResult.AppError("Department Name is mandatory field.");
        if (hospital is null) return AriaResult.AppError("Hospital Name is mandatory field.");
        if (machineId is null) return AriaResult.AppError("Resource/Machine Id is mandatory field.");
        DateTime? start = ParseIso(Str(req, "StartDateTime")), end = ParseIso(Str(req, "EndDateTime"));
        if (start is not null && end is not null && start > end) return AriaResult.AppError("Start date and time greater than end date and time.");
        if (!hospital.Equals(options.HospitalName, StringComparison.OrdinalIgnoreCase)) return AriaResult.AppError("Specified hospital name is invalid.");
        if (!department.Equals(options.DepartmentName, StringComparison.OrdinalIgnoreCase))
            return AriaResult.AppError("No Department Record with specified hospital name and department name.");
        if (!state.Machines.Contains(machineId)) return AriaResult.AppError("No resources with specified resource ID.");

        var list = new JsonArray();
        foreach (var a in state.Appointments.Where(a => a.MachineId.Equals(machineId, StringComparison.OrdinalIgnoreCase)
                                                        && a.ActivityStatus != "Cancelled"
                                                        && (start is null || a.ScheduledStart > start) && (end is null || a.ScheduledStart < end)))
        {
            list.Add(new JsonObject
            {
                ["ActivityName"] = V(a.ActivityName), ["ActivityNote"] = V(null), ["ActivityStatus"] = V(a.ActivityStatus),
                ["AssociatedResources"] = new JsonArray(new JsonObject { ["ResourceID"] = V(a.MachineId), ["ResourceType"] = V("Machine") }),
                ["DepartmentName"] = V(options.DepartmentName), ["HospitalName"] = V(options.HospitalName),
                ["IsExclusive"] = V(false), ["IsPrimary"] = V(true), ["MachineId"] = V(a.MachineId), ["PatientId"] = V(a.PatientId),
                ["ResourceType"] = V(Str(req, "ResourceType") ?? "Machine"),
                ["ScheduledEndTime"] = V(a.ScheduledEnd.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture)),
                ["ScheduledStartTime"] = V(a.ScheduledStart.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture)),
                ["TimeStamp"] = V(null), ["UID"] = V(a.Uid),
            });
        }
        return AriaResult.Ok("GetMachineAppointmentsResponse", new JsonObject { ["MachineAppointments"] = list },
            $"✓ {list.Count} termínů na {machineId}");
    }

    /// <summary>ISO 8601 with or without offset; offsets are converted to local (Europe/Prague) wall time.</summary>
    private static DateTime? ParseIso(string? s) =>
        s is not null && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var d) ? d.LocalDateTime : null;
}
