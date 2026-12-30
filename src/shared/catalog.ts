export interface CourseDefinition {
  id: string;
  label: string;
  branches: string[];
  semesters: string[];
  practiceModes: Array<{
    id: PracticeMode;
    label: string;
    description: string;
  }>;
  isMedical?: boolean;
}

export type PracticeMode = 'concept' | 'numerical' | 'coding' | 'case';

export const COURSE_CATALOG: CourseDefinition[] = [
  {
    id: 'engineering',
    label: 'Engineering',
    branches: [
      'Computer Science & Engineering',
      'Electronics & Communication',
      'Electrical Engineering',
      'Mechanical Engineering',
      'Civil Engineering',
      'Information Technology',
      'Artificial Intelligence & Data Science',
      'Chemical Engineering',
      'Biotechnology',
    ],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Theory and core principles' },
      { id: 'numerical', label: 'Numericals', description: 'Step-by-step calculations and formulas' },
      { id: 'coding', label: 'Coding & Logic', description: 'Algorithms, tracing, and syntax' },
    ],
  },
  {
    id: 'medical',
    label: 'Medical & Health',
    isMedical: true,
    branches: [
      'MBBS',
      'BDS (Dental)',
      'B.Pharm (Pharmacy)',
      'B.Sc Nursing',
      'Physiotherapy (BPT)',
      'Allied Health Sciences',
      'Biomedical Science',
    ],
    semesters: ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Final Year / Internship'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Anatomy, physiology, and mechanisms' },
      { id: 'case', label: 'Clinical Case', description: 'Patient scenario reasoning (verify with your textbook)' },
    ],
  },
  {
    id: 'science',
    label: 'Science',
    branches: ['Physics', 'Chemistry', 'Mathematics', 'Biology / Life Sciences', 'Computer Science', 'Statistics', 'Environmental Science'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Laws, definitions, and proofs' },
      { id: 'numerical', label: 'Numericals', description: 'Problem-solving and equations' },
    ],
  },
  {
    id: 'commerce',
    label: 'Commerce',
    branches: ['B.Com General', 'Accounting & Finance', 'Banking & Insurance', 'Taxation', 'Economics & Trade'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Accounting standards and theory' },
      { id: 'numerical', label: 'Numericals', description: 'Balance sheets, ratios, and calculations' },
      { id: 'case', label: 'Business Case', description: 'Applied financial scenarios' },
    ],
  },
  {
    id: 'arts',
    label: 'Arts & Humanities',
    branches: ['English Literature', 'Psychology', 'History', 'Political Science', 'Sociology', 'Economics', 'Journalism & Mass Comm'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Frameworks, movements, and key thinkers' },
      { id: 'case', label: 'Analytical Case', description: 'Argument evaluation and passage analysis' },
    ],
  },
  {
    id: 'management',
    label: 'Management',
    branches: ['BBA General', 'Marketing', 'Finance', 'Human Resources', 'Operations & Supply Chain', 'Business Analytics'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Strategy and management theory' },
      { id: 'case', label: 'Case Questions', description: 'Decision-making scenarios' },
      { id: 'numerical', label: 'Quantitative', description: 'Finance and analytics problems' },
    ],
  },
  {
    id: 'law',
    label: 'Law',
    branches: ['BA LLB', 'BBA LLB', 'LLB (3-Year)', 'Corporate & Commercial Law', 'Constitutional Law', 'Criminal Law'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8', 'Semester 9', 'Semester 10'],
    practiceModes: [
      { id: 'concept', label: 'Legal Principles', description: 'Statutes, articles, and doctrines' },
      { id: 'case', label: 'Case Questions', description: 'Fact-pattern legal reasoning' },
    ],
  },
  {
    id: 'architecture',
    label: 'Architecture',
    branches: ['B.Arch', 'Urban Planning', 'Landscape Architecture', 'Sustainable Architecture'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8', 'Semester 9', 'Semester 10'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'History, materials, and climate design' },
      { id: 'numerical', label: 'Structures', description: 'Loads, spans, and building physics' },
      { id: 'case', label: 'Design Case', description: 'Site and spatial planning scenarios' },
    ],
  },
  {
    id: 'design',
    label: 'Design',
    branches: ['UI/UX & Product Design', 'Graphic & Communication Design', 'Industrial Design', 'Fashion Design', 'Animation & VFX'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Principles, typography, and systems' },
      { id: 'case', label: 'Critique & Case', description: 'Usability and design trade-offs' },
    ],
  },
  {
    id: 'education',
    label: 'Education',
    branches: ['B.Ed', 'D.El.Ed', 'Educational Psychology', 'Special Education', 'Pedagogy & Curriculum'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Learning theories and assessment' },
      { id: 'case', label: 'Classroom Case', description: 'Applied teaching scenarios' },
    ],
  },
  {
    id: 'agriculture',
    label: 'Agriculture',
    branches: ['B.Sc Agriculture', 'Horticulture', 'Agronomy', 'Soil Science', 'Agricultural Engineering'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6', 'Semester 7', 'Semester 8'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Crop science, soils, and pathology' },
      { id: 'case', label: 'Field Case', description: 'Diagnosis and farm management' },
    ],
  },
  {
    id: 'diploma',
    label: 'Diploma',
    branches: ['Polytechnic — Computer', 'Polytechnic — Mechanical', 'Polytechnic — Electrical', 'Polytechnic — Civil', 'Polytechnic — Electronics', 'Vocational Diploma'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4', 'Semester 5', 'Semester 6'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Applied fundamentals' },
      { id: 'numerical', label: 'Numericals', description: 'Practical workshop calculations' },
    ],
  },
  {
    id: 'masters',
    label: "Master's Courses",
    branches: ['M.Tech / M.E.', 'MBA', 'M.Sc', 'MCA', 'M.Com', 'M.A.', 'LLM', 'M.Des'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3', 'Semester 4'],
    practiceModes: [
      { id: 'concept', label: 'Concept MCQs', description: 'Advanced theory and synthesis' },
      { id: 'case', label: 'Research / Case', description: 'Applied analysis and critique' },
      { id: 'numerical', label: 'Quantitative', description: 'Models, proofs, and computations' },
    ],
  },
];

export interface SkillCategoryDefinition {
  id: string;
  title: string;
  tagline: string;
  accent: 'cobalt' | 'emerald' | 'raspberry' | 'tangerine';
  skillIds: string[];
}

export interface SkillTrackDefinition {
  id: string;
  categoryId: string;
  title: string;
  tagline: string;
  accent: 'cobalt' | 'emerald' | 'raspberry' | 'tangerine';
  /** For Programming languages (C, Python, Java): ID of the paired DSA track */
  dsaTrackId?: string;
  /** Parent language track ID for paired DSA tracks */
  parentTrackId?: string;
  levels: {
    beginner: string[];
    intermediate: string[];
    advanced: string[];
  };
}

export interface OfficialCertificationSeed {
  id: string;
  skillId: string;
  provider: string;
  title: string;
  officialUrl: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  pricingTier: 'free' | 'paid';
  linkType?: 'direct' | 'browse';
}

export interface SkillWatchLinkSeed {
  id: string;
  skillId: string;
  kind: 'playlist' | 'browse';
  title: string;
  url: string;
}

const YT_PLAYLIST_BASE = 'https://www.youtube.com/playlist?list=';
const YT_SEARCH_PLAYLIST_BASE = 'https://www.youtube.com/results?sp=EgIQAw%3D%3D&search_query=';

// Exact fixed links provided by the user — no YouTube API calls and no invented links.
// Every S (search) link uses kind: 'browse' and is labelled "Search playlists" in the UI.
export const SKILL_WATCH_LINKS: SkillWatchLinkSeed[] = [
  // C Language
  {
    id: 'watch:c:1',
    skillId: 'c',
    kind: 'playlist',
    title: 'CodeWithHarry C Course',
    url: `${YT_PLAYLIST_BASE}PLu0W_9lII9aiXlHcLx-mDH1Qul38wD3aR`,
  },
  {
    id: 'watch:c:2',
    skillId: 'c',
    kind: 'playlist',
    title: 'Neso Academy C Course',
    url: `${YT_PLAYLIST_BASE}PLBlnK6fEyqRj9lld8sWIUNwlKfdUoPd1Y`,
  },
  {
    id: 'watch:c:3',
    skillId: 'c',
    kind: 'playlist',
    title: "Jenny's Lectures C Course",
    url: `${YT_PLAYLIST_BASE}PLdo5W4Nhv31bbKJzrsKfMpo_grxuLl8LU`,
  },
  // C DSA
  {
    id: 'watch:c-dsa:1',
    skillId: 'c-dsa',
    kind: 'browse',
    title: 'mycodeschool Data Structures',
    url: `${YT_SEARCH_PLAYLIST_BASE}mycodeschool+data+structures`,
  },
  {
    id: 'watch:c-dsa:2',
    skillId: 'c-dsa',
    kind: 'browse',
    title: "Jenny's Lectures DSA",
    url: `${YT_SEARCH_PLAYLIST_BASE}Jenny's+lectures+data+structures+algorithms`,
  },
  // Python Language
  {
    id: 'watch:python:1',
    skillId: 'python',
    kind: 'playlist',
    title: 'CodeWithHarry Python Course',
    url: `${YT_PLAYLIST_BASE}PLu0W_9lII9agwh1XjRt242xIpHhPT2llg`,
  },
  {
    id: 'watch:python:2',
    skillId: 'python',
    kind: 'playlist',
    title: 'Chai aur Code Python Course',
    url: `${YT_PLAYLIST_BASE}PLu71SKxNbfoBsMugTFALhdLlZ5VOqCg2s`,
  },
  // Python DSA
  {
    id: 'watch:python-dsa:1',
    skillId: 'python-dsa',
    kind: 'browse',
    title: 'codebasics DSA in Python',
    url: `${YT_SEARCH_PLAYLIST_BASE}codebasics+data+structures+python`,
  },
  {
    id: 'watch:python-dsa:2',
    skillId: 'python-dsa',
    kind: 'playlist',
    title: 'Python DSA Complete Playlist',
    url: `${YT_PLAYLIST_BASE}PLKJP02cOXOrKBPv3sxKyhU-obK5lUKJZ9`,
  },
  // Java Language
  {
    id: 'watch:java:1',
    skillId: 'java',
    kind: 'playlist',
    title: 'CodeWithHarry Java Course',
    url: `${YT_PLAYLIST_BASE}PLu0W_9lII9agS67Uits0UnJyrYiXhDS6q`,
  },
  {
    id: 'watch:java:2',
    skillId: 'java',
    kind: 'playlist',
    title: 'Kunal Kushwaha Java OOP Course',
    url: `${YT_PLAYLIST_BASE}PL9gnSGHSqcno1G3XjUbwzXHL8_EttOuKk`,
  },
  // Java DSA
  {
    id: 'watch:java-dsa:1',
    skillId: 'java-dsa',
    kind: 'playlist',
    title: 'Kunal Kushwaha Java DSA Course',
    url: `${YT_PLAYLIST_BASE}PL9gnSGHSqcnr_DxHsP7AW9ftq0AtAyYqJ`,
  },
  {
    id: 'watch:java-dsa:2',
    skillId: 'java-dsa',
    kind: 'playlist',
    title: 'Apna College Java DSA Course',
    url: `${YT_PLAYLIST_BASE}PLfqMhTWNBTe3LtFWcvwpqTkUSlB32kJop`,
  },
  // Web (verified via YouTube oEmbed)
  {
    id: 'watch:web:1',
    skillId: 'web',
    kind: 'playlist',
    title: 'CodeWithHarry Web Development Course',
    url: `${YT_PLAYLIST_BASE}PLu0W_9lII9agq5TrH9XLIKQvv0iaF2X3w`,
  },
  {
    id: 'watch:web:2',
    skillId: 'web',
    kind: 'playlist',
    title: 'Apna College Web Development Course',
    url: `${YT_PLAYLIST_BASE}PLfqMhTWNBTe3H6c9OGXb5_6wcc1Mca52n`,
  },
  // Git (oEmbed returned 403 — avoid guessing channel name)
  {
    id: 'watch:git:1',
    skillId: 'git',
    kind: 'playlist',
    title: 'Git Course',
    url: `${YT_PLAYLIST_BASE}PLu0W_9lII9agwhy658ZPA0MTStKUJTWPi`,
  },
  // SQL (verified via YouTube oEmbed)
  {
    id: 'watch:sql:1',
    skillId: 'sql',
    kind: 'playlist',
    title: 'Gate Smashers SQL & DBMS Course',
    url: `${YT_PLAYLIST_BASE}PLxCzCOWd7aiFAN6I8CuViBuCdJgiOkT2Y`,
  },
  // AI and Data (verified via YouTube oEmbed)
  {
    id: 'watch:ai-ml:1',
    skillId: 'ai-ml',
    kind: 'playlist',
    title: 'CampusX Machine Learning Course',
    url: `${YT_PLAYLIST_BASE}PLKnIA16_Rmvbr7zKYQuBfsVkjoLcJgxHH`,
  },
  {
    id: 'watch:ai-ml:2',
    skillId: 'ai-ml',
    kind: 'playlist',
    title: 'CampusX Deep Learning Course',
    url: `${YT_PLAYLIST_BASE}PLKnIA16_RmvYuZauWaPlRTC54KxSNLtNn`,
  },
  {
    id: 'watch:data-science:1',
    skillId: 'data-science',
    kind: 'playlist',
    title: 'CampusX Machine Learning Course',
    url: `${YT_PLAYLIST_BASE}PLKnIA16_Rmvbr7zKYQuBfsVkjoLcJgxHH`,
  },
  {
    id: 'watch:data-science:2',
    skillId: 'data-science',
    kind: 'playlist',
    title: 'CampusX Deep Learning Course',
    url: `${YT_PLAYLIST_BASE}PLKnIA16_RmvYuZauWaPlRTC54KxSNLtNn`,
  },
  // Linux (verified via YouTube oEmbed)
  {
    id: 'watch:linux:1',
    skillId: 'linux',
    kind: 'playlist',
    title: 'Linux Wale Guruji Linux Course',
    url: `${YT_PLAYLIST_BASE}PLYEK_dHOjwtNX9NcnILJR1q5hL_4N0cdu`,
  },
  {
    id: 'watch:linux:2',
    skillId: 'linux',
    kind: 'playlist',
    title: 'Cloud Tech Burner Linux Course',
    url: `${YT_PLAYLIST_BASE}PLrFWmDe-rblqDfPvkVkEt45Nhnyvh6kN5`,
  },
  // Networks (verified via YouTube oEmbed)
  {
    id: 'watch:networks:1',
    skillId: 'networks',
    kind: 'playlist',
    title: 'Gate Smashers Computer Networks Course',
    url: `${YT_PLAYLIST_BASE}PLxCzCOWd7aiGFBD2-2joCpWOLUrDLvVV_`,
  },
  {
    id: 'watch:networks:2',
    skillId: 'networks',
    kind: 'playlist',
    title: 'Neso Academy Computer Networks Course',
    url: `${YT_PLAYLIST_BASE}PLBlnK6fEyqRgMCUAG0XRw78UA8qnv6jEx`,
  },
  // Security (search page -> Search playlists)
  {
    id: 'watch:security:1',
    skillId: 'security',
    kind: 'browse',
    title: 'NetworkChuck Cybersecurity Course',
    url: `${YT_SEARCH_PLAYLIST_BASE}NetworkChuck+cybersecurity`,
  },
  // Cloud (search page -> Search playlists)
  {
    id: 'watch:cloud:1',
    skillId: 'cloud',
    kind: 'browse',
    title: 'freeCodeCamp AWS Cloud Course',
    url: `${YT_SEARCH_PLAYLIST_BASE}freeCodeCamp+AWS+cloud`,
  },
  // Aptitude (search page -> Search playlists)
  {
    id: 'watch:aptitude:1',
    skillId: 'aptitude',
    kind: 'browse',
    title: 'CareerRide Aptitude Course',
    url: `${YT_SEARCH_PLAYLIST_BASE}CareerRide+aptitude`,
  },
  // Communication (search page -> Search playlists)
  {
    id: 'watch:communication:1',
    skillId: 'communication',
    kind: 'browse',
    title: 'Communication Skills for Placements',
    url: `${YT_SEARCH_PLAYLIST_BASE}communication+skills+for+placements`,
  },
];

// 5 topics (separate DSA topic removed — DSA now lives inside C, Python, and Java).
export const SKILL_CATEGORIES: SkillCategoryDefinition[] = [
  {
    id: 'programming',
    title: 'Programming',
    tagline: 'C, Python, and Java — each with Language and DSA tabs and placement quizzes for both.',
    accent: 'cobalt',
    skillIds: ['c', 'python', 'java'],
  },
  {
    id: 'development',
    title: 'Development',
    tagline: 'Modern web development, version control with Git, and relational SQL.',
    accent: 'emerald',
    skillIds: ['web', 'git', 'sql'],
  },
  {
    id: 'ai-data',
    title: 'AI and Data',
    tagline: 'Practical AI/ML foundations and data science workflows.',
    accent: 'cobalt',
    skillIds: ['ai-ml', 'data-science'],
  },
  {
    id: 'cloud-cybersecurity',
    title: 'Cloud and Cybersecurity',
    tagline: 'Cloud platforms, security essentials, Linux systems, and networking.',
    accent: 'emerald',
    skillIds: ['cloud', 'security', 'linux', 'networks'],
  },
  {
    id: 'career-skills',
    title: 'Career Skills',
    tagline: 'Clear communication, aptitude reasoning, and interview confidence.',
    accent: 'tangerine',
    skillIds: ['communication', 'aptitude'],
  },
];

export const SKILL_TRACKS: SkillTrackDefinition[] = [
  // Programming — Language tracks
  {
    id: 'c',
    categoryId: 'programming',
    title: 'C',
    tagline: 'Pointers, memory, loops, and structured programming fundamentals.',
    accent: 'cobalt',
    dsaTrackId: 'c-dsa',
    levels: {
      beginner: ['Syntax, types & control flow', 'Functions & arrays', 'Basic I/O'],
      intermediate: ['Pointers & pointer arithmetic', 'Strings & structures', 'Dynamic memory'],
      advanced: ['File handling & bit manipulation', 'Preprocessor & modularity', 'Debugging memory issues'],
    },
  },
  {
    id: 'c-dsa',
    categoryId: 'programming',
    title: 'C DSA',
    tagline: 'Data structures and algorithms implemented with pointers and memory control in C.',
    accent: 'raspberry',
    parentTrackId: 'c',
    levels: {
      beginner: ['Time & space complexity', 'Arrays & pointer traversal', 'Recursion basics'],
      intermediate: ['Linked lists, stacks & queues', 'Trees, heaps & sorting', 'Hashing & binary search'],
      advanced: ['Graphs & shortest paths', 'Dynamic memory pitfalls', 'Algorithmic trade-offs in C'],
    },
  },
  {
    id: 'python',
    categoryId: 'programming',
    title: 'Python',
    tagline: 'Clean scripting, automation, OOP, and problem solving with Python.',
    accent: 'cobalt',
    dsaTrackId: 'python-dsa',
    levels: {
      beginner: ['Variables, lists & dictionaries', 'Conditionals & loops', 'Functions & modules'],
      intermediate: ['Object-oriented programming', 'Files, exceptions & comprehensions', 'Standard library tools'],
      advanced: ['Decorators & generators', 'Automation scripts & APIs', 'Testing & performance basics'],
    },
  },
  {
    id: 'python-dsa',
    categoryId: 'programming',
    title: 'Python DSA',
    tagline: 'Data structures and algorithms using Python collections, heapq, and clean patterns.',
    accent: 'raspberry',
    parentTrackId: 'python',
    levels: {
      beginner: ['Big-O & Python built-in costs', 'Lists, dicts, sets & strings', 'Recursion basics'],
      intermediate: ['Two pointers & sliding window', 'Stacks, queues, heaps & trees', 'Binary search & greedy'],
      advanced: ['Graphs, BFS/DFS & Dijkstra', 'Dynamic programming & memoization', 'Interview edge cases in Python'],
    },
  },
  {
    id: 'java',
    categoryId: 'programming',
    title: 'Java',
    tagline: 'Object-oriented design, Collections Framework, and JVM basics.',
    accent: 'cobalt',
    dsaTrackId: 'java-dsa',
    levels: {
      beginner: ['Java syntax & primitive types', 'Classes, objects & methods', 'Arrays & strings'],
      intermediate: ['Inheritance, interfaces & polymorphism', 'Collections & generics', 'Exception handling'],
      advanced: ['Streams & lambdas', 'Multithreading basics', 'JVM memory & design patterns'],
    },
  },
  {
    id: 'java-dsa',
    categoryId: 'programming',
    title: 'Java DSA',
    tagline: 'Data structures and algorithms using Java Collections, comparators, and recursion.',
    accent: 'raspberry',
    parentTrackId: 'java',
    levels: {
      beginner: ['Big-O & Java arrays/ArrayList', 'Strings, HashMap & HashSet', 'Recursion fundamentals'],
      intermediate: ['LinkedList, Stack, Deque & PriorityQueue', 'Trees, BST & binary search', 'Two pointers & greedy'],
      advanced: ['Graphs & shortest paths', 'Dynamic programming in Java', 'Comparator & interview traps'],
    },
  },
  // Development
  {
    id: 'web',
    categoryId: 'development',
    title: 'Web',
    tagline: 'HTML, responsive CSS, JavaScript, React, and REST APIs.',
    accent: 'emerald',
    levels: {
      beginner: ['Semantic HTML & accessibility', 'Responsive CSS & Flexbox/Grid', 'JavaScript fundamentals'],
      intermediate: ['DOM, async fetch & REST APIs', 'React components & state', 'Routing & forms'],
      advanced: ['Full-stack architecture', 'Auth, caching & security', 'Performance & deployment'],
    },
  },
  {
    id: 'git',
    categoryId: 'development',
    title: 'Git',
    tagline: 'Commits, branching, pull requests, and collaborative workflows.',
    accent: 'emerald',
    levels: {
      beginner: ['init, clone, status, add & commit', 'Viewing history & diffs', 'Pushing to remotes'],
      intermediate: ['Branching & merging', 'Resolving merge conflicts', 'Pull requests & code reviews'],
      advanced: ['Rebasing & cherry-picking', 'Reflog & bisect debugging', 'Release & CI workflows'],
    },
  },
  {
    id: 'sql',
    categoryId: 'development',
    title: 'SQL',
    tagline: 'Queries, joins, aggregations, indexing, and schema design.',
    accent: 'emerald',
    levels: {
      beginner: ['SELECT, WHERE & ORDER BY', 'INSERT, UPDATE & DELETE', 'Filtering & basic functions'],
      intermediate: ['JOINs & GROUP BY aggregations', 'Subqueries & CTEs', 'Constraints & normalization'],
      advanced: ['Window functions', 'Indexing & query plans', 'Transactions & isolation levels'],
    },
  },
  // AI and Data
  {
    id: 'ai-ml',
    categoryId: 'ai-data',
    title: 'AI/ML',
    tagline: 'Machine learning fundamentals, model evaluation, and modern AI tools.',
    accent: 'cobalt',
    levels: {
      beginner: ['Supervised vs unsupervised learning', 'Features, labels & splits', 'Core AI concepts'],
      intermediate: ['Regression, classification & trees', 'Evaluation metrics & overfitting', 'Prompting & RAG basics'],
      advanced: ['Neural networks & transformers', 'Bias, safety & grounding', 'Deploying AI systems'],
    },
  },
  {
    id: 'data-science',
    categoryId: 'ai-data',
    title: 'Data Science',
    tagline: 'Data cleaning, exploratory analysis, statistics, and storytelling.',
    accent: 'cobalt',
    levels: {
      beginner: ['Data types & summary statistics', 'Cleaning missing values', 'Charts & visual literacy'],
      intermediate: ['Probability & hypothesis testing', 'Correlation vs causation', 'Pandas & SQL analysis'],
      advanced: ['Experiment design & A/B testing', 'Predictive modeling workflows', 'Communicating insights'],
    },
  },
  // Cloud and Cybersecurity
  {
    id: 'cloud',
    categoryId: 'cloud-cybersecurity',
    title: 'Cloud',
    tagline: 'Compute, storage, networking, IAM, and cloud architecture essentials.',
    accent: 'emerald',
    levels: {
      beginner: ['IaaS, PaaS & SaaS basics', 'Regions, zones & pricing', 'Core compute & storage'],
      intermediate: ['IAM & least privilege', 'Virtual networks & load balancing', 'Managed databases'],
      advanced: ['High availability & scaling', 'Serverless & containers', 'Monitoring & cost control'],
    },
  },
  {
    id: 'security',
    categoryId: 'cloud-cybersecurity',
    title: 'Security',
    tagline: 'CIA triad, authentication, OWASP threats, and defensive practices.',
    accent: 'emerald',
    levels: {
      beginner: ['CIA triad & threat basics', 'Passwords, MFA & phishing', 'Safe browsing & updates'],
      intermediate: ['HTTPS, hashing & encryption', 'Common web vulnerabilities', 'Network firewalls & logs'],
      advanced: ['Incident response basics', 'Access control & zero trust', 'Secure software review'],
    },
  },
  {
    id: 'linux',
    categoryId: 'cloud-cybersecurity',
    title: 'Linux',
    tagline: 'Command line navigation, permissions, processes, and shell scripting.',
    accent: 'emerald',
    levels: {
      beginner: ['Filesystem navigation & files', 'Reading text with cat/grep/less', 'Basic pipes & redirects'],
      intermediate: ['Users, groups & chmod/chown', 'Processes, services & logs', 'Package managers'],
      advanced: ['Bash scripting & cron', 'SSH, networking & debugging', 'System performance basics'],
    },
  },
  {
    id: 'networks',
    categoryId: 'cloud-cybersecurity',
    title: 'Networks',
    tagline: 'OSI/TCP-IP layers, IP addressing, DNS, HTTP, and routing basics.',
    accent: 'emerald',
    levels: {
      beginner: ['LAN, WAN & basic topologies', 'IP addresses & DNS overview', 'HTTP vs HTTPS'],
      intermediate: ['OSI & TCP/IP models', 'TCP vs UDP & ports', 'Subnetting fundamentals'],
      advanced: ['Routing & switching basics', 'TLS handshakes & proxies', 'Troubleshooting with ping/traceroute'],
    },
  },
  // Career Skills
  {
    id: 'communication',
    categoryId: 'career-skills',
    title: 'Communication',
    tagline: 'Clear writing, presentations, teamwork, and interview communication.',
    accent: 'tangerine',
    levels: {
      beginner: ['Clear structure & main point first', 'Concise emails & messages', 'Active listening'],
      intermediate: ['Presentation storytelling', 'Group discussions & feedback', 'Handling Q&A calmly'],
      advanced: ['Behavioral interview framing', 'Stakeholder briefings', 'Negotiation & leadership presence'],
    },
  },
  {
    id: 'aptitude',
    categoryId: 'career-skills',
    title: 'Aptitude',
    tagline: 'Quantitative reasoning, logical puzzles, and verbal ability for placements.',
    accent: 'tangerine',
    levels: {
      beginner: ['Percentages, ratios & averages', 'Time, speed & distance', 'Basic number series'],
      intermediate: ['Permutations, combinations & probability', 'Data interpretation charts', 'Syllogisms & seating puzzles'],
      advanced: ['Timed mixed mock sets', 'Shortcut estimation techniques', 'Placement test accuracy'],
    },
  },
];

// Strictly saved URLs plus Kaggle Python & Oracle Education URLs provided by the user.
// No invented URLs. Every heading uses "Company + course". Catalogue pages are marked linkType: 'browse'.
export const OFFICIAL_CERTIFICATIONS: OfficialCertificationSeed[] = [
  // C Language
  {
    id: 'curated:c:cisco-c-essentials-1',
    skillId: 'c',
    provider: 'Cisco',
    title: 'Cisco C Essentials 1',
    officialUrl: 'https://www.netacad.com/courses/c-essentials-1?courseLang=en-US',
    level: 'beginner',
    pricingTier: 'free',
  },
  {
    id: 'curated:c:cisco-c-essentials-2',
    skillId: 'c',
    provider: 'Cisco',
    title: 'Cisco C Essentials 2',
    officialUrl: 'https://www.netacad.com/courses/c-essentials-2?courseLang=en-US',
    level: 'intermediate',
    pricingTier: 'free',
  },
  {
    id: 'curated:c:cpp-institute-c-essentials-1',
    skillId: 'c',
    provider: 'C++ Institute',
    title: 'C++ Institute CLE and CLA Certifications (C)',
    officialUrl: 'https://cppinstitute.org/c-essentials-1',
    level: 'beginner',
    pricingTier: 'paid',
  },
  // C DSA
  {
    id: 'curated:c-dsa:microsoft-dsa',
    skillId: 'c-dsa',
    provider: 'Microsoft',
    title: 'Microsoft DSA Course',
    officialUrl: 'https://www.coursera.org/learn/msft-data-structures-and-algorithms',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:c-dsa:ucsd-dsa',
    skillId: 'c-dsa',
    provider: 'UC San Diego',
    title: 'UC San Diego DSA Specialization',
    officialUrl: 'https://coursera.org/specializations/data-structures-algorithms/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  // Python Language
  {
    id: 'curated:python:cisco-python-essentials-1',
    skillId: 'python',
    provider: 'Cisco',
    title: 'Cisco Python Essentials 1',
    officialUrl: 'https://www.netacad.com/courses/python-essentials-1?courseLang=en-US',
    level: 'beginner',
    pricingTier: 'free',
  },
  {
    id: 'curated:python:cisco-python-essentials-2',
    skillId: 'python',
    provider: 'Cisco',
    title: 'Cisco Python Essentials 2',
    officialUrl: 'https://www.netacad.com/courses/python-essentials-2?courseLang=en-US',
    level: 'intermediate',
    pricingTier: 'free',
  },
  {
    id: 'curated:python:kaggle-python-course',
    skillId: 'python',
    provider: 'Google',
    title: 'Kaggle (Google) Python Course',
    officialUrl: 'https://www.kaggle.com/learn/python',
    level: 'beginner',
    pricingTier: 'free',
  },
  {
    id: 'curated:python:google-it-automation-python',
    skillId: 'python',
    provider: 'Google',
    title: 'Google IT Automation with Python Certification',
    officialUrl: 'https://grow.google/certificates/it-automation-python/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:python:microsoft-python-certs',
    skillId: 'python',
    provider: 'Microsoft',
    title: 'Microsoft Python Certifications',
    officialUrl: 'https://learn.microsoft.com/credentials/',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Python DSA
  {
    id: 'curated:python-dsa:microsoft-dsa',
    skillId: 'python-dsa',
    provider: 'Microsoft',
    title: 'Microsoft DSA Course',
    officialUrl: 'https://www.coursera.org/learn/msft-data-structures-and-algorithms',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:python-dsa:ucsd-dsa',
    skillId: 'python-dsa',
    provider: 'UC San Diego',
    title: 'UC San Diego DSA Specialization',
    officialUrl: 'https://coursera.org/specializations/data-structures-algorithms/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  // Java Language
  {
    id: 'curated:java:oracle-java-learning',
    skillId: 'java',
    provider: 'Oracle',
    title: 'Oracle Java Learning',
    officialUrl: 'https://education.oracle.com',
    level: 'beginner',
    pricingTier: 'free',
    linkType: 'browse',
  },
  {
    id: 'curated:java:oracle-java-certification',
    skillId: 'java',
    provider: 'Oracle',
    title: 'Oracle Java Certification',
    officialUrl: 'https://education.oracle.com',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Java DSA
  {
    id: 'curated:java-dsa:amazon-dsa',
    skillId: 'java-dsa',
    provider: 'Amazon',
    title: 'Amazon Data Structures Course (Java)',
    officialUrl: 'https://www.coursera.org/learn/developer-data-structures-and-algorithms',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:java-dsa:microsoft-dsa',
    skillId: 'java-dsa',
    provider: 'Microsoft',
    title: 'Microsoft DSA Course',
    officialUrl: 'https://www.coursera.org/learn/msft-data-structures-and-algorithms',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:java-dsa:ucsd-dsa',
    skillId: 'java-dsa',
    provider: 'UC San Diego',
    title: 'UC San Diego DSA Specialization',
    officialUrl: 'https://coursera.org/specializations/data-structures-algorithms/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  // Aptitude
  {
    id: 'curated:aptitude:tcsion-nqt',
    skillId: 'aptitude',
    provider: 'TCS iON',
    title: 'TCS iON National Qualifier Test (NQT)',
    officialUrl: 'https://www.tcsion.com/hub/national-qualifier-test/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  // Web
  {
    id: 'curated:web:freecodecamp-rwd',
    skillId: 'web',
    provider: 'freeCodeCamp',
    title: 'freeCodeCamp Responsive Web Design Certification',
    officialUrl: 'https://www.freecodecamp.org/news/freecodecamps-new-responsive-web-design-certification-is-now-live/',
    level: 'beginner',
    pricingTier: 'free',
  },
  {
    id: 'curated:web:meta-cs-it',
    skillId: 'web',
    provider: 'Meta',
    title: 'Meta Computer Science & IT Certificates',
    officialUrl: 'https://www.coursera.org/certificates/computer-science-it',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  {
    id: 'curated:web:ibm-cs-it',
    skillId: 'web',
    provider: 'IBM',
    title: 'IBM Computer Science & IT Certificates',
    officialUrl: 'https://www.coursera.org/certificates/computer-science-it',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Git
  {
    id: 'curated:git:github-foundations',
    skillId: 'git',
    provider: 'GitHub',
    title: 'GitHub Foundations Certificate',
    officialUrl: 'https://education.github.com/experiences/foundations_certificate',
    level: 'beginner',
    pricingTier: 'paid',
  },
  // AI/ML
  {
    id: 'curated:ai-ml:google-ai-essentials',
    skillId: 'ai-ml',
    provider: 'Google',
    title: 'Google AI Essentials',
    officialUrl: 'https://grow.google/ai-essentials/',
    level: 'beginner',
    pricingTier: 'paid',
  },
  {
    id: 'curated:ai-ml:aws-ai-practitioner',
    skillId: 'ai-ml',
    provider: 'AWS',
    title: 'AWS Certified AI Practitioner',
    officialUrl: 'https://aws.amazon.com/certification/certified-ai-practitioner/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:ai-ml:microsoft-credentials',
    skillId: 'ai-ml',
    provider: 'Microsoft',
    title: 'Microsoft Credentials',
    officialUrl: 'https://learn.microsoft.com/credentials/',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Data Science
  {
    id: 'curated:data-science:ibm-cs-it',
    skillId: 'data-science',
    provider: 'IBM',
    title: 'IBM Data Science & IT Certificates',
    officialUrl: 'https://www.coursera.org/certificates/computer-science-it',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Cloud
  {
    id: 'curated:cloud:google-cloud-certificates',
    skillId: 'cloud',
    provider: 'Google Cloud',
    title: 'Google Cloud Certificates',
    officialUrl: 'https://cloud.google.com/learn/certificates',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  {
    id: 'curated:cloud:microsoft-credentials',
    skillId: 'cloud',
    provider: 'Microsoft',
    title: 'Microsoft Credentials',
    officialUrl: 'https://learn.microsoft.com/credentials/',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
  // Security
  {
    id: 'curated:security:google-cybersecurity',
    skillId: 'security',
    provider: 'Google',
    title: 'Google Cybersecurity Certificate',
    officialUrl: 'https://grow.google/certificates/cybersecurity/',
    level: 'beginner',
    pricingTier: 'paid',
  },
  // Communication
  {
    id: 'curated:communication:tcsion-business-dev',
    skillId: 'communication',
    provider: 'TCS iON',
    title: 'TCS iON Business Development Proficiency Test',
    officialUrl: 'https://www.tcsion.com/hub/national-proficiency-test/sales-and-marketing/business-development/',
    level: 'intermediate',
    pricingTier: 'paid',
  },
  {
    id: 'curated:communication:coursera-business',
    skillId: 'communication',
    provider: 'Coursera',
    title: 'Coursera Business Certificates',
    officialUrl: 'https://www.coursera.org/certificates/business',
    level: 'intermediate',
    pricingTier: 'paid',
    linkType: 'browse',
  },
];

export function isMedicalCourse(courseName: string | null | undefined): boolean {
  if (!courseName) return false;
  const lower = courseName.toLowerCase();
  return (
    lower.includes('medical') ||
    lower.includes('mbbs') ||
    lower.includes('bds') ||
    lower.includes('dental') ||
    lower.includes('pharm') ||
    lower.includes('nursing') ||
    lower.includes('physio') ||
    lower.includes('health') ||
    lower.includes('biomed')
  );
}

export function getCourseDef(courseName: string | null | undefined): CourseDefinition | null {
  if (!courseName) return null;
  const lower = courseName.trim().toLowerCase();
  return (
    COURSE_CATALOG.find(
      (c) => c.id === lower || c.label.toLowerCase() === lower
    ) ?? null
  );
}

export function getPracticeModesForCourse(courseName: string | null | undefined) {
  const def = getCourseDef(courseName);
  if (def) return def.practiceModes;
  return [
    { id: 'concept' as PracticeMode, label: 'Concept MCQs', description: 'Core theory and understanding' },
    { id: 'case' as PracticeMode, label: 'Applied Case', description: 'Scenario-based reasoning' },
    { id: 'numerical' as PracticeMode, label: 'Numericals', description: 'Quantitative practice' },
  ];
}

export function getLaterSemesters(courseName: string | null | undefined, currentSemester: string | null | undefined): string[] {
  const def = getCourseDef(courseName);
  const all = def?.semesters ?? [
    'Semester 1',
    'Semester 2',
    'Semester 3',
    'Semester 4',
    'Semester 5',
    'Semester 6',
    'Semester 7',
    'Semester 8',
  ];
  if (!currentSemester) return all;
  const idx = all.findIndex((s) => s.toLowerCase() === currentSemester.trim().toLowerCase());
  if (idx === -1) return all;
  return all.slice(idx + 1).length > 0 ? all.slice(idx + 1) : [all[all.length - 1]];
}
