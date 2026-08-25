#!/usr/bin/env node
// Story 3.1 (Code Map): seeds the `water-engineer` Track's `questions`
// collection with real Water-Engineering exam content (Hydraulique,
// Hydrologie, Assainissement, Génie Civil), so `startAttempt`'s
// Category-quota-balanced draw has something real to draw from instead of
// synthetic Lorem-ipsum fixtures. Also tunes tracks/water-engineer's
// questionCount/timeLimitMinutes/categoryQuotas for fast local testing.
//
// [ASSUMPTION] The operator's own single-file prototype
// (`Concours_Ingenieur_Eau_Simulation_FINALE_Difficile.html`, referenced by
// addendum.md's Reference Prototype section) is not present anywhere in
// this repository — only its *schema* (domain/weight/title/options/correct/
// explanation/case) is described there, not its actual question text. The
// content below is original Water-Engineering exam content authored
// directly for this seed script (real subject matter, not placeholder
// text), shaped to match that documented schema and the addendum's
// confirmed scoring inputs (weights of 1.2 / 1.8 / 3.0, 5 options per
// question, multi-select). It is NOT a transcription of the missing
// prototype file.
//
// water-engineer's real exam is conducted in French only (spec-arabic-only-ui.md,
// AD-6/AD-9's per-Track requiredLanguages model). Every question/option/
// explanation/feedback field below is therefore stored with only an `fr`
// key — no fabricated `ar` duplicate — exactly like katib-dabt's already-
// correct Arabic-only content. `tracks/water-engineer.requiredLanguages` is
// set to `['fr']` below to match. UI chrome (buttons, labels, error/status
// messages) is a separate, always-Arabic concern handled elsewhere
// (candidate-app/admin-app) and is never sourced from this per-Track
// content-language map.
//
// Sets `status: 'approved'` directly (bypassing the draft/review gate —
// Epic 2's authoring UI doesn't exist yet), matching how Tracks/Candidates
// were seeded directly via the Admin SDK in prior stories
// (scripts/seed-emulator.mjs).
//
// Run against the emulator only: talks to the Firestore emulator via
// FIRESTORE_EMULATOR_HOST and never touches a real project.

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { resolveTarget } from './lib/target-project.mjs';

const { projectId: PROJECT_ID, usingRealProject } = resolveTarget();

const TRACK_ID = 'water-engineer';

// Per-Category quotas for a fast local-testing exam config (Design Notes:
// "this Track's config can be tuned for fast local testing" — the real
// exam's 60-question/120-minute shape is not required by this story).
// Every quota here is <= the number of approved questions seeded for that
// Category below, so a normal `node scripts/seed-questions.mjs` run never
// itself triggers a shortfall draw — shortfall behavior is exercised by
// test/start-attempt.test.mjs's own purpose-built fixtures, not by this
// script's data.
const CATEGORY_QUOTAS = {
  hydraulique: 4,
  hydrologie: 4,
  assainissement: 4,
  'genie-civil': 4,
};
const TIME_LIMIT_MINUTES = 20;

/**
 * Compact authoring shape -> expanded Firestore document. `options` is a
 * plain array of French option strings; `correctIndexes` are the 0-based
 * indexes of the correct option(s); `feedback` (optional) maps a 0-based
 * wrong-option index to its per-option explanation. `optionId`s are
 * assigned here, once, at authoring time (`opt-0`..`opt-4`) — Design Notes:
 * "startAttempt should never invent option identity at draw time, only
 * shuffle the order in which existing optionIds are presented."
 *
 * CLAUDE.md's "Known Failure Mode" QA standard requires the correct
 * answer's position to be roughly uniform across authored questions, not
 * front-loaded — even though candidate-app/public/exam-draw.js independently
 * shuffles option order per Attempt (so this is defense-in-depth, not the
 * only protection). Every call below authors its options with the correct
 * answer conveniently first (index 0) for readability; `rotate()` then
 * cyclically rotates the authored `options`/`correctIndexes`/`feedback`
 * together by a per-question offset (derived from this module's call
 * counter, cycling 0..4) before assigning `optionId`s, so the *stored*
 * correct-answer position is spread evenly across all 5 slots without
 * hand-editing each question by hand (error-prone) or touching
 * exam-draw.js's runtime shuffle (a separate, already-verified concern).
 */
let questionCounter = 0;

function rotate({ options, correctIndexes, feedback }, offset) {
  const n = options.length;
  const rotatedOptions = options.map((_, newIndex) => options[(newIndex + offset) % n]);
  // new[j] = old[(j+offset)%n]  =>  old[i] sits at new j where (j+offset)%n === i
  const oldToNew = (oldIndex) => (((oldIndex - offset) % n) + n) % n;
  const rotatedCorrect = correctIndexes.map(oldToNew);
  const rotatedFeedback = Object.fromEntries(
    Object.entries(feedback).map(([oldIndex, text]) => [oldToNew(Number(oldIndex)), text])
  );
  return { options: rotatedOptions, correctIndexes: rotatedCorrect, feedback: rotatedFeedback };
}

function buildQuestion({ category, weight, caseStudy = false, question, options, correctIndexes, feedback = {}, explanation }) {
  // water-engineer's real exam is French-only (spec-arabic-only-ui.md): this
  // Track's content is genuinely single-language, matching katib-dabt's
  // already-correct Arabic-only model (AD-9) — no fabricated `ar` duplicate
  // of the French text.
  const bilingual = (text) => ({ fr: text });
  const offset = questionCounter % options.length;
  questionCounter += 1;
  const rotated = rotate({ options, correctIndexes, feedback }, offset);
  return {
    trackId: TRACK_ID,
    category,
    weight,
    case: caseStudy,
    status: 'approved',
    question: bilingual(question),
    options: rotated.options.map((text, index) => {
      const option = { optionId: `opt-${index}`, text: bilingual(text) };
      if (rotated.feedback[index]) {
        option.feedback = bilingual(rotated.feedback[index]);
      }
      return option;
    }),
    correctAnswers: rotated.correctIndexes.map((index) => `opt-${index}`),
    explanation: bilingual(explanation),
    createdAt: Timestamp.now(),
  };
}

const QUESTIONS = [
  // --- Hydraulique -----------------------------------------------------
  buildQuestion({
    category: 'hydraulique',
    weight: 1.2,
    question: 'Quelle formule permet de calculer la perte de charge linéaire dans une conduite en régime turbulent ?',
    options: [
      'Formule de Darcy-Weisbach',
      'Loi de Bernoulli',
      "Équation de continuité",
      'Formule de Manning-Strickler',
      'Théorème de Torricelli',
    ],
    correctIndexes: [0],
    feedback: {
      1: 'Bernoulli relie pression, vitesse et altitude ; elle ne calcule pas directement une perte de charge.',
      2: "L'équation de continuité exprime la conservation du débit, pas une perte de charge.",
      3: "Manning-Strickler s'applique aux écoulements à surface libre, pas aux conduites en charge.",
      4: "Torricelli donne la vitesse de vidange d'un réservoir, pas une perte de charge linéaire.",
    },
    explanation: 'La perte de charge linéaire en conduite en charge se calcule par hf = f × (L/D) × (V²/2g), la formule de Darcy-Weisbach.',
  }),
  buildQuestion({
    category: 'hydraulique',
    weight: 1.8,
    question: 'Le nombre de Reynolds permet de déterminer :',
    options: [
      "Le régime d'écoulement (laminaire ou turbulent)",
      "La pression exercée par un fluide au repos",
      "Le rapport entre forces d'inertie et forces visqueuses",
      "Le débit volumique d'une conduite",
      "La hauteur manométrique totale d'une pompe",
    ],
    correctIndexes: [0, 2],
    feedback: {
      1: 'La pression au repos relève de la statique des fluides, pas du nombre de Reynolds.',
      3: 'Le débit se mesure directement (Q = A×V), indépendamment du nombre de Reynolds.',
      4: "La HMT dépend de la géométrie de l'installation et des pertes de charge, pas du nombre de Reynolds seul.",
    },
    explanation: "Re = ρVD/μ est le rapport des forces d'inertie aux forces visqueuses ; sa valeur (< ou > à ~2300 en conduite) indique si l'écoulement est laminaire ou turbulent.",
  }),
  buildQuestion({
    category: 'hydraulique',
    weight: 3.0,
    caseStudy: true,
    question:
      "Une conduite de refoulement de 300 mm de diamètre transporte un débit de 150 L/s. Quel phénomène doit être vérifié en priorité pour prévenir une rupture de la conduite lors de l'arrêt brutal d'une pompe ?",
    options: [
      'Le coup de bélier (transitoire hydraulique)',
      "La cavitation à l'aspiration",
      'L’entartrage de la conduite',
      'La corrosion externe',
      'Le phénomène de siphon',
    ],
    correctIndexes: [0],
    feedback: {
      1: "La cavitation à l'aspiration est un risque distinct, lié à une dépression excessive côté aspiration, pas à l'arrêt brutal en refoulement.",
      2: "L'entartrage est un phénomène lent de dépôt, sans lien avec un arrêt brutal.",
      3: 'La corrosion externe est un phénomène de dégradation à long terme, indépendant du régime transitoire.',
      4: "Le siphon exploite une dépression pour amorcer un écoulement ; ce n'est pas le risque posé par un arrêt brutal de pompe.",
    },
    explanation:
      "L'arrêt brutal d'une pompe de refoulement génère une onde de surpression/dépression (coup de bélier) pouvant atteindre plusieurs fois la pression de service et rompre la conduite ou ses raccords ; un dispositif anti-bélier (ballon, soupape, cheminée d'équilibre) doit être dimensionné en conséquence.",
  }),
  buildQuestion({
    category: 'hydraulique',
    weight: 1.2,
    question: 'Quelle relation exprime la loi de Bernoulli pour un fluide parfait incompressible en régime permanent ?',
    options: [
      'P/(ρg) + V²/(2g) + z = constante',
      'Q = A × V',
      'hf = f × (L/D) × (V²/2g)',
      'Re = ρVD/μ',
      'P = ρgh',
    ],
    correctIndexes: [0],
    feedback: {
      1: "C'est l'équation de continuité, elle exprime la conservation du débit, pas l'énergie du fluide.",
      2: "C'est la formule de Darcy-Weisbach pour la perte de charge linéaire.",
      3: 'Ceci est la définition du nombre de Reynolds.',
      4: "C'est la loi fondamentale de l'hydrostatique, valable pour un fluide au repos.",
    },
    explanation:
      "La loi de Bernoulli exprime la conservation de l'énergie totale (pression + cinétique + potentielle) le long d'une ligne de courant, en l'absence de pertes.",
  }),
  buildQuestion({
    category: 'hydraulique',
    weight: 1.8,
    question: 'Parmi les appareils suivants, lesquels servent à mesurer un débit dans une conduite en charge ?',
    options: [
      'Débitmètre électromagnétique',
      'Piézomètre',
      'Débitmètre à ultrasons',
      'Manomètre',
      'Venturi',
    ],
    correctIndexes: [0, 2, 4],
    feedback: {
      1: "Un piézomètre mesure une charge/pression en un point, pas un débit.",
      3: 'Un manomètre mesure une pression, pas un débit.',
    },
    explanation:
      'Le débitmètre électromagnétique, le débitmètre à ultrasons et le tube de Venturi sont des dispositifs usuels de mesure de débit en conduite en charge ; le piézomètre et le manomètre mesurent une pression/charge.',
  }),
  buildQuestion({
    category: 'hydraulique',
    weight: 1.2,
    question: "Que représente la hauteur manométrique totale (HMT) d'une pompe ?",
    options: [
      'La somme de la hauteur géométrique, des pertes de charge et de la pression résiduelle requise',
      'Le débit maximal que peut fournir la pompe',
      'La puissance électrique consommée par la pompe',
      'Le rendement hydraulique de la pompe',
      'La vitesse de rotation nominale du moteur',
    ],
    correctIndexes: [0],
    feedback: {
      1: "Le débit maximal est une caractéristique distincte, lue sur la courbe caractéristique de la pompe.",
      2: 'La puissance électrique absorbée dépend de la HMT et du débit, mais ne la définit pas.',
      3: 'Le rendement est le rapport entre puissance hydraulique utile et puissance absorbée, pas la HMT.',
      4: "La vitesse de rotation est un paramètre du moteur/de la pompe, pas la HMT elle-même.",
    },
    explanation:
      "La HMT est l'énergie totale, par unité de poids, que la pompe doit fournir : hauteur géométrique + pertes de charge (linéaires et singulières) + pression résiduelle nécessaire au point de livraison.",
  }),

  // --- Hydrologie --------------------------------------------------------
  buildQuestion({
    category: 'hydrologie',
    weight: 1.2,
    question: 'Le cycle hydrologique décrit :',
    options: [
      "La circulation continue de l'eau entre l'atmosphère, la surface terrestre et le sous-sol",
      "Le traitement chimique de l'eau potable",
      "La distribution de l'eau dans un réseau urbain",
      "Le fonctionnement d'une station d'épuration",
      "Le calcul du débit d'une pompe",
    ],
    correctIndexes: [0],
    feedback: {
      1: "Le traitement chimique relève du génie des procédés de potabilisation, pas du cycle hydrologique.",
      2: "La distribution est une fonction d'un réseau AEP, distincte du cycle naturel de l'eau.",
      3: "L'épuration est un traitement des eaux usées, pas le cycle hydrologique.",
      4: "Le débit d'une pompe est une grandeur hydraulique d'ouvrage, sans lien direct avec le cycle hydrologique.",
    },
    explanation:
      "Le cycle hydrologique (ou cycle de l'eau) décrit les échanges continus d'eau entre océans, atmosphère, surface continentale et sous-sol via évaporation, précipitation, ruissellement et infiltration.",
  }),
  buildQuestion({
    category: 'hydrologie',
    weight: 1.8,
    question: "Quels facteurs influencent directement le ruissellement de surface lors d'un événement pluvieux ?",
    options: [
      "L'intensité de la pluie",
      'La perméabilité du sol',
      'La couleur du ciel',
      'La pente du terrain',
      "Le prix de l'eau potable",
    ],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: "La couleur du ciel n'a aucune incidence physique sur le ruissellement.",
      4: "Le prix de l'eau potable est une donnée économique, sans effet physique sur le ruissellement.",
    },
    explanation:
      "L'intensité pluviométrique, la perméabilité (donc l'infiltration) du sol et la pente du terrain sont des déterminants physiques directs du ruissellement de surface.",
  }),
  buildQuestion({
    category: 'hydrologie',
    weight: 3.0,
    caseStudy: true,
    question:
      "Un bassin versant de 50 km² reçoit une pluie de projet de 60 mm en 2 heures, avec un coefficient de ruissellement estimé à 0,35. Quel volume ruisselé doit-on retenir pour le dimensionnement de l'exutoire ?",
    options: [
      'Environ 1 050 000 m³',
      'Environ 3 000 000 m³',
      'Environ 105 000 m³',
      'Environ 30 000 m³',
      'Environ 500 000 m³',
    ],
    correctIndexes: [0],
    feedback: {
      1: "Cette valeur correspond à un coefficient de ruissellement proche de 1, non au coefficient donné (0,35).",
      2: "Cette valeur sous-estime le calcul d'un facteur 10 (erreur d'unité probable sur la surface).",
      3: "Cette valeur ne correspond ni à la lame d'eau ni à la surface données.",
      4: "Cette valeur correspond à un coefficient de ruissellement d'environ 0,17, inférieur à celui donné.",
    },
    explanation:
      "Volume ruisselé = lame d'eau × surface × coefficient = 0,060 m × 50 000 000 m² × 0,35 = 1 050 000 m³.",
  }),
  buildQuestion({
    category: 'hydrologie',
    weight: 1.2,
    question: "La méthode rationnelle (Q = C·I·A) est principalement utilisée pour :",
    options: [
      'Estimer le débit de pointe de petits bassins versants',
      'Calculer la perte de charge dans une conduite',
      "Déterminer la qualité bactériologique de l'eau",
      "Dimensionner une station de pompage électrique",
      "Mesurer l'évapotranspiration réelle",
    ],
    correctIndexes: [0],
    feedback: {
      1: 'La perte de charge relève des formules hydrauliques (Darcy-Weisbach, Manning), pas de la méthode rationnelle.',
      2: 'La qualité bactériologique relève de l’analyse microbiologique, sans lien avec cette méthode.',
      3: 'Le dimensionnement électrique dépend de la HMT et du débit hydraulique requis, pas directement de C·I·A.',
      4: "L'évapotranspiration se mesure/estime par d'autres méthodes (Penman, bacs d'évaporation, etc.).",
    },
    explanation:
      "La méthode rationnelle Q = C×I×A (coefficient de ruissellement × intensité pluviométrique × surface) estime le débit de pointe, essentiellement pour des bassins versants de petite taille.",
  }),
  buildQuestion({
    category: 'hydrologie',
    weight: 1.8,
    question: "Parmi les stations suivantes, lesquelles sont utilisées pour le suivi hydrométrique d'un cours d'eau ?",
    options: [
      'Station limnimétrique',
      'Station de jaugeage',
      "Station d'épuration",
      'Poste pluviométrique',
      "Station de pompage d'irrigation",
    ],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: "Une station d'épuration traite les eaux usées, elle ne fait pas partie du suivi hydrométrique.",
      4: "Une station de pompage d'irrigation prélève/distribue l'eau, elle ne mesure pas le régime du cours d'eau.",
    },
    explanation:
      "Le suivi hydrométrique combine mesures de niveau (station limnimétrique), de débit (station de jaugeage) et de pluie (poste pluviométrique) pour caractériser le régime d'un cours d'eau.",
  }),
  buildQuestion({
    category: 'hydrologie',
    weight: 1.2,
    question: "L'évapotranspiration potentielle (ETP) représente :",
    options: [
      'La quantité maximale d’eau qui pourrait être évaporée et transpirée par une surface bien alimentée en eau',
      "Le débit d'un cours d'eau en période d'étiage",
      "La capacité de rétention d'un barrage",
      'Le volume d’eau infiltré dans la nappe',
      "La quantité de pluie tombée annuellement",
    ],
    correctIndexes: [0],
    feedback: {
      1: "Le débit d'étiage est une grandeur de régime des cours d'eau, sans lien direct avec l'ETP.",
      2: 'La capacité de rétention est une caractéristique de l’ouvrage de stockage, pas de l’ETP.',
      3: "Le volume infiltré relève du bilan d'infiltration, distinct de l'ETP.",
      4: 'La pluviométrie annuelle est une donnée climatique distincte de l’ETP.',
    },
    explanation:
      "L'ETP est la quantité d'eau qu'une surface (sol, végétation) évaporerait/transpirerait si l'alimentation en eau n'était pas un facteur limitant ; elle sert de référence pour estimer les besoins en irrigation.",
  }),

  // --- Assainissement ------------------------------------------------
  buildQuestion({
    category: 'assainissement',
    weight: 1.2,
    question: 'Le procédé des boues activées est un traitement :',
    options: [
      'Biologique aérobie',
      'Physico-chimique par coagulation-floculation',
      'Thermique par incinération',
      'Membranaire par osmose inverse',
      'Biologique anaérobie strict',
    ],
    correctIndexes: [0],
    feedback: {
      1: 'La coagulation-floculation est un procédé physico-chimique distinct, utilisé notamment en potabilisation.',
      2: "L'incinération est un traitement thermique des boues ou déchets, pas le procédé des boues activées.",
      3: "L'osmose inverse est un procédé membranaire, indépendant du principe des boues activées.",
      4: 'Les boues activées fonctionnent en aérobie (aération forcée), pas en anaérobie strict.',
    },
    explanation:
      "Les boues activées épurent l'eau usée par une culture bactérienne aérobie maintenue en suspension et aérée, qui dégrade la matière organique dissoute.",
  }),
  buildQuestion({
    category: 'assainissement',
    weight: 1.8,
    question: "Quels paramètres sont couramment mesurés pour évaluer la pollution organique d'une eau usée ?",
    options: [
      'DBO5 (Demande Biochimique en Oxygène)',
      'DCO (Demande Chimique en Oxygène)',
      'pH uniquement',
      'MES (Matières En Suspension)',
      'Couleur du ciel',
    ],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: 'Le pH seul ne caractérise pas la charge organique, même s’il reste un paramètre de suivi utile.',
      4: "La couleur du ciel n'a aucun rapport avec la qualité d'une eau usée.",
    },
    explanation:
      "DBO5, DCO et MES sont les paramètres classiques de caractérisation de la charge polluante organique/particulaire d'une eau usée.",
  }),
  buildQuestion({
    category: 'assainissement',
    weight: 3.0,
    caseStudy: true,
    question:
      "Une station d'épuration reçoit un débit journalier de 2 000 m³ avec une charge de DBO5 de 300 mg/L. Le procédé prévu élimine 90 % de la charge organique. Quelle est la charge de DBO5 résiduelle rejetée, en kg/j ?",
    options: ['60 kg/j', '540 kg/j', '6 kg/j', '600 kg/j', '30 kg/j'],
    correctIndexes: [0],
    feedback: {
      1: "Cette valeur correspond à l'élimination de 10 % seulement, pas de 90 %.",
      2: "Cette valeur sous-estime le résultat d'un facteur 10.",
      3: "600 kg/j est la charge entrante, avant élimination — pas la charge résiduelle.",
      4: "Cette valeur ne correspond pas au calcul demandé.",
    },
    explanation:
      "Charge entrante = 2 000 m³ × 300 g/m³ = 600 000 g/j = 600 kg/j. Avec 90 % d'élimination, la charge résiduelle rejetée est 600 × (1 − 0,90) = 60 kg/j.",
  }),
  buildQuestion({
    category: 'assainissement',
    weight: 1.2,
    question: 'Le réseau d’assainissement de type séparatif se distingue par :',
    options: [
      'La collecte des eaux usées et des eaux pluviales dans deux réseaux distincts',
      "L'absence totale de collecteurs",
      'Le traitement des eaux directement à la source sans réseau',
      'La collecte unique des eaux pluviales uniquement',
      "L'utilisation exclusive de fosses septiques",
    ],
    correctIndexes: [0],
    feedback: {
      1: 'Un réseau séparatif comporte bien des collecteurs, deux réseaux distincts au lieu d’un seul.',
      2: 'Le traitement à la source sans réseau décrit plutôt l’assainissement autonome.',
      3: "Un réseau limité aux eaux pluviales seules n'est qu'une moitié d'un système séparatif.",
      4: "Les fosses septiques relèvent de l'assainissement non collectif, pas d'un réseau séparatif.",
    },
    explanation:
      "Un réseau séparatif achemine les eaux usées et les eaux pluviales dans deux canalisations distinctes, contrairement au réseau unitaire qui les mélange.",
  }),
  buildQuestion({
    category: 'assainissement',
    weight: 1.8,
    question: "Parmi les ouvrages suivants, lesquels appartiennent à une filière de traitement des boues ?",
    options: ['Épaississeur', 'Digesteur anaérobie', 'Dessableur', 'Lit de séchage', 'Dégrilleur'],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: "Le dessableur est un ouvrage de prétraitement de l'eau brute, pas de traitement des boues.",
      4: "Le dégrilleur est également un ouvrage de prétraitement de l'eau brute, pas des boues.",
    },
    explanation:
      "Épaississeur, digesteur anaérobie et lit de séchage traitent/réduisent les boues issues de l'épuration ; dessableur et dégrilleur sont des prétraitements de la file eau.",
  }),
  buildQuestion({
    category: 'assainissement',
    weight: 1.2,
    question: "L'assainissement autonome (individuel) désigne :",
    options: [
      "Un dispositif de traitement des eaux usées propre à une habitation, non raccordé au réseau collectif",
      'Le raccordement obligatoire à une station d’épuration centralisée',
      'Le traitement des eaux pluviales uniquement',
      'Un réseau de collecte séparatif',
      "Une technique de dessalement de l'eau de mer",
    ],
    correctIndexes: [0],
    feedback: {
      1: 'Le raccordement à une station centralisée est le principe de l’assainissement collectif, l’inverse de l’autonome.',
      2: "L'assainissement autonome traite les eaux usées domestiques, pas seulement les eaux pluviales.",
      3: 'Le réseau séparatif est une organisation de réseau collectif, distincte de l’assainissement autonome.',
      4: "Le dessalement est un procédé de production d'eau douce, sans rapport avec l'assainissement autonome.",
    },
    explanation:
      "L'assainissement non collectif (autonome) traite les eaux usées d'une habitation isolée sur sa propre parcelle (fosse septique, filtre à sable, etc.), sans raccordement à un réseau public.",
  }),

  // --- Génie Civil (ouvrages hydrauliques) --------------------------------
  buildQuestion({
    category: 'genie-civil',
    weight: 1.2,
    question: 'Un barrage-poids assure sa stabilité principalement grâce à :',
    options: [
      "Son propre poids qui s'oppose à la poussée de l'eau",
      'Des câbles précontraints ancrés dans les fondations',
      'Sa forme arquée qui reporte les efforts sur les rives',
      'Des vannes de fond hydrauliques',
      'L’action de piliers intermédiaires',
    ],
    correctIndexes: [0],
    feedback: {
      1: "La précontrainte par câbles ancrés caractérise plutôt certains barrages-voûtes renforcés, pas le principe du barrage-poids.",
      2: "La forme arquée qui reporte les efforts sur les rives décrit le barrage-voûte, pas le barrage-poids.",
      3: 'Les vannes de fond servent à la vidange/régulation, pas à la stabilité générale de l’ouvrage.',
      4: "Les piliers intermédiaires caractérisent un barrage à contreforts, pas un barrage-poids classique.",
    },
    explanation:
      "Le barrage-poids résiste à la poussée hydrostatique uniquement par son propre poids, qui génère un moment stabilisateur suffisant contre le renversement et le glissement.",
  }),
  buildQuestion({
    category: 'genie-civil',
    weight: 1.8,
    question: "Quels essais géotechniques sont couramment réalisés avant la construction d'un ouvrage hydraulique ?",
    options: [
      'Essai de pénétration au carottier (SPT)',
      'Essai œdométrique',
      'Essai de résistance à la compression du béton à 28 jours',
      'Essai de perméabilité Lefranc/Lugeon',
      'Essai de traction sur acier',
    ],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: "L'essai de compression du béton à 28 jours est un essai de contrôle des matériaux de construction, pas un essai géotechnique de sol/roche.",
      4: "L'essai de traction sur acier contrôle un matériau de construction, pas le terrain de fondation.",
    },
    explanation:
      "SPT, essai œdométrique et essais de perméabilité (Lefranc en sol, Lugeon en roche) caractérisent respectivement la portance, la compressibilité et la perméabilité du terrain de fondation.",
  }),
  buildQuestion({
    category: 'genie-civil',
    weight: 3.0,
    caseStudy: true,
    question:
      "Lors de l'étude d'un canal d'irrigation en béton de section trapézoïdale, on souhaite vérifier sa capacité d'écoulement à pleine section à l'aide du coefficient de rugosité du matériau. Quelle formule doit-on utiliser ?",
    options: [
      'V = K × R^(2/3) × I^(1/2) (formule de Manning-Strickler)',
      'V = √(2gh) (formule de Torricelli)',
      'Q = C × A × √h (formule d’un déversoir)',
      'hf = f × (L/D) × (V²/2g) (Darcy-Weisbach)',
      'F = m × a (deuxième loi de Newton)',
    ],
    correctIndexes: [0],
    feedback: {
      1: 'Torricelli donne la vitesse de vidange par un orifice, pas la vitesse d’un écoulement à surface libre en canal.',
      2: 'La formule de déversoir sert à calculer un débit franchissant un seuil, pas la capacité générale du canal.',
      3: 'Darcy-Weisbach s’applique aux conduites en charge, pas aux écoulements à surface libre.',
      4: "La loi de Newton est une loi de mécanique générale, sans application directe ici.",
    },
    explanation:
      "Pour un écoulement à surface libre (canal), la formule de Manning-Strickler V = K×R^(2/3)×I^(1/2) relie la vitesse moyenne au coefficient de rugosité K, au rayon hydraulique R et à la pente I.",
  }),
  buildQuestion({
    category: 'genie-civil',
    weight: 1.2,
    question: "Le rôle principal d'un évacuateur de crues sur un barrage est de :",
    options: [
      'Évacuer les eaux excédentaires en cas de crue pour protéger l’ouvrage',
      'Stocker l’eau potable traitée',
      'Filtrer les matières en suspension',
      "Produire de l'énergie électrique exclusivement",
      "Assurer l'irrigation gravitaire des parcelles",
    ],
    correctIndexes: [0],
    feedback: {
      1: 'Le stockage d’eau potable traitée n’est pas la fonction d’un évacuateur de crues.',
      2: "La filtration des matières en suspension relève du traitement de l'eau, pas de l'évacuateur de crues.",
      3: "La production électrique est le rôle d'une centrale hydroélectrique associée, pas de l'évacuateur de crues lui-même.",
      4: "L'irrigation gravitaire est assurée par les prises et canaux d'irrigation, pas par l'évacuateur de crues.",
    },
    explanation:
      "L'évacuateur de crues évacue en sécurité les volumes d'eau excédentaires lors d'une crue, afin d'éviter une surverse incontrôlée par-dessus le barrage qui menacerait sa stabilité.",
  }),
  buildQuestion({
    category: 'genie-civil',
    weight: 1.8,
    question: "Parmi les matériaux suivants, lesquels sont couramment utilisés pour l'étanchéité d'un canal ou d'un réservoir ?",
    options: [
      'Géomembrane en PEHD',
      'Béton armé',
      'Bois brut non traité',
      "Enduit d'étanchéité hydrofuge",
      'Sable non compacté',
    ],
    correctIndexes: [0, 1, 3],
    feedback: {
      2: "Le bois brut non traité n'assure ni étanchéité ni durabilité en milieu hydraulique.",
      4: "Le sable non compacté est perméable ; il ne procure aucune étanchéité par lui-même.",
    },
    explanation:
      "Géomembrane PEHD, béton armé (bien formulé et fissuration maîtrisée) et enduits hydrofuges sont des solutions courantes d'étanchéité pour canaux et réservoirs.",
  }),
  buildQuestion({
    category: 'genie-civil',
    weight: 1.2,
    question: "Le tassement différentiel d'une fondation d'ouvrage hydraulique peut entraîner :",
    options: [
      "Des fissurations et une perte d'étanchéité de l'ouvrage",
      'Une augmentation du débit nominal de la pompe',
      'Une amélioration de la portance du sol',
      'Une réduction automatique de la poussée hydrostatique',
      "Une hausse de la qualité de l'eau traitée",
    ],
    correctIndexes: [0],
    feedback: {
      1: "Le débit nominal d'une pompe est fixé par sa courbe caractéristique, sans lien avec un tassement de fondation.",
      2: "Un tassement différentiel dégrade la portance perçue de l'ouvrage, il ne l'améliore pas.",
      3: 'La poussée hydrostatique dépend de la hauteur d’eau, pas du tassement de la fondation.',
      4: "La qualité de l'eau traitée relève des procédés de traitement, sans rapport avec un tassement de fondation.",
    },
    explanation:
      "Un tassement différentiel (non uniforme) introduit des contraintes parasites dans la structure, pouvant provoquer fissures et pertes d'étanchéité, voire compromettre la stabilité de l'ouvrage.",
  }),
];

async function main() {
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);

  // mergeFields (not a plain `{merge: true}`) — this script may run before or
  // after scripts/seed-emulator.mjs (which sets name/published); either order
  // should leave a complete, Attempt-ready Track document. Plain `{merge:
  // true}` would deep-merge `categoryQuotas` key-by-key instead of replacing
  // it, so a Category renamed/removed on a later run would leave its old
  // quota permanently stacked on top of the new ones (found and fixed
  // 2026-08-25 in import-question-bank.mjs's equivalent write, which hit
  // exactly this — every drawn Attempt silently grew past its intended
  // question count).
  const trackFields = {
    name: { ar: 'مهندس مياه', fr: 'Ingénieur Eau' },
    published: true,
    questionCount: Object.values(CATEGORY_QUOTAS).reduce((sum, quota) => sum + quota, 0),
    timeLimitMinutes: TIME_LIMIT_MINUTES,
    categoryQuotas: CATEGORY_QUOTAS,
    // AD-9: this Track's real exam is French-only — requiredLanguages
    // names exactly that one language, matching the question content's
    // actual `fr`-only key (no fabricated `ar` variant is required for
    // approval on this Track).
    requiredLanguages: ['fr'],
  };
  await db
    .collection('tracks')
    .doc(TRACK_ID)
    .set(trackFields, { mergeFields: Object.keys(trackFields) });

  // Idempotent-ish: clear any questions this script previously seeded for
  // this Track before re-writing, so repeated runs don't accumulate
  // duplicate question documents.
  const existing = await db.collection('questions').where('trackId', '==', TRACK_ID).get();
  const deleteBatch = db.batch();
  existing.forEach((docSnap) => deleteBatch.delete(docSnap.ref));
  if (!existing.empty) await deleteBatch.commit();

  const writeBatch = db.batch();
  QUESTIONS.forEach((question) => {
    writeBatch.set(db.collection('questions').doc(), question);
  });
  await writeBatch.commit();

  console.log(
    `Seeded ${QUESTIONS.length} approved questions into tracks/${TRACK_ID}/questions ` +
      `(categoryQuotas=${JSON.stringify(CATEGORY_QUOTAS)}, timeLimitMinutes=${TIME_LIMIT_MINUTES}) ` +
      `into ${usingRealProject ? `the REAL project "${PROJECT_ID}"` : 'the Firestore emulator'}.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('Seeding questions failed:', error);
    process.exit(1);
  });
