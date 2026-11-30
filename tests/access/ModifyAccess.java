import com.healthmarketscience.jackcess.CursorBuilder;
import com.healthmarketscience.jackcess.DatabaseBuilder;
import java.io.File;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;

class ModifyAccess {
    public static void main(String[] args) throws Exception {
        try (var database = DatabaseBuilder.open(new File(args[0]))) {
            var series = database.getTable("TBL_Pacient_nove_reseni");
            var cursor = CursorBuilder.createCursor(series);
            if (!cursor.findFirstRow(Map.of("ID", 38382))) throw new IllegalStateException("Series missing");
            cursor.updateCurrentRowFromMap(new HashMap<>(Map.of("Zahajeni", LocalDateTime.of(2026, 12, 11, 0, 0))));
            if (!cursor.findFirstRow(Map.of("ID", 38383))) throw new IllegalStateException("Series missing");
            var courses = database.getTable("TBL_Kurz_nove_reseni");
            var course = CursorBuilder.createCursor(courses);
            if (!course.findFirstRow(Map.of("ID", 46917))) throw new IllegalStateException("Course missing");
            course.deleteCurrentRow();
            cursor.deleteCurrentRow();
            if (!course.findFirstRow(Map.of("ID", 46918))) throw new IllegalStateException("Course missing");
            course.deleteCurrentRow();
            courses.addRowFromMap(new HashMap<>(Map.of(
                "ID_Pacienta", 38384, "Kurz", "C1.1", "ID_lokalita", 88,
                "Vytvoreno", LocalDateTime.of(2026, 11, 30, 12, 0))));
            series.addRowFromMap(new HashMap<>(Map.of(
                "RC", "9990010001", "Jmeno", "Adam", "Prijmeni", "Zkušební",
                "Vytvoreno", LocalDateTime.of(2026, 11, 30, 12, 0))));
        }
    }
}
