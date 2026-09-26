import type { Question } from './types';

/**
 * SCHOLAR Phase 1 question bank.
 *
 * Static for now, but shaped like database rows (id, subject, topic, question,
 * options, correctIndex, difficulty, explanation) so it can move into a
 * `questions` table later without changing the assessment engine.
 *
 * Rules:
 * - `correctIndex` points into `options` in the order written here. The
 *   assessment engine shuffles options before display, so the displayed
 *   position of the correct answer is random.
 * - Every option must be distinct and exactly one option is correct.
 * - `subject` must match the subject name stored in the `subjects` table.
 * - `topic` is a canonical topic; TOPIC_ALIASES maps database topic names onto it.
 */

type QuestionInput = Omit<Question, 'subject'>;

function subjectQuestions(subject: string, questions: QuestionInput[]): Question[] {
  return questions.map((q) => ({ ...q, subject }));
}

export const QUESTION_BANK: Question[] = [
  ...subjectQuestions('Mathematics', [
    // Calculus
    {
      id: 'math-calc-001',
      topic: 'Calculus',
      difficulty: 3,
      question: "If f(x) = 2x² + 3x − 5, what is f'(x)?",
      options: ['2x + 3', '4x + 3', '4x² + 3', '4x − 5'],
      correctIndex: 1,
      explanation: 'Power rule: d/dx(2x²) = 4x, d/dx(3x) = 3 and the constant −5 differentiates to 0.',
    },
    {
      id: 'math-calc-002',
      topic: 'Calculus',
      difficulty: 2,
      question: 'What is the derivative of ln(x)?',
      options: ['eˣ', 'ln(1)', '1/x', 'x·ln(x)'],
      correctIndex: 2,
      explanation: 'The derivative of ln(x) with respect to x is 1/x (for x > 0).',
    },
    {
      id: 'math-calc-003',
      topic: 'Calculus',
      difficulty: 2,
      question: 'What is ∫x² dx?',
      options: ['2x + C', '3x² + C', 'x³/2 + C', 'x³/3 + C'],
      correctIndex: 3,
      explanation: 'Power rule for integration: ∫xⁿ dx = xⁿ⁺¹/(n+1) + C, so ∫x² dx = x³/3 + C.',
    },
    {
      id: 'math-calc-004',
      topic: 'Calculus',
      difficulty: 4,
      question: 'What is the limit of sin(x)/x as x approaches 0?',
      options: ['1', '0', '∞', 'The limit does not exist'],
      correctIndex: 0,
      explanation: 'A fundamental limit: lim(x→0) sin(x)/x = 1.',
    },
    // Algebra
    {
      id: 'math-alg-001',
      topic: 'Algebra',
      difficulty: 1,
      question: 'Solve for x: 3x − 7 = 2x + 5',
      options: ['x = 2', 'x = 12', 'x = −12', 'x = 5'],
      correctIndex: 1,
      explanation: 'Subtract 2x from both sides: x − 7 = 5. Add 7: x = 12.',
    },
    {
      id: 'math-alg-002',
      topic: 'Algebra',
      difficulty: 2,
      question: 'What are the solutions of x² − 5x + 6 = 0?',
      options: ['x = 1 or x = 6', 'x = −2 or x = −3', 'x = 2 or x = 3', 'x = 5 or x = 6'],
      correctIndex: 2,
      explanation: 'Factorise: (x − 2)(x − 3) = 0, so x = 2 or x = 3.',
    },
    {
      id: 'math-alg-003',
      topic: 'Algebra',
      difficulty: 1,
      question: 'Simplify x³ · x⁴',
      options: ['x¹²', '2x⁷', 'x', 'x⁷'],
      correctIndex: 3,
      explanation: 'When multiplying powers with the same base, add the exponents: x³⁺⁴ = x⁷.',
    },
    {
      id: 'math-alg-004',
      topic: 'Algebra',
      difficulty: 2,
      question: 'If 2ˣ = 32, what is x?',
      options: ['5', '4', '6', '16'],
      correctIndex: 0,
      explanation: '2⁵ = 32, so x = 5.',
    },
    {
      id: 'math-alg-005',
      topic: 'Algebra',
      difficulty: 3,
      question: 'What is the determinant of the matrix [[2, 1], [4, 3]]?',
      options: ['6', '2', '10', '8'],
      correctIndex: 1,
      explanation: 'det = (2 × 3) − (1 × 4) = 6 − 4 = 2.',
    },
    // Geometry & Trigonometry
    {
      id: 'math-geo-001',
      topic: 'Geometry & Trigonometry',
      difficulty: 1,
      question: 'A right triangle has legs of length 3 and 4. How long is the hypotenuse?',
      options: ['7', '6', '5', '12'],
      correctIndex: 2,
      explanation: 'Pythagorean theorem: √(3² + 4²) = √25 = 5.',
    },
    {
      id: 'math-geo-002',
      topic: 'Geometry & Trigonometry',
      difficulty: 1,
      question: 'The interior angles of a triangle add up to:',
      options: ['360°', '180°', '90°', '270°'],
      correctIndex: 1,
      explanation: 'The interior angles of any triangle always sum to 180°.',
    },
    {
      id: 'math-geo-003',
      topic: 'Geometry & Trigonometry',
      difficulty: 2,
      question: 'What is sin(30°)?',
      options: ['1/2', '√3/2', '1', '√2/2'],
      correctIndex: 0,
      explanation: 'sin(30°) = 1/2. (cos(30°) = √3/2.)',
    },
    {
      id: 'math-geo-004',
      topic: 'Geometry & Trigonometry',
      difficulty: 2,
      question: 'What is the area of a circle with radius 3?',
      options: ['6π', '3π', '12π', '9π'],
      correctIndex: 3,
      explanation: 'Area = πr² = π × 3² = 9π.',
    },
  ]),

  ...subjectQuestions('Physics', [
    // Electromagnetism
    {
      id: 'phys-em-001',
      topic: 'Electromagnetism',
      difficulty: 1,
      question: 'What is the SI unit of electric charge?',
      options: ['Ampere (A)', 'Coulomb (C)', 'Volt (V)', 'Ohm (Ω)'],
      correctIndex: 1,
      explanation: 'Electric charge is measured in coulombs (C). The ampere measures current.',
    },
    {
      id: 'phys-em-002',
      topic: 'Electromagnetism',
      difficulty: 2,
      question: 'What is the force on a charge q in an electric field E?',
      options: ['F = E/q', 'F = q/E', 'F = qE', 'F = qE²'],
      correctIndex: 2,
      explanation: 'A charge q in an electric field E experiences a force F = qE.',
    },
    {
      id: 'phys-em-003',
      topic: 'Electromagnetism',
      difficulty: 3,
      question: "Maxwell's equations describe:",
      options: ['Thermodynamics', 'Quantum mechanics', 'Gravity', 'Electric and magnetic fields'],
      correctIndex: 3,
      explanation: "Maxwell's four equations describe how electric and magnetic fields are generated and interact.",
    },
    {
      id: 'phys-em-004',
      topic: 'Electromagnetism',
      difficulty: 3,
      question: 'What is the magnetic force on a straight current-carrying wire in a uniform field?',
      options: ['F = BIL sin(θ)', 'F = B/(IL)', 'F = BIL cos(θ)', 'F = B²IL'],
      correctIndex: 0,
      explanation: 'F = BIL sin(θ), where θ is the angle between the wire and the magnetic field.',
    },
    {
      id: 'phys-em-005',
      topic: 'Electromagnetism',
      difficulty: 1,
      question: "Which equation is Ohm's Law?",
      options: ['V = I/R', 'V = IR', 'V = R/I', 'I = VR'],
      correctIndex: 1,
      explanation: "Ohm's Law: voltage equals current times resistance (V = IR).",
    },
    // Mechanics
    {
      id: 'phys-mech-001',
      topic: 'Mechanics',
      difficulty: 1,
      question: "What is the acceleration of a body in free fall near Earth's surface?",
      options: ['8.9 m/s²', '10.8 m/s²', '9.8 m/s²', '0 m/s²'],
      correctIndex: 2,
      explanation: "Standard gravitational acceleration near Earth's surface is about 9.8 m/s².",
    },
    {
      id: 'phys-mech-002',
      topic: 'Mechanics',
      difficulty: 1,
      question: "Newton's second law states that:",
      options: ['F = ma', 'F = m/a', 'F = mv', 'F = a/m'],
      correctIndex: 0,
      explanation: 'The net force on an object equals its mass times its acceleration.',
    },
    {
      id: 'phys-mech-003',
      topic: 'Mechanics',
      difficulty: 2,
      question: 'What is the kinetic energy of a 2 kg object moving at 3 m/s?',
      options: ['6 J', '18 J', '12 J', '9 J'],
      correctIndex: 3,
      explanation: 'KE = ½mv² = ½ × 2 × 3² = 9 J.',
    },
    {
      id: 'phys-mech-004',
      topic: 'Mechanics',
      difficulty: 3,
      question: 'The total momentum of a system is conserved when:',
      options: [
        'Kinetic energy is conserved',
        'No net external force acts on the system',
        'All objects are at rest',
        'Friction is present',
      ],
      correctIndex: 1,
      explanation: 'Momentum is conserved whenever the net external force on the system is zero.',
    },
    // Waves & Optics
    {
      id: 'phys-wave-001',
      topic: 'Waves & Optics',
      difficulty: 2,
      question: 'How are the speed, wavelength and frequency of light related?',
      options: ['c = λ/f', 'c = f/λ', 'λ = cf', 'c = λf'],
      correctIndex: 3,
      explanation: 'Wave speed equals wavelength times frequency: c = λf.',
    },
    {
      id: 'phys-wave-002',
      topic: 'Waves & Optics',
      difficulty: 1,
      question: 'Sound cannot travel through:',
      options: ['Water', 'Steel', 'A vacuum', 'Air'],
      correctIndex: 2,
      explanation: 'Sound is a mechanical wave and needs a medium; a vacuum has none.',
    },
    {
      id: 'phys-wave-003',
      topic: 'Waves & Optics',
      difficulty: 1,
      question: 'What is the SI unit of frequency?',
      options: ['Joule', 'Hertz', 'Newton', 'Watt'],
      correctIndex: 1,
      explanation: 'Frequency is measured in hertz (Hz), cycles per second.',
    },
    // Thermodynamics
    {
      id: 'phys-thermo-001',
      topic: 'Thermodynamics',
      difficulty: 4,
      question: 'According to the Second Law of Thermodynamics, the entropy of an isolated system:',
      options: ['Always decreases', 'Never decreases', 'Must stay exactly constant', 'Oscillates periodically'],
      correctIndex: 1,
      explanation: 'The entropy of an isolated system never decreases; it increases or, for reversible processes, stays constant.',
    },
    {
      id: 'phys-thermo-002',
      topic: 'Thermodynamics',
      difficulty: 2,
      question: 'Absolute zero (0 K) is equal to:',
      options: ['−100 °C', '0 °C', '−273.15 °C', '−373.15 °C'],
      correctIndex: 2,
      explanation: '0 K = −273.15 °C, the lowest possible temperature.',
    },
    {
      id: 'phys-thermo-003',
      topic: 'Thermodynamics',
      difficulty: 2,
      question: 'Which heat transfer method can move energy through a vacuum?',
      options: ['Conduction', 'Convection', 'Insulation', 'Radiation'],
      correctIndex: 3,
      explanation: 'Radiation transfers energy as electromagnetic waves, which need no medium.',
    },
  ]),

  ...subjectQuestions('Chemistry', [
    // Atomic Structure & Bonding
    {
      id: 'chem-atom-001',
      topic: 'Atomic Structure & Bonding',
      difficulty: 1,
      question: 'What is the chemical formula for water?',
      options: ['HO₂', 'H₂O', 'H₂O₂', 'OH'],
      correctIndex: 1,
      explanation: 'Water is H₂O: two hydrogen atoms bonded to one oxygen atom.',
    },
    {
      id: 'chem-atom-002',
      topic: 'Atomic Structure & Bonding',
      difficulty: 1,
      question: 'How many electrons does a neutral carbon atom have?',
      options: ['4', '8', '12', '6'],
      correctIndex: 3,
      explanation: 'Carbon has atomic number 6, so a neutral atom has 6 protons and 6 electrons.',
    },
    {
      id: 'chem-atom-003',
      topic: 'Atomic Structure & Bonding',
      difficulty: 2,
      question: 'Which type of bond involves atoms sharing electron pairs?',
      options: ['Ionic bond', 'Metallic bond', 'Covalent bond', 'Hydrogen bond'],
      correctIndex: 2,
      explanation: 'Covalent bonds form when atoms share pairs of electrons.',
    },
    {
      id: 'chem-atom-004',
      topic: 'Atomic Structure & Bonding',
      difficulty: 4,
      question: 'What is the hybridization of carbon in methane (CH₄)?',
      options: ['sp³', 'sp²', 'sp', 'sp³d'],
      correctIndex: 0,
      explanation: 'Carbon in methane forms four sigma bonds with no lone pairs, giving sp³ hybridization.',
    },
    // Acids & Bases
    {
      id: 'chem-acid-001',
      topic: 'Acids & Bases',
      difficulty: 1,
      question: 'What is the pH of a neutral solution at 25 °C?',
      options: ['0', '14', '1', '7'],
      correctIndex: 3,
      explanation: 'At 25 °C a neutral solution has pH 7.',
    },
    {
      id: 'chem-acid-002',
      topic: 'Acids & Bases',
      difficulty: 2,
      question: 'In the Brønsted–Lowry definition, an acid is a substance that donates:',
      options: ['Electrons', 'Hydroxide ions', 'Protons (H⁺)', 'Neutrons'],
      correctIndex: 2,
      explanation: 'A Brønsted–Lowry acid is a proton (H⁺) donor; a base is a proton acceptor.',
    },
    {
      id: 'chem-acid-003',
      topic: 'Acids & Bases',
      difficulty: 2,
      question: 'What are the products of HCl reacting with NaOH?',
      options: ['NaCl + H₂O', 'NaH + HClO', 'Cl₂ + NaOH', 'H₂ + NaClO'],
      correctIndex: 0,
      explanation: 'Neutralisation: an acid and a base form a salt and water, HCl + NaOH → NaCl + H₂O.',
    },
    {
      id: 'chem-acid-004',
      topic: 'Acids & Bases',
      difficulty: 3,
      question: 'A solution at pH 3 has how many times more H⁺ ions than one at pH 5?',
      options: ['2', '20', '100', '1000'],
      correctIndex: 2,
      explanation: 'pH is logarithmic: each unit is a factor of 10, so 2 units is 10² = 100 times.',
    },
    // Stoichiometry & Redox
    {
      id: 'chem-stoich-001',
      topic: 'Stoichiometry & Redox',
      difficulty: 2,
      question: 'How many moles are in 36 g of water? (Molar mass = 18 g/mol)',
      options: ['1', '2', '0.5', '18'],
      correctIndex: 1,
      explanation: 'Moles = mass ÷ molar mass = 36 ÷ 18 = 2 mol.',
    },
    {
      id: 'chem-stoich-002',
      topic: 'Stoichiometry & Redox',
      difficulty: 3,
      question: 'What is the oxidation state of sulfur in H₂SO₄?',
      options: ['+4', '+2', '−2', '+6'],
      correctIndex: 3,
      explanation: 'H is +1 and O is −2: 2(+1) + S + 4(−2) = 0, so S = +6.',
    },
    {
      id: 'chem-stoich-003',
      topic: 'Stoichiometry & Redox',
      difficulty: 1,
      question: "Avogadro's number is approximately:",
      options: ['6.02 × 10²³', '3.00 × 10⁸', '9.81', '1.60 × 10⁻¹⁹'],
      correctIndex: 0,
      explanation: 'One mole contains about 6.02 × 10²³ particles.',
    },
    {
      id: 'chem-stoich-004',
      topic: 'Stoichiometry & Redox',
      difficulty: 2,
      question: 'Oxidation is defined as:',
      options: ['Gain of electrons', 'Loss of electrons', 'Gain of protons', 'Loss of neutrons'],
      correctIndex: 1,
      explanation: 'OIL RIG: Oxidation Is Loss, Reduction Is Gain (of electrons).',
    },
    // Organic Chemistry
    {
      id: 'chem-org-001',
      topic: 'Organic Chemistry',
      difficulty: 2,
      question: 'Which functional group is −COOH?',
      options: ['Hydroxyl', 'Carboxyl', 'Aldehyde', 'Ketone'],
      correctIndex: 1,
      explanation: 'The −COOH group is a carboxyl group, found in carboxylic acids.',
    },
    {
      id: 'chem-org-002',
      topic: 'Organic Chemistry',
      difficulty: 2,
      question: 'What is the general formula of the alkanes?',
      options: ['CₙH₂ₙ', 'CₙH₂ₙ₋₂', 'CₙH₂ₙ₊₂', 'CₙHₙ'],
      correctIndex: 2,
      explanation: 'Alkanes are saturated hydrocarbons with the general formula CₙH₂ₙ₊₂.',
    },
    {
      id: 'chem-org-003',
      topic: 'Organic Chemistry',
      difficulty: 1,
      question: 'What is the molecular formula of methane?',
      options: ['C₂H₆', 'CH₃OH', 'C₂H₄', 'CH₄'],
      correctIndex: 3,
      explanation: 'Methane, the simplest alkane, is CH₄.',
    },
  ]),

  ...subjectQuestions('Biology', [
    // Cell Biology
    {
      id: 'bio-cell-001',
      topic: 'Cell Biology',
      difficulty: 1,
      question: 'Which organelle produces most of the cell’s ATP?',
      options: ['Nucleus', 'Ribosome', 'Mitochondrion', 'Golgi apparatus'],
      correctIndex: 2,
      explanation: 'Mitochondria produce ATP through cellular respiration.',
    },
    {
      id: 'bio-cell-002',
      topic: 'Cell Biology',
      difficulty: 3,
      question: 'In which phase of mitosis do chromosomes line up at the cell equator?',
      options: ['Prophase', 'Metaphase', 'Anaphase', 'Telophase'],
      correctIndex: 1,
      explanation: 'During metaphase, chromosomes align at the metaphase plate.',
    },
    {
      id: 'bio-cell-003',
      topic: 'Cell Biology',
      difficulty: 1,
      question: 'Which organelle is found in plant cells but not in animal cells?',
      options: ['Chloroplast', 'Mitochondrion', 'Ribosome', 'Nucleus'],
      correctIndex: 0,
      explanation: 'Chloroplasts carry out photosynthesis and are found in plant cells, not animal cells.',
    },
    {
      id: 'bio-cell-004',
      topic: 'Cell Biology',
      difficulty: 2,
      question: 'The cell membrane is mainly made of:',
      options: ['Cellulose', 'Chitin', 'Starch', 'A phospholipid bilayer'],
      correctIndex: 3,
      explanation: 'Cell membranes are a phospholipid bilayer with embedded proteins.',
    },
    // Genetics
    {
      id: 'bio-gen-001',
      topic: 'Genetics',
      difficulty: 1,
      question: 'What does DNA stand for?',
      options: ['Diribonucleic acid', 'Deoxyribose nuclear acid', 'Deoxyribonucleic acid', 'Dinucleic acid'],
      correctIndex: 2,
      explanation: 'DNA = deoxyribonucleic acid.',
    },
    {
      id: 'bio-gen-002',
      topic: 'Genetics',
      difficulty: 2,
      question: 'How many chromosomes does a typical human body cell have?',
      options: ['23', '48', '44', '46'],
      correctIndex: 3,
      explanation: 'Human somatic cells have 46 chromosomes (23 pairs).',
    },
    {
      id: 'bio-gen-003',
      topic: 'Genetics',
      difficulty: 2,
      question: 'What is the basic unit of heredity?',
      options: ['Protein', 'Gene', 'Cell', 'Ribosome'],
      correctIndex: 1,
      explanation: 'A gene is a section of DNA and the basic unit of heredity.',
    },
    {
      id: 'bio-gen-004',
      topic: 'Genetics',
      difficulty: 4,
      question: 'Which enzyme unwinds the DNA double helix during replication?',
      options: ['DNA polymerase', 'Ligase', 'Helicase', 'Primase'],
      correctIndex: 2,
      explanation: 'Helicase unwinds DNA by breaking the hydrogen bonds between base pairs.',
    },
    // Ecology & Plant Biology
    {
      id: 'bio-eco-001',
      topic: 'Ecology & Plant Biology',
      difficulty: 1,
      question: 'Which process converts light energy into chemical energy?',
      options: ['Respiration', 'Photosynthesis', 'Digestion', 'Fermentation'],
      correctIndex: 1,
      explanation: 'Photosynthesis uses light energy to make glucose.',
    },
    {
      id: 'bio-eco-002',
      topic: 'Ecology & Plant Biology',
      difficulty: 2,
      question: 'Organisms that make their own food are called:',
      options: ['Heterotrophs', 'Decomposers', 'Consumers', 'Autotrophs'],
      correctIndex: 3,
      explanation: 'Autotrophs produce their own food by photosynthesis or chemosynthesis.',
    },
    {
      id: 'bio-eco-003',
      topic: 'Ecology & Plant Biology',
      difficulty: 1,
      question: 'Which gas is released as a by-product of photosynthesis?',
      options: ['Oxygen', 'Carbon dioxide', 'Nitrogen', 'Methane'],
      correctIndex: 0,
      explanation: 'Photosynthesis releases oxygen: 6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂.',
    },
  ]),

  ...subjectQuestions('English', [
    // Grammar
    {
      id: 'eng-gram-001',
      topic: 'Grammar',
      difficulty: 1,
      question: 'Which sentence is written correctly?',
      options: [
        'Their going to the library.',
        'There going to the library.',
        "They're going to the library.",
        'Theyre going to the library.',
      ],
      correctIndex: 2,
      explanation: '"They\'re" is the contraction of "they are".',
    },
    {
      id: 'eng-gram-002',
      topic: 'Grammar',
      difficulty: 3,
      question: 'In the passive voice:',
      options: [
        'The subject performs the action',
        'There is no verb',
        'The verb is always in the future tense',
        'The subject receives the action',
      ],
      correctIndex: 3,
      explanation: 'In the passive voice the subject receives the action ("The essay was written by Ana").',
    },
    {
      id: 'eng-gram-003',
      topic: 'Grammar',
      difficulty: 1,
      question: 'Which punctuation mark is used to introduce a list after a complete clause?',
      options: ['Colon (:)', 'Semicolon (;)', 'Comma (,)', 'Question mark (?)'],
      correctIndex: 0,
      explanation: 'A colon introduces a list that follows an independent clause.',
    },
    {
      id: 'eng-gram-004',
      topic: 'Grammar',
      difficulty: 2,
      question: 'Which of these is a complete sentence?',
      options: ['Because it was raining.', 'She finished her essay.', 'Running down the street.', 'When the bell rang.'],
      correctIndex: 1,
      explanation: '"She finished her essay." has a subject and a verb and expresses a complete thought.',
    },
    // Literary Devices
    {
      id: 'eng-lit-001',
      topic: 'Literary Devices',
      difficulty: 2,
      question: 'What is a metaphor?',
      options: [
        'A comparison using "like" or "as"',
        'The repetition of initial consonant sounds',
        'A direct comparison without "like" or "as"',
        'Deliberate exaggeration',
      ],
      correctIndex: 2,
      explanation: 'A metaphor states that one thing is another ("Time is a thief").',
    },
    {
      id: 'eng-lit-002',
      topic: 'Literary Devices',
      difficulty: 2,
      question: 'Which of these is a simile?',
      options: ['She is the wind.', 'The wind whispered.', 'She is windy.', 'She runs like the wind.'],
      correctIndex: 3,
      explanation: 'A simile compares using "like" or "as".',
    },
    {
      id: 'eng-lit-003',
      topic: 'Literary Devices',
      difficulty: 1,
      question: '"Peter Piper picked a peck of pickled peppers" is an example of:',
      options: ['Onomatopoeia', 'Alliteration', 'Hyperbole', 'Personification'],
      correctIndex: 1,
      explanation: 'Alliteration is the repetition of the same initial consonant sound.',
    },
    {
      id: 'eng-lit-004',
      topic: 'Literary Devices',
      difficulty: 2,
      question: '"I\'ve told you a million times!" is an example of:',
      options: ['Hyperbole', 'Metaphor', 'Irony', 'Simile'],
      correctIndex: 0,
      explanation: 'Hyperbole is deliberate exaggeration for emphasis.',
    },
    // Reading & Comprehension
    {
      id: 'eng-read-001',
      topic: 'Reading & Comprehension',
      difficulty: 2,
      question: 'What is the theme of a story?',
      options: ['The setting', 'The list of characters', 'The central message or insight', 'The order of events'],
      correctIndex: 2,
      explanation: 'The theme is the underlying message or insight about life.',
    },
    {
      id: 'eng-read-002',
      topic: 'Reading & Comprehension',
      difficulty: 2,
      question: 'A narrator who tells the story using "I" is written in:',
      options: ['Second person', 'Third person omniscient', 'Third person limited', 'First person'],
      correctIndex: 3,
      explanation: 'A first-person narrator is a character who refers to themself as "I".',
    },
    {
      id: 'eng-read-003',
      topic: 'Reading & Comprehension',
      difficulty: 2,
      question: 'The climax of a plot is:',
      options: [
        'The opening description',
        'The turning point of highest tension',
        'The final resolution',
        'The background information',
      ],
      correctIndex: 1,
      explanation: 'The climax is the turning point where tension peaks.',
    },
  ]),

  ...subjectQuestions('Computer Science', [
    // Algorithms
    {
      id: 'cs-algo-001',
      topic: 'Algorithms',
      difficulty: 2,
      question: 'What is the time complexity of binary search on a sorted array?',
      options: ['O(n)', 'O(log n)', 'O(n²)', 'O(1)'],
      correctIndex: 1,
      explanation: 'Binary search halves the search space at each step: O(log n).',
    },
    {
      id: 'cs-algo-002',
      topic: 'Algorithms',
      difficulty: 3,
      question: 'What is the average-case time complexity of QuickSort?',
      options: ['O(n²)', 'O(n)', 'O(n log n)', 'O(log n)'],
      correctIndex: 2,
      explanation: 'QuickSort averages O(n log n) but degrades to O(n²) in the worst case.',
    },
    {
      id: 'cs-algo-003',
      topic: 'Algorithms',
      difficulty: 4,
      question: 'Dynamic programming is best suited to problems with:',
      options: [
        'No repeated work',
        'Only numeric inputs',
        'Random inputs',
        'Overlapping subproblems and optimal substructure',
      ],
      correctIndex: 3,
      explanation: 'Dynamic programming reuses solutions to overlapping subproblems.',
    },
    {
      id: 'cs-algo-004',
      topic: 'Algorithms',
      difficulty: 1,
      question: 'What is the worst-case time complexity of linear search?',
      options: ['O(n)', 'O(1)', 'O(log n)', 'O(n log n)'],
      correctIndex: 0,
      explanation: 'Linear search may have to check every one of the n elements.',
    },
    // Data Structures
    {
      id: 'cs-ds-001',
      topic: 'Data Structures',
      difficulty: 1,
      question: 'Which data structure is First In, First Out (FIFO)?',
      options: ['Stack', 'Tree', 'Queue', 'Hash table'],
      correctIndex: 2,
      explanation: 'A queue removes elements in the order they were added.',
    },
    {
      id: 'cs-ds-002',
      topic: 'Data Structures',
      difficulty: 1,
      question: 'Which data structure is Last In, First Out (LIFO)?',
      options: ['Queue', 'Stack', 'Array', 'Linked list'],
      correctIndex: 1,
      explanation: 'A stack pops the most recently pushed element first.',
    },
    {
      id: 'cs-ds-003',
      topic: 'Data Structures',
      difficulty: 3,
      question: 'What is the average lookup time of a hash table?',
      options: ['O(n)', 'O(log n)', 'O(n²)', 'O(1)'],
      correctIndex: 3,
      explanation: 'With a good hash function, hash-table lookups take O(1) on average.',
    },
    {
      id: 'cs-ds-004',
      topic: 'Data Structures',
      difficulty: 3,
      question: 'What is the maximum number of nodes at depth d of a binary tree (root at depth 0)?',
      options: ['2^d', '2d', 'd²', 'd!'],
      correctIndex: 0,
      explanation: 'Each level can have at most twice as many nodes as the one above: 2^d.',
    },
    // Programming Fundamentals
    {
      id: 'cs-prog-001',
      topic: 'Programming Fundamentals',
      difficulty: 1,
      question: 'What does "OOP" stand for?',
      options: ['Order of Operations', 'Output Operation Protocol', 'Object-Oriented Programming', 'Object Output Process'],
      correctIndex: 2,
      explanation: 'OOP = Object-Oriented Programming.',
    },
    {
      id: 'cs-prog-002',
      topic: 'Programming Fundamentals',
      difficulty: 2,
      question: 'What is the binary number 1010 in decimal?',
      options: ['8', '12', '5', '10'],
      correctIndex: 3,
      explanation: '1010₂ = 8 + 0 + 2 + 0 = 10.',
    },
    {
      id: 'cs-prog-003',
      topic: 'Programming Fundamentals',
      difficulty: 1,
      question: 'Which data type stores only true or false?',
      options: ['Integer', 'Boolean', 'String', 'Float'],
      correctIndex: 1,
      explanation: 'A Boolean holds one of two values: true or false.',
    },
  ]),

  ...subjectQuestions('History', [
    // Ancient History
    {
      id: 'hist-anc-001',
      topic: 'Ancient History',
      difficulty: 1,
      question: 'Which civilization built the pyramids of Giza?',
      options: ['Ancient Greeks', 'Ancient Egyptians', 'Romans', 'Maya'],
      correctIndex: 1,
      explanation: 'The ancient Egyptians built the Giza pyramids around 2600–2500 BC.',
    },
    {
      id: 'hist-anc-002',
      topic: 'Ancient History',
      difficulty: 2,
      question: 'Who was the first Roman emperor?',
      options: ['Julius Caesar', 'Nero', 'Augustus', 'Constantine'],
      correctIndex: 2,
      explanation: 'Augustus (Octavian) became the first Roman emperor in 27 BC.',
    },
    {
      id: 'hist-anc-003',
      topic: 'Ancient History',
      difficulty: 2,
      question: 'Democracy first developed in which ancient city-state?',
      options: ['Sparta', 'Rome', 'Carthage', 'Athens'],
      correctIndex: 3,
      explanation: 'Athens developed a form of direct democracy in the 5th century BC.',
    },
    // Medieval & Early Modern History
    {
      id: 'hist-med-001',
      topic: 'Medieval & Early Modern History',
      difficulty: 2,
      question: 'Which document was sealed in England in 1215?',
      options: ['Magna Carta', 'Declaration of Independence', 'Bill of Rights', 'Treaty of Versailles'],
      correctIndex: 0,
      explanation: "Magna Carta (1215) limited the English king's power.",
    },
    {
      id: 'hist-med-002',
      topic: 'Medieval & Early Modern History',
      difficulty: 2,
      question: 'In which country did the Renaissance begin?',
      options: ['France', 'Germany', 'England', 'Italy'],
      correctIndex: 3,
      explanation: 'The Renaissance began in Italy in the 14th century, centred on Florence.',
    },
    {
      id: 'hist-med-003',
      topic: 'Medieval & Early Modern History',
      difficulty: 1,
      question: 'In which year did Columbus first reach the Americas?',
      options: ['1066', '1492', '1588', '1776'],
      correctIndex: 1,
      explanation: "Columbus's first voyage reached the Caribbean in 1492.",
    },
    // Modern History
    {
      id: 'hist-mod-001',
      topic: 'Modern History',
      difficulty: 1,
      question: 'In which year did World War II end?',
      options: ['1939', '1918', '1945', '1950'],
      correctIndex: 2,
      explanation: 'World War II ended in 1945.',
    },
    {
      id: 'hist-mod-002',
      topic: 'Modern History',
      difficulty: 3,
      question: 'In which year did the Berlin Wall fall?',
      options: ['1991', '1985', '1990', '1989'],
      correctIndex: 3,
      explanation: 'The Berlin Wall fell on 9 November 1989.',
    },
    {
      id: 'hist-mod-003',
      topic: 'Modern History',
      difficulty: 2,
      question: 'In which year did World War I begin?',
      options: ['1914', '1918', '1939', '1905'],
      correctIndex: 0,
      explanation: 'World War I began in 1914.',
    },
    {
      id: 'hist-mod-004',
      topic: 'Modern History',
      difficulty: 2,
      question: 'The French Revolution began in:',
      options: ['1776', '1789', '1815', '1848'],
      correctIndex: 1,
      explanation: 'The French Revolution began in 1789 with the storming of the Bastille.',
    },
  ]),

  ...subjectQuestions('Economics', [
    // Microeconomics
    {
      id: 'econ-micro-001',
      topic: 'Microeconomics',
      difficulty: 2,
      question: 'According to the law of demand, when price rises (all else equal):',
      options: [
        'Quantity demanded rises',
        'Quantity demanded falls',
        'Quantity demanded is unaffected',
        'Supply falls',
      ],
      correctIndex: 1,
      explanation: 'As price increases, quantity demanded decreases, ceteris paribus.',
    },
    {
      id: 'econ-micro-002',
      topic: 'Microeconomics',
      difficulty: 2,
      question: 'What is opportunity cost?',
      options: [
        'The cost of raw materials',
        'The total cost of production',
        'The value of the next best alternative given up',
        'The cost of advertising',
      ],
      correctIndex: 2,
      explanation: 'Opportunity cost is the value of the best alternative forgone.',
    },
    {
      id: 'econ-micro-003',
      topic: 'Microeconomics',
      difficulty: 3,
      question: 'Which market structure has many firms selling identical products?',
      options: ['Monopoly', 'Oligopoly', 'Monopolistic competition', 'Perfect competition'],
      correctIndex: 3,
      explanation: 'Perfect competition: many firms, identical products, no barriers to entry.',
    },
    {
      id: 'econ-micro-004',
      topic: 'Microeconomics',
      difficulty: 3,
      question: 'Demand with a price elasticity greater than 1 (in absolute value) is:',
      options: ['Elastic', 'Inelastic', 'Unit elastic', 'Perfectly inelastic'],
      correctIndex: 0,
      explanation: 'If |PED| > 1, quantity demanded changes proportionally more than price: demand is elastic.',
    },
    // Macroeconomics
    {
      id: 'econ-macro-001',
      topic: 'Macroeconomics',
      difficulty: 1,
      question: 'What does GDP stand for?',
      options: ['General Domestic Product', 'Gross Direct Product', 'Gross Domestic Product', 'Global Domestic Product'],
      correctIndex: 2,
      explanation: 'GDP = Gross Domestic Product, the value of goods and services produced in a country.',
    },
    {
      id: 'econ-macro-002',
      topic: 'Macroeconomics',
      difficulty: 1,
      question: 'Inflation is:',
      options: [
        'A general decrease in prices',
        'An increase in production',
        'A fall in unemployment',
        'A sustained increase in the general price level',
      ],
      correctIndex: 3,
      explanation: 'Inflation is a sustained rise in the general price level.',
    },
    {
      id: 'econ-macro-003',
      topic: 'Macroeconomics',
      difficulty: 3,
      question: 'Monetary policy is usually set by:',
      options: ['The central bank', 'Commercial banks', 'The stock exchange', 'Households'],
      correctIndex: 0,
      explanation: 'Central banks (e.g. the Federal Reserve, ECB) set monetary policy such as interest rates.',
    },
    {
      id: 'econ-macro-004',
      topic: 'Macroeconomics',
      difficulty: 2,
      question: 'The unemployment rate measures the share of:',
      options: [
        'The whole population without a job',
        'The labour force that is jobless and seeking work',
        'Workers in part-time jobs',
        'Job vacancies that are unfilled',
      ],
      correctIndex: 1,
      explanation: 'Unemployment rate = unemployed ÷ labour force, counting only people actively seeking work.',
    },
  ]),
];

/**
 * Keywords that map free-text topic names from the `topics` table onto the
 * canonical topics above. Matched case-insensitively at the start of a word
 * ('dynamic' matches "Dynamics" but not "Thermodynamics").
 */
export const TOPIC_ALIASES: Record<string, Record<string, string[]>> = {
  Mathematics: {
    Calculus: ['calculus', 'derivative', 'differentiat', 'integra', 'limit'],
    Algebra: ['algebra', 'equation', 'quadratic', 'polynomial', 'matri', 'exponent', 'linear'],
    'Geometry & Trigonometry': ['geometr', 'trigonometr', 'triangle', 'circle', 'angle', 'pythag'],
  },
  Physics: {
    Electromagnetism: ['electro', 'magnet', 'electric', 'circuit', 'charge'],
    Mechanics: ['mechanic', 'motion', 'newton', 'kinematic', 'dynamic', 'force', 'momentum'],
    'Waves & Optics': ['wave', 'optic', 'light', 'sound'],
    Thermodynamics: ['thermo', 'heat', 'temperature', 'entropy'],
  },
  Chemistry: {
    'Atomic Structure & Bonding': ['atom', 'bond', 'periodic', 'electron', 'element'],
    'Acids & Bases': ['acid', 'base', 'ph scale', 'neutrali'],
    'Stoichiometry & Redox': ['stoichiometr', 'mole', 'redox', 'oxidation', 'reaction'],
    'Organic Chemistry': ['organic', 'hydrocarbon', 'carbon'],
  },
  Biology: {
    'Cell Biology': ['cell', 'organelle', 'mitosis', 'meiosis'],
    Genetics: ['genetic', 'dna', 'genes', 'heredit', 'inherit', 'evolution'],
    'Ecology & Plant Biology': ['ecolog', 'ecosystem', 'plant', 'photosynth', 'environment'],
  },
  English: {
    Grammar: ['grammar', 'punctuation', 'sentence', 'syntax', 'writing'],
    'Literary Devices': ['literary', 'device', 'figurative', 'poetry', 'poem'],
    'Reading & Comprehension': ['reading', 'comprehension', 'literature', 'narrative', 'novel', 'analysis'],
  },
  'Computer Science': {
    Algorithms: ['algorithm', 'sort', 'search', 'complexity', 'big o', 'dynamic programming'],
    'Data Structures': ['data structure', 'stack', 'queue', 'tree', 'graph', 'hash', 'list'],
    'Programming Fundamentals': ['programming', 'fundamental', 'basics', 'binary', 'variable', 'oop', 'object'],
  },
  History: {
    'Ancient History': ['ancient', 'classical', 'egypt', 'rome', 'roman', 'greece', 'greek'],
    'Medieval & Early Modern History': ['medieval', 'middle ages', 'renaissance', 'early modern', 'exploration'],
    'Modern History': ['modern', 'world war', 'cold war', 'revolution', '20th', '19th', 'contemporary'],
  },
  Economics: {
    Microeconomics: ['micro', 'supply', 'demand', 'market', 'elasticit', 'firm'],
    Macroeconomics: ['macro', 'gdp', 'inflation', 'monetary', 'fiscal', 'unemployment', 'growth'],
  },
};

function normalize(text: string): string {
  return text.trim().toLowerCase();
}

function matchesAtWordStart(text: string, alias: string): boolean {
  let from = 0;
  while (true) {
    const i = text.indexOf(alias, from);
    if (i === -1) return false;
    if (i === 0 || !/[a-z0-9]/.test(text[i - 1])) return true;
    from = i + 1;
  }
}

/** Finds the subject in the bank matching a subject name (case-insensitive). */
export function resolveSubject(subjectName: string): string | null {
  const wanted = normalize(subjectName);
  const subjects = Object.keys(TOPIC_ALIASES);
  return subjects.find((s) => normalize(s) === wanted) ?? null;
}

/** Maps a topic name (e.g. from the `topics` table) onto a canonical bank topic. */
export function resolveTopic(subject: string, topicName: string | null | undefined): string | null {
  if (!topicName) return null;
  const wanted = normalize(topicName);
  const topics = TOPIC_ALIASES[subject] ?? {};
  for (const topic of Object.keys(topics)) {
    if (normalize(topic) === wanted) return topic;
  }
  for (const [topic, aliases] of Object.entries(topics)) {
    if (aliases.some((alias) => matchesAtWordStart(wanted, alias))) return topic;
  }
  return null;
}

export function getSubjectQuestions(subjectName: string): Question[] {
  const subject = resolveSubject(subjectName);
  if (!subject) return [];
  return QUESTION_BANK.filter((q) => q.subject === subject);
}

export function hasQuestionsForSubject(subjectName: string): boolean {
  return getSubjectQuestions(subjectName).length > 0;
}

export function getQuestionById(id: string): Question | undefined {
  return QUESTION_BANK.find((q) => q.id === id);
}
