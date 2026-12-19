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
// Übungen, die zu Calisthenics gehören (Filter in der Auswahl)
const CALI = new Set(['liegestuetz', 'dips', 'klimmzuege', 'beinheben', 'plank', 'chin_ups', 'australian_rows', 'scap_pullups', 'dead_hang', 'muscle_up', 'ring_dips',
  'diamond_pushups', 'archer_pushups', 'pseudo_planche_pu', 'pike_pushups', 'hspu', 'handstand', 'l_sit', 'hollow_hold', 'front_lever', 'front_lever_raises',
  'back_lever', 'planche_lean', 'tuck_planche', 'pistol_squat', 'shrimp_squat', 'nordic_curl', 'dragon_flag', 'skin_the_cat', 'bw_wadenheben', 'hyperextensions', 'crunches', 'russian_twist', 'ausfallschritte', 'bulgarian']);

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
  // Calisthenics
  ['chin_ups', 'Chin-ups (Untergriff)', ['bizeps', 'lat'], ['oberer_ruecken', 'unterarme'], 'bw'],
  ['australian_rows', 'Australian Rows / Ring Rows', ['oberer_ruecken', 'lat'], ['bizeps'], 'bw'],
  ['scap_pullups', 'Scapula Pull-ups', ['oberer_ruecken', 'lat'], [], 'bw'],
  ['dead_hang', 'Dead Hang', ['unterarme'], ['lat', 'schultern'], 't'],
  ['muscle_up', 'Muscle-up', ['lat', 'brust', 'trizeps'], ['schultern', 'bizeps', 'bauch'], 'bw'],
  ['ring_dips', 'Ring Dips', ['brust', 'trizeps'], ['schultern'], 'bw'],
  ['diamond_pushups', 'Diamond Push-ups', ['trizeps', 'brust'], ['schultern'], 'bw'],
  ['archer_pushups', 'Archer Push-ups', ['brust'], ['trizeps', 'schultern'], 'bw'],
  ['pseudo_planche_pu', 'Pseudo Planche Push-ups', ['schultern', 'brust'], ['trizeps', 'bizeps', 'unterarme'], 'bw'],
  ['pike_pushups', 'Pike Push-ups', ['schultern'], ['trizeps'], 'bw'],
  ['hspu', 'Handstand-Liegestütze', ['schultern', 'trizeps'], ['oberer_ruecken'], 'bw'],
  ['handstand', 'Handstand halten', ['schultern'], ['bauch', 'unterarme', 'trizeps'], 't'],
  ['l_sit', 'L-Sit', ['bauch'], ['trizeps', 'quadrizeps'], 't'],
  ['hollow_hold', 'Hollow Body Hold', ['bauch'], [], 't'],
  ['front_lever', 'Front Lever (Halten)', ['lat', 'bauch'], ['oberer_ruecken', 'unterarme'], 't'],
  ['front_lever_raises', 'Front Lever Raises', ['lat', 'bauch'], ['oberer_ruecken'], 'bw'],
  ['back_lever', 'Back Lever (Halten)', ['lat', 'brust'], ['bizeps', 'schultern'], 't'],
  ['planche_lean', 'Planche Lean', ['schultern'], ['brust', 'bizeps', 'unterarme'], 't'],
  ['tuck_planche', 'Tuck Planche', ['schultern'], ['trizeps', 'brust', 'bauch'], 't'],
  ['pistol_squat', 'Pistol Squats', ['quadrizeps', 'gesaess'], ['waden'], 'bw'],
  ['shrimp_squat', 'Shrimp Squats', ['quadrizeps', 'gesaess'], [], 'bw'],
  ['nordic_curl', 'Nordic Curls', ['beinbeuger'], ['waden'], 'bw'],
  ['dragon_flag', 'Dragon Flag', ['bauch'], ['lat'], 'bw'],
  ['skin_the_cat', 'Skin the Cat', ['lat', 'schultern'], ['bizeps', 'bauch'], 'bw'],
  ['bw_wadenheben', 'Wadenheben einbeinig', ['waden'], [], 'bw'],
].map(([id, name, p, s, type]) => ({ id, name, primary: p, secondary: s, type: type || 'w', builtin: true, cali: CALI.has(id) }));

const DEFAULT_SETTINGS = {
  targetMin: 10,         // Ziel-Bereich: Sätze pro Muskelgruppe und Woche (Studienlage: ca. 10–20)
  targetMax: 20,
  defaultRest: 90,       // Sekunden
  sound: true,
  weekStartsMonday: true,
};

// Beispielpläne: [Name, Gruppe, [[Übung, Sätze, Wdh/Sek, Pause]]]
const SAMPLE_PLANS = [
  ['Push (Brust, Schultern, Trizeps)', 'Gym', [['bankdruecken', 4, 8, 120], ['schraegbank_kh', 3, 10], ['schulterdruecken', 3, 10], ['seitheben', 3, 15, 60], ['trizepsdruecken', 3, 12, 60]]],
  ['Pull (Rücken, Bizeps)', 'Gym', [['latzug', 4, 10, 120], ['rudern_lh', 3, 10], ['kabelrudern', 3, 12], ['face_pulls', 3, 15, 60], ['bizepscurls', 3, 12, 60]]],
  ['Beine & Bauch', 'Gym', [['kniebeuge', 4, 8, 150], ['rum_kreuzheben', 3, 10, 120], ['beinpresse', 3, 12], ['beinbeuger_m', 3, 12, 60], ['wadenheben', 4, 15, 60], ['kabel_crunch', 3, 15, 60]]],
  ['Ganzkörper Gym', 'Gym', [['kniebeuge', 3, 8, 120], ['bankdruecken', 3, 8, 120], ['rudern_kh', 3, 10], ['schulterdruecken', 3, 10], ['rum_kreuzheben', 3, 10], ['crunches', 3, 15, 60]]],
  ['Cali Push', 'Calisthenics', [['dips', 4, 8, 120], ['pseudo_planche_pu', 3, 10, 90], ['pike_pushups', 3, 8, 90], ['diamond_pushups', 3, 12, 60], ['l_sit', 3, 20, 60]]],
  ['Cali Pull', 'Calisthenics', [['klimmzuege', 4, 6, 150], ['australian_rows', 3, 12, 90], ['chin_ups', 3, 8, 120], ['front_lever_raises', 3, 6, 90], ['hollow_hold', 3, 30, 60]]],
  ['Cali Beine & Core', 'Calisthenics', [['bulgarian', 3, 10, 90], ['pistol_squat', 3, 5, 90], ['nordic_curl', 3, 5, 120], ['bw_wadenheben', 3, 15, 60], ['beinheben', 3, 10, 60], ['plank', 3, 45, 60]]],
  ['Cali Skills', 'Calisthenics', [['handstand', 5, 30, 90], ['front_lever', 4, 10, 120], ['planche_lean', 4, 20, 90], ['muscle_up', 4, 3, 150]]],
];

// Übungen, die standardmäßig pro Seite (einarmig/einbeinig) erfasst werden
const UNI = new Set(['rudern_kh', 'bulgarian', 'pistol_squat', 'shrimp_squat', 'archer_pushups', 'bw_wadenheben', 'ausfallschritte']);
