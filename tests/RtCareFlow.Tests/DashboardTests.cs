using RtCareFlow.App.Dashboard;

namespace RtCareFlow.Tests;

public class DashboardTests
{
    private static readonly string[] Csv =
    [
        "﻿AppointmentDateTime,ActivityStartDateTime,ActivityEndDateTime,ActivityNameENU,DimPatientID,PatientFirstName,AppointmentStatus,AppointmentStatus1,MachineId,ctrPrimaryOncologistSer",
        "11/10/2026 7:00:00 AM,11/10/2026 7:00:00 AM,11/10/2026 7:10:00 AM,2_Daily Treatment,1,A,Completed,Completed,TrueBeam_LU1,1",
        "11/10/2026 8:00:00 AM,11/10/2026 8:00:00 AM,11/10/2026 8:30:00 AM,1_New Start,2,B,Completed,Completed,TrueBeam_LU1,1",
        "11/10/2026 9:00:00 AM,11/10/2026 9:05:00 AM,11/10/2026 9:20:00 AM,10_SBRT,3,C,Completed,Completed,TrueBeam_LU1,1",
        "11/10/2026 9:30:00 AM,11/10/2026 9:30:00 AM,11/10/2026 9:40:00 AM,8_ RT DETI,4,D,Completed,Completed,TrueBeam_LU1,1",
        "11/10/2026 3:45:00 PM,11/10/2026 1:49:22 PM,,Patient On Break,5,E,Open,Open,TrueBeam_LU1,1",
        "11/10/2026 10:00:00 AM,,,2_Daily Treatment,6,F,Cancelled,Cancelled,TrueBeam_LU1,1",
        "11/10/2026 10:00:00 AM,,,Overeni,7,G,Open,Open,TrueBeam_LU1,1",
        "11/12/2026 7:00:00 AM,,,2_Daily Treatment,1,A,Open,Open,TrueBeam_LU2,1",
        "11/12/2026 5:00:00 PM,,,2_Daily Treatment,2,B,Open,Open,TrueBeam_LU2,1",
    ];

    private static readonly HashSet<string> Known = [.. MachineDashboardCalculator.Treatment, "Service", "Patient On Break"];

    [Fact]
    public void Indicators_follow_activity_definitions()
    {
        var rows = MachineDashboardCalculator.Parse(Csv);
        var dto = MachineDashboardCalculator.Compute(rows, new DateOnly(2026, 11, 10), Known);
        Assert.Equal(5, dto.Days.Count);
        Assert.Equal(25, dto.Cells.Count);
        var cell = dto.Cells.Single(c => c.Machine == "LU1" && c.Day == new DateOnly(2026, 11, 10));
        Assert.Equal(4, cell.TreatedPatients);   // cancelled + unknown activity excluded, break not a treatment
        Assert.Equal(1, cell.NewSetups);
        Assert.Equal(1, cell.Stereotactic);
        Assert.Equal(1, cell.Paediatric);
        Assert.Equal(1, cell.Interrupted);
        Assert.Equal(2.67, cell.OperatingHours);  // 7:00 → 9:40
        Assert.Equal(new TimeOnly(7, 0), cell.FirstStart);
        Assert.Equal(new TimeOnly(9, 40), cell.LastEnd);
        Assert.Equal(4, cell.CompletedPatients);
        Assert.Equal(0, cell.RemainingPatients);
    }

    [Fact]
    public void Future_days_use_appointment_times()
    {
        var dto = MachineDashboardCalculator.Compute(MachineDashboardCalculator.Parse(Csv), new DateOnly(2026, 11, 12), Known);
        var cell = dto.Cells.Single(c => c.Machine == "LU2" && c.Day == new DateOnly(2026, 11, 12));
        Assert.Equal(2, cell.TreatedPatients);
        Assert.Equal(10, cell.OperatingHours);
        Assert.Equal(0, cell.CompletedPatients);   // future day: everything still Open
        Assert.Equal(2, cell.RemainingPatients);
        Assert.Equal(new TimeOnly(17, 0), cell.LastEnd);
    }

    [Fact]
    public void Machine_that_did_not_run_has_no_window()
    {
        var dto = MachineDashboardCalculator.Compute(MachineDashboardCalculator.Parse(Csv), new DateOnly(2026, 11, 12), Known);
        var cell = dto.Cells.Single(c => c.Machine == "LU3" && c.Day == new DateOnly(2026, 11, 12));
        Assert.Null(cell.FirstStart);
        Assert.Null(cell.LastEnd);
        Assert.Equal(0, cell.OperatingHours);
    }

    [Fact]
    public void Default_date_is_today_when_data_is_near_else_latest()
    {
        var rows = MachineDashboardCalculator.Parse(Csv);
        Assert.Equal(new DateOnly(2026, 11, 13), MachineDashboardCalculator.DefaultDate(rows, new DateOnly(2026, 11, 13)));
        Assert.Equal(new DateOnly(2026, 11, 12), MachineDashboardCalculator.DefaultDate(rows, new DateOnly(2026, 9, 14)));
    }
}
