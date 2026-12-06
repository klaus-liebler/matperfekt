using System.Text.Json;
using System.Text.Json.Nodes;
using MatPerfekt.Compiler;

// precompile: liest {"name": "Quelltext", …} von stdin und schreibt {"api": Kennung, "images": {"name": Base64},
// "errors": {"name": "Zeile n: Meldung"}} nach stdout. Die Assemblies passen nur zur Skript-API mit dieser Kennung
// (ScriptRunner.ApiVersion); die Web-App übersetzt sonst den Quelltext.
if (args is not ["precompile"])
{
    Console.Error.WriteLine("Aufruf: MatPerfekt.Tool precompile < skripte.json > uebersetzt.json");
    return 2;
}
var input = JsonNode.Parse(Console.In.ReadToEnd())!.AsObject();
var images = new JsonObject();
var errors = new JsonObject();
foreach (var (name, source) in input)
{
    var (image, diagnostics) = ScriptRunner.Precompile(source!.GetValue<string>(), "MatPerfekt.Tutorial." + name);
    if (image != null) images[name] = Convert.ToBase64String(image);
    else errors[name] = string.Join("; ", diagnostics.Where(d => d.Severity == "error").Select(d => $"Zeile {d.Line}: {d.Message}"));
}
Console.Out.Write(new JsonObject { ["api"] = ScriptRunner.ApiVersion, ["images"] = images, ["errors"] = errors }.ToJsonString());
return errors.Count == 0 ? 0 : 1;
