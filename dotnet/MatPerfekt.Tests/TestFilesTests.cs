using Xunit;

namespace MatPerfekt.Tests;

/// <summary>TestFiles.Same: von Tests erzeugte Dateien nur bei echten Änderungen neu schreiben.</summary>
public class TestFilesTests
{
    [Theory]
    [InlineData("""{"y":[2,2.0096518328909236]}""", """{"y":[2,2.0096518328912345]}""", true)]   // Rauschen in der 13. Stelle
    [InlineData("| `a` | ok | 1.2e-14 |", "| `a` | ok | 3.4e-14 |", true)]                       // winzige Abweichung im Bericht
    [InlineData("a\r\nb 1\r\n", "a\nb 1\n", true)]                                                 // nur Zeilenenden
    [InlineData("""{"y":[2,2.01]}""", """{"y":[2,2.02]}""", false)]                              // echte Änderung
    [InlineData("""{"y":[2]}""", """{"y":[2,3]}""", false)]                                      // andere Länge
    [InlineData("Status ok 1", "Status Abweichung 1", false)]                                     // anderer Text
    [InlineData("overshoot 8.962640891305561", "overshoot 8.96264089131147", true)]
    public void GleichBisAufRauschen(string a, string b, bool same) => Assert.Equal(same, TestFiles.Same(a, b));

    [Fact]
    public void SchreibtNurBeiAenderung()
    {
        var path = Path.Combine(Path.GetTempPath(), $"testfiles-{Guid.NewGuid():N}.json");
        try
        {
            Assert.True(TestFiles.WriteIfChanged(path, "[1.0000000000001]\n"));
            Assert.False(TestFiles.WriteIfChanged(path, "[1.0000000000002]\n"));
            Assert.Equal("[1.0000000000001]\n", File.ReadAllText(path));
            Assert.True(TestFiles.WriteIfChanged(path, "[1.5]\n"));
        }
        finally { File.Delete(path); }
    }
}
