// Muskelgruppen und Standard-Übungen
const MUSCLES = {
  brust: 'Chest',
  schultern: 'Shoulders',
  trizeps: 'Triceps',
  bizeps: 'Biceps',
  unterarme: 'Forearms',
  lat: 'Lats',
  oberer_ruecken: 'Upper back',
  unterer_ruecken: 'Lower back',
  bauch: 'Abs',
  quadrizeps: 'Quads',
  beinbeuger: 'Hamstrings',
  gesaess: 'Glutes',
  waden: 'Calves',
};

// p = primär (zählt 1 Satz), s = sekundär (zählt 0,5 Satz)
// type: 'w' = Gewicht + Wdh., 'bw' = Körpergewicht (Zusatzgewicht optional), 't' = Zeit (Sekunden)
// Übungen, die zu Calisthenics gehören (Filter in der Auswahl)
const CALI = new Set(['liegestuetz', 'dips', 'klimmzuege', 'beinheben', 'plank', 'chin_ups', 'australian_rows', 'scap_pullups', 'dead_hang', 'muscle_up', 'ring_dips',
  'diamond_pushups', 'archer_pushups', 'pseudo_planche_pu', 'pike_pushups', 'hspu', 'handstand', 'l_sit', 'hollow_hold', 'front_lever', 'front_lever_raises',
  'back_lever', 'planche_lean', 'tuck_planche', 'pistol_squat', 'shrimp_squat', 'nordic_curl', 'dragon_flag', 'skin_the_cat', 'bw_wadenheben', 'hyperextensions', 'crunches', 'russian_twist', 'ausfallschritte', 'bulgarian']);

const DEFAULT_EXERCISES = [
  ['bankdruecken', 'Bench Press (Barbell)', ['brust'], ['trizeps', 'schultern']],
  ['schraegbank_kh', 'Incline Bench Press (Dumbbell)', ['brust', 'schultern'], ['trizeps']],
  ['kh_bankdruecken', 'Bench Press (Dumbbell)', ['brust'], ['trizeps', 'schultern']],
  ['butterfly', 'Chest Fly / Pec Deck', ['brust'], ['schultern']],
  ['kabelzug_cross', 'Cable Crossover', ['brust'], []],
  ['liegestuetz', 'Push-ups', ['brust'], ['trizeps', 'schultern', 'bauch'], 'bw'],
  ['dips', 'Dips', ['brust', 'trizeps'], ['schultern'], 'bw'],
  ['schulterdruecken', 'Shoulder Press (Dumbbell)', ['schultern'], ['trizeps']],
  ['military_press', 'Overhead Press (Barbell)', ['schultern'], ['trizeps', 'oberer_ruecken']],
  ['seitheben', 'Lateral Raise', ['schultern'], []],
  ['face_pulls', 'Face Pulls', ['schultern', 'oberer_ruecken'], []],
  ['reverse_fly', 'Reverse Fly', ['schultern', 'oberer_ruecken'], []],
  ['klimmzuege', 'Pull-ups', ['lat'], ['bizeps', 'oberer_ruecken', 'unterarme'], 'bw'],
  ['latzug', 'Lat Pulldown', ['lat'], ['bizeps', 'oberer_ruecken']],
  ['rudern_lh', 'Bent-over Row (Barbell)', ['oberer_ruecken', 'lat'], ['bizeps', 'unterer_ruecken']],
  ['rudern_kh', 'One-arm Row (Dumbbell)', ['lat', 'oberer_ruecken'], ['bizeps']],
  ['kabelrudern', 'Seated Cable Row', ['oberer_ruecken', 'lat'], ['bizeps']],
  ['shrugs', 'Shrugs', ['oberer_ruecken'], ['unterarme']],
  ['kreuzheben', 'Deadlift', ['unterer_ruecken', 'gesaess', 'beinbeuger'], ['oberer_ruecken', 'quadrizeps', 'unterarme']],
  ['rum_kreuzheben', 'Romanian Deadlift', ['beinbeuger', 'gesaess'], ['unterer_ruecken']],
  ['hyperextensions', 'Back Extensions', ['unterer_ruecken'], ['gesaess', 'beinbeuger'], 'bw'],
  ['bizepscurls', 'Biceps Curl (Dumbbell)', ['bizeps'], ['unterarme']],
  ['lh_curls', 'Biceps Curl (Barbell)', ['bizeps'], ['unterarme']],
  ['hammercurls', 'Hammer Curl', ['bizeps', 'unterarme'], []],
  ['trizepsdruecken', 'Triceps Pushdown (Cable)', ['trizeps'], []],
  ['french_press', 'Skull Crusher', ['trizeps'], []],
  ['overhead_trizeps', 'Overhead Triceps Extension', ['trizeps'], []],
  ['kniebeuge', 'Back Squat (Barbell)', ['quadrizeps', 'gesaess'], ['unterer_ruecken', 'beinbeuger']],
  ['beinpresse', 'Leg Press', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['ausfallschritte', 'Lunges', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['bulgarian', 'Bulgarian Split Squats', ['quadrizeps', 'gesaess'], ['beinbeuger']],
  ['beinstrecker', 'Leg Extension', ['quadrizeps'], []],
  ['beinbeuger_m', 'Leg Curl (Machine)', ['beinbeuger'], ['waden']],
  ['hip_thrust', 'Hip Thrust', ['gesaess'], ['beinbeuger']],
  ['wadenheben', 'Calf Raise', ['waden'], []],
  ['crunches', 'Crunches', ['bauch'], [], 'bw'],
  ['beinheben', 'Hanging Leg Raise', ['bauch'], ['unterarme'], 'bw'],
  ['plank', 'Plank', ['bauch'], ['schultern'], 't'],
  ['russian_twist', 'Russian Twists', ['bauch'], [], 'bw'],
  ['kabel_crunch', 'Cable Crunch', ['bauch'], []],
  // Calisthenics
  ['chin_ups', 'Chin-ups', ['bizeps', 'lat'], ['oberer_ruecken', 'unterarme'], 'bw'],
  ['australian_rows', 'Australian Rows / Ring Rows', ['oberer_ruecken', 'lat'], ['bizeps'], 'bw'],
  ['scap_pullups', 'Scapula Pull-ups', ['oberer_ruecken', 'lat'], [], 'bw'],
  ['dead_hang', 'Dead Hang', ['unterarme'], ['lat', 'schultern'], 't'],
  ['muscle_up', 'Muscle-up', ['lat', 'brust', 'trizeps'], ['schultern', 'bizeps', 'bauch'], 'bw'],
  ['ring_dips', 'Ring Dips', ['brust', 'trizeps'], ['schultern'], 'bw'],
  ['diamond_pushups', 'Diamond Push-ups', ['trizeps', 'brust'], ['schultern'], 'bw'],
  ['archer_pushups', 'Archer Push-ups', ['brust'], ['trizeps', 'schultern'], 'bw'],
  ['pseudo_planche_pu', 'Pseudo Planche Push-ups', ['schultern', 'brust'], ['trizeps', 'bizeps', 'unterarme'], 'bw'],
  ['pike_pushups', 'Pike Push-ups', ['schultern'], ['trizeps'], 'bw'],
  ['hspu', 'Handstand Push-ups', ['schultern', 'trizeps'], ['oberer_ruecken'], 'bw'],
  ['handstand', 'Handstand Hold', ['schultern'], ['bauch', 'unterarme', 'trizeps'], 't'],
  ['l_sit', 'L-Sit', ['bauch'], ['trizeps', 'quadrizeps'], 't'],
  ['hollow_hold', 'Hollow Body Hold', ['bauch'], [], 't'],
  ['front_lever', 'Front Lever Hold', ['lat', 'bauch'], ['oberer_ruecken', 'unterarme'], 't'],
  ['front_lever_raises', 'Front Lever Raises', ['lat', 'bauch'], ['oberer_ruecken'], 'bw'],
  ['back_lever', 'Back Lever Hold', ['lat', 'brust'], ['bizeps', 'schultern'], 't'],
  ['planche_lean', 'Planche Lean', ['schultern'], ['brust', 'bizeps', 'unterarme'], 't'],
  ['tuck_planche', 'Tuck Planche', ['schultern'], ['trizeps', 'brust', 'bauch'], 't'],
  ['pistol_squat', 'Pistol Squats', ['quadrizeps', 'gesaess'], ['waden'], 'bw'],
  ['shrimp_squat', 'Shrimp Squats', ['quadrizeps', 'gesaess'], [], 'bw'],
  ['nordic_curl', 'Nordic Curls', ['beinbeuger'], ['waden'], 'bw'],
  ['dragon_flag', 'Dragon Flag', ['bauch'], ['lat'], 'bw'],
  ['skin_the_cat', 'Skin the Cat', ['lat', 'schultern'], ['bizeps', 'bauch'], 'bw'],
  ['bw_wadenheben', 'Single-leg Calf Raise', ['waden'], [], 'bw'],
].map(([id, name, p, s, type]) => ({ id, name, primary: p, secondary: s, type: type || 'w', builtin: true, cali: CALI.has(id) }));

const DEFAULT_SETTINGS = {
  targetMin: 10,         // Ziel-Bereich: Sätze pro Muskelgruppe und Woche (Studienlage: ca. 10–20)
  targetMax: 20,
  easyWeight: 0.25,      // so viel zählt ein leichter Satz fürs Muskelvolumen
  defaultRest: 90,       // Sekunden
  sound: true,
  weekStartsMonday: true,
};

// Beispielpläne: [Name, Gruppe, [[Übung, Sätze, Wdh/Sek, Pause]]]
const SAMPLE_PLANS = [
  ['Push (Chest, Shoulders, Triceps)', 'Gym', [['bankdruecken', 4, 8, 120], ['schraegbank_kh', 3, 10], ['schulterdruecken', 3, 10], ['seitheben', 3, 15, 60], ['trizepsdruecken', 3, 12, 60]]],
  ['Pull (Back, Biceps)', 'Gym', [['latzug', 4, 10, 120], ['rudern_lh', 3, 10], ['kabelrudern', 3, 12], ['face_pulls', 3, 15, 60], ['bizepscurls', 3, 12, 60]]],
  ['Legs & Abs', 'Gym', [['kniebeuge', 4, 8, 150], ['rum_kreuzheben', 3, 10, 120], ['beinpresse', 3, 12], ['beinbeuger_m', 3, 12, 60], ['wadenheben', 4, 15, 60], ['kabel_crunch', 3, 15, 60]]],
  ['Full Body Gym', 'Gym', [['kniebeuge', 3, 8, 120], ['bankdruecken', 3, 8, 120], ['rudern_kh', 3, 10], ['schulterdruecken', 3, 10], ['rum_kreuzheben', 3, 10], ['crunches', 3, 15, 60]]],
  ['Cali Push', 'Calisthenics', [['dips', 4, 8, 120], ['pseudo_planche_pu', 3, 10, 90], ['pike_pushups', 3, 8, 90], ['diamond_pushups', 3, 12, 60], ['l_sit', 3, 20, 60]]],
  ['Cali Pull', 'Calisthenics', [['klimmzuege', 4, 6, 150], ['australian_rows', 3, 12, 90], ['chin_ups', 3, 8, 120], ['front_lever_raises', 3, 6, 90], ['hollow_hold', 3, 30, 60]]],
  ['Cali Legs & Core', 'Calisthenics', [['bulgarian', 3, 10, 90], ['pistol_squat', 3, 5, 90], ['nordic_curl', 3, 5, 120], ['bw_wadenheben', 3, 15, 60], ['beinheben', 3, 10, 60], ['plank', 3, 45, 60]]],
  ['Cali Skills', 'Calisthenics', [['handstand', 5, 30, 90], ['front_lever', 4, 10, 120], ['planche_lean', 4, 20, 90], ['muscle_up', 4, 3, 150]]],
];

// Übungen, die standardmäßig pro Seite (einarmig/einbeinig) erfasst werden
const UNI = new Set(['rudern_kh', 'bulgarian', 'pistol_squat', 'shrimp_squat', 'archer_pushups', 'bw_wadenheben', 'ausfallschritte']);

// Gelenke/Sehnen für die Belastungs-Übersicht
const JOINTS = { schulter: 'Shoulder', ellbogen: 'Elbow', handgelenk: 'Wrist', knie: 'Knee', huefte: 'Hip & lower back' };
// Welche Gelenke ein Muskel mitbelastet (für Übungen ohne eigene Angabe, z. B. eigene Übungen)
const MUSCLE_JOINTS = {
  brust: ['schulter', 'ellbogen'], schultern: ['schulter'], trizeps: ['ellbogen'], bizeps: ['ellbogen'], unterarme: ['handgelenk', 'ellbogen'],
  lat: ['schulter', 'ellbogen'], oberer_ruecken: ['schulter'], unterer_ruecken: ['huefte'], bauch: [], quadrizeps: ['knie'],
  beinbeuger: ['knie', 'huefte'], gesaess: ['huefte'], waden: [],
};
// Übungen mit besonders hoher Sehnen-/Gelenkbelastung (Faktor > 1). Gerade-Arm-Skills belasten v. a. Bizepssehne/Ellbogen.
const JOINT_OVERRIDE = {
  planche_lean: { schulter: 1.5, ellbogen: 1.5, handgelenk: 1.5 },
  tuck_planche: { schulter: 1.5, ellbogen: 1.5, handgelenk: 1.5 },
  pseudo_planche_pu: { schulter: 1.3, ellbogen: 1.3, handgelenk: 1.4 },
  front_lever: { schulter: 1.3, ellbogen: 1.5 },
  front_lever_raises: { schulter: 1.3, ellbogen: 1.5 },
  back_lever: { schulter: 1.5, ellbogen: 1.6 },
  skin_the_cat: { schulter: 1.5, ellbogen: 1.3 },
  muscle_up: { schulter: 1.4, ellbogen: 1.4, handgelenk: 1.2 },
  handstand: { schulter: 1, handgelenk: 1.3 },
  hspu: { schulter: 1.3, ellbogen: 1, handgelenk: 1.3 },
  ring_dips: { schulter: 1.4, ellbogen: 1.1 },
  dips: { schulter: 1.2, ellbogen: 1 },
  l_sit: { handgelenk: 1, ellbogen: 0.6, huefte: 0.5 },
  kreuzheben: { huefte: 1.4, knie: 0.7, handgelenk: 0.5 },
  kniebeuge: { knie: 1.2, huefte: 1.2 },
  rum_kreuzheben: { huefte: 1.3, knie: 0.5 },
  pistol_squat: { knie: 1.4, huefte: 0.8 },
  shrimp_squat: { knie: 1.3, huefte: 0.6 },
  nordic_curl: { knie: 1.4, huefte: 0.5 },
  bankdruecken: { schulter: 1.1, ellbogen: 1, handgelenk: 0.5 },
  military_press: { schulter: 1.2, ellbogen: 1, handgelenk: 0.5 },
  french_press: { ellbogen: 1.3 },
  lh_curls: { ellbogen: 1.1, handgelenk: 0.6 },
};
const STRAIGHT_ARM = new Set(['planche_lean', 'tuck_planche', 'front_lever', 'front_lever_raises', 'back_lever', 'skin_the_cat', 'pseudo_planche_pu']);

// Alte deutsche Namen von Beispielplänen -> englisch (Migration ab v1.5)
const PLAN_RENAME = { 'Push (Brust, Schultern, Trizeps)': 'Push (Chest, Shoulders, Triceps)', 'Pull (Rücken, Bizeps)': 'Pull (Back, Biceps)', 'Beine & Bauch': 'Legs & Abs', 'Ganzkörper Gym': 'Full Body Gym', 'Ganzkörper': 'Full Body', 'Cali Beine & Core': 'Cali Legs & Core', 'Freies Training': 'Workout' };
