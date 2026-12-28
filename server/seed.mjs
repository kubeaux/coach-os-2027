// Données de départ de CoachOS 2027, issues de data/athlete-profile.md (profil de Nathan).
// Utilisé uniquement par server.mjs quand data/coach-db.json n'existe pas encore.

const CUE_STD =
  'Descente contrôlée 2–3 s, amplitude complète (accent sur la position étirée), aucun élan pour tricher.'

const ex = (id, name, muscles, repMin, repMax, kind, extra = {}) => ({
  id,
  name,
  muscles,
  sets: 2,
  repMin,
  repMax,
  kind,
  restSec: kind === 'poly' ? 150 : 105,
  increment: kind === 'poly' ? 2.5 : 1.25,
  cue: CUE_STD,
  ...extra,
})

const presse = (id, a, b) =>
  ex(id, 'Presse à cuisses', ['Quadris'], a, b, 'poly', {
    increment: 5,
    cue: 'Pieds à largeur d’épaules, descends profond sans décoller le bassin. ' + CUE_STD,
  })

const lowerA = {
  id: 'lowerA',
  name: 'Lower A',
  group: 'Bas du corps',
  weekdays: [1],
  exercises: [
    presse('lowerA-presse', 8, 12),
    ex('lowerA-rdl', 'Soulevé de terre roumain haltères', ['Ischios'], 8, 12, 'poly', {
      cue: 'Dos neutre, hanches qui reculent, haltères collés aux jambes. ' + CUE_STD,
    }),
    ex('lowerA-leg-ext', 'Leg extension', ['Quadris'], 10, 15, 'iso'),
    ex('lowerA-leg-curl', 'Leg curl', ['Ischios'], 10, 15, 'iso'),
    ex('lowerA-mollets', 'Mollets', ['Mollets'], 10, 15, 'iso', {
      cue: 'Étirement complet en bas, pause 1 s, montée maximale.',
    }),
    ex('lowerA-crunch', 'Crunch à la poulie', ['Abdos'], 10, 15, 'iso'),
  ],
}

const upperA = {
  id: 'upperA',
  name: 'Upper A',
  group: 'Haut du corps',
  weekdays: [3],
  exercises: [
    ex('upperA-dev-incline', 'Développé incliné haltères (15 à 30°)', ['Haut des pecs', 'Pecs'], 6, 10, 'poly', {
      startLoad: '16 kg par main',
      cue: 'Omoplates serrées et basses, coudes à 45–60° du torse. ' + CUE_STD,
    }),
    ex('upperA-rowing', 'Rowing buste appuyé', ['Dos'], 8, 12, 'poly', {
      startLoad: 'à calibrer',
      cue: 'Poitrine plaquée, tire les coudes vers les hanches, étire complètement en bas. ' + CUE_STD,
    }),
    ex('upperA-ecarte', 'Écarté poulie de bas en haut', ['Haut des pecs', 'Pecs'], 10, 15, 'iso', {
      startLoad: 'à calibrer',
    }),
    ex('upperA-tirage', 'Tirage vertical prise neutre', ['Dos'], 8, 12, 'poly', {
      startLoad: '35 kg',
      cue: 'Épaules basses loin des oreilles, étirement complet en haut. ' + CUE_STD,
    }),
    ex('upperA-lateral', 'Élévation latérale poulie', ['Épaules/Delts'], 12, 20, 'iso', {
      startLoad: '1,25 kg',
      cue: 'Monte dans le plan de l’omoplate (~30° vers l’avant), sans hausser les trapèzes. ' + CUE_STD,
    }),
    ex('upperA-curl-incline', 'Curl incliné haltères', ['Biceps'], 10, 15, 'iso', {
      startLoad: '6 kg par main',
      superset: 'SS1',
      cue: 'Coude fixe, étirement complet en bas. ' + CUE_STD,
    }),
    ex('upperA-ext-triceps', 'Extension triceps au-dessus de la tête (poulie)', ['Triceps'], 10, 15, 'iso', {
      startLoad: 'à calibrer',
      superset: 'SS1',
      cue: 'Coudes serrés vers l’avant, étirement maximal derrière la tête. ' + CUE_STD,
    }),
  ],
}

const fullBody = {
  id: 'fullBody',
  name: 'Full Body (accent haut du corps)',
  group: 'Corps entier',
  weekdays: [6],
  exercises: [
    ex('fullBody-dev-incline', 'Développé incliné machine ou Smith', ['Haut des pecs', 'Pecs'], 8, 12, 'poly', {
      startLoad: 'à calibrer',
    }),
    ex('fullBody-tirage', 'Tirage vertical prise neutre', ['Dos'], 8, 12, 'poly', { startLoad: '35 kg' }),
    presse('fullBody-presse', 10, 15),
    ex('fullBody-leg-curl', 'Leg curl', ['Ischios'], 10, 15, 'iso', { startLoad: 'à calibrer' }),
    ex('fullBody-pec-deck', 'Pec deck', ['Pecs'], 10, 15, 'iso', { startLoad: 'à calibrer' }),
    ex('fullBody-lateral', 'Élévation latérale poulie', ['Épaules/Delts'], 12, 20, 'iso', {
      startLoad: '1,25 kg',
    }),
    ex('fullBody-curl-corde', 'Curl corde', ['Biceps'], 10, 15, 'iso', { startLoad: '10 kg', superset: 'SS1' }),
    ex('fullBody-pushdown', 'Pushdown triceps', ['Triceps'], 10, 15, 'iso', { startLoad: '10 kg', superset: 'SS1' }),
  ],
}

const lowerB = {
  id: 'lowerB',
  name: 'Lower B',
  group: 'Bas du corps',
  weekdays: [6],
  exercises: [
    presse('lowerB-presse', 10, 15),
    ex('lowerB-bulgare', 'Fente bulgare haltères (par jambe)', ['Quadris'], 8, 12, 'poly', {
      cue: 'Buste légèrement penché, genou avant aligné sur le pied. ' + CUE_STD,
    }),
    ex('lowerB-leg-curl', 'Leg curl', ['Ischios'], 10, 15, 'iso'),
    ex('lowerB-mollets', 'Mollets', ['Mollets'], 10, 15, 'iso', {
      cue: 'Étirement complet en bas, pause 1 s, montée maximale.',
    }),
    ex('lowerB-crunch', 'Crunch à la poulie', ['Abdos'], 10, 15, 'iso'),
  ],
}

const upperB = {
  id: 'upperB',
  name: 'Upper B (focus pecs et bras)',
  group: 'Haut du corps',
  weekdays: [7],
  exercises: [
    ex('upperB-dev-incline', 'Développé incliné machine ou Smith', ['Haut des pecs', 'Pecs'], 8, 12, 'poly'),
    ex('upperB-tirage', 'Tirage vertical prise neutre', ['Dos'], 8, 12, 'poly'),
    ex('upperB-pec-deck', 'Pec deck', ['Pecs'], 10, 15, 'iso'),
    ex('upperB-rowing', 'Rowing buste appuyé', ['Dos'], 8, 12, 'poly'),
    ex('upperB-ecarte', 'Écarté poulie de bas en haut', ['Haut des pecs', 'Pecs'], 10, 15, 'iso'),
    ex('upperB-lateral', 'Élévation latérale poulie', ['Épaules/Delts'], 12, 20, 'iso'),
    ex('upperB-curl-corde', 'Curl corde', ['Biceps'], 10, 15, 'iso', { superset: 'SS1' }),
    ex('upperB-pushdown', 'Pushdown triceps', ['Triceps'], 10, 15, 'iso', { superset: 'SS1' }),
    ex('upperB-curl-incline', 'Curl incliné haltères', ['Biceps'], 10, 15, 'iso', { superset: 'SS2' }),
    ex('upperB-ext-triceps', 'Extension triceps au-dessus de la tête (poulie)', ['Triceps'], 10, 15, 'iso', {
      superset: 'SS2',
    }),
  ],
}

// Full Body Circuit : 3 jours par semaine, 2 à 3 tours (« séries » = tours).
const circuit = {
  id: 'circuit',
  name: 'Circuit Full Body',
  group: 'Corps entier',
  weekdays: [1, 3, 5],
  exercises: [
    presse('circuit-presse', 10, 15),
    ex('circuit-dev-incline', 'Développé incliné machine ou Smith', ['Haut des pecs', 'Pecs'], 8, 12, 'poly'),
    ex('circuit-tirage', 'Tirage vertical prise neutre', ['Dos'], 8, 12, 'poly'),
    ex('circuit-leg-curl', 'Leg curl', ['Ischios'], 10, 15, 'iso'),
    ex('circuit-pec-deck', 'Pec deck', ['Pecs'], 10, 15, 'iso'),
    ex('circuit-lateral', 'Élévation latérale poulie', ['Épaules/Delts'], 12, 20, 'iso'),
    ex('circuit-curl-corde', 'Curl corde', ['Biceps'], 10, 15, 'iso', { superset: 'SS1' }),
    ex('circuit-pushdown', 'Pushdown triceps', ['Triceps'], 10, 15, 'iso', { superset: 'SS1' }),
  ],
}

const meal = (id, name, kcal, protein, carbs, fat, note) => ({ id, name, kcal, protein, carbs, fat, note })

export function buildSeed() {
  return {
    version: 1,
    settings: {
      firstName: 'Nathan',
      phase: 'Lean Bulk',
      blockStart: '2027-01-04',
      blockWeeks: 12,
      darkMode: false,
      deleteOriginalAfterExtraction: false,
      targets: {
        kcal: 2800,
        protein: 145,
        carbs: 375,
        fat: 80,
        stepsPhaseA: 8000,
        steps: 10000,
        sleep: 7,
        weight: 78,
        water: 2.5,
      },
    },
    program: {
      split: 'ul3',
      focus: ['Pecs', 'Biceps', 'Triceps'],
      startedOn: '2027-01-04',
      splits: {
        ul3: [lowerA, upperA, fullBody],
        ul4: [lowerA, upperA, lowerB, upperB],
        fb: [circuit],
      },
      conditioning: [
        {
          id: 'cond-1',
          weekday: 5,
          type: 'Vélo',
          minutes: 20,
          intensity: 'Facile',
          note: 'Zone 2, facultatif en phase A',
        },
      ],
    },
    logs: [],
    live: null,
    meals: [],
    mealLibrary: [
      meal('t-petit-dej', 'Petit-déjeuner avoine', 744, 32, 99, 27, '80 g d’avoine, 300 ml de lait sans lactose, 1 banane, 30 g de beurre de cacahuète (estimé)'),
      meal('t-gamelle', 'Déjeuner gamelle', 762, 45, 103, 14, '120 g de riz, 150 g de poulet, 200 g de légumes, 10 g d’huile d’olive (estimé)'),
      meal('t-avant-florent', 'Repas avant Florent', 735, 37, 97, 22, '120 g de pâtes, 3 œufs, 150 g de légumes, 5 g d’huile (estimé)'),
      meal('t-apres-florent', 'Collation après Florent', 639, 34, 87, 16, '300 g de fromage blanc sans lactose, 80 g de pain complet, 1 fruit, 20 g de miel, 10 g d’amandes (estimé)'),
      meal('t-vege-tofu', 'Bol végétarien tofu & riz', 700, 40, 95, 16, '150 g de tofu ferme, 120 g de riz, 200 g de légumes, 10 g d’huile (estimé)'),
      meal('t-yaourt-soja', 'Yaourt soja + œufs durs', 420, 30, 35, 15, '300 g de yaourt soja nature, 2 œufs durs (estimé)'),
    ],
    daily: {},
    measures: [],
    photoSets: [],
    videos: [],
    weeklyQuestion: '',
  }
}
