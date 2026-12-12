using NUnit.Framework;
using SpiceSharp;
using SpiceSharp.Components;
using SpiceSharp.Entities;
using SpiceSharp.ParameterSets;
using SpiceSharp.Simulations;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace SpiceSharpTest.MatPerfekt
{
    /// <summary>
    /// MatPerfekt: Spice# itself no longer searches IParameterized&lt;P&gt; by reflection, the source generator writes
    /// ParameterSets into each class. These tests use reflection (only here) to check that nothing is missing.
    /// </summary>
    [TestFixture]
    public class ParameterSetsTests
    {
        private static IEnumerable<Type> Parameterized(Type t) =>
            t.GetInterfaces().Where(i => i.IsGenericType && i.GetGenericTypeDefinition() == typeof(IParameterized<>));

        /// <summary>The parameter sets as Spice# found them by reflection</summary>
        private static List<IParameterSet> ByReflection(object o) =>
            Parameterized(o.GetType()).Select(i => (IParameterSet)i.GetProperty("Parameters").GetValue(o)).ToList();

        [Test]
        public void When_TypeImplementsParameterized_Expect_ParameterSetsDeclared()
        {
            var missing = new List<string>();
            foreach (var type in new[] { typeof(Resistor).Assembly, typeof(ParameterSetsTests).Assembly }.SelectMany(a => a.GetTypes()))
            {
                if (!typeof(ParameterSetCollection).IsAssignableFrom(type))
                    continue;
                foreach (var i in Parameterized(type))
                {
                    // The class that introduces the interface must declare ParameterSets (generated or by hand)
                    var t = type;
                    while (t.BaseType != null && i.IsAssignableFrom(t.BaseType))
                        t = t.BaseType;
                    if (t.GetProperty(nameof(ParameterSetCollection.ParameterSets), BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly) == null)
                        missing.Add($"{t.FullName} ({i.GetGenericArguments()[0].Name})");
                }
            }
            Assert.That(missing.Distinct(), Is.Empty);
        }

        [Test]
        public void When_CircuitAndSimulations_Expect_SameParameterSetsAsReflection()
        {
            var ckt = new Circuit(
                new VoltageSource("V1", "in", "0", 1),
                new CurrentSource("I1", "in", "0", 1e-3),
                new Resistor("R1", "in", "a", 1e3),
                new Capacitor("C1", "a", "0", 1e-6),
                new Inductor("L1", "a", "b", 1e-3),
                new Inductor("L2", "b", "0", 1e-3),
                new MutualInductance("K1", "L1", "L2", 0.5),
                new Diode("D1", "a", "b", "dm"),
                new DiodeModel("dm"),
                new BipolarJunctionTransistor("Q1", "b", "a", "0", "0", "qm"),
                new BipolarJunctionTransistorModel("qm"),
                new Mosfet1("M1", "b", "a", "0", "0", "mod1"), new Mosfet1Model("mod1"),
                new Mosfet2("M2", "b", "a", "0", "0", "mod2"), new Mosfet2Model("mod2"),
                (IEntity)new Mosfet3("M3") { Model = "mod3" }.Connect("b", "a", "0", "0"), new Mosfet3Model("mod3"),
                new JFET("J1", "b", "a", "0", "jm"), new JFETModel("jm"),
                new VoltageControlledVoltageSource("E1", "e", "0", "a", "0", 2),
                new Resistor("R2", "e", "0", 1e3));
            foreach (IEntity entity in ckt)
                Check(entity, entity.Name);

            var sims = new ISimulation[] { new OP("op"), new DC("dc", "V1", 0, 1, 0.5), new AC("ac", new DecadeSweep(1, 1e3, 2)),
                new Transient("tran", 1e-6, 1e-5), new Noise("noise", "V1", "a", new DecadeSweep(1, 1e3, 2)) };
            foreach (var sim in sims)
            {
                Check(sim, sim.Name);
                foreach (var _ in sim.Run(ckt, Simulation.AfterSetup))
                {
                    foreach (IEntity entity in ckt)
                        foreach (var behavior in sim.EntityBehaviors[entity.Name])
                            Check(behavior, $"{sim.Name}/{entity.Name}/{behavior.GetType().FullName}");
                }
            }
        }

        private static void Check(IParameterSetCollection o, string what)
        {
            var expected = ByReflection(o);
            var actual = o.ParameterSets.ToList();
            Assert.That(actual, Is.EquivalentTo(expected), what);
        }
    }
}
