namespace MatPerfekt.Compiler;

public sealed record Diagnostic(string Severity, string Id, string Message, int Line, int Column, int EndLine, int EndColumn);

public sealed record ParamInfo(string Name, double Default, bool Tunable);

public sealed record BlockInfo(
    string Type,          // vollständiger .NET-Typname, eindeutig
    string Name,
    string Category,
    bool DirectFeedthrough,
    string[] Inputs,
    string[] Outputs,
    ParamInfo[] Params,
    int States,
    string? Device = null,        // Bytecode für das Gerät (DeviceCode.cs), Base64
    string? DeviceError = null);  // warum der Block nicht auf dem Gerät läuft

public sealed record CompileResult(bool Success, Diagnostic[] Diagnostics, BlockInfo[] Blocks, double Milliseconds);
