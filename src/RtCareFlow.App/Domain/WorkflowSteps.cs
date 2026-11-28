namespace RtCareFlow.App.Domain;

/// <summary>Seed step definitions (contract: docs/CONTRACTS.md § Workflow steps).</summary>
public static class WorkflowSteps
{
    public static readonly IReadOnlyList<WorkflowStepDefinition> Definitions =
    [
        new() { Step = WorkflowStep.CtSimulation, Order = 1, DisplayName = "CT simulace", ShortCode = "CT", ResponsibleRole = null, Scope = StepScope.Series, IsReportedToAria = false, DeadlineRule = DeadlineRule.None },
        new() { Step = WorkflowStep.DataDownload, Order = 2, DisplayName = "Stažení dat", ShortCode = "S", ResponsibleRole = RoleCodes.MedicalPhysicist, Scope = StepScope.Series, IsReportedToAria = true, DeadlineRule = DeadlineRule.CtSimulationPlusOneWorkingDay },
        new() { Step = WorkflowStep.Contouring, Order = 3, DisplayName = "Konturace", ShortCode = "K", ResponsibleRole = RoleCodes.Physician, Scope = StepScope.Series, IsReportedToAria = true, DeadlineRule = DeadlineRule.ContouringDate },
        new() { Step = WorkflowStep.Planning, Order = 4, DisplayName = "Plánování", ShortCode = "P", ResponsibleRole = RoleCodes.MedicalPhysicist, Scope = StepScope.Series, IsReportedToAria = true, DeadlineRule = DeadlineRule.ContouringPlusPlanningDays },
        new() { Step = WorkflowStep.Verification, Order = 5, DisplayName = "Ověření (QA)", ShortCode = "O", ResponsibleRole = RoleCodes.MedicalPhysicist, Scope = StepScope.Course, IsReportedToAria = false, DeadlineRule = DeadlineRule.RecordAndVerifyDate },
        new() { Step = WorkflowStep.RecordAndVerify, Order = 6, DisplayName = "Zadání do R&V (OVS)", ShortCode = "V", ResponsibleRole = RoleCodes.MedicalPhysicist, Scope = StepScope.Series, IsReportedToAria = false, DeadlineRule = DeadlineRule.RecordAndVerifyDate },
        new() { Step = WorkflowStep.Start, Order = 7, DisplayName = "Zahájení", ShortCode = "Z", ResponsibleRole = RoleCodes.MedicalPhysicist, Scope = StepScope.Series, IsReportedToAria = false, DeadlineRule = DeadlineRule.StartDate },
    ];

    public static WorkflowStepDefinition Get(WorkflowStep step) => Definitions.First(d => d.Step == step);
}

public static class RoleCodes
{
    public const string Physician = "Physician";
    public const string MedicalPhysicist = "MedicalPhysicist";
    public const string Admin = "Admin";
}
