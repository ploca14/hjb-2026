using RtCareFlow.App.Intake;

namespace RtCareFlow.Tests;

public class IntakeRulesTests
{
    [Fact]
    public void Valid_pack_row_parses_course_code_into_series_and_course()
    {
        var row = IntakeRules.Validate(new IntakeRow("8611156316", "Bondarenko", "Jitka", "C2.1", "2026-09-17"), out var errors);
        Assert.Empty(errors);
        Assert.NotNull(row);
        Assert.Equal(2, row.SeriesNumber);
        Assert.Equal(1, row.CourseNumber);
        Assert.Equal(new DateOnly(2026, 9, 17), row.CtSimulationDate);
    }

    [Fact]
    public void Csv_date_format_is_accepted()
    {
        Assert.NotNull(IntakeRules.Validate(new IntakeRow("1301112203", "Kowalski", "Zdeněk", "C2.1", "17.09.2026"), out _));
    }

    [Fact]
    public void Invalid_row_reports_every_field()
    {
        var row = IntakeRules.Validate(new IntakeRow("12ab", "", null, "C2", "tomorrow"), out var errors);
        Assert.Null(row);
        Assert.Equal(["courseId", "ctSimDate", "firstName", "lastName", "patientId"], errors.Keys.Order());
    }

    [Theory]
    [InlineData("C0.1")]
    [InlineData("C1.0")]
    [InlineData("1.1")]
    [InlineData("C1")]
    public void Bad_course_codes_are_rejected(string code) => Assert.False(IntakeRules.TryParseCourseCode(code, out _, out _));

    [Fact]
    public void Idempotency_key_is_stable_and_normalised()
    {
        var a = IntakeRules.IdempotencyKey("8611156316", "c2.1", new DateOnly(2026, 9, 17));
        var b = IntakeRules.IdempotencyKey(" 8611156316 ", "C2.1", new DateOnly(2026, 9, 17));
        Assert.Equal(a, b);
        Assert.Equal(64, a.Length);
        Assert.NotEqual(a, IntakeRules.IdempotencyKey("8611156316", "C2.1", new DateOnly(2026, 9, 18)));
    }

    [Fact]
    public void Api_key_maps_to_source_system()
    {
        var options = new IntakeOptions { ApiKeys = new() { ["ct-sim"] = "k1", ["other"] = "k2" } };
        Assert.Equal("other", IntakeApiKeys.Authenticate("k2", options));
        Assert.Null(IntakeApiKeys.Authenticate("wrong", options));
        Assert.Null(IntakeApiKeys.Authenticate(null, options));
        Assert.Equal("ct-sim", IntakeApiKeys.Authenticate("demo-ct-key", new IntakeOptions()));
    }

    [Fact]
    public void Csv_parser_strips_bom_skips_blank_lines_and_keeps_line_numbers()
    {
        var file = IntakeCsv.Parse("\uFEFFPatientId,LastName,FirstName,CourseId,CtSimDate\r\n\r\n9001011234,Testová,Alena,C2.1,17.09.2026\r\n");
        Assert.Null(file.Error);
        var line = Assert.Single(file.Lines);
        Assert.Equal(3, line.LineNumber);
        Assert.Equal("17.09.2026", line.Columns[4]);
    }

    [Theory]
    [InlineData("PatientId;LastName;FirstName;CourseId;CtSimDate\n1;2;3;4;5", "středníky")]
    [InlineData("PatientId,LastName,CourseId\n1,2,3", "V hlavičce chybí sloupce FirstName, CtSimDate.")]
    [InlineData("CtSimDate,PatientId,LastName,FirstName,CourseId\n1,2,3,4,5", "Neplatná hlavička")]
    [InlineData(" \n\n", "Soubor je prázdný.")]
    public void Csv_parser_reports_file_level_errors(string text, string expected) =>
        Assert.Contains(expected, IntakeCsv.Parse(text).Error);
}
