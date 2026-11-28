using RtCareFlow.App.Domain;

namespace RtCareFlow.Tests;

public class WorkingCalendarTests
{
    private readonly CzechWorkingCalendar _calendar = new();

    [Fact]
    public void RecordAndVerify_is_previous_working_day_skipping_weekend()
    {
        // Monday 14. 9. 2026 → Friday 11. 9. 2026
        Assert.Equal(new DateOnly(2026, 9, 11), _calendar.PreviousWorkingDay(new DateOnly(2026, 9, 14)));
    }

    [Fact]
    public void RecordAndVerify_skips_czech_public_holiday()
    {
        // Tuesday 29. 9. 2026 → Monday 28. 9. is St. Wenceslas Day → Friday 25. 9.
        Assert.Equal(new DateOnly(2026, 9, 25), _calendar.PreviousWorkingDay(new DateOnly(2026, 9, 29)));
    }

    [Fact]
    public void Easter_monday_2026_is_a_holiday()
    {
        Assert.True(CzechWorkingCalendar.IsPublicHoliday(new DateOnly(2026, 4, 6)));
    }
}
