// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.
// PID-Entwurf für eine PT3-Strecke
Tf Gs = Tf(new double[] { 1 }, new double[] { 1, 3, 3, 1 });
PidTuneResult C = Pidtune(Gs, "PID");
Tf Gw = Feedback(((Tf)(C)) * Gs, 1);
StepInfoResult info = StepInfo(Gw);
Fprintf("Anregelzeit %.2f s, Überschwingen %.1f %%\\n", info.RiseTime, info.Overshoot);
Subplot(2, 1, 1);
Step(Gw);
Title("Führungsverhalten");
Subplot(2, 1, 2);
Step(Feedback(Gs, ((Tf)(C))));
Title("Störverhalten");
