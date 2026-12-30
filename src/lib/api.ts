import type {
  CourseSpace,
  CourseSubject,
  DashboardData,
  DoubtMessage,
  FlashcardSetResponse,
  LeaderboardResponse,
  LearnAheadPlan,
  LearnerType,
  MaterialDetail,
  MaterialSummary,
  MindMapResponse,
  PlacementAnswerCheck,
  PlacementLevel,
  PlacementPracticeResult,
  PlacementProgressSummary,
  PlacementQuizSession,
  PracticeMode,
  ProgressResponse,
  QuizAnswerCheckResponse,
  QuizDifficulty,
  QuizForTaking,
  QuizSessionStartResponse,
  QuizSubmissionResult,
  QuizSummary,
  SkillTrackStatus,
  UserProfile,
  WeeklyChallengeSummary,
  GradedQuestionResult,
} from '../shared/types';

type TokenProvider = () => Promise<string | null>;

let tokenProvider: TokenProvider = async () => null;

export function setAuthTokenProvider(fn: TokenProvider): void {
  tokenProvider = fn;
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'LearnovaAI');

  const token = await tokenProvider();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const text = await response.text();

  if (!response.ok) {
    if (isJson && text) {
      let errData: Record<string, unknown> | null = null;
      try {
        errData = JSON.parse(text) as Record<string, unknown>;
      } catch {
        errData = null;
      }
      if (errData && typeof errData.error === 'string' && errData.error.trim()) {
        throw new Error(errData.error);
      }
    }
    if (response.status === 413) {
      throw new Error('File is too large. The maximum allowed size is 100 MB.');
    }
    if (response.status === 401) {
      throw new Error('Please sign in with Google to continue.');
    }
    if (response.status === 502 || response.status === 504) {
      throw new Error('The server took too long to respond or restarted. Please try again.');
    }
    throw new Error(`Request failed (HTTP ${response.status}).`);
  }

  if (!text) {
    return {} as T;
  }
  if (!isJson) {
    throw new Error('The server returned a non-JSON response. Please refresh and try again.');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Received an invalid JSON response from the server.');
  }
}

async function xhrUpload<T>(
  url: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<T> {
  const token = await tokenProvider();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'LearnovaAI');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (onProgress && event.lengthComputable && event.total > 0) {
        const pct = Math.min(95, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file. Please try again.'));
    };

    xhr.onload = () => {
      const contentType = xhr.getResponseHeader('content-type') || '';
      const isJson = contentType.includes('application/json');
      const text = xhr.responseText || '';

      if (xhr.status < 200 || xhr.status >= 300) {
        if (isJson && text) {
          try {
            const errData = JSON.parse(text) as Record<string, unknown>;
            if (typeof errData.error === 'string' && errData.error.trim()) {
              reject(new Error(errData.error));
              return;
            }
          } catch {
            // fall through
          }
        }
        if (xhr.status === 413) {
          reject(new Error('File is too large. The maximum allowed size is 100 MB.'));
          return;
        }
        if (xhr.status === 401) {
          reject(new Error('Your sign-in session expired. Please sign in with Google again.'));
          return;
        }
        if (xhr.status === 502 || xhr.status === 504) {
          reject(new Error('Upload timed out while reading the file. Please try again.'));
          return;
        }
        reject(new Error(`Upload failed (HTTP ${xhr.status}). Please try again.`));
        return;
      }

      if (!isJson) {
        reject(new Error('Server returned an unexpected non-JSON response.'));
        return;
      }

      try {
        const data = JSON.parse(text) as T;
        if (onProgress) onProgress(100);
        resolve(data);
      } catch {
        reject(new Error('Server returned an invalid JSON response after upload.'));
      }
    };

    xhr.send(formData);
  });
}

export const api = {
  getSession() {
    return apiRequest<DashboardData>('/api/auth/me');
  },

  getDashboard() {
    return apiRequest<DashboardData>('/api/dashboard');
  },

  getProfile() {
    return apiRequest<{ user: UserProfile; courseSpace: CourseSpace | null }>('/api/profile');
  },

  updateProfile(payload: {
    displayName: string;
    learnerType: LearnerType;
    setupComplete?: boolean;
    course?: string | null;
    branch?: string | null;
    semester?: string | null;
    subjects?: CourseSubject[];
  }) {
    return apiRequest<{ user: UserProfile; courseSpace: CourseSpace | null; dashboard: DashboardData }>(
      '/api/profile',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },

  getCourseSpace() {
    return apiRequest<{ courseSpace: CourseSpace | null }>('/api/course');
  },

  saveCourseSpace(payload: {
    course: string;
    branch: string;
    semester: string;
    subjects: CourseSubject[];
  }) {
    return apiRequest<{ courseSpace: CourseSpace | null }>('/api/course', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  suggestCourseSubjects(payload: {
    course: string;
    branch: string;
    semester: string;
    save?: boolean;
  }) {
    return apiRequest<{ subjects: CourseSubject[]; courseSpace: CourseSpace | null }>(
      '/api/course/suggest',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  uploadSyllabus(file: File, meta: { course?: string; branch?: string; semester?: string }) {
    const fd = new FormData();
    fd.append('file', file);
    if (meta.course) fd.append('course', meta.course);
    if (meta.branch) fd.append('branch', meta.branch);
    if (meta.semester) fd.append('semester', meta.semester);
    return xhrUpload<{ subjects: CourseSubject[]; courseSpace: CourseSpace | null }>(
      '/api/course/syllabus',
      fd
    );
  },

  uploadCourseSyllabusFromStorage(
    storageMeta: import('../shared/types').StorageUploadMeta,
    meta: { course?: string; branch?: string; semester?: string }
  ) {
    return apiRequest<{
      subjects: CourseSubject[];
      courseSpace: CourseSpace | null;
      partsProcessed?: number;
    }>('/api/course/syllabus', {
      method: 'POST',
      body: JSON.stringify({
        ...storageMeta,
        course: meta.course || '',
        branch: meta.branch || '',
        semester: meta.semester || '',
      }),
    });
  },

  listSkills() {
    return apiRequest<{ tracks: SkillTrackStatus[] }>('/api/skills');
  },

  getLearnAheadPlan(targetSemester: string) {
    return apiRequest<{ plan: LearnAheadPlan & { readinessQuizCode: string } }>(
      '/api/learn-ahead/plan',
      {
        method: 'POST',
        body: JSON.stringify({ targetSemester }),
      }
    );
  },

  submitReadinessQuiz(quizCode: string, targetSemester: string, answers: number[]) {
    return apiRequest<{
      readiness: {
        score: number;
        total: number;
        label: string;
        results: GradedQuestionResult[];
        updatedAt: string;
      };
    }>('/api/learn-ahead/readiness-submit', {
      method: 'POST',
      body: JSON.stringify({ quizCode, targetSemester, answers }),
    });
  },

  listMaterials() {
    return apiRequest<{ materials: MaterialSummary[] }>('/api/materials');
  },

  getMaterial(id: string) {
    return apiRequest<{ material: MaterialDetail }>(`/api/materials/${encodeURIComponent(id)}`);
  },

  deleteMaterial(id: string) {
    return apiRequest<{ ok: boolean }>(`/api/materials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  uploadNotes(title: string, notes: string) {
    return apiRequest<{ material: MaterialSummary }>('/api/materials/upload', {
      method: 'POST',
      body: JSON.stringify({ title, notes }),
    });
  },

  uploadFile(
    file: File,
    title: string,
    onProgress: (percent: number) => void
  ): Promise<{ material: MaterialSummary }> {
    const formData = new FormData();
    formData.append('file', file);
    if (title.trim()) formData.append('title', title.trim());
    return xhrUpload<{ material: MaterialSummary }>('/api/materials/upload', formData, onProgress);
  },

  uploadMaterialFromStorage(
    storageMeta: import('../shared/types').StorageUploadMeta,
    title?: string
  ): Promise<{ material: MaterialSummary; partsProcessed?: number }> {
    return apiRequest<{ material: MaterialSummary; partsProcessed?: number }>(
      '/api/materials/upload',
      {
        method: 'POST',
        body: JSON.stringify({
          ...storageMeta,
          title: title?.trim() || '',
        }),
      }
    );
  },

  listQuizzes() {
    return apiRequest<{ quizzes: QuizSummary[] }>('/api/quizzes');
  },

  generateQuiz(
    materialId: string,
    difficulty: QuizDifficulty,
    questionCount: number,
    practiceMode: PracticeMode = 'concept'
  ) {
    return apiRequest<{ quiz: QuizForTaking }>('/api/quizzes/generate', {
      method: 'POST',
      body: JSON.stringify({ materialId, difficulty, questionCount, practiceMode }),
    });
  },

  getQuizByCode(code: string) {
    return apiRequest<{ quiz: QuizForTaking }>(
      `/api/quizzes/code/${encodeURIComponent(code.trim().toUpperCase())}`
    );
  },

  startQuizSession(code: string) {
    return apiRequest<QuizSessionStartResponse>(
      `/api/quizzes/${encodeURIComponent(code.trim().toUpperCase())}/start`,
      { method: 'POST' }
    );
  },

  checkQuizAnswer(code: string, sessionId: string, questionIndex: number, selectedIndex: number) {
    return apiRequest<QuizAnswerCheckResponse>(
      `/api/quizzes/${encodeURIComponent(code.trim().toUpperCase())}/answer`,
      {
        method: 'POST',
        body: JSON.stringify({ sessionId, questionIndex, selectedIndex }),
      }
    );
  },

  submitQuiz(code: string, answers: number[]) {
    return apiRequest<QuizSubmissionResult>(
      `/api/quizzes/${encodeURIComponent(code.trim().toUpperCase())}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ answers }),
      }
    );
  },

  getFlashcards(materialId: string) {
    return apiRequest<FlashcardSetResponse>(`/api/flashcards/${encodeURIComponent(materialId)}`);
  },

  generateFlashcards(materialId: string) {
    return apiRequest<FlashcardSetResponse>('/api/flashcards/generate', {
      method: 'POST',
      body: JSON.stringify({ materialId }),
    });
  },

  updateFlashcardStatus(materialId: string, cardId: string, status: 'new' | 'got_it' | 'revise') {
    return apiRequest<{ cards: FlashcardSetResponse['cards']; updatedAt: string }>(
      `/api/flashcards/${encodeURIComponent(materialId)}/${encodeURIComponent(cardId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },

  getDoubtHistory(materialId: string) {
    return apiRequest<{ materialId: string; materialTitle: string; messages: DoubtMessage[] }>(
      `/api/doubt/${encodeURIComponent(materialId)}`
    );
  },

  askDoubt(materialId: string, question: string) {
    return apiRequest<{ userMessage: DoubtMessage; assistantMessage: DoubtMessage }>('/api/doubt', {
      method: 'POST',
      body: JSON.stringify({ materialId, question }),
    });
  },

  clearDoubtHistory(materialId: string) {
    return apiRequest<{ ok: boolean }>(`/api/doubt/${encodeURIComponent(materialId)}`, {
      method: 'DELETE',
    });
  },

  getMindMap(materialId: string) {
    return apiRequest<{ mindMap: MindMapResponse | null }>(
      `/api/mindmap/${encodeURIComponent(materialId)}`
    );
  },

  generateMindMap(materialId: string) {
    return apiRequest<{ mindMap: MindMapResponse }>('/api/mindmap/generate', {
      method: 'POST',
      body: JSON.stringify({ materialId }),
    });
  },

  getProgress() {
    return apiRequest<ProgressResponse>('/api/progress');
  },

  refreshProgress() {
    return apiRequest<ProgressResponse>('/api/progress/refresh', {
      method: 'POST',
    });
  },

  getLeaderboard() {
    return apiRequest<LeaderboardResponse>('/api/leaderboard');
  },

  ensureWeeklyChallenge() {
    return apiRequest<{ code: string; weeklyChallenge: WeeklyChallengeSummary | null }>(
      '/api/leaderboard/weekly-challenge',
      { method: 'POST' }
    );
  },

  // ---------- UNIT-WISE UPLOADS, SUBJECT SYLLABUS & PREVIOUS PAPERS ----------

  getModulesOverview() {
    return apiRequest<{
      subjects: Array<{
        subject: CourseSubject;
        syllabus: import('../shared/types').SubjectSyllabusInfo | null;
        modules: import('../shared/types').SubjectModule[];
      }>;
    }>('/api/subjects/modules-overview');
  },

  getSubjectModules(subjectId: string) {
    return apiRequest<import('../shared/types').SubjectModulesPayload>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules`
    );
  },

  uploadSubjectSyllabusFromStorage(
    subjectId: string,
    storageMeta: import('../shared/types').StorageUploadMeta
  ) {
    return apiRequest<{
      syllabus: import('../shared/types').SubjectSyllabusInfo | null;
      modules: import('../shared/types').SubjectModule[];
      unitsCreated: number;
      unitsUpdated: number;
      partsProcessed: number;
    }>(`/api/subjects/${encodeURIComponent(subjectId)}/syllabus`, {
      method: 'POST',
      body: JSON.stringify(storageMeta),
    });
  },

  deleteSubjectSyllabus(subjectId: string) {
    return apiRequest<{
      syllabus: null;
      modules: import('../shared/types').SubjectModule[];
    }>(`/api/subjects/${encodeURIComponent(subjectId)}/syllabus`, {
      method: 'DELETE',
    });
  },

  updateUnitSubtopics(subjectId: string, unitId: string, subtopics: string[]) {
    return apiRequest<{ modules: import('../shared/types').SubjectModule[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/units/${encodeURIComponent(unitId)}/subtopics`,
      {
        method: 'PUT',
        body: JSON.stringify({ subtopics }),
      }
    );
  },

  createModule(subjectId: string, name?: string) {
    return apiRequest<{ modules: import('../shared/types').SubjectModule[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules`,
      {
        method: 'POST',
        body: JSON.stringify({ name: name || '' }),
      }
    );
  },

  renameModule(subjectId: string, moduleId: string, name: string) {
    return apiRequest<{ modules: import('../shared/types').SubjectModule[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules/${encodeURIComponent(moduleId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }
    );
  },

  deleteModule(subjectId: string, moduleId: string) {
    return apiRequest<{ modules: import('../shared/types').SubjectModule[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules/${encodeURIComponent(moduleId)}`,
      { method: 'DELETE' }
    );
  },

  uploadUnitFileFromStorage(
    subjectId: string,
    unitId: string,
    role: import('../shared/types').UnitFileRole,
    storageMeta: import('../shared/types').StorageUploadMeta
  ) {
    return apiRequest<{
      modules: import('../shared/types').SubjectModule[];
      partsProcessed: number;
    }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules/${encodeURIComponent(unitId)}/files/${encodeURIComponent(role)}`,
      {
        method: 'POST',
        body: JSON.stringify(storageMeta),
      }
    );
  },

  deleteModuleFile(
    subjectId: string,
    moduleId: string,
    role: import('../shared/types').UnitFileRole
  ) {
    return apiRequest<{ modules: import('../shared/types').SubjectModule[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/modules/${encodeURIComponent(moduleId)}/files/${encodeURIComponent(role)}`,
      { method: 'DELETE' }
    );
  },

  uploadSubjectPreviousPaperFromStorage(
    subjectId: string,
    storageMeta: import('../shared/types').StorageUploadMeta
  ) {
    return apiRequest<{
      previousPapers: import('../shared/types').SubjectPreviousPaper[];
      partsProcessed: number;
    }>(`/api/subjects/${encodeURIComponent(subjectId)}/previous-papers`, {
      method: 'POST',
      body: JSON.stringify(storageMeta),
    });
  },

  rematchSubjectPreviousPaper(subjectId: string, paperId: string) {
    return apiRequest<{ previousPapers: import('../shared/types').SubjectPreviousPaper[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/previous-papers/${encodeURIComponent(paperId)}/rematch`,
      { method: 'POST' }
    );
  },

  deleteSubjectPreviousPaper(subjectId: string, paperId: string) {
    return apiRequest<{ previousPapers: import('../shared/types').SubjectPreviousPaper[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}/previous-papers/${encodeURIComponent(paperId)}`,
      { method: 'DELETE' }
    );
  },

  addSubject(name: string, focusArea?: string) {
    return apiRequest<{ subject: CourseSubject; subjects: CourseSubject[] }>(
      '/api/subjects',
      {
        method: 'POST',
        body: JSON.stringify({ name, focusArea: focusArea || '' }),
      }
    );
  },

  renameSubject(subjectId: string, name: string, focusArea?: string) {
    return apiRequest<{ subjects: CourseSubject[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ name, focusArea: focusArea || '' }),
      }
    );
  },

  deleteSubject(subjectId: string) {
    return apiRequest<{ subjects: CourseSubject[] }>(
      `/api/subjects/${encodeURIComponent(subjectId)}`,
      { method: 'DELETE' }
    );
  },

  // ---------- MODULE STUDY TOOLS & PROGRESS ----------

  generateModuleQuiz(payload: {
    subjectId: string;
    moduleId: string;
    subtopic: string;
    difficulty?: QuizDifficulty;
    questionCount?: number;
    practiceMode?: PracticeMode;
  }) {
    return apiRequest<import('../shared/types').ModuleQuizGenerateResponse>('/api/study-tools/quiz', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateModuleFlashcards(payload: {
    subjectId: string;
    moduleId: string;
    subtopic: string;
  }) {
    return apiRequest<import('../shared/types').ModuleFlashcardsResponse>(
      '/api/study-tools/flashcards',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  updateModuleFlashcardStatus(
    resultId: string,
    cardId: string,
    status: 'new' | 'got_it' | 'revise'
  ) {
    return apiRequest<{ cards: FlashcardSetResponse['cards']; masteryCount: number }>(
      `/api/study-tools/flashcards/${encodeURIComponent(resultId)}/${encodeURIComponent(cardId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },

  generateModuleMindMap(payload: {
    subjectId: string;
    moduleId: string;
    subtopic: string;
  }) {
    return apiRequest<import('../shared/types').ModuleMindMapResponse>(
      '/api/study-tools/mindmap',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  getModuleProgress() {
    return apiRequest<{ entries: import('../shared/types').ModuleProgressEntry[] }>(
      '/api/progress/modules'
    );
  },

  // ---------- SKILL UP: PLACEMENT PRACTICE, WATCH, CERTIFY ----------

  startPlacementPractice(skillId: string, level: PlacementLevel) {
    return apiRequest<{ session: PlacementQuizSession }>(
      `/api/skills/${encodeURIComponent(skillId)}/placement/start`,
      {
        method: 'POST',
        body: JSON.stringify({ level }),
      }
    );
  },

  answerPlacementQuestion(
    skillId: string,
    payload: {
      sessionId: string;
      questionIndex: number;
      selectedIndex: number;
      timedOut: boolean;
    }
  ) {
    return apiRequest<{ check: PlacementAnswerCheck }>(
      `/api/skills/${encodeURIComponent(skillId)}/placement/answer`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  completePlacementPractice(
    skillId: string,
    payload: {
      sessionId: string;
      timeSpentSeconds: number;
    }
  ) {
    return apiRequest<{
      result: PlacementPracticeResult;
      answers: PlacementAnswerCheck[];
    }>(`/api/skills/${encodeURIComponent(skillId)}/placement/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPlacementProgress() {
    return apiRequest<PlacementProgressSummary>('/api/skills/placement/progress');
  },

  getSkillVideos(skillId: string) {
    return apiRequest<import('../shared/types').SkillWatchResponse>(
      `/api/skills/${encodeURIComponent(skillId)}/videos`
    );
  },

  getSkillCertifications(skillId: string) {
    return apiRequest<{ certifications: import('../shared/types').SkillCertification[] }>(
      `/api/skills/${encodeURIComponent(skillId)}/certifications`
    );
  },

  addSkillCertification(
    skillId: string,
    payload: {
      provider: import('../shared/types').ApprovedCertProvider;
      title: string;
      officialUrl: string;
      level: import('../shared/types').SkillLevel;
      pricingTier?: import('../shared/types').CertPricingTier;
      costNote?: string;
    }
  ) {
    return apiRequest<{ certification: import('../shared/types').SkillCertification }>(
      `/api/skills/${encodeURIComponent(skillId)}/certifications`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteSkillCertification(certId: string) {
    return apiRequest<{ ok: boolean }>(
      `/api/skills/certifications/${encodeURIComponent(certId)}`,
      { method: 'DELETE' }
    );
  },
};

