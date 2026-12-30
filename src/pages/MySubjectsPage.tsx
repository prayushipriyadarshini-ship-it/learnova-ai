import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUp,
  FolderOpen,
  Layers,
  Loader2,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { GlassButton } from '../components/GlassButton';
import { ScrollReveal } from '../components/ScrollReveal';
import { ErrorNotice, LoadingBlock } from '../components/StateViews';
import { useMotion } from '../context/MotionContext';
import { api } from '../lib/api';
import {
  playCorrect,
  playFlashcardFlip,
  playNextQuestion,
  playOptionClick,
  playQuizFinish,
  playWrong,
} from '../lib/sound';
import {
  ACCEPTED_FILE_EXTENSIONS,
  deleteFileFromFirebaseStorage,
  formatFileSize,
  MAX_UPLOAD_LABEL,
  uploadFileToFirebaseStorage,
  type UploadProgressInfo,
} from '../lib/storageUpload';
import type {
  CourseSpace,
  CourseSubject,
  FlashcardItem,
  FlashcardStatus,
  GradedQuestionResult,
  MindMapNode,
  ModuleFileInfo,
  QuizForTaking,
  QuizSubmissionResult,
  SubjectModule,
  SubjectPreviousPaper,
  SubjectSyllabusInfo,
  UserProfile,
} from '../shared/types';
import type { UnitFileRole } from '../shared/types';

interface OverviewItem {
  subject: CourseSubject;
  syllabus: SubjectSyllabusInfo | null;
  modules: SubjectModule[];
}

const UNIT_FILE_BOXES: Array<{
  role: UnitFileRole;
  label: string;
  hint: string;
  category: 'unit-notes' | 'unit-question-bank';
  accentClass: string;
  badgeClass: string;
}> = [
  {
    role: 'notes',
    label: 'Notes',
    hint: `PDF, TXT, MD or image · max ${MAX_UPLOAD_LABEL}`,
    category: 'unit-notes',
    accentClass: 'border-[#00a878]/25 bg-[#00a878]/[0.04]',
    badgeClass: 'text-[#007a57]',
  },
  {
    role: 'question_bank',
    label: 'Question bank',
    hint: `PDF, TXT, MD or image · max ${MAX_UPLOAD_LABEL}`,
    category: 'unit-question-bank',
    accentClass: 'border-[#e8366f]/25 bg-[#e8366f]/[0.04]',
    badgeClass: 'text-[#c9265b]',
  },
];

const BRANCH_COLORS = ['#2b3cff', '#00a878', '#e8366f', '#ff6a2b', '#7e6df2', '#0e1030'];

function countUnitFiles(unit: SubjectModule): number {
  return (unit.files.notes ? 1 : 0) + (unit.files.question_bank ? 1 : 0);
}

function UploadProgressBar({ progress }: { progress?: UploadProgressInfo | null }) {
  if (!progress) return null;
  const isProcessing = progress.stage === 'processing';
  return (
    <div className="space-y-1.5 w-full">
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#545773] tabular-nums">
        <span>{isProcessing ? 'Processing file with AI...' : 'Uploading to storage...'}</span>
        <span className="font-semibold text-[#2b3cff]">{isProcessing ? '100%' : `${progress.percent}%`}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0e1030]/10">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            isProcessing ? 'bg-[#00a878] animate-pulse' : 'bg-[#2b3cff]'
          }`}
          style={{ width: `${Math.max(4, isProcessing ? 100 : progress.percent)}%` }}
        />
      </div>
      {progress.totalBytes > 0 && (
        <p className="text-[10px] text-[#545773] tabular-nums">
          {formatFileSize(progress.bytesTransferred)} / {formatFileSize(progress.totalBytes)}
        </p>
      )}
    </div>
  );
}

function MindMapBranchList({ node, color }: { node: MindMapNode; color: string }) {
  return (
    <div
      className="rounded-2xl border bg-white p-4 space-y-2.5"
      style={{ borderColor: `${color}40`, borderLeftWidth: '4px', borderLeftColor: color }}
    >
      <div>
        <p className="font-display text-sm font-semibold" style={{ color }}>
          {node.label}
        </p>
        {node.summary && <p className="mt-0.5 text-xs text-[#545773]">{node.summary}</p>}
      </div>
      {node.children && node.children.length > 0 && (
        <ul className="space-y-1.5 pl-3 border-l border-[#0e1030]/10">
          {node.children.map((child) => (
            <li key={child.id} className="text-xs text-[#0e1030]">
              <span className="font-semibold">{child.label}</span>
              {child.summary && <span className="text-[#545773]"> — {child.summary}</span>}
              {child.children && child.children.length > 0 && (
                <ul className="mt-1 space-y-0.5 pl-3 text-[11px] text-[#545773]">
                  {child.children.map((sub) => (
                    <li key={sub.id}>
                      • <span className="font-medium text-[#0e1030]">{sub.label}</span>
                      {sub.summary ? ` — ${sub.summary}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MySubjectsPage({
  user,
  courseSpace,
  onSpaceUpdated,
  initialChallengeCode,
  onClearInitialCode,
  onPointsChanged,
}: {
  user: UserProfile;
  courseSpace: CourseSpace | null;
  onSpaceUpdated: (space: CourseSpace | null) => void;
  initialChallengeCode: string | null;
  onClearInitialCode: () => void;
  onPointsChanged: () => void;
}) {
  const { reducedMotion } = useMotion();
  const isCollege = user.learnerType === 'college';
  const isMedical = user.isMedical;

  // Overview state
  const [items, setItems] = useState<OverviewItem[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add / Rename Subject
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectFocus, setNewSubjectFocus] = useState('');
  const [addingSubject, setAddingSubject] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubjectName, setEditSubjectName] = useState('');
  const [suggestingSubjects, setSuggestingSubjects] = useState(false);
  const [importingSyllabus, setImportingSyllabus] = useState(false);
  const syllabusImportRef = useRef<HTMLInputElement>(null);

  // Navigation inside a subject
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | string>('overview');

  // Subject detail state
  const [loadingSubject, setLoadingSubject] = useState(false);
  const [subjectSyllabus, setSubjectSyllabus] = useState<SubjectSyllabusInfo | null>(null);
  const [modules, setModules] = useState<SubjectModule[]>([]);
  const [papers, setPapers] = useState<SubjectPreviousPaper[]>([]);

  // Add / Rename Unit
  const [showAddModule, setShowAddModule] = useState(false);
  const [newModuleName, setNewModuleName] = useState('');
  const [addingModule, setAddingModule] = useState(false);
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [editModName, setEditModName] = useState('');

  // Editable Unit Subtopics
  const [editingSubtopics, setEditingSubtopics] = useState(false);
  const [draftSubtopics, setDraftSubtopics] = useState<string[]>([]);
  const [newSubtopicText, setNewSubtopicText] = useState('');
  const [savingSubtopics, setSavingSubtopics] = useState(false);

  // Resumable Firebase Storage upload progress by key
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadingSubjectSyllabus, setUploadingSubjectSyllabus] = useState(false);
  const [uploadingPaper, setUploadingPaper] = useState(false);
  const [rematchingId, setRematchingId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Record<string, UploadProgressInfo>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const subjectSyllabusInputRef = useRef<HTMLInputElement>(null);
  const paperInputRef = useRef<HTMLInputElement>(null);

  // Unit study tools state
  const [selectedSubtopic, setSelectedSubtopic] = useState<string>('Whole unit');
  const [busyTool, setBusyTool] = useState<'quiz' | 'flashcards' | 'mindmap' | null>(null);
  const [coverageNote, setCoverageNote] = useState<string | null>(null);

  // Active Quiz state (used both for unit quizzes and shared challenge codes)
  const [quiz, setQuiz] = useState<QuizForTaking | null>(null);
  const [quizMode, setQuizMode] = useState<'module' | 'challenge' | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [qResult, setQResult] = useState<GradedQuestionResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [quizSummary, setQuizSummary] = useState<QuizSubmissionResult | null>(null);
  const [loadingChallenge, setLoadingChallenge] = useState(false);

  // Active Flashcards state
  const [fcResultId, setFcResultId] = useState<string | null>(null);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  // Active Mind Map state
  const [mindMapTree, setMindMapTree] = useState<MindMapNode | null>(null);
  const [mindMapLabel, setMindMapLabel] = useState('');

  const clearOutputs = useCallback(() => {
    setCoverageNote(null);
    setQuiz(null);
    setQuizMode(null);
    setSessionId(null);
    setQIndex(0);
    setScore(0);
    setStreak(0);
    setQResult(null);
    setQuizSummary(null);
    setFcResultId(null);
    setCards([]);
    setCardIndex(0);
    setFlipped(false);
    setMindMapTree(null);
    setMindMapLabel('');
  }, []);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setError(null);
    try {
      const res = await api.getModulesOverview();
      setItems(res.subjects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your subjects.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const setProgress = useCallback((key: string, info: UploadProgressInfo | null) => {
    setUploadProgress((prev) => {
      if (!info) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: info };
    });
  }, []);

  const loadSubjectDetail = useCallback(
    async (subjectId: string, preferredTab?: 'overview' | string) => {
      setLoadingSubject(true);
      setError(null);
      try {
        const res = await api.getSubjectModules(subjectId);
        setSubjectSyllabus(res.syllabus || null);
        setModules(res.modules);
        setPapers(res.previousPapers);
        if (preferredTab) {
          setActiveTab(preferredTab);
        }
        setItems((prev) =>
          prev.map((it) =>
            it.subject.id === subjectId
              ? {
                  ...it,
                  syllabus: res.syllabus || null,
                  modules: res.modules,
                }
              : it
          )
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load this subject.');
      } finally {
        setLoadingSubject(false);
      }
    },
    []
  );

  // Load a shared quiz challenge code when opened from Leaderboard or Dashboard
  useEffect(() => {
    if (!initialChallengeCode) return;
    let cancelled = false;
    setLoadingChallenge(true);
    setError(null);
    clearOutputs();

    (async () => {
      try {
        const res = await api.getQuizByCode(initialChallengeCode);
        const start = await api.startQuizSession(res.quiz.code);
        if (cancelled) return;
        setQuiz(res.quiz);
        setQuizMode('challenge');
        setSessionId(start.sessionId);
        setQIndex(0);
        setScore(0);
        setStreak(0);
        playOptionClick();
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : `Could not open quiz code "${initialChallengeCode}".`
          );
          onClearInitialCode();
        }
      } finally {
        if (!cancelled) setLoadingChallenge(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialChallengeCode, clearOutputs, onClearInitialCode]);

  const activeSubjectItem = selectedSubjectId
    ? items.find((i) => i.subject.id === selectedSubjectId) || null
    : null;
  const activeModule =
    activeTab !== 'overview' ? modules.find((m) => m.id === activeTab) || null : null;

  const openSubject = (subjectId: string) => {
    playOptionClick();
    setNotice(null);
    setError(null);
    clearOutputs();
    setEditingSubtopics(false);
    setSelectedSubtopic('Whole unit');
    setSelectedSubjectId(subjectId);
    setActiveTab('overview');
    void loadSubjectDetail(subjectId, 'overview');
  };

  const backToSubjects = () => {
    playOptionClick();
    setSelectedSubjectId(null);
    setActiveTab('overview');
    setNotice(null);
    setError(null);
    clearOutputs();
    setEditingSubtopics(false);
    setSelectedSubtopic('Whole unit');
    void loadOverview();
  };

  const handleSelectTab = (tab: 'overview' | string) => {
    playOptionClick();
    setActiveTab(tab);
    setNotice(null);
    setError(null);
    clearOutputs();
    setEditingSubtopics(false);
    setSelectedSubtopic('Whole unit');
  };

  // ---------- Subject CRUD ----------

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newSubjectName.trim();
    if (!name) return;
    setAddingSubject(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.addSubject(name, newSubjectFocus.trim());
      setNewSubjectName('');
      setNewSubjectFocus('');
      setShowAddSubject(false);
      playOptionClick();
      await loadOverview();
      setNotice(`Added subject "${res.subject.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add subject.');
    } finally {
      setAddingSubject(false);
    }
  };

  const handleRenameSubject = async (subjectId: string) => {
    const name = editSubjectName.trim();
    if (!name) return;
    setError(null);
    try {
      await api.renameSubject(subjectId, name);
      setEditingSubjectId(null);
      setItems((prev) =>
        prev.map((it) =>
          it.subject.id === subjectId ? { ...it, subject: { ...it.subject, name } } : it
        )
      );
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename subject.');
    }
  };

  const handleDeleteSubject = async (subjectId: string, subjectName: string) => {
    setError(null);
    try {
      await api.deleteSubject(subjectId);
      setItems((prev) => prev.filter((it) => it.subject.id !== subjectId));
      if (selectedSubjectId === subjectId) {
        setSelectedSubjectId(null);
      }
      playOptionClick();
      setNotice(`Removed "${subjectName}" from your list.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete subject.');
    }
  };

  const handleSuggestSubjects = async () => {
    if (!user.course) return;
    setSuggestingSubjects(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.suggestCourseSubjects({
        course: user.course,
        branch: user.branch || '',
        semester: user.semester || '',
        save: true,
      });
      if (res.courseSpace) onSpaceUpdated(res.courseSpace);
      await loadOverview();
      playOptionClick();
      setNotice(`Added ${res.subjects.length} AI-suggested subjects for your course.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not suggest subjects.');
    } finally {
      setSuggestingSubjects(false);
    }
  };

  const handleImportCourseSyllabus = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (syllabusImportRef.current) syllabusImportRef.current.value = '';
    const key = 'course-syllabus';
    setImportingSyllabus(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFileToFirebaseStorage({
        file,
        category: 'syllabus',
        onProgress: (info) => setProgress(key, info),
      });
      const res = await api.uploadCourseSyllabusFromStorage(uploaded, {
        course: courseSpace?.course || user.course || '',
        branch: courseSpace?.branch || user.branch || '',
        semester: courseSpace?.semester || user.semester || '',
      });
      if (res.courseSpace) onSpaceUpdated(res.courseSpace);
      await loadOverview();
      playOptionClick();
      const partsNote =
        res.partsProcessed && res.partsProcessed > 1
          ? ` (processed in ${res.partsProcessed} PDF parts)`
          : '';
      setNotice(`Imported ${res.subjects.length} subjects from "${file.name}"${partsNote}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import subjects from syllabus.');
    } finally {
      setProgress(key, null);
      setImportingSyllabus(false);
    }
  };

  // ---------- Subject-Level Syllabus ----------

  const handleUploadSubjectSyllabus = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedSubjectId) return;
    if (subjectSyllabusInputRef.current) subjectSyllabusInputRef.current.value = '';
    const key = `subject-syllabus:${selectedSubjectId}`;
    setUploadingSubjectSyllabus(true);
    setError(null);
    setNotice(null);
    try {
      const previousPath = subjectSyllabus?.storagePath || null;
      const uploaded = await uploadFileToFirebaseStorage({
        file,
        category: 'syllabus',
        onProgress: (info) => setProgress(key, info),
      });
      const res = await api.uploadSubjectSyllabusFromStorage(selectedSubjectId, uploaded);
      if (previousPath && previousPath !== uploaded.storagePath) {
        void deleteFileFromFirebaseStorage(previousPath);
      }
      setSubjectSyllabus(res.syllabus || null);
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) =>
          it.subject.id === selectedSubjectId
            ? { ...it, syllabus: res.syllabus || null, modules: res.modules }
            : it
        )
      );
      playOptionClick();
      const partsNote =
        res.partsProcessed > 1 ? ` · split into ${res.partsProcessed} PDF parts` : '';
      setNotice(
        `Syllabus saved (${res.unitsCreated} new ${res.unitsCreated === 1 ? 'unit' : 'units'} created, ${res.unitsUpdated} updated${partsNote}). Existing units and files were kept.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process subject syllabus.');
    } finally {
      setProgress(key, null);
      setUploadingSubjectSyllabus(false);
    }
  };

  const handleDeleteSubjectSyllabus = async () => {
    if (!selectedSubjectId) return;
    setUploadingSubjectSyllabus(true);
    setError(null);
    setNotice(null);
    try {
      const oldPath = subjectSyllabus?.storagePath || null;
      const res = await api.deleteSubjectSyllabus(selectedSubjectId);
      if (oldPath) {
        void deleteFileFromFirebaseStorage(oldPath);
      }
      setSubjectSyllabus(null);
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) =>
          it.subject.id === selectedSubjectId
            ? { ...it, syllabus: null, modules: res.modules }
            : it
        )
      );
      playOptionClick();
      setNotice('Subject syllabus removed. Your units and files were kept.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove subject syllabus.');
    } finally {
      setUploadingSubjectSyllabus(false);
    }
  };

  // ---------- Unit CRUD ----------

  const handleAddModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubjectId) return;
    setAddingModule(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createModule(selectedSubjectId, newModuleName.trim() || undefined);
      setModules(res.modules);
      setNewModuleName('');
      setShowAddModule(false);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      const newest = res.modules[res.modules.length - 1];
      if (newest) {
        setActiveTab(newest.id);
        setSelectedSubtopic('Whole unit');
        clearOutputs();
      }
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add unit.');
    } finally {
      setAddingModule(false);
    }
  };

  const handleRenameModule = async (moduleId: string) => {
    if (!selectedSubjectId || !editModName.trim()) return;
    setError(null);
    try {
      const res = await api.renameModule(selectedSubjectId, moduleId, editModName.trim());
      setModules(res.modules);
      setEditingModId(null);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename unit.');
    }
  };

  const handleDeleteModule = async (moduleId: string) => {
    if (!selectedSubjectId) return;
    setError(null);
    try {
      const res = await api.deleteModule(selectedSubjectId, moduleId);
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      if (activeTab === moduleId) {
        setActiveTab('overview');
        clearOutputs();
      }
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete unit.');
    }
  };

  // ---------- Editable Unit Subtopics ----------

  const startEditingSubtopics = (unit: SubjectModule) => {
    setDraftSubtopics([...unit.subtopics]);
    setNewSubtopicText('');
    setEditingSubtopics(true);
  };

  const handleAddDraftSubtopic = () => {
    const clean = newSubtopicText.trim();
    if (!clean) return;
    if (!draftSubtopics.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setDraftSubtopics((prev) => [...prev, clean]);
    }
    setNewSubtopicText('');
  };

  const handleSaveSubtopics = async (unitId: string) => {
    if (!selectedSubjectId) return;
    const cleaned = draftSubtopics
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== 'whole unit');
    setSavingSubtopics(true);
    setError(null);
    try {
      const res = await api.updateUnitSubtopics(selectedSubjectId, unitId, cleaned);
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      if (selectedSubtopic !== 'Whole unit' && !cleaned.includes(selectedSubtopic)) {
        setSelectedSubtopic('Whole unit');
      }
      setEditingSubtopics(false);
      playOptionClick();
      setNotice('Unit subtopics saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save subtopics.');
    } finally {
      setSavingSubtopics(false);
    }
  };

  // ---------- Unit File Uploads (Notes & Question bank only) ----------

  const handleUploadUnitFile = async (
    unitId: string,
    role: UnitFileRole,
    category: 'unit-notes' | 'unit-question-bank',
    file: File
  ) => {
    if (!selectedSubjectId) return;
    const key = `${unitId}:${role}`;
    setUploadingKey(key);
    setError(null);
    setNotice(null);
    try {
      const currentUnit = modules.find((m) => m.id === unitId);
      const previousPath = currentUnit?.files[role]?.storagePath || null;
      const uploaded = await uploadFileToFirebaseStorage({
        file,
        category,
        onProgress: (info) => setProgress(key, info),
      });
      const res = await api.uploadUnitFileFromStorage(selectedSubjectId, unitId, role, uploaded);
      if (previousPath && previousPath !== uploaded.storagePath) {
        void deleteFileFromFirebaseStorage(previousPath);
      }
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      const updatedUnit = res.modules.find((m) => m.id === unitId);
      if (
        updatedUnit &&
        selectedSubtopic !== 'Whole unit' &&
        !updatedUnit.subtopics.includes(selectedSubtopic)
      ) {
        setSelectedSubtopic('Whole unit');
      }
      const label = role === 'question_bank' ? 'Question bank' : 'Notes';
      const partsNote =
        res.partsProcessed && res.partsProcessed > 1
          ? ` (split into ${res.partsProcessed} PDF parts)`
          : '';
      playOptionClick();
      setNotice(`Saved "${file.name}" in ${label}${partsNote}.`);
      onPointsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload file.');
    } finally {
      setProgress(key, null);
      setUploadingKey(null);
    }
  };

  const handleDeleteModuleFile = async (moduleId: string, role: UnitFileRole) => {
    if (!selectedSubjectId) return;
    const key = `${moduleId}:${role}`;
    setUploadingKey(key);
    setError(null);
    setNotice(null);
    try {
      const currentUnit = modules.find((m) => m.id === moduleId);
      const oldPath = currentUnit?.files[role]?.storagePath || null;
      const res = await api.deleteModuleFile(selectedSubjectId, moduleId, role);
      if (oldPath) {
        void deleteFileFromFirebaseStorage(oldPath);
      }
      setModules(res.modules);
      setItems((prev) =>
        prev.map((it) => (it.subject.id === selectedSubjectId ? { ...it, modules: res.modules } : it))
      );
      clearOutputs();
      playOptionClick();
      onPointsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete file.');
    } finally {
      setUploadingKey(null);
    }
  };

  // ---------- Previous Question Papers ----------

  const handlePaperUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedSubjectId) return;
    if (paperInputRef.current) paperInputRef.current.value = '';
    const key = `previous-paper:${selectedSubjectId}`;
    setUploadingPaper(true);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFileToFirebaseStorage({
        file,
        category: 'previous-papers',
        onProgress: (info) => setProgress(key, info),
      });
      const res = await api.uploadSubjectPreviousPaperFromStorage(selectedSubjectId, uploaded);
      await loadSubjectDetail(selectedSubjectId, activeTab);
      playOptionClick();
      const partsNote =
        res.partsProcessed && res.partsProcessed > 1
          ? ` (split into ${res.partsProcessed} PDF parts)`
          : '';
      setNotice(`Matched questions from "${file.name}" to your units and topics${partsNote}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process previous paper.');
    } finally {
      setProgress(key, null);
      setUploadingPaper(false);
    }
  };

  const handleRematchPaper = async (paperId: string) => {
    if (!selectedSubjectId) return;
    setRematchingId(paperId);
    setError(null);
    try {
      await api.rematchSubjectPreviousPaper(selectedSubjectId, paperId);
      await loadSubjectDetail(selectedSubjectId, activeTab);
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not re-match paper questions.');
    } finally {
      setRematchingId(null);
    }
  };

  const handleDeletePaper = async (paperId: string) => {
    if (!selectedSubjectId) return;
    setError(null);
    try {
      const targetPaper = papers.find((p) => p.id === paperId);
      await api.deleteSubjectPreviousPaper(selectedSubjectId, paperId);
      if (targetPaper?.storagePath) {
        void deleteFileFromFirebaseStorage(targetPaper.storagePath);
      }
      await loadSubjectDetail(selectedSubjectId, activeTab);
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete previous paper.');
    }
  };

  // ---------- Study Tools (scoped strictly to the active unit) ----------

  const handleStartModuleQuiz = async () => {
    if (!selectedSubjectId || !activeModule) return;
    clearOutputs();
    setError(null);
    setBusyTool('quiz');
    try {
      const res = await api.generateModuleQuiz({
        subjectId: selectedSubjectId,
        moduleId: activeModule.id,
        subtopic: selectedSubtopic,
        difficulty: 'medium',
        questionCount: 5,
      });
      if (!res.covered || !res.quiz) {
        setCoverageNote(
          res.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${selectedSubtopic}".`
        );
        return;
      }
      const start = await api.startQuizSession(res.quiz.code);
      setQuiz(res.quiz);
      setQuizMode('module');
      setSessionId(start.sessionId);
      setQIndex(0);
      setScore(0);
      setStreak(0);
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate unit quiz.');
    } finally {
      setBusyTool(null);
    }
  };

  const handlePickQuizOption = async (selectedIndex: number) => {
    if (!quiz || !sessionId || qResult || checking) return;
    setChecking(true);
    setError(null);
    try {
      const res = await api.checkQuizAnswer(quiz.code, sessionId, qIndex, selectedIndex);
      setQResult(res.questionResult);
      setScore(res.score);
      setStreak(res.streak);
      if (res.questionResult.isCorrect) playCorrect();
      else playWrong();
      if (res.completed && res.finalSummary) {
        setQuizSummary(res.finalSummary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check your answer.');
    } finally {
      setChecking(false);
    }
  };

  const handleNextQuestion = () => {
    if (!quiz) return;
    if (qIndex + 1 >= quiz.questionCount) {
      playQuizFinish();
      onPointsChanged();
      return;
    }
    playNextQuestion();
    setQIndex((prev) => prev + 1);
    setQResult(null);
  };

  const handleGenerateModuleFlashcards = async () => {
    if (!selectedSubjectId || !activeModule) return;
    clearOutputs();
    setError(null);
    setBusyTool('flashcards');
    try {
      const res = await api.generateModuleFlashcards({
        subjectId: selectedSubjectId,
        moduleId: activeModule.id,
        subtopic: selectedSubtopic,
      });
      if (!res.covered || res.cards.length === 0) {
        setCoverageNote(
          res.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${selectedSubtopic}".`
        );
        return;
      }
      setFcResultId(res.resultId || null);
      setCards(res.cards);
      setCardIndex(0);
      setFlipped(false);
      playOptionClick();
      onPointsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate flashcards.');
    } finally {
      setBusyTool(null);
    }
  };

  const handleCardStatus = async (cardId: string, status: FlashcardStatus) => {
    if (!fcResultId) return;
    playOptionClick();
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status } : c)));
    try {
      await api.updateModuleFlashcardStatus(fcResultId, cardId, status);
      onPointsChanged();
    } catch {
      // non-fatal
    }
  };

  const handleGenerateModuleMindMap = async () => {
    if (!selectedSubjectId || !activeModule) return;
    clearOutputs();
    setError(null);
    setBusyTool('mindmap');
    try {
      const res = await api.generateModuleMindMap({
        subjectId: selectedSubjectId,
        moduleId: activeModule.id,
        subtopic: selectedSubtopic,
      });
      if (!res.covered || !res.tree) {
        setCoverageNote(
          res.coverageMessage ||
            `This unit's uploaded notes and question bank do not cover "${selectedSubtopic}".`
        );
        return;
      }
      setMindMapTree(res.tree);
      setMindMapLabel(`${res.subjectName} · ${res.moduleName} · ${res.subtopic}`);
      playOptionClick();
      onPointsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate mind map.');
    } finally {
      setBusyTool(null);
    }
  };

  const activeQuestion = quiz ? quiz.questions[qIndex] : null;
  const isQuizFinished = Boolean(quiz && qResult && qIndex + 1 >= quiz.questionCount && quizSummary);
  const activeCard = cards[cardIndex] || null;

  // ---------- Challenge Code Quiz Runner (from Leaderboard / Dashboard codes) ----------
  if (loadingChallenge) {
    return (
      <div className="space-y-6">
        <DarkLiquidHero
          compact
          eyebrow="Quiz challenge"
          titleSans="Opening"
          titleScript="challenge"
          subtitle="Loading your selected quiz code..."
        />
        <LoadingBlock message="Loading quiz..." />
      </div>
    );
  }

  if (quizMode === 'challenge' && quiz) {
    return (
      <div className="space-y-8">
        <DarkLiquidHero
          compact
          eyebrow={`Challenge code · ${quiz.code}`}
          titleSans={quiz.title}
          titleScript="quiz"
          subtitle={`AI practice · ${quiz.questionCount} questions · ${quiz.difficulty}`}
          rightSlot={
            <button
              type="button"
              onClick={() => {
                clearOutputs();
                onClearInitialCode();
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/22 bg-white/12 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/22"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to My Subjects</span>
            </button>
          }
        />

        {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}

        {!isQuizFinished && activeQuestion && (
          <div className="rounded-[26px] border border-[#0e1030]/12 bg-white p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display text-lg font-semibold text-[#0e1030]">
                Question {qIndex + 1} of {quiz.questionCount}
              </p>
              <div className="flex items-center gap-4 text-xs font-semibold tabular-nums">
                {streak >= 2 && <span className="text-[#ff6a2b]">Streak {streak}</span>}
                <span className="text-[#00a878]">Score {score}</span>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#0e1030]/10 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-[#2b3cff]"
                initial={false}
                animate={{ width: `${((qIndex + 1) / quiz.questionCount) * 100}%` }}
                transition={{ duration: reducedMotion ? 0.6 : 0.35 }}
              />
            </div>

            <p className="text-xs font-medium text-[#545773] uppercase tracking-wider">
              {activeQuestion.topic}
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-medium text-[#0e1030] leading-snug">
              {activeQuestion.question}
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeQuestion.options.map((opt, oi) => {
                const chosen = qResult?.selectedIndex === oi;
                const isCorrectOpt = qResult?.correctIndex === oi;
                let style = 'border-[#0e1030]/12 bg-[#f6f7fb]/60 text-[#0e1030] hover:border-[#2b3cff] hover:bg-white';
                if (qResult) {
                  if (isCorrectOpt) {
                    style = 'border-[#00a878] bg-[#00a878]/12 text-[#00593f] font-semibold';
                  } else if (chosen) {
                    style = 'border-[#e8366f] bg-[#e8366f]/12 text-[#8a1339]';
                  } else {
                    style = 'border-[#0e1030]/8 bg-[#f6f7fb]/40 text-[#545773]';
                  }
                }
                return (
                  <button
                    key={oi}
                    type="button"
                    disabled={Boolean(qResult) || checking}
                    onClick={() => void handlePickQuizOption(oi)}
                    className={`rounded-2xl border px-5 py-4 text-left text-sm transition-all cursor-pointer ${style}`}
                  >
                    <span className="font-semibold mr-2">{String.fromCharCode(65 + oi)}.</span>
                    {opt}
                  </button>
                );
              })}
            </div>

            {qResult && (
              <div
                className={`rounded-2xl border p-5 space-y-3 ${
                  qResult.isCorrect
                    ? 'border-[#00a878]/35 bg-[#00a878]/8 text-[#00593f]'
                    : 'border-[#e8366f]/35 bg-[#e8366f]/8 text-[#8a1339]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {qResult.isCorrect ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  <span>{qResult.isCorrect ? 'Correct' : 'Incorrect'}</span>
                </div>
                <p className="text-sm leading-relaxed text-[#0e1030]">
                  {qResult.explanation}
                  {(isMedical || quiz.isMedical) &&
                  !qResult.explanation.toLowerCase().includes('verify with your textbook')
                    ? ' Verify with your textbook.'
                    : ''}
                </p>
                <GlassButton variant="cobalt" size="md" onClick={handleNextQuestion}>
                  <span>{qIndex + 1 >= quiz.questionCount ? 'View results' : 'Next question'}</span>
                  <ArrowRight className="h-4 w-4" />
                </GlassButton>
              </div>
            )}
          </div>
        )}

        {isQuizFinished && quizSummary && (
          <div className="rounded-[26px] border border-[#00a878]/30 bg-white p-8 space-y-5 shadow-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#00a878]">
                Challenge complete
              </p>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#0e1030]">
                {quizSummary.score} / {quizSummary.total} ({quizSummary.accuracy}%)
              </h2>
              <p className="mt-1 text-sm text-[#545773]">
                {quizSummary.pointsAwarded > 0
                  ? `+${quizSummary.pointsAwarded} points awarded on your first attempt.`
                  : 'Practice attempt recorded.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <GlassButton
                variant="cobalt"
                size="md"
                onClick={() => {
                  clearOutputs();
                  onClearInitialCode();
                  onPointsChanged();
                }}
              >
                Back to My Subjects
              </GlassButton>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------- LEVEL 2 & 3: INSIDE A SUBJECT ----------
  if (selectedSubjectId) {
    const subjectName = activeSubjectItem?.subject.name || 'Subject';
    const subjectFocus = activeSubjectItem?.subject.focusArea;

    return (
      <div className="space-y-8">
        <DarkLiquidHero
          compact
          eyebrow={subjectFocus ? `My Subjects · ${subjectFocus}` : 'My Subjects'}
          titleSans={subjectName}
          titleScript="workspace"
          subtitle="Upload the subject syllabus once to create units automatically, add Notes and Question banks inside each unit, and match previous papers."
          rightSlot={
            <button
              type="button"
              onClick={backToSubjects}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/22 bg-white/12 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/22"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All subjects</span>
            </button>
          }
        />

        {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}
        {notice && (
          <div className="rounded-2xl border border-[#00a878]/30 bg-[#00a878]/10 px-4 py-3 text-sm text-[#00694b] flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-[#00694b]/70 hover:text-[#00694b]">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Subject Tabs: Subject overview + Unit tabs + Add unit */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5 border-b border-[#0e1030]/12 pb-4">
            <button
              type="button"
              onClick={() => handleSelectTab('overview')}
              className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[#0e1030] text-white'
                  : 'border border-[#0e1030]/14 bg-white text-[#545773] hover:border-[#0e1030] hover:text-[#0e1030]'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Subject overview</span>
            </button>

            {modules.map((unit) => {
              const isSelected = activeTab === unit.id;
              const fCount = countUnitFiles(unit);
              return (
                <button
                  key={unit.id}
                  type="button"
                  onClick={() => handleSelectTab(unit.id)}
                  className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#2b3cff] text-white'
                      : 'border border-[#0e1030]/14 bg-white text-[#0e1030] hover:border-[#2b3cff]'
                  }`}
                >
                  <span className="tabular-nums opacity-75 text-xs">U{unit.moduleNumber}</span>
                  <span className="max-w-[160px] truncate">{unit.name}</span>
                  {fCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-[#0e1030]/8 text-[#545773]'
                      }`}
                    >
                      {fCount}/2
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                playOptionClick();
                setShowAddModule((v) => !v);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-dashed border-[#2b3cff]/50 bg-[#2b3cff]/[0.05] px-4 text-sm font-semibold text-[#2b3cff] transition-colors hover:bg-[#2b3cff]/12 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add unit</span>
            </button>
          </div>

          {showAddModule && (
            <form
              onSubmit={handleAddModule}
              className="flex flex-col sm:flex-row gap-3 rounded-2xl border border-[#2b3cff]/25 bg-white p-4"
            >
              <input
                type="text"
                value={newModuleName}
                onChange={(e) => setNewModuleName(e.target.value)}
                placeholder={`Unit name (leave blank for Unit ${modules.length + 1})`}
                className="glass-input h-10 rounded-full px-4 text-sm flex-1"
                autoFocus
              />
              <div className="flex items-center gap-2">
                <GlassButton type="submit" variant="cobalt" size="sm" disabled={addingModule}>
                  {addingModule ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>Create unit</span>
                </GlassButton>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModule(false);
                    setNewModuleName('');
                  }}
                  className="h-9 px-3 rounded-full text-xs text-[#545773] hover:bg-[#f6f7fb] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>

        {loadingSubject ? (
          <LoadingBlock message="Loading subject..." />
        ) : activeTab === 'overview' ? (
          /* ---------- SUBJECT OVERVIEW TAB ---------- */
          <div className="space-y-8">
            {/* Row 1: Subject-Level Syllabus */}
            <section className="rounded-[24px] border border-[#2b3cff]/25 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2b3cff]">
                    Subject syllabus
                  </p>
                  <h2 className="font-display text-xl font-semibold text-[#0e1030]">
                    Upload syllabus once for {subjectName}
                  </h2>
                  <p className="text-xs text-[#545773]">
                    Reading your syllabus creates units and subtopics automatically while keeping any existing units and uploaded files. Supports PDF, TXT, MD, or images up to {MAX_UPLOAD_LABEL} (PDFs over 50 MB are split automatically).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={subjectSyllabusInputRef}
                    type="file"
                    accept={ACCEPTED_FILE_EXTENSIONS}
                    onChange={handleUploadSubjectSyllabus}
                    className="hidden"
                  />
                  <GlassButton
                    variant="cobalt"
                    size="sm"
                    disabled={uploadingSubjectSyllabus}
                    onClick={() => subjectSyllabusInputRef.current?.click()}
                  >
                    {uploadingSubjectSyllabus ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileUp className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {uploadingSubjectSyllabus
                        ? 'Processing...'
                        : subjectSyllabus
                        ? 'Replace syllabus'
                        : 'Upload syllabus'}
                    </span>
                  </GlassButton>
                  {subjectSyllabus && (
                    <button
                      type="button"
                      disabled={uploadingSubjectSyllabus}
                      onClick={() => void handleDeleteSubjectSyllabus()}
                      className="h-9 px-3.5 rounded-full border border-[#e8366f]/30 text-[#c9265b] hover:bg-[#e8366f]/10 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>

              <UploadProgressBar progress={uploadProgress[`subject-syllabus:${selectedSubjectId}`]} />

              {subjectSyllabus ? (
                <div className="rounded-2xl border border-[#2b3cff]/15 bg-[#2b3cff]/[0.04] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="h-4 w-4 shrink-0 text-[#2b3cff]" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0e1030] truncate">
                        {subjectSyllabus.originalFilename}
                      </p>
                      <p className="text-[11px] text-[#545773] tabular-nums">
                        {subjectSyllabus.sourceType.toUpperCase()} · {formatFileSize(subjectSyllabus.fileSize)} ·{' '}
                        {subjectSyllabus.wordCount.toLocaleString()} words
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#007a57]">
                    {modules.length} {modules.length === 1 ? 'unit' : 'units'} ready
                  </span>
                </div>
              ) : (
                <p className="rounded-2xl border border-dashed border-[#0e1030]/16 px-4 py-4 text-xs text-[#545773]">
                  No syllabus uploaded for {subjectName} yet. Upload one here to populate all units and subtopics automatically.
                </p>
              )}
            </section>

            {/* Row 2: Topic Map (Units -> Subtopics) */}
            <section className="rounded-[24px] border border-[#0e1030]/12 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#00a878]">
                    Topic map
                  </p>
                  <h2 className="mt-1 font-display text-xl font-semibold text-[#0e1030]">
                    Units &amp; subtopics
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddModule(true)}
                  className="text-xs font-semibold text-[#2b3cff] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add unit
                </button>
              </div>

              {modules.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#0e1030]/16 p-8 text-center space-y-2">
                  <FolderOpen className="mx-auto h-6 w-6 text-[#2b3cff]" />
                  <p className="font-display text-base font-semibold text-[#0e1030]">
                    No units yet
                  </p>
                  <p className="text-xs text-[#545773]">
                    Upload the subject syllabus above or click &ldquo;Add unit&rdquo; to create units and upload Notes and Question bank files.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {modules.map((unit, idx) => {
                    const color = BRANCH_COLORS[idx % BRANCH_COLORS.length];
                    const fCount = countUnitFiles(unit);
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => handleSelectTab(unit.id)}
                        className="group rounded-2xl border border-[#0e1030]/10 bg-[#f6f7fb]/65 p-5 text-left transition-all hover:bg-white hover:border-[#2b3cff] cursor-pointer space-y-3"
                        style={{ borderTopWidth: '4px', borderTopColor: color }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span
                              className="text-[10px] font-semibold uppercase tracking-wider"
                              style={{ color }}
                            >
                              Unit {unit.moduleNumber}
                            </span>
                            <h3 className="font-display text-base font-semibold text-[#0e1030] group-hover:text-[#2b3cff]">
                              {unit.name}
                            </h3>
                          </div>
                          <span className="text-[11px] font-medium text-[#545773] tabular-nums">
                            {fCount}/2 files
                          </span>
                        </div>
                        {unit.subtopics.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {unit.subtopics.slice(0, 6).map((st) => (
                              <span
                                key={st}
                                className="rounded-md bg-white border border-[#0e1030]/8 px-2 py-0.5 text-[11px] text-[#0e1030]"
                              >
                                {st}
                              </span>
                            ))}
                            {unit.subtopics.length > 6 && (
                              <span className="text-[11px] text-[#545773] self-center">
                                +{unit.subtopics.length - 6} more
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-[#545773]">
                            Upload a subject syllabus or unit notes to extract subtopics.
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Row 3: Previous Question Papers */}
            <section className="rounded-[24px] border border-[#0e1030]/12 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0e1030]">
                    Previous question papers
                  </p>
                  <h2 className="mt-1 font-display text-xl font-semibold text-[#0e1030]">
                    Papers covering all units
                  </h2>
                  <p className="mt-0.5 text-xs text-[#545773]">
                    Upload PDF, TXT, MD or image (max {MAX_UPLOAD_LABEL}). Questions are matched to your units for quiz practice.
                  </p>
                </div>
                <div>
                  <input
                    ref={paperInputRef}
                    type="file"
                    accept={ACCEPTED_FILE_EXTENSIONS}
                    onChange={handlePaperUpload}
                    className="hidden"
                  />
                  <GlassButton
                    variant="dark"
                    size="sm"
                    disabled={uploadingPaper}
                    onClick={() => paperInputRef.current?.click()}
                  >
                    {uploadingPaper ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileUp className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingPaper ? 'Matching...' : 'Upload previous paper'}</span>
                  </GlassButton>
                </div>
              </div>

              <UploadProgressBar progress={uploadProgress[`previous-paper:${selectedSubjectId}`]} />

              {papers.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-[#0e1030]/16 px-4 py-5 text-xs text-[#545773]">
                  No previous question papers uploaded for {subjectName} yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {papers.map((paper) => (
                    <div
                      key={paper.id}
                      className="rounded-2xl border border-[#0e1030]/10 bg-[#f6f7fb]/60 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-display text-sm font-semibold text-[#0e1030]">
                            {paper.originalFilename}
                          </p>
                          <p className="text-[11px] text-[#545773] tabular-nums">
                            {paper.matchedQuestions.length} matched questions · {formatFileSize(paper.fileSize)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={rematchingId === paper.id}
                            onClick={() => void handleRematchPaper(paper.id)}
                            className="h-8 px-3 rounded-full border border-[#0e1030]/15 bg-white text-[#0e1030] hover:border-[#2b3cff] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {rematchingId === paper.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            <span>Re-match</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePaper(paper.id)}
                            className="h-8 px-3 rounded-full text-[#c9265b] hover:bg-[#e8366f]/10 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>

                      {paper.matchedQuestions.length > 0 && (
                        <div className="divide-y divide-[#0e1030]/8 rounded-xl bg-white border border-[#0e1030]/8 px-4">
                          {paper.matchedQuestions.map((mq, idx) => (
                            <div key={idx} className="py-3 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md ${
                                      mq.matchedModuleId
                                        ? 'bg-[#2b3cff]/10 text-[#2b3cff]'
                                        : 'bg-[#0e1030]/8 text-[#545773]'
                                    }`}
                                  >
                                    {mq.matchedModuleName}
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#007a57]">
                                    {mq.matchedTopic}
                                  </span>
                                  {mq.marksOrSection && (
                                    <span className="text-[11px] text-[#545773]">
                                      {mq.marksOrSection}
                                    </span>
                                  )}
                                </div>
                                {mq.matchedModuleId && (
                                  <button
                                    type="button"
                                    onClick={() => handleSelectTab(mq.matchedModuleId!)}
                                    className="text-[11px] font-semibold text-[#2b3cff] hover:underline cursor-pointer"
                                  >
                                    Practice unit →
                                  </button>
                                )}
                              </div>
                              <p className="text-sm text-[#0e1030] leading-snug">{mq.question}</p>
                              {mq.matchNote && (
                                <p className="text-[11px] text-[#545773]">{mq.matchNote}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : activeModule ? (
          /* ---------- INSIDE A UNIT (ONE SINGLE SCREEN) ---------- */
          <div className="space-y-6 rounded-[26px] border border-[#0e1030]/12 bg-white p-6 sm:p-8 shadow-sm">
            {/* Unit Header with Rename & Delete */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#0e1030]/10 pb-4">
              <div className="min-w-0 flex-1">
                {editingModId === activeModule.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editModName}
                      onChange={(e) => setEditModName(e.target.value)}
                      className="glass-input h-9 rounded-xl px-3 text-sm"
                      aria-label="Rename unit"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameModule(activeModule.id)}
                      className="h-9 px-3 rounded-full bg-[#2b3cff] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" /> Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingModId(null)}
                      className="h-9 px-3 rounded-full text-xs text-[#545773] hover:bg-[#f6f7fb] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="rounded-md bg-[#0e1030] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-white tabular-nums">
                      Unit {activeModule.moduleNumber}
                    </span>
                    <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
                      {activeModule.name}
                    </h2>
                  </div>
                )}
                <p className="mt-1 text-xs text-[#545773]">
                  Files uploaded here stay strictly inside this unit. Study tools use only this unit&apos;s notes and question bank.
                </p>
              </div>

              {editingModId !== activeModule.id && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingModId(activeModule.id);
                      setEditModName(activeModule.name);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-[#545773] hover:bg-[#f6f7fb] hover:text-[#0e1030] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteModule(activeModule.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-[#545773] hover:bg-[#e8366f]/10 hover:text-[#c9265b] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>

            {/* Top: ONLY TWO Upload Boxes (Notes & Question bank) */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {UNIT_FILE_BOXES.map((box) => {
                const fileInfo: ModuleFileInfo | null = activeModule.files[box.role];
                const key = `${activeModule.id}:${box.role}`;
                const busy = uploadingKey === key;

                return (
                  <div
                    key={box.role}
                    className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${box.accentClass}`}
                  >
                    <div className="space-y-2">
                      <p className="font-display text-sm font-semibold text-[#0e1030]">
                        {box.label}
                      </p>
                      {fileInfo ? (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-[#0e1030] break-all flex items-start gap-1.5">
                            <FileText className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${box.badgeClass}`} />
                            <span>{fileInfo.originalFilename}</span>
                          </p>
                          <p className="text-[11px] text-[#545773] tabular-nums">
                            {fileInfo.sourceType.toUpperCase()} · {formatFileSize(fileInfo.fileSize)} ·{' '}
                            {fileInfo.wordCount.toLocaleString()} words
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-[#545773]">{box.hint}</p>
                      )}
                      <UploadProgressBar progress={uploadProgress[key]} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#0e1030]/8">
                      <input
                        ref={(el) => {
                          fileInputRefs.current[key] = el;
                        }}
                        type="file"
                        accept={ACCEPTED_FILE_EXTENSIONS}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (e.target) e.target.value = '';
                          if (f) void handleUploadUnitFile(activeModule.id, box.role, box.category, f);
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fileInputRefs.current[key]?.click()}
                        className="h-8 px-3.5 rounded-full bg-[#0e1030] text-white hover:bg-[#2b3cff] transition-colors text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <FileUp className="h-3 w-3" />
                        )}
                        <span>{busy ? 'Uploading...' : fileInfo ? 'Replace' : 'Upload'}</span>
                      </button>
                      {fileInfo && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteModuleFile(activeModule.id, box.role)}
                          className="h-8 px-3 rounded-full border border-[#e8366f]/30 text-[#c9265b] hover:bg-[#e8366f]/10 transition-colors text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Below: Editable Subtopic list with "Whole unit" first */}
            <div className="border-t border-[#0e1030]/10 pt-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#0e1030]">
                    Choose a subtopic to study
                  </h3>
                  <p className="text-xs text-[#545773]">
                    {activeModule.subtopicsSource === 'manual'
                      ? 'Subtopics customized by you.'
                      : activeModule.subtopicsSource === 'syllabus'
                      ? 'Subtopics extracted from the subject syllabus.'
                      : activeModule.subtopicsSource === 'notes'
                      ? 'Subtopics extracted from this unit’s notes.'
                      : 'Upload the subject syllabus or unit notes to populate subtopics, or add them manually.'}
                  </p>
                </div>

                {!editingSubtopics ? (
                  <button
                    type="button"
                    onClick={() => startEditingSubtopics(activeModule)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0e1030]/15 bg-white px-3 text-xs font-semibold text-[#0e1030] hover:border-[#2b3cff] cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit subtopics</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingSubtopics}
                      onClick={() => void handleSaveSubtopics(activeModule.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[#2b3cff] px-3.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      {savingSubtopics ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                      <span>Save subtopics</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSubtopics(false)}
                      className="h-8 px-3 rounded-full text-xs text-[#545773] hover:bg-[#f6f7fb] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {editingSubtopics ? (
                <div className="rounded-2xl border border-[#2b3cff]/25 bg-[#f6f7fb]/70 p-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {draftSubtopics.map((st, idx) => (
                      <div
                        key={`${idx}-${st}`}
                        className="inline-flex items-center gap-1 rounded-full bg-white border border-[#0e1030]/12 pl-3 pr-1.5 py-1 text-xs"
                      >
                        <input
                          type="text"
                          value={st}
                          onChange={(e) =>
                            setDraftSubtopics((prev) =>
                              prev.map((item, i) => (i === idx ? e.target.value : item))
                            )
                          }
                          className="bg-transparent text-xs font-medium text-[#0e1030] focus:outline-none min-w-[80px] w-auto"
                          aria-label={`Subtopic ${idx + 1}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraftSubtopics((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="h-5 w-5 rounded-full flex items-center justify-center text-[#545773] hover:bg-[#e8366f]/12 hover:text-[#c9265b] cursor-pointer"
                          aria-label={`Remove ${st}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {draftSubtopics.length === 0 && (
                      <p className="text-xs text-[#545773]">No custom subtopics yet. Add one below.</p>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newSubtopicText}
                      onChange={(e) => setNewSubtopicText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddDraftSubtopic();
                        }
                      }}
                      placeholder="Add a subtopic..."
                      className="glass-input h-9 flex-1 rounded-full px-3.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftSubtopic}
                      className="h-9 px-4 rounded-full bg-[#0e1030] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 hover:bg-[#2b3cff] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {['Whole unit', ...activeModule.subtopics].map((st) => {
                    const selected = selectedSubtopic === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          playOptionClick();
                          setSelectedSubtopic(st);
                          clearOutputs();
                        }}
                        className={`rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                          selected
                            ? 'bg-[#0e1030] text-white'
                            : 'border border-[#0e1030]/14 bg-[#f6f7fb] text-[#0e1030] hover:border-[#2b3cff]'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Three buttons together: Quiz, Flashcards, Mind map */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <GlassButton
                  variant="cobalt"
                  size="md"
                  disabled={busyTool !== null}
                  onClick={handleStartModuleQuiz}
                >
                  {busyTool === 'quiz' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BookOpenCheck className="h-4 w-4" />
                  )}
                  <span>Quiz</span>
                </GlassButton>

                <button
                  type="button"
                  disabled={busyTool !== null}
                  onClick={handleGenerateModuleFlashcards}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[#e8366f] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#d62c63] cursor-pointer disabled:opacity-50"
                >
                  {busyTool === 'flashcards' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Layers className="h-4 w-4" />
                  )}
                  <span>Flashcards</span>
                </button>

                <button
                  type="button"
                  disabled={busyTool !== null}
                  onClick={handleGenerateModuleMindMap}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-[#00a878] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#00946a] cursor-pointer disabled:opacity-50"
                >
                  {busyTool === 'mindmap' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Network className="h-4 w-4" />
                  )}
                  <span>Mind map</span>
                </button>

                <span className="text-xs text-[#545773] ml-1">
                  Target: <span className="font-semibold text-[#0e1030]">{selectedSubtopic}</span>
                </span>
              </div>

              {coverageNote && (
                <div className="rounded-2xl border border-[#ff6a2b]/35 bg-[#ff6a2b]/10 px-4 py-3 text-sm text-[#6b2608] flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#ff6a2b]" />
                  <span>{coverageNote}</span>
                </div>
              )}

              {/* Inline Module Quiz */}
              {quizMode === 'module' && quiz && activeQuestion && !isQuizFinished && (
                <div className="rounded-2xl border border-[#0e1030]/12 bg-[#f6f7fb]/85 p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2b3cff]">
                        AI practice · {selectedSubtopic}
                      </p>
                      <p className="font-display font-semibold text-base text-[#0e1030]">
                        Question {qIndex + 1} of {quiz.questionCount}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#00a878] tabular-nums">
                      Score: {score}
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-[#0e1030]/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#2b3cff] transition-all duration-300"
                      style={{ width: `${((qIndex + 1) / quiz.questionCount) * 100}%` }}
                    />
                  </div>

                  <p className="font-medium text-sm sm:text-base text-[#0e1030]">
                    {activeQuestion.question}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeQuestion.options.map((opt, oi) => {
                      const chosen = qResult?.selectedIndex === oi;
                      const isCorrectOpt = qResult?.correctIndex === oi;
                      let style = 'border-[#0e1030]/12 bg-white text-[#0e1030] hover:border-[#2b3cff]';
                      if (qResult) {
                        if (isCorrectOpt) {
                          style = 'border-[#00a878] bg-[#00a878]/12 text-[#00593f] font-semibold';
                        } else if (chosen) {
                          style = 'border-[#e8366f] bg-[#e8366f]/12 text-[#8a1339]';
                        } else {
                          style = 'border-[#0e1030]/8 bg-white/60 text-[#545773]';
                        }
                      }
                      return (
                        <button
                          key={oi}
                          type="button"
                          disabled={Boolean(qResult) || checking}
                          onClick={() => void handlePickQuizOption(oi)}
                          className={`text-left rounded-xl border px-4 py-3 text-sm transition-all cursor-pointer ${style}`}
                        >
                          <span className="font-semibold mr-2">{String.fromCharCode(65 + oi)}.</span>
                          {opt}
                        </button>
                      );
                    })}
                  </div>

                  {qResult && (
                    <div
                      className={`rounded-xl border p-4 text-sm space-y-2 ${
                        qResult.isCorrect
                          ? 'border-[#00a878]/35 bg-[#00a878]/8 text-[#00593f]'
                          : 'border-[#e8366f]/35 bg-[#e8366f]/8 text-[#8a1339]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        {qResult.isCorrect ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <XCircle className="h-4 w-4" />
                        )}
                        <span>{qResult.isCorrect ? 'Correct' : 'Not quite right'}</span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#0e1030]">
                        {qResult.explanation}
                        {isMedical && !qResult.explanation.toLowerCase().includes('verify with your textbook')
                          ? ' Verify with your textbook.'
                          : ''}
                      </p>
                      <div className="pt-1">
                        <GlassButton variant="cobalt" size="sm" onClick={handleNextQuestion}>
                          <span>{qIndex + 1 >= quiz.questionCount ? 'See results' : 'Next question'}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </GlassButton>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Quiz Results Summary */}
              {quizMode === 'module' && isQuizFinished && quizSummary && (
                <div className="rounded-2xl border border-[#00a878]/30 bg-[#00a878]/6 p-6 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#007a57]">
                    Saved to My Progress
                  </p>
                  <h4 className="font-display text-2xl font-semibold text-[#0e1030]">
                    You scored {quizSummary.score} / {quizSummary.total} ({quizSummary.accuracy}%)
                  </h4>
                  <p className="text-xs text-[#545773]">
                    {quizSummary.pointsAwarded > 0
                      ? `Earned +${quizSummary.pointsAwarded} points on your first attempt.`
                      : 'Practice attempt recorded.'}
                  </p>
                  <GlassButton variant="dark" size="sm" onClick={clearOutputs}>
                    Done
                  </GlassButton>
                </div>
              )}

              {/* Inline 3D Flip Flashcards */}
              {activeCard && (
                <div className="rounded-2xl border border-[#0e1030]/12 bg-[#f6f7fb]/85 p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#e8366f] uppercase tracking-wider">
                      Card {cardIndex + 1} of {cards.length} · {activeCard.topic}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setFlipped(false);
                          setCardIndex((prev) => (prev - 1 + cards.length) % cards.length);
                        }}
                        className="h-8 w-8 rounded-full border border-[#0e1030]/15 bg-white flex items-center justify-center hover:border-[#2b3cff] cursor-pointer"
                        aria-label="Previous card"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFlipped(false);
                          setCardIndex((prev) => (prev + 1) % cards.length);
                        }}
                        className="h-8 w-8 rounded-full border border-[#0e1030]/15 bg-white flex items-center justify-center hover:border-[#2b3cff] cursor-pointer"
                        aria-label="Next card"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div style={{ perspective: '1200px' }}>
                    <motion.button
                      type="button"
                      onClick={() => {
                        playFlashcardFlip();
                        setFlipped((v) => !v);
                      }}
                      animate={{ rotateY: flipped ? 180 : 0 }}
                      transition={{ duration: reducedMotion ? 0.55 : 0.42, ease: [0.22, 1, 0.36, 1] }}
                      style={{ transformStyle: 'preserve-3d' }}
                      className="relative w-full min-h-[180px] rounded-2xl border border-[#0e1030]/12 bg-white text-left shadow-sm cursor-pointer"
                    >
                      <div
                        className="absolute inset-0 flex flex-col justify-between p-6"
                        style={{ backfaceVisibility: 'hidden' }}
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#545773] inline-flex items-center gap-1.5">
                          <RotateCw className="h-3.5 w-3.5" />
                          Question (tap to flip)
                        </span>
                        <p className="font-display text-lg font-medium text-[#0e1030] leading-relaxed">
                          {activeCard.front}
                        </p>
                      </div>
                      <div
                        className="absolute inset-0 flex flex-col justify-between p-6 rounded-2xl bg-[#0e1030] text-white"
                        style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                      >
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#ffd2be] inline-flex items-center gap-1.5">
                          <RotateCw className="h-3.5 w-3.5" />
                          Answer (tap to flip back)
                        </span>
                        <p className="font-display text-lg font-medium text-white leading-relaxed">
                          {activeCard.back}
                        </p>
                      </div>
                    </motion.button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleCardStatus(activeCard.id, 'got_it')}
                      className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeCard.status === 'got_it'
                          ? 'bg-[#00a878] text-white'
                          : 'border border-[#00a878]/40 bg-white text-[#007a57] hover:bg-[#00a878]/10'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" /> Got it
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCardStatus(activeCard.id, 'revise')}
                      className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeCard.status === 'revise'
                          ? 'bg-[#e8366f] text-white'
                          : 'border border-[#e8366f]/40 bg-white text-[#c9265b] hover:bg-[#e8366f]/10'
                      }`}
                    >
                      Revise again
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Fully Open Mind Map */}
              {mindMapTree && (
                <div className="rounded-2xl border border-[#0e1030]/12 bg-[#f6f7fb]/85 p-5 sm:p-6 space-y-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#007a57]">
                      Mind map · {mindMapLabel}
                    </p>
                    <h4 className="font-display text-xl font-semibold text-[#0e1030]">
                      {mindMapTree.label}
                    </h4>
                    {mindMapTree.summary && (
                      <p className="text-xs text-[#545773] mt-0.5">{mindMapTree.summary}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(mindMapTree.children || []).map((branch, idx) => (
                      <MindMapBranchList
                        key={branch.id}
                        node={branch}
                        color={BRANCH_COLORS[idx % BRANCH_COLORS.length]}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // ---------- LEVEL 1: MY SUBJECTS CARDS GRID ----------
  return (
    <div className="space-y-8">
      <DarkLiquidHero
        compact
        eyebrow={
          isCollege && user.course
            ? `${user.course}${user.branch ? ` · ${user.branch}` : ''}${user.semester ? ` · ${user.semester}` : ''}`
            : 'All your subjects & study tools'
        }
        titleSans="My"
        titleScript="Subjects"
        subtitle="Open any subject to upload its syllabus once, manage units with Notes and Question banks, match previous papers, and launch study tools."
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            {isCollege && user.course && (
              <>
                <input
                  ref={syllabusImportRef}
                  type="file"
                  accept={ACCEPTED_FILE_EXTENSIONS}
                  onChange={handleImportCourseSyllabus}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={importingSyllabus}
                  onClick={() => syllabusImportRef.current?.click()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/22 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
                >
                  {importingSyllabus ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5" />
                  )}
                  <span>Import syllabus</span>
                </button>
                <button
                  type="button"
                  disabled={suggestingSubjects}
                  onClick={handleSuggestSubjects}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/22 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
                >
                  {suggestingSubjects ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-[#ffd2be]" />
                  )}
                  <span>AI suggest</span>
                </button>
              </>
            )}
            <GlassButton
              variant="cobalt"
              size="md"
              onClick={() => {
                playOptionClick();
                setShowAddSubject((v) => !v);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Add subject</span>
            </GlassButton>
          </div>
        }
      />

      {uploadProgress['course-syllabus'] && (
        <div className="rounded-2xl border border-[#2b3cff]/20 bg-white px-5 py-4">
          <UploadProgressBar progress={uploadProgress['course-syllabus']} />
        </div>
      )}

      {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}
      {notice && (
        <div className="rounded-2xl border border-[#00a878]/30 bg-[#00a878]/10 px-4 py-3 text-sm text-[#00694b] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[#00694b]/70 hover:text-[#00694b]">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {showAddSubject && (
        <form
          onSubmit={handleAddSubject}
          className="glass-panel rounded-[24px] p-6 grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-5">
            <label htmlFor="new-subject-name" className="mb-1.5 block text-xs font-medium text-[#545773]">
              Subject name
            </label>
            <input
              id="new-subject-name"
              type="text"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="e.g. Database Management Systems"
              className="glass-input h-11 w-full rounded-xl px-4 text-sm"
              autoFocus
              required
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="new-subject-focus" className="mb-1.5 block text-xs font-medium text-[#545773]">
              Focus area (optional)
            </label>
            <input
              id="new-subject-focus"
              type="text"
              value={newSubjectFocus}
              onChange={(e) => setNewSubjectFocus(e.target.value)}
              placeholder="e.g. SQL, Normalization, Transactions"
              className="glass-input h-11 w-full rounded-xl px-4 text-sm"
            />
          </div>
          <div className="md:col-span-3 flex items-center gap-2">
            <GlassButton type="submit" variant="cobalt" size="md" className="h-11 flex-1" disabled={addingSubject}>
              {addingSubject ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save subject'}
            </GlassButton>
            <button
              type="button"
              onClick={() => {
                setShowAddSubject(false);
                setNewSubjectName('');
                setNewSubjectFocus('');
              }}
              className="h-11 px-3 rounded-full text-xs text-[#545773] hover:bg-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loadingOverview ? (
        <LoadingBlock message="Loading your subjects..." />
      ) : items.length === 0 ? (
        <div className="rounded-[26px] border border-dashed border-[#0e1030]/18 bg-white/80 p-12 text-center space-y-4">
          <FolderOpen className="mx-auto h-8 w-8 text-[#2b3cff]" />
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
              No subjects yet
            </h2>
            <p className="mt-1.5 text-sm text-[#545773] max-w-md mx-auto">
              Add your first subject to upload its syllabus once, organize units with Notes and Question banks, and practice with quizzes, flashcards, and mind maps.
            </p>
          </div>
          <GlassButton variant="cobalt" size="md" onClick={() => setShowAddSubject(true)}>
            <Plus className="h-4 w-4" />
            <span>Add your first subject</span>
          </GlassButton>
        </div>
      ) : (
        <ScrollReveal>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item, idx) => {
              const { subject, syllabus: subSyllabus, modules: subMods } = item;
              const totalFiles = subMods.reduce((sum, m) => sum + countUnitFiles(m), 0);
              const accent = BRANCH_COLORS[idx % BRANCH_COLORS.length];
              const isEditing = editingSubjectId === subject.id;

              return (
                <article
                  key={subject.id}
                  className="group relative flex flex-col justify-between rounded-[24px] border border-[#0e1030]/12 bg-white p-6 shadow-sm transition-all hover:border-[#2b3cff] hover:shadow-md"
                  style={{ borderTopWidth: '4px', borderTopColor: accent }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      {isEditing ? (
                        <div className="flex w-full items-center gap-2">
                          <input
                            type="text"
                            value={editSubjectName}
                            onChange={(e) => setEditSubjectName(e.target.value)}
                            className="glass-input h-9 flex-1 rounded-xl px-3 text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameSubject(subject.id)}
                            className="h-9 px-3 rounded-full bg-[#2b3cff] text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingSubjectId(null)}
                            className="h-9 px-2 text-[#545773] hover:text-[#0e1030] cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openSubject(subject.id)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            {subject.source === 'ai-suggested' && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#2b3cff]">
                                AI-suggested
                              </span>
                            )}
                            <h2 className="font-display text-xl font-semibold text-[#0e1030] group-hover:text-[#2b3cff] leading-snug">
                              {subject.name}
                            </h2>
                          </button>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSubjectId(subject.id);
                                setEditSubjectName(subject.name);
                              }}
                              className="p-1.5 rounded-full text-[#545773] hover:bg-[#f6f7fb] hover:text-[#0e1030] cursor-pointer"
                              aria-label={`Rename ${subject.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSubject(subject.id, subject.name)}
                              className="p-1.5 rounded-full text-[#545773] hover:bg-[#e8366f]/10 hover:text-[#c9265b] cursor-pointer"
                              aria-label={`Delete ${subject.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {subject.focusArea && (
                      <p className="mt-1.5 text-xs text-[#545773] line-clamp-2">
                        {subject.focusArea}
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-[#545773] tabular-nums">
                      <span>
                        <strong className="text-[#0e1030]">{subMods.length}</strong>{' '}
                        {subMods.length === 1 ? 'unit' : 'units'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-[#0e1030]">{totalFiles}</strong>{' '}
                        {totalFiles === 1 ? 'file' : 'files'}
                      </span>
                      {subSyllabus && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#007a57]">
                            Syllabus uploaded
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 pt-4 border-t border-[#0e1030]/8 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => openSubject(subject.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2b3cff] hover:underline underline-offset-4 cursor-pointer"
                    >
                      <span>Open subject</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    {subMods.length === 0 && (
                      <span className="text-[11px] text-[#545773]">Empty</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </ScrollReveal>
      )}
    </div>
  );
}
