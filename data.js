// Muskelgruppen und Standard-Übungen
const MUSCLES = {
  brust: 'Brust',
  schultern: 'Schultern',
  trizeps: 'Trizeps',
  bizeps: 'Bizeps',
  unterarme: 'Unterarme',
  lat: 'Latissimus',
  oberer_ruecken: 'Oberer Rücken',
  unterer_ruecken: 'Unterer Rücken',
  bauch: 'Bauch',
  quadrizeps: 'Quadrizeps',
  beinbeuger: 'Beinbeuger',
  gesaess: 'Gesäß',
  waden: 'Waden',
};

// p = primär (zählt 1 Satz), s = sekundär (zählt 0,5 Satz)
// type: 'w' = Gewicht + Wdh., 'bw' = Körpergewicht (Zusatzgewicht optional), 't' = Zeit (Sekunden)
const DEFAULT_EXERCISES = [
  ['bankdruecken', 'Bankdrücken (Langhantel)', ['brust'], ['trizeps', 'schultern']],
  ['schraegbank_kh', 'Schrägbankdrücken (Kurzhantel)', ['brust', 'schultern'], ['trizeps']],
  ['kh_bankdruecken', 'Bankdrücken (Kurzhantel)', ['brust'], ['trizeps', 'schultern']],
  ['butterfly', 'Butterfly / Fliegende', ['brust'], ['schultern']],
  ['kabelzug_cross', 'Cable Crossover', ['brust'], []],
  ['liegestuetz', 'Liegestütze', ['brust'], ['trizeps', 'schultern', 'bauch'], 'bw'],
  ['dips', 'Dips', ['brust', 'trizeps'], ['schultern'], 'bw'],
  ['schulterdruecken', 'Schulterdrücken (Kurzhantel)', ['schultern'], ['trizeps']],
  ['military_press', 'Military Press (Langhantel)', ['schultern'], ['trizeps', 'oberer_ruecken']],
  ['seitheben', 'Seitheben', ['schultern'], []],
  ['face_pulls', 'Face Pulls', ['schultern', 'oberer_ruecken'], []],
  ['reverse_fly', 'Reverse Butterfly', ['schultern', 'oberer_ruecken'], []],
  ['klimmzuege', 'Klimmzüge', ['lat'], ['bizeps', 'oberer_ruecken', 'unterarme'], 'bw'],
  ['latzug', 'Latzug', ['lat'], ['bizeps', 'oberer_ruecken']],
  ['rudern_lh', 'Rudern vorgebeugt (Langhantel)', ['oberer_ruecken', 'lat'], ['bizeps', 'unterer_ruecken']],
  ['rudern_kh', 'Einarmiges Rudern (Kurzhantel)', ['lat', 'oberer_ruecken'], ['bizeps']],
  ['kabelrudern', 'Kabelrudern sitzend', ['oberer_ruecken', 'lat'], ['bizeps']],
  ['shrugs', 'Shrugs', ['oberer_ruecken'], ['unterarme']],
  ['kreuzheben', 'Kreuzheben', ['unterer_ruecken', 'gesaess', 'beinbeuger'], ['oberer_ruecken', 'quadrizeps', 'unterarme']],
  ['rum_kreuzheben', 'Rumänisches Kreuzheben', ['beinbeuger', 'gesaess'], ['unterer_ruecken']],
  ['hyperextensions', 'Hyperextensions', ['unterer_ruecken'], ['gesaess', 'beinbeuger'], 'bw'],
  ['bizepscurls', 'Bizepscurls (Kurzhantel)', ['bizeps'], ['unterarme']],
  ['lh_curls', 'Bizepscurls (Langhantel)', ['bizeps'], ['unterarme']],
  ['hammercurls', 'Hammercurls', ['bizeps', 'unterarme'], []],
  ['trizepsdruecken', 'Trizepsdrücken am Kabel', ['trizeps'], []],
  ['french_press', 'French Press / Skullcrusher', ['trizeps'], []],
  ['overhead_trizeps', 'Trizepsstrecken über Kopf', ['trizeps'], []],
  ['kniebeuge', 'Kniebeuge (Langhantel)', ['quadrizeps', 'gesaess'], ['unterer_ruecken', 'beinbeuger']],
  ['beinpresse', 'Beinpresse', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['ausfallschritte', 'Ausfallschritte', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['bulgarian', 'Bulgarian Split Squats', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['beinstrecker', 'Beinstrecker', ['quadrizeps'], []],
  ['beinbeuger_m', 'Beinbeuger (Maschine)', ['beinbeuger'], ['waden']],
  ['hip_thrust', 'Hip Thrust', ['gesaess'], ['beinbeuger']],
  ['wadenheben', 'Wadenheben', ['waden'], []],
  ['crunches', 'Crunches', ['bauch'], [], 'bw'],
  ['beinheben', 'Beinheben hängend', ['bauch'], ['unterarme'], 'bw'],
  ['plank', 'Plank', ['bauch'], ['schultern'], 't'],
  ['russian_twist', 'Russian Twists', ['bauch'], [], 'bw'],
  ['kabel_crunch', 'Kabel-Crunch', ['bauch'], []],
].map(([id, name, p, s, type]) => ({ id, name, primary: p, secondary: s, type: type || 'w', builtin: true }));

const DEFAULT_SETTINGS = {
  weeklyTarget: 10,      // Ziel-Sätze pro Muskelgruppe und Woche
  defaultRest: 90,       // Sekunden
  sound: true,
  weekStartsMonday: true,
};
