// Takt für Läufe in Echtzeit: Zeitgeber in einem Worker drosselt der Browser nicht, wenn das Fenster im Hintergrund liegt
// (anders als setInterval im Hauptthread: dort höchstens einmal je Sekunde, nach 5 Minuten einmal je Minute).
// Nachricht: Abstand in ms, 0 hält an. Antwort: 0 je Takt.
let timer: ReturnType<typeof setInterval> | undefined;
self.onmessage = (e: MessageEvent<number>) => {
  clearInterval(timer);
  timer = e.data > 0 ? setInterval(() => self.postMessage(0), e.data) : undefined;
};
