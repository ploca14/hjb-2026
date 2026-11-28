namespace RtCareFlow.App.Domain;

/// <summary>Working days = Mon–Fri except Czech public holidays.</summary>
public interface IWorkingCalendar
{
    bool IsWorkingDay(DateOnly date);
    /// <summary>The nearest working day strictly before <paramref name="date"/> (the R&amp;V / OVS rule).</summary>
    DateOnly PreviousWorkingDay(DateOnly date);
    /// <summary>Adds n working days (n ≥ 0); 0 returns the date itself.</summary>
    DateOnly AddWorkingDays(DateOnly date, int days);
}

public sealed class CzechWorkingCalendar : IWorkingCalendar
{
    public bool IsWorkingDay(DateOnly date) =>
        date.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) && !IsPublicHoliday(date);

    public DateOnly PreviousWorkingDay(DateOnly date)
    {
        var d = date.AddDays(-1);
        while (!IsWorkingDay(d)) d = d.AddDays(-1);
        return d;
    }

    public DateOnly AddWorkingDays(DateOnly date, int days)
    {
        var d = date;
        while (days > 0)
        {
            d = d.AddDays(1);
            if (IsWorkingDay(d)) days--;
        }
        return d;
    }

    public static bool IsPublicHoliday(DateOnly date)
    {
        var fixedDays = new (int Month, int Day)[]
        {
            (1, 1), (5, 1), (5, 8), (7, 5), (7, 6), (9, 28), (10, 28), (11, 17), (12, 24), (12, 25), (12, 26),
        };
        if (fixedDays.Contains((date.Month, date.Day))) return true;

        var easterSunday = EasterSunday(date.Year);
        return date == easterSunday.AddDays(-2) // Good Friday
            || date == easterSunday.AddDays(1); // Easter Monday
    }

    /// <summary>Gregorian Easter Sunday (anonymous algorithm).</summary>
    public static DateOnly EasterSunday(int year)
    {
        int a = year % 19, b = year / 100, c = year % 100, d = b / 4, e = b % 4;
        int f = (b + 8) / 25, g = (b - f + 1) / 3, h = (19 * a + b - d - g + 15) % 30;
        int i = c / 4, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 22 * l) / 451;
        int month = (h + l - 7 * m + 114) / 31, day = (h + l - 7 * m + 114) % 31 + 1;
        return new DateOnly(year, month, day);
    }
}
