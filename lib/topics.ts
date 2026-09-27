/**
 * Subject and topic mapping used by the client.
 *
 * The question bank itself (questions, options, answer keys, explanations)
 * lives in content/question-bank.json and is seeded into the database
 * (question_bank table). It is intentionally NOT imported by the app: the
 * server selects questions, shuffles options and grades answers.
 *
 * TOPIC_ALIASES must list every subject/topic present in the question bank
 * (checked by tests/unit/topics.test.mjs).
 */

/**
 * Keywords that map free-text topic names from the `topics` table onto the
 * canonical question-bank topics. Matched case-insensitively at the start of a word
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

/** Whether the question bank has questions for this subject (i.e. it can be assessed). */
export function hasQuestionsForSubject(subjectName: string): boolean {
  return resolveSubject(subjectName) !== null;
}
