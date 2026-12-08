// Welche Eingänge physikalischer Blöcke sind Anschlüsse (ohne Richtung, beliebig viele Leitungen)? Für Model.Connect im
// Skript, das die Bauteile selbst nicht kennt. Muss zu Simulation/PhysicalLibrary.cs passen (PhysicalTests prüft das).
namespace MatPerfekt.Numerics
{
    internal static class PhysicalPorts
    {
        /// <summary>Zahl der Signaleingänge je physikalischem Blocktyp; die Eingänge danach sind Anschlüsse</summary>
        public static readonly System.Collections.Generic.Dictionary<string, int> SignalInputs = new()
        {
            ["ElectricalReference"] = 0, ["Resistor"] = 0, ["Capacitor"] = 0, ["Inductor"] = 0, ["VoltageSourceDC"] = 0, ["CurrentSourceDC"] = 0,
            ["ControlledVoltageSource"] = 1, ["ControlledCurrentSource"] = 1, ["VoltageSensor"] = 0, ["CurrentSensor"] = 0, ["Diode"] = 0,
            ["ElectricalSwitch"] = 1, ["RotationalReference"] = 0, ["Inertia"] = 0, ["RotationalSpring"] = 0, ["RotationalDamper"] = 0,
            ["RotationalFriction"] = 0, ["TorqueSource"] = 1, ["AngularVelocitySource"] = 1, ["RotationalMotionSensor"] = 0, ["TorqueSensor"] = 0,
            ["Gear"] = 0, ["TranslationalReference"] = 0, ["Mass"] = 0, ["TranslationalSpring"] = 0, ["TranslationalDamper"] = 0,
            ["TranslationalFriction"] = 0, ["ForceSource"] = 1, ["VelocitySource"] = 1, ["TranslationalMotionSensor"] = 0, ["ForceSensor"] = 0,
            ["DCMotor"] = 0, ["WheelAxle"] = 0, ["PhysicalNode"] = 0,
            // Hydraulik (Simulation/Hydraulics.cs)
            ["HydraulicReference"] = 0, ["HydraulicPressureSource"] = 0, ["ControlledPressureSource"] = 1, ["HydraulicFlowSource"] = 0,
            ["ControlledHydraulicFlowSource"] = 1, ["PressureSensor"] = 0, ["HydraulicFlowSensor"] = 0, ["Orifice"] = 0, ["VariableOrifice"] = 1,
            ["HydraulicPipe"] = 0, ["HydraulicVolume"] = 0, ["ReliefValve"] = 0, ["CheckValve"] = 0, ["DirectionalValve43"] = 1,
            ["DoubleActingCylinder"] = 0, ["SingleActingCylinder"] = 0, ["HydraulicPump"] = 0, ["HydraulicMotor"] = 0,
            // Antriebsstrang (Simulation/Driveline.cs)
            ["Clutch"] = 1, ["Brake"] = 1, ["Gearbox"] = 1, ["Differential"] = 0, ["Tire"] = 0, ["VehicleBody"] = 0, ["Engine"] = 1, ["ElectricMotor"] = 1,
            // Mehrkörper (Simulation/Multibody.cs): Rahmen-Anschlüsse hinter den Signaleingängen
            ["MbWorld"] = 0, ["MbTransform"] = 0, ["MbSolid"] = 0, ["MbRevolute"] = 1, ["MbPrismatic"] = 1, ["MbSensor"] = 0, ["MbForce"] = 3,
        };

        public static bool IsConnector(string type, int input) => SignalInputs.TryGetValue(type, out var n) && input >= n;
    }
}
