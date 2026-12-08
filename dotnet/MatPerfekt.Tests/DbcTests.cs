using System;
using System.Linq;
using MatPerfekt.Scripting;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// CAN-Datenbank (DBC): Bitlage Intel und Motorola von Hand nachgerechnet, Vorzeichen, Faktor/Offset, IEEE-Float,
/// Multiplexer, Wertetabellen, Kommentare, Zykluszeit, erweiterte Kennungen, Begrenzung beim Kodieren,
/// candump-Mitschnitte und Fehlermeldungen mit Zeilennummer.
/// </summary>
public class DbcTests
{
    private const string Text = """
        VERSION "1.0"
        NS_ :
        BS_:
        BU_: Motor Anzeige

        BO_ 256 Motor: 8 Motor
         SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
         SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Anzeige
         SG_ Gang : 24|4@1+ (1,0) [0|15] "" Anzeige

        BO_ 512 Lenkung: 8 Motor
         SG_ Winkel : 7|16@0- (0.1,0) [-3276.8|3276.7] "°" Anzeige
         SG_ Status : 19|12@0+ (1,0) [0|4095] "" Anzeige

        BO_ 2147484160 Diagnose: 8 Motor
         SG_ Seite M : 0|8@1+ (1,0) [0|255] "" Anzeige
         SG_ Spannung m0 : 8|16@1+ (0.001,0) [0|65.535] "V" Anzeige
         SG_ Strom m1 : 8|16@1- (0.01,0) [-327.68|327.67] "A" Anzeige

        BO_ 768 Messwert: 8 Motor
         SG_ Wert : 0|32@1- (1,0) [0|0] "" Anzeige

        CM_ BO_ 256 "Motordaten,
        zweite Zeile";
        CM_ SG_ 256 Drehzahl "Kurbelwelle";
        BA_DEF_ BO_ "GenMsgCycleTime" INT 0 10000;
        BA_ "GenMsgCycleTime" BO_ 256 20;
        VAL_ 256 Gang 0 "Leerlauf" 1 "Erster" 2 "Zweiter" 3 "Dritter" ;
        SIG_VALTYPE_ 768 Wert : 1;
        """;

    private static Dbc Db => Dbc.Parse(Text);

    [Fact]
    public void Botschaften_Signale_Attribute()
    {
        var db = Db;
        Assert.Equal(["Motor", "Lenkung", "Diagnose", "Messwert"], db.Messages.Select(m => m.Name));
        Assert.Equal(["Motor", "Anzeige"], db.Nodes);
        var m = db["Motor"];
        Assert.Equal(0x100u, m.Id);
        Assert.False(m.Extended);
        Assert.Equal(20, m.CycleTime);
        Assert.Equal("Motordaten,\nzweite Zeile", m.Comment);
        Assert.Equal("Kurbelwelle", m["Drehzahl"].Comment);
        Assert.Equal("1/min", m["drehzahl"].Unit);
        Assert.Equal("Dritter", m["Gang"].Values[3]);
        Assert.Equal(0x200u, db[0x200u].Id);
        var d = db["Diagnose"];
        Assert.True(d.Extended);
        Assert.Equal(0x200u, d.Id);
        Assert.True(d["Seite"].IsMultiplexer);
        Assert.Equal(1, d["Strom"].MuxValue);
    }

    [Fact]
    public void Intel_von_Hand()
    {
        // Drehzahl 1000 1/min → 4000 = 0x0FA0, Intel: A0 0F; Temp 25 °C → 65 = 0x41; Gang 3 → Bits 24..27
        var f = Db.Encode("Motor", new { Drehzahl = 1000, Temp = 25, Gang = 3 });
        Assert.Equal("100#A00F410300000000", f.ToString());
        var v = Db.Decode(f);
        Assert.Equal(1000, v["Drehzahl"]);
        Assert.Equal(25, v["Temp"]);
        Assert.Equal(3, v["Gang"]);
    }

    [Fact]
    public void Vorzeichen_Intel()
    {
        // Temp −50 °C → Rohwert −10 → 0xF6
        var f = Db.Encode("Motor", new { Temp = -50 });
        Assert.Equal(0xF6, f.Data[2]);
        Assert.Equal(-50, Db.Decode(f)["Temp"]);
    }

    [Fact]
    public void Motorola_von_Hand()
    {
        // Winkel −12,3° → Rohwert −123 = 0xFF85, Motorola ab Bit 7: Byte 0 = FF, Byte 1 = 85.
        // Status 0xABC ab Bit 19 (Bit 3 von Byte 2): oberste 4 Bit in Byte 2 (Bits 3..0), Rest in Byte 3
        var f = Db.Encode("Lenkung", new { Winkel = -12.3, Status = 0xABC });
        Assert.Equal("200#FF850ABC00000000", f.ToString());
        var v = Db.Decode(f);
        Assert.Equal(-12.3, v["Winkel"], 9);
        Assert.Equal(0xABC, v["Status"]);
    }

    [Fact]
    public void Float_nach_IEEE()
    {
        var f = Db.Encode("Messwert", new { Wert = 1.5 });
        // 1.5f = 0x3FC00000, Intel: 00 00 C0 3F
        Assert.Equal(new byte[] { 0, 0, 0xC0, 0x3F }, f.Data[..4]);
        Assert.Equal(1.5, Db.Decode(f)["Wert"]);
    }

    [Fact]
    public void Multiplexer()
    {
        var a = Db.Encode("Diagnose", new { Seite = 0, Spannung = 12.5 });
        var b = Db.Encode("Diagnose", new { Seite = 1, Strom = -2.5 });
        Assert.Equal("00000200#00D430", a.ToString()[..15]);
        Assert.True(a.Extended);
        Assert.Equal(["Seite", "Spannung"], Db.Decode(a).Keys);
        Assert.Equal(12.5, Db.Decode(a)["Spannung"], 9);
        Assert.Equal(["Seite", "Strom"], Db.Decode(b).Keys);
        Assert.Equal(-2.5, Db.Decode(b)["Strom"], 9);
        var e = Assert.Throws<ArgumentException>(() => Db.Encode("Diagnose", new { Seite = 0, Strom = 1 }));
        Assert.Contains("Multiplexer = 1", e.Message);
    }

    [Fact]
    public void Begrenzung_und_Rundung()
    {
        // Gang hat 4 Bit: 20 wird zu 15; Drehzahl 0,1 rundet auf 0
        var v = Db.Decode(Db.Encode("Motor", new { Gang = 20, Drehzahl = 0.1 }));
        Assert.Equal(15, v["Gang"]);
        Assert.Equal(0, v["Drehzahl"]);
    }

    [Fact]
    public void Beschreibung_mit_Wertetabelle()
    {
        var text = Db.Describe(Db.Encode("Motor", new { Drehzahl = 1200, Temp = 80, Gang = 3 }));
        Assert.Equal("Motor: Drehzahl = 1200 1/min, Temp = 80 °C, Gang = 3 (Dritter)", text);
        Assert.Contains("unbekannt", Db.Describe(new CanFrame(0x7FF, 1, 2)));
        Assert.Empty(Db.Decode(0x7FF, 1, 2));
    }

    [Fact]
    public void Mitschnitt_als_Zeitreihen()
    {
        var log = CanLog.Parse("""
            (1700000000.000000) can0 100#A00F410300000000
            (1700000000.020000) can0 100#401F410300000000
            (1700000000.030000) can0 7FF#01
            (1700000000.040000) can0 100#E02E410300000000
            """);
        Assert.Equal(4, log.Length);
        Assert.Equal(0.02, log[1].T, 9);
        var s = Db.Signals(log);
        var drehzahl = s["Motor.Drehzahl"];
        Assert.Equal([0, 0.02, 0.04], drehzahl.T.Select(t => Math.Round(t, 9)));
        Assert.Equal([1000.0, 2000.0, 3000.0], drehzahl.Y);
        Assert.False(s.ContainsKey("Motor.Unbekannt"));
    }

    [Fact]
    public void Mitschnitt_ohne_Zeit_und_erweitert()
    {
        var log = CanLog.Parse("12345678#00FF\n123#R\n# Kommentar\n");
        Assert.Equal(2, log.Length);
        Assert.True(log[0].Extended);
        Assert.Equal(0x12345678u, log[0].Id);
        Assert.Equal(new byte[] { 0, 0xFF }, log[0].Data);
        Assert.Empty(log[1].Data);
        Assert.Equal(1, log[1].T);
    }

    [Fact]
    public void Fehler_mit_Zeile()
    {
        var e = Assert.Throws<ArgumentException>(() => Dbc.Parse("BO_ 1 A: 8 X\n SG_ kaputt : 0|8@1+ (1,0) [0|1]\n"));
        Assert.StartsWith("Dbc: DBC, Zeile 2", e.Message);
        e = Assert.Throws<ArgumentException>(() => Dbc.Parse("BO_ 1 A: 8 X\n SG_ s : 0|8@1+ (0,0) [0|1] \"\" X\n"));
        Assert.Contains("Faktor 0", e.Message);
        e = Assert.Throws<ArgumentException>(() => Db.Encode("Motor", new { Drehzal = 1 }));
        Assert.Contains("Drehzahl", e.Message);
        e = Assert.Throws<ArgumentException>(() => Db["Getriebe"]);
        Assert.Contains("Motor, Lenkung", e.Message);
        e = Assert.Throws<ArgumentException>(() => CanLog.Parse("(1.0) can0 XYZ#00"));
        Assert.Contains("Zeile 1", e.Message);
    }

    [Fact]
    public void Signal_ueber_das_Ende()
    {
        var e = Assert.Throws<ArgumentException>(() => Dbc.Parse("BO_ 1 A: 2 X\n SG_ s : 8|16@1+ (1,0) [0|1] \"\" X\n").Encode("A", new { s = 1 }));
        Assert.Contains("reicht über", e.Message);
    }
}
