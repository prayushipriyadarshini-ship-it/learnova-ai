import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Compass, GraduationCap, Loader2, Sparkles, UserCheck } from 'lucide-react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { api } from '../lib/api';
import { COURSE_CATALOG, getCourseDef } from '../shared/catalog';
import { syncCourseSpaceToFirestore, syncUserProfileToFirestore } from '../lib/firebase';
import { playOptionClick } from '../lib/sound';
import type { CourseSpace, CourseSubject, DashboardData, LearnerType, UserProfile } from '../shared/types';

interface SetupWizardPageProps {
  initialUser: UserProfile;
  onComplete: (dashboard: DashboardData, courseSpace: CourseSpace | null) => void;
}

export const SetupWizardPage: React.FC<SetupWizardPageProps> = ({ initialUser, onComplete }) => {
  const [step, setStep] = useState<'type' | 'college' | 'other'>('type');
  const [learnerType, setLearnerType] = useState<LearnerType>('college');
  const [nickname, setNickname] = useState(initialUser.displayName || '');

  const [courseChoice, setCourseChoice] = useState<string>(COURSE_CATALOG[0].id);
  const [customCourse, setCustomCourse] = useState('');
  const [branchChoice, setBranchChoice] = useState<string>(COURSE_CATALOG[0].branches[0]);
  const [customBranch, setCustomBranch] = useState('');
  const [semesterChoice, setSemesterChoice] = useState<string>(COURSE_CATALOG[0].semesters[0]);
  const [subjects, setSubjects] = useState<CourseSubject[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCourseDef = getCourseDef(courseChoice);
  const resolvedCourse =
    courseChoice === '__custom__' ? customCourse.trim() : selectedCourseDef?.label || courseChoice;
  const resolvedBranch =
    branchChoice === '__custom__' ? customBranch.trim() || 'General' : branchChoice || 'General';

  const handleCourseChange = (id: string) => {
    playOptionClick();
    setCourseChoice(id);
    if (id === '__custom__') {
      setBranchChoice('__custom__');
      setSemesterChoice('Year 1 / Semester 1');
    } else {
      const def = getCourseDef(id);
      if (def) {
        setBranchChoice(def.branches[0] || '__custom__');
        setSemesterChoice(def.semesters[0] || 'Year 1 / Semester 1');
      }
    }
    setSubjects([]);
  };

  const handleSuggestSubjects = async () => {
    setError(null);
    if (!resolvedCourse) {
      setError('Please choose or type your course first.');
      return;
    }
    setSuggesting(true);
    try {
      const res = await api.suggestCourseSubjects({
        course: resolvedCourse,
        branch: resolvedBranch,
        semester: semesterChoice,
        save: false,
      });
      setSubjects(res.subjects);
      playOptionClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not suggest subjects right now.');
    } finally {
      setSuggesting(false);
    }
  };

  const finishOther = async () => {
    setError(null);
    const clean = nickname.trim();
    if (clean.length < 2) {
      setError('Please enter a nickname (at least 2 characters).');
      return;
    }
    setSaving(true);
    try {
      const res = await api.updateProfile({
        displayName: clean,
        learnerType: 'other',
        setupComplete: true,
        course: null,
        branch: null,
        semester: null,
      });
      void syncUserProfileToFirestore({
        uid: res.user.id,
        email: res.user.email || '',
        nickname: res.user.displayName,
        learnerType: res.user.learnerType,
        setupComplete: res.user.setupComplete,
      }).catch(() => {});
      onComplete(res.dashboard, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const finishCollege = async () => {
    setError(null);
    const clean = nickname.trim();
    if (clean.length < 2) {
      setError('Please enter a nickname (at least 2 characters).');
      return;
    }
    if (!resolvedCourse) {
      setError('Please choose or enter your course.');
      return;
    }
    setSaving(true);
    try {
      let finalSubjects = subjects;
      if (finalSubjects.length === 0) {
        try {
          const suggested = await api.suggestCourseSubjects({
            course: resolvedCourse,
            branch: resolvedBranch,
            semester: semesterChoice,
            save: false,
          });
          finalSubjects = suggested.subjects;
        } catch {
          finalSubjects = [];
        }
      }
      const res = await api.updateProfile({
        displayName: clean,
        learnerType: 'college',
        setupComplete: true,
        course: resolvedCourse,
        branch: resolvedBranch,
        semester: semesterChoice,
        subjects: finalSubjects,
      });
      void syncUserProfileToFirestore({
        uid: res.user.id,
        email: res.user.email || '',
        nickname: res.user.displayName,
        learnerType: res.user.learnerType,
        setupComplete: res.user.setupComplete,
        course: res.user.course || undefined,
        branch: res.user.branch || undefined,
        semester: res.user.semester || undefined,
      }).catch(() => {});
      if (res.courseSpace) {
        void syncCourseSpaceToFirestore({
          uid: res.user.id,
          course: res.courseSpace.course,
          branch: res.courseSpace.branch,
          semester: res.courseSpace.semester,
          syllabusSource: res.courseSpace.syllabusFilename || undefined,
          subjects: res.courseSpace.subjects.map((s) => ({
            id: s.id,
            name: s.name,
            source: s.source,
          })),
        }).catch(() => {});
      }
      onComplete(res.dashboard, res.courseSpace);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish setup.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#f6f7fb] px-5 sm:px-8 py-8 flex items-start justify-center">
      <div className="w-full max-w-4xl flex flex-col gap-6">
        <DarkLiquidHero
          compact
          eyebrow="First-time setup"
          titleSans="Make Learnova"
          titleScript="yours"
          subtitle="Pick your track so quizzes, leaderboards, and course spaces fit how you study. You can switch anytime in Profile."
        />

        {error && (
          <div className="rounded-2xl border border-[#e8366f]/30 bg-[#e8366f]/10 px-4 py-3 text-sm text-[#8a1339]">
            {error}
          </div>
        )}

        {step === 'type' && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-1 md:grid-cols-2 gap-5"
          >
            <button
              type="button"
              onClick={() => {
                playOptionClick();
                setLearnerType('college');
                setStep('college');
              }}
              className="text-left rounded-[26px] border-2 border-[#0e1030]/10 bg-white p-7 hover:border-[#2b3cff] transition-all shadow-sm cursor-pointer group"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#2b3cff] text-white flex items-center justify-center mb-5 group-hover:scale-105 transition-transform">
                <GraduationCap className="w-6 h-6" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
                College student
              </h2>
              <p className="mt-2 text-sm text-[#545773] leading-relaxed">
                Unlocks My Subjects with AI-suggested subjects &amp; syllabus import, Skill Up, Learn Ahead, branch &amp; skill leaderboards, and weekly challenges.
              </p>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#2b3cff]">
                Choose course & subjects <ArrowRight className="w-4 h-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playOptionClick();
                setLearnerType('other');
                setStep('other');
              }}
              className="text-left rounded-[26px] border-2 border-[#0e1030]/10 bg-white p-7 hover:border-[#00a878] transition-all shadow-sm cursor-pointer group"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#00a878] text-white flex items-center justify-center mb-5 group-hover:scale-105 transition-transform">
                <Compass className="w-6 h-6" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
                Other learner
              </h2>
              <p className="mt-2 text-sm text-[#545773] leading-relaxed">
                School, JEE/NEET, competitive exams, or self-study. Skip course selection and jump straight to the dashboard with just a nickname.
              </p>
              <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#00a878]">
                Set nickname & start <ArrowRight className="w-4 h-4" />
              </span>
            </button>
          </motion.div>
        )}

        {step === 'other' && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-[26px] border border-[#0e1030]/10 bg-white p-7 sm:p-8 shadow-sm max-w-xl"
          >
            <button
              type="button"
              onClick={() => setStep('type')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#545773] hover:text-[#0e1030] mb-5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
              Pick your study nickname
            </h2>
            <p className="mt-1 text-sm text-[#545773]">
              Only your nickname ever appears on leaderboards — never your email address.
            </p>
            <label className="block mt-5 text-xs font-semibold uppercase tracking-wider text-[#545773]">
              Nickname
            </label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={40}
              placeholder="e.g. Aarav, Maya, StudyAce"
              className="glass-input mt-2 w-full h-12 rounded-2xl px-4 text-sm"
            />
            <button
              type="button"
              onClick={finishOther}
              disabled={saving}
              className="btn-studio btn-studio-emerald mt-6 h-11 px-6 text-sm"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
              <span>{saving ? 'Saving...' : 'Go to dashboard'}</span>
            </button>
          </motion.div>
        )}

        {step === 'college' && learnerType === 'college' && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-[26px] border border-[#0e1030]/10 bg-white p-7 sm:p-8 shadow-sm"
          >
            <button
              type="button"
              onClick={() => setStep('type')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#545773] hover:text-[#0e1030] mb-5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>

            <h2 className="font-display text-2xl font-semibold text-[#0e1030]">
              Set up your college space
            </h2>
            <p className="mt-1 text-sm text-[#545773]">
              Only your nickname is shown on leaderboards. We never show your email.
            </p>

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                  Nickname
                </label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={40}
                  placeholder="How classmates see you"
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                  Course
                </label>
                <select
                  value={courseChoice}
                  onChange={(e) => handleCourseChange(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                >
                  {COURSE_CATALOG.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                  <option value="__custom__">Type your own...</option>
                </select>
              </div>

              {courseChoice === '__custom__' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                    Your Course Name
                  </label>
                  <input
                    type="text"
                    value={customCourse}
                    onChange={(e) => setCustomCourse(e.target.value)}
                    placeholder="e.g. B.Pharm, B.Des Film, Hospitality"
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                  Branch / Specialisation
                </label>
                {selectedCourseDef && courseChoice !== '__custom__' ? (
                  <select
                    value={branchChoice}
                    onChange={(e) => setBranchChoice(e.target.value)}
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  >
                    {selectedCourseDef.branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value="__custom__">Type your own...</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={customBranch}
                    onChange={(e) => setCustomBranch(e.target.value)}
                    placeholder="e.g. Robotics, Taxation, Clinical Nutrition"
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  />
                )}
              </div>

              {courseChoice !== '__custom__' && branchChoice === '__custom__' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                    Custom Branch
                  </label>
                  <input
                    type="text"
                    value={customBranch}
                    onChange={(e) => setCustomBranch(e.target.value)}
                    placeholder="Enter your branch or specialisation"
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                  Year / Semester
                </label>
                {selectedCourseDef && courseChoice !== '__custom__' ? (
                  <select
                    value={semesterChoice}
                    onChange={(e) => setSemesterChoice(e.target.value)}
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  >
                    {selectedCourseDef.semesters.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={semesterChoice}
                    onChange={(e) => setSemesterChoice(e.target.value)}
                    placeholder="e.g. Year 2 / Semester 3"
                    className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                  />
                )}
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-[#2b3cff]/15 bg-[#2b3cff]/4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-semibold text-base text-[#0e1030]">
                    Preview AI-suggested subjects
                  </h3>
                  <p className="text-xs text-[#545773]">
                    Optional now — we will also let you edit them or upload your real syllabus in My Course.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSuggestSubjects}
                  disabled={suggesting}
                  className="btn-studio btn-studio-outline h-9 px-4 text-xs"
                >
                  {suggesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{suggesting ? 'Suggesting...' : 'Suggest subjects'}</span>
                </button>
              </div>
              {subjects.length > 0 && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {subjects.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl bg-white border border-[#0e1030]/10 px-3.5 py-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0e1030] truncate">{sub.name}</p>
                        {sub.focusArea && (
                          <p className="text-[11px] text-[#545773] line-clamp-1">{sub.focusArea}</p>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[#2b3cff] bg-[#2b3cff]/8 px-2 py-0.5 rounded-md">
                        AI-suggested
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={finishCollege}
                disabled={saving}
                className="btn-studio btn-studio-primary h-11 px-7 text-sm"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                <span>{saving ? 'Setting up your space...' : 'Enter Learnova AI'}</span>
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
};
