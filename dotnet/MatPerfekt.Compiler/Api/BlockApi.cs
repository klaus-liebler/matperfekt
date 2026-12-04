// MatPerfekt Block-API. Dieser Quelltext wird in jede Kompilierung eines Benutzerblocks eingebettet.
//
// Ein Block ist eine Klasse, die von Block erbt und mit [Block] markiert ist.
// Felder vom Typ double werden über Attribute zu Ports, Parametern und Zuständen:
//   [Input]       Eingang (in Deklarationsreihenfolge)
//   [Output]      Ausgang
//   [Param]       Parameter; der Feld-Initialwert ist der Standardwert
//   [State]       kontinuierlicher Zustand (wird vom Solver integriert)
//   [Derivative]  Ableitung zum i-ten [State] (gleiche Reihenfolge)
namespace MatPerfekt.Blocks
{
    [System.AttributeUsage(System.AttributeTargets.Class)]
    public sealed class BlockAttribute : System.Attribute
    {
        public BlockAttribute(string name) { Name = name; }
        public string Name { get; }
        public string Category { get; set; } = "Benutzer";
        /// <summary>true, wenn Output() die Eingänge liest (Standard). false für reine Zustands-/Quellenblöcke.</summary>
        public bool DirectFeedthrough { get; set; } = true;
    }

    [System.AttributeUsage(System.AttributeTargets.Field)] public sealed class InputAttribute : System.Attribute { }
    [System.AttributeUsage(System.AttributeTargets.Field)] public sealed class OutputAttribute : System.Attribute { }
    [System.AttributeUsage(System.AttributeTargets.Field)] public sealed class StateAttribute : System.Attribute { }
    [System.AttributeUsage(System.AttributeTargets.Field)] public sealed class DerivativeAttribute : System.Attribute { }
    [System.AttributeUsage(System.AttributeTargets.Field)]
    public sealed class ParamAttribute : System.Attribute
    {
        /// <summary>Im Betrieb (Monitor &amp; Tune) verstellbar.</summary>
        public bool Tunable { get; set; }
    }

    public abstract class Block
    {
        /// <summary>Einmal vor der Simulation, nachdem die Parameter gesetzt sind. Hier Zustände initialisieren.</summary>
        public virtual void Init() { }
        /// <summary>Ausgänge aus Eingängen, Zuständen und Parametern berechnen.</summary>
        public abstract void Output(double t);
        /// <summary>Ableitungen der Zustände berechnen.</summary>
        public virtual void Derivative(double t) { }
    }
}
