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
    public void Machines_are_matched_by_their_aria_id()
    {
        // As in the pack: two "LU2" rows, the inactive Clinac without an ARIA id and the active TrueBeam with one.
        DashboardMachine[] machines =
        [
            new("TrueBeam_LU1", "LU1 (bunkr A)", true),
            new("truebeam_lu2", "LU2", true),
            new("TrueBeam_LU3", "LU3", true),
            new("TrueBeam_LU2", "LU2 starý", false),
        ];
        var csv = Csv.Append("11/10/2026 7:00:00 AM,,,2_Daily Treatment,8,H,Open,Open,Halcyon_LU9,1").ToArray();
        var dto = MachineDashboardCalculator.Compute(MachineDashboardCalculator.Parse(csv), new DateOnly(2026, 11, 10), Known, machines);

        // Active machines with an ARIA id, plus LU9 from the data (no machine has its id → the suffix rule).
        Assert.Equal(["LU1 (bunkr A)", "LU2", "LU3", "LU9"], dto.Machines);
        Assert.Equal(4, dto.Cells.Single(c => c.Machine == "LU1 (bunkr A)" && c.Day == new DateOnly(2026, 11, 10)).TreatedPatients);
        Assert.Equal(2, dto.Cells.Single(c => c.Machine == "LU2" && c.Day == new DateOnly(2026, 11, 12)).TreatedPatients); // case-insensitive, active wins
        Assert.Equal(1, dto.Cells.Single(c => c.Machine == "LU9" && c.Day == new DateOnly(2026, 11, 10)).TreatedPatients);
        Assert.DoesNotContain(dto.Cells, c => c.Machine == "LU1" || c.Machine == "LU2 starý");
    }

    [Fact]
    public void Without_aria_ids_the_suffix_names_the_machine()
    {
        Assert.Equal("LU1", MachineDashboardCalculator.SuffixName("TrueBeam_LU1"));
        Assert.Equal("LU4", MachineDashboardCalculator.SuffixName(" LU4 "));
        var dto = MachineDashboardCalculator.Compute(MachineDashboardCalculator.Parse(Csv), new DateOnly(2026, 11, 10), Known);
        Assert.Equal(MachineDashboardCalculator.DefaultMachines, dto.Machines);
    }

    [Fact]
    public void Default_date_is_today_when_data_is_near_else_latest()
    {
        var rows = MachineDashboardCalculator.Parse(Csv);
        Assert.Equal(new DateOnly(2026, 11, 13), MachineDashboardCalculator.DefaultDate(rows, new DateOnly(2026, 11, 13)));
        Assert.Equal(new DateOnly(2026, 11, 12), MachineDashboardCalculator.DefaultDate(rows, new DateOnly(2026, 9, 14)));
    }

    [Fact]
    public void Export_columns_are_found_by_name_and_by_their_aria_twin()
    {
        // The real ARIA report: the activity column comes as "ActivityNameENU1", columns in another order, ';' and Czech dates.
        string[] csv =
        [
            "﻿MachineId;DimPatientID;ActivityNameENU1;AppointmentStatus;AppointmentStatus1;AppointmentDateTime;ActivityStartDateTime;ActivityEndDateTime",
            "TrueBeam_LU1;1;2_Daily Treatment;Completed;Completed;10.11.2026 7:00;10.11.2026 7:02;10.11.2026 7:12",
            "TrueBeam_LU1;2;\"10_SBRT\";Open;Open;10.11.2026 8:00;;",
            "TrueBeam_LU1;3;2_Daily Treatment;Open;Open;zítra;;",
            ";4;2_Daily Treatment;Open;Open;10.11.2026 9:00;;",
        ];
        var file = PatientActivityCsv.Parse(csv);

        Assert.Null(file.Error);
        Assert.Equal(2, file.Skipped); // no readable date, no machine
        Assert.Equal(["2_Daily Treatment", "10_SBRT"], file.Rows.Select(r => r.Activity));
        Assert.Equal(new DateTime(2026, 11, 10, 7, 2, 0), file.Rows[0].Start);
        var cell = MachineDashboardCalculator.Compute(file.Rows, new DateOnly(2026, 11, 10), Known)
            .Cells.Single(c => c.Machine == "LU1" && c.Day == new DateOnly(2026, 11, 10));
        Assert.Equal((2, 1, 1), (cell.TreatedPatients, cell.Stereotactic, cell.CompletedPatients));
    }

    [Fact]
    public void A_file_that_is_not_an_aria_export_is_refused_with_the_reason()
    {
        var ct = PatientActivityCsv.Parse(["PatientId;LastName;FirstName;CourseId;CtSimDate", "8611156316;Nová;Jana;C1.1;17.09.2026"]);
        Assert.Contains("CT simulátoru", ct.Error);

        var missing = PatientActivityCsv.Parse(["AppointmentDateTime,DimPatientID,MachineId", "11/10/2026 7:00:00 AM,1,TrueBeam_LU1"]);
        Assert.StartsWith("V hlavičce chybí sloupce ActivityNameENU, AppointmentStatus.", missing.Error);

        var noRows = PatientActivityCsv.Parse([Csv[0], "x,,,2_Daily Treatment,1,A,Open,Open,TrueBeam_LU1,1"]);
        Assert.StartsWith("Žádný řádek nemá čitelné datum termínu", noRows.Error);

        Assert.Equal("Soubor je prázdný.", PatientActivityCsv.Parse(["", " "]).Error);
    }
}
