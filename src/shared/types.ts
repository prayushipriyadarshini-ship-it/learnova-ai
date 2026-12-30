export type MaterialSourceType = 'pdf' | 'txt' | 'image' | 'notes';
export type QuizDifficulty = 'easy' | 'medium' | 'hard';
export type FlashcardStatus = 'new' | 'got_it' | 'revise';
export type LearnerType = 'college' | 'other';
export type PracticeMode = 'concept' | 'numerical' | 'coding' | 'case';
export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';

export interface UserProfile {
  id: string;
  displayName: string;
  email?: string | null;
  photoUrl?: string | null;
  learnerType: LearnerType;
  setupComplete: boolean;
  course: string | null;
  branch: string | null;
  semester: string | null;
  isMedical: boolean;
  points: number;
  rank: number | null;
  createdAt: string;
}

export interface CourseSubject {
  id: string;
  name: string;
  source: 'ai-suggested' | 'syllabus' | 'manual';
  focusArea?: string;
}

export interface CourseSpace {
  course: string;
  branch: string;
  semester: string;
  subjects: CourseSubject[];
  syllabusFilename: string | null;
  updatedAt: string | null;
  isMedical: boolean;
}

export interface MaterialSummary {
  id: string;
  title: string;
  sourceType: MaterialSourceType;
  originalFilename: string | null;
  fileSize: number;
  summary: string;
  topics: string[];
  createdAt: string;
  wordCount: number;
  quizCount: number;
  hasFlashcards: boolean;
  hasMindMap: boolean;
}

export interface MaterialDetail extends MaterialSummary {
  content: string;
}

export interface QuizQuestionPublic {
  id: string;
  topic: string;
  question: string;
  options: string[];
  level?: SkillLevel;
}

export interface QuizSummary {
  id: string;
  code: string;
  materialId: string | null;
  materialTitle: string;
  title: string;
  difficulty: QuizDifficulty;
  practiceMode?: PracticeMode;
  questionCount: number;
  createdAt: string;
  attemptedByMe: boolean;
  myFirstScore: number | null;
  myTotalAttempts: number;
  isWeekly?: boolean;
}

export interface QuizForTaking {
  id: string;
  code: string;
  materialId: string | null;
  materialTitle: string;
  creatorName: string;
  title: string;
  difficulty: QuizDifficulty;
  practiceMode?: PracticeMode;
  isMedical?: boolean;
  isWeekly?: boolean;
  questionCount: number;
  createdAt: string;
  questions: QuizQuestionPublic[];
  alreadyAttempted: boolean;
  previousAttemptCount: number;
  firstScore: number | null;
  bestScore: number | null;
}

export interface GradedQuestionResult {
  id: string;
  topic: string;
  question: string;
  options: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
}

export interface QuizSubmissionResult {
  attemptId: string;
  quizCode: string;
  quizTitle: string;
  score: number;
  total: number;
  accuracy: number;
  isFirstAttempt: boolean;
  pointsAwarded: number;
  totalUserPoints: number;
  maxStreak?: number;
  results: GradedQuestionResult[];
}

export interface QuizSessionStartResponse {
  sessionId: string;
  isFirstAttempt: boolean;
  score: number;
  streak: number;
  maxStreak: number;
  answeredCount: number;
  total: number;
}

export interface QuizAnswerCheckResponse {
  questionIndex: number;
  questionResult: GradedQuestionResult;
  score: number;
  streak: number;
  maxStreak: number;
  answeredCount: number;
  total: number;
  completed: boolean;
  finalSummary: QuizSubmissionResult | null;
}

export interface FlashcardItem {
  id: string;
  topic: string;
  front: string;
  back: string;
  status: FlashcardStatus;
}

export interface FlashcardSetResponse {
  materialId: string;
  materialTitle: string;
  updatedAt: string | null;
  cards: FlashcardItem[];
}

export interface DoubtStep {
  heading: string;
  explanation: string;
}

export interface DoubtMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  steps?: DoubtStep[];
  materialReference?: string;
  quickTip?: string;
  createdAt: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  summary?: string;
  children?: MindMapNode[];
}

export interface MindMapResponse {
  materialId: string;
  materialTitle: string;
  createdAt: string;
  tree: MindMapNode;
}

export interface WeakTopicStat {
  topic: string;
  correct: number;
  total: number;
  accuracy: number;
  attemptsCount: number;
  materialTitles: string[];
}

export type ProgressPriority = 'high' | 'medium' | 'low';

export interface ProgressTopic {
  id: string;
  topic: string;
  accuracy: number | null;
  correct: number;
  total: number;
  priority: ProgressPriority;
  suggestedMinutes: number;
  suggestedTime: string;
  steps: string[];
}

export interface ProgressSummary {
  totalCorrect: number;
  totalWrong: number;
  totalAttempted: number;
  weakestTopic: { topic: string; accuracy: number } | null;
  strongestTopic: { topic: string; accuracy: number } | null;
}

export interface ProgressResponse {
  summary: ProgressSummary;
  topics: ProgressTopic[];
  hasMaterials: boolean;
  hasQuizData: boolean;
  needsRefresh: boolean;
  updatedAt: string | null;
}

export interface SkillTrackMilestone {
  level: SkillLevel;
  title: string;
  goals: string[];
}

export type PlacementLevel = 'easy' | 'medium' | 'hard';

export interface PlacementLevelStat {
  bestScore: number;
  total: number;
  accuracy: number;
  attempts: number;
  lastAttemptAt: string;
}

export interface SkillTrackStatus {
  id: string;
  categoryId: string;
  title: string;
  tagline: string;
  color: string;
  milestones: SkillTrackMilestone[];
  placementStats: Partial<Record<PlacementLevel, PlacementLevelStat>>;
  updatedAt: string | null;
}

export interface PlacementQuizQuestionPublic {
  id: string;
  topic: string;
  level: PlacementLevel;
  question: string;
  codeSnippet?: string;
  options: string[];
}

export interface PlacementQuizSession {
  sessionId: string;
  skillId: string;
  skillTitle: string;
  level: PlacementLevel;
  secondsPerQuestion: number;
  questions: PlacementQuizQuestionPublic[];
}

export interface PlacementAnswerCheck {
  id: string;
  topic: string;
  question: string;
  codeSnippet?: string;
  options: string[];
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  timedOut: boolean;
  explanation: string;
}

export interface PlacementPracticeResult {
  id: string;
  skillId: string;
  skillTitle: string;
  level: PlacementLevel;
  score: number;
  total: number;
  accuracy: number;
  timeSpentSeconds: number;
  createdAt: string;
}

export interface PlacementSkillLevelSummary {
  skillId: string;
  skillTitle: string;
  level: PlacementLevel;
  attempts: number;
  bestScore: number;
  bestAccuracy: number;
  total: number;
  lastAttemptAt: string;
}

export interface PlacementProgressSummary {
  entries: PlacementPracticeResult[];
  bySkillLevel: PlacementSkillLevelSummary[];
}

export interface LearnAheadPrerequisite {
  topic: string;
  reason: string;
  priority: 'essential' | 'helpful';
}

export interface LearnAheadPlan {
  targetSemester: string;
  overview: string;
  prerequisites: LearnAheadPrerequisite[];
  coreTopics: string[];
  starterTip: string;
  readinessQuiz: QuizQuestionPublic[];
  readinessResult?: {
    score: number;
    total: number;
    label: string;
    updatedAt: string;
  } | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  branch?: string | null;
  semester?: string | null;
  points: number;
  quizzesCompleted: number;
  averageAccuracy: number;
  isCurrentUser: boolean;
}

export interface RecentChallenge {
  code: string;
  title: string;
  materialTitle: string;
  creatorName: string;
  difficulty: QuizDifficulty;
  questionCount: number;
  createdAt: string;
  attemptedByMe: boolean;
  isWeekly?: boolean;
}

export interface WeeklyChallengeSummary {
  weekKey: string;
  branch: string;
  semester: string;
  code: string | null;
  title: string | null;
  questionCount: number;
  attemptedByMe: boolean;
  myFirstScore: number | null;
  topPlayers: LeaderboardEntry[];
}

export interface LeaderboardResponse {
  topPlayers: LeaderboardEntry[];
  currentUserRank: LeaderboardEntry | null;
  recentChallenges: RecentChallenge[];
  branchPlayers?: LeaderboardEntry[];
  currentUserBranchRank?: LeaderboardEntry | null;
  skillPlayers?: LeaderboardEntry[];
  currentUserSkillRank?: LeaderboardEntry | null;
  weeklyChallenge?: WeeklyChallengeSummary | null;
}

export interface DashboardData {
  user: UserProfile;
  stats: {
    materialsCount: number;
    points: number;
    quizzesCompleted: number;
    averageAccuracy: number;
    flashcardsMastered: number;
    flashcardsTotal: number;
    rank: number | null;
  };
  recentMaterials: MaterialSummary[];
  weakTopics: WeakTopicStat[];
  recentQuizzes: QuizSummary[];
}

// ---------- UNIT-WISE UPLOADS, SUBJECT SYLLABUS & PREVIOUS PAPERS ----------

export interface StorageUploadMeta {
  storagePath: string;
  filename: string;
  mimeType: string;
  fileSize: number;
  sourceType: MaterialSourceType;
}

export type ModuleFileRole = 'syllabus' | 'notes' | 'question_bank';
export type UnitFileRole = 'notes' | 'question_bank';

export interface ModuleFileInfo {
  id: string;
  role: ModuleFileRole;
  sourceType: MaterialSourceType;
  originalFilename: string;
  fileSize: number;
  wordCount: number;
  storagePath?: string | null;
  updatedAt: string;
}

export interface SubjectSyllabusInfo {
  sourceType: MaterialSourceType;
  originalFilename: string;
  fileSize: number;
  wordCount: number;
  storagePath?: string | null;
  updatedAt: string;
}

export interface SubjectModule {
  id: string;
  subjectId: string;
  moduleNumber: number;
  name: string;
  subtopics: string[];
  subtopicsSource: 'syllabus' | 'notes' | 'manual' | 'none';
  files: {
    syllabus: ModuleFileInfo | null;
    notes: ModuleFileInfo | null;
    question_bank: ModuleFileInfo | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface MatchedPaperQuestion {
  question: string;
  marksOrSection: string;
  matchedModuleId: string | null;
  matchedModuleName: string;
  matchedTopic: string;
  matchNote: string;
}

export interface SubjectPreviousPaper {
  id: string;
  subjectId: string;
  originalFilename: string;
  sourceType: MaterialSourceType;
  fileSize: number;
  storagePath?: string | null;
  matchedQuestions: MatchedPaperQuestion[];
  createdAt: string;
}

export interface SubjectModulesPayload {
  subjectId: string;
  syllabus: SubjectSyllabusInfo | null;
  modules: SubjectModule[];
  previousPapers: SubjectPreviousPaper[];
}

// ---------- MODULE STUDY TOOLS & PROGRESS ----------

export type ModuleStudyToolType = 'quiz' | 'flashcards' | 'mindmap';

export interface ModuleQuizGenerateResponse {
  covered: boolean;
  coverageMessage?: string;
  quiz?: QuizForTaking & {
    subjectId: string;
    subjectName: string;
    moduleId: string;
    moduleName: string;
    subtopic: string;
  };
}

export interface ModuleFlashcardsResponse {
  covered: boolean;
  coverageMessage?: string;
  resultId?: string;
  subjectId: string;
  subjectName: string;
  moduleId: string;
  moduleName: string;
  subtopic: string;
  cards: FlashcardItem[];
  updatedAt: string | null;
}

export interface ModuleMindMapResponse {
  covered: boolean;
  coverageMessage?: string;
  resultId?: string;
  subjectId: string;
  subjectName: string;
  moduleId: string;
  moduleName: string;
  subtopic: string;
  tree: MindMapNode | null;
  createdAt: string | null;
}

export interface ModuleProgressEntry {
  id: string;
  subjectId: string;
  subjectName: string;
  moduleId: string;
  moduleName: string;
  subtopic: string;
  toolType: ModuleStudyToolType;
  score: number | null;
  total: number | null;
  accuracy: number | null;
  masteryCount: number | null;
  createdAt: string;
}

// ---------- SKILL UP: WATCH & CERTIFY (FIXED LINKS) ----------

export type SkillLinkType = 'direct' | 'browse';

export interface SkillWatchLink {
  id: string;
  skillId: string;
  kind: 'playlist' | 'browse';
  title: string;
  url: string;
}

export interface SkillWatchResponse {
  skillId: string;
  items: SkillWatchLink[];
}

export const APPROVED_CERT_PROVIDERS = [
  'Google',
  'Google Cloud',
  'Microsoft',
  'AWS',
  'Amazon',
  'Cisco',
  'IBM',
  'NPTEL',
  'Meta',
  'Oracle',
  'Linux Foundation',
  'C++ Institute',
  'UC San Diego',
  'freeCodeCamp',
  'GitHub',
  'TCS iON',
  'Coursera',
] as const;

export type ApprovedCertProvider = (typeof APPROVED_CERT_PROVIDERS)[number];
export type CertPricingTier = 'free' | 'paid';

export interface SkillCertification {
  id: string;
  skillId: string;
  provider: ApprovedCertProvider;
  title: string;
  officialUrl: string;
  level: SkillLevel;
  pricingTier: CertPricingTier;
  linkType?: SkillLinkType;
  isCurated?: boolean;
  costNote: string | null;
  createdAt: string;
}

