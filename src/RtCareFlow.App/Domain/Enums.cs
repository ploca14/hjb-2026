using System.Text.Json.Serialization;

namespace RtCareFlow.App.Domain;

// All enums are stored as strings (see AppDbContext) and serialised as strings in the API.

[JsonConverter(typeof(JsonStringEnumConverter<WorkflowStep>))]
public enum WorkflowStep
{
    CtSimulation,
    DataDownload,
    Contouring,
    Planning,
    Verification,
    RecordAndVerify,
    Start,
}

[JsonConverter(typeof(JsonStringEnumConverter<StepScope>))]
public enum StepScope { Series, Course }

[JsonConverter(typeof(JsonStringEnumConverter<StepStatus>))]
public enum StepStatus
{
    /// <summary>Not reachable yet (an earlier step is open).</summary>
    Pending,
    /// <summary>The current step: waiting for its assignee to finish.</summary>
    Open,
    Done,
    /// <summary>Does not apply (e.g. Verification for a technique without RequiresVerification).</summary>
    NotApplicable,
}

[JsonConverter(typeof(JsonStringEnumConverter<DeadlineRule>))]
public enum DeadlineRule
{
    None,
    /// <summary>CtSimulationDate + 1 working day.</summary>
    CtSimulationPlusOneWorkingDay,
    /// <summary>Series.ContouringDate.</summary>
    ContouringDate,
    /// <summary>ContouringDate + Technique.PlanningDays working days (max over courses), capped by RecordAndVerifyDate.</summary>
    ContouringPlusPlanningDays,
    /// <summary>Series.RecordAndVerifyDate.</summary>
    RecordAndVerifyDate,
    /// <summary>Series.StartDate.</summary>
    StartDate,
}

[JsonConverter(typeof(JsonStringEnumConverter<IntakeSource>))]
public enum IntakeSource
{
    Api,
    CsvFolder,
    /// <summary>A user uploaded a CSV file on the Import page (same format as the folder batches).</summary>
    Upload,
}

[JsonConverter(typeof(JsonStringEnumConverter<IntakeStatus>))]
public enum IntakeStatus { Pending, Confirmed, Rejected, Skipped, Failed }

[JsonConverter(typeof(JsonStringEnumConverter<IntakeProposal>))]
public enum IntakeProposal
{
    /// <summary>"Nový pacient + série"</summary>
    NewPatientAndSeries,
    /// <summary>"Existuje – jen nová série"</summary>
    ExistingPatientNewSeries,
    /// <summary>"Série už existuje – přeskočit"</summary>
    SeriesExists,
}

[JsonConverter(typeof(JsonStringEnumConverter<IntakeBatchStatus>))]
public enum IntakeBatchStatus { Processed, Failed }

/// <summary>How a user wants hand-overs and missed deadlines delivered.</summary>
[JsonConverter(typeof(JsonStringEnumConverter<NotificationChannel>))]
public enum NotificationChannel { Both, InApp, Email }

[JsonConverter(typeof(JsonStringEnumConverter<OutboxChannel>))]
public enum OutboxChannel { AriaApi, AriaBatchFile, Email }

[JsonConverter(typeof(JsonStringEnumConverter<OutboxStatus>))]
public enum OutboxStatus { Pending, Sent, Failed, Dead }

[JsonConverter(typeof(JsonStringEnumConverter<DataIssueStatus>))]
public enum DataIssueStatus { Open, Resolved }
