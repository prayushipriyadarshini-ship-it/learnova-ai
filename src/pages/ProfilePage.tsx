import React, { useEffect, useState } from 'react';
import { CheckCircle2, Compass, GraduationCap, Loader2, LogOut, Save, ShieldCheck } from 'lucide-react';
import { DarkLiquidHero } from '../components/DarkLiquidHero';
import { api } from '../lib/api';
import { syncCourseSpaceToFirestore, syncUserProfileToFirestore } from '../lib/firebase';
import { playOptionClick } from '../lib/sound';
import { COURSE_CATALOG, getCourseDef } from '../shared/catalog';
import type { CourseSpace, DashboardData, LearnerType, UserProfile } from '../shared/types';

interface ProfilePageProps {
  user: UserProfile;
  onUpdated: (dashboard: DashboardData, courseSpace: CourseSpace | null) => void;
  onSignOut: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ user, onUpdated, onSignOut }) => {
  const [nickname, setNickname] = useState(user.displayName);
  const [learnerType, setLearnerType] = useState<LearnerType>(user.learnerType);

  const matchedCourse = COURSE_CATALOG.find((c) => c.label === user.course || c.id === user.course);
  const [courseChoice, setCourseChoice] = useState<string>(
    matchedCourse ? matchedCourse.id : user.course ? '__custom__' : COURSE_CATALOG[0].id
  );
  const [customCourse, setCustomCourse] = useState(matchedCourse ? '' : user.course || '');
  const [branchChoice, setBranchChoice] = useState<string>(() => {
    if (!matchedCourse) return user.branch ? '__custom__' : COURSE_CATALOG[0].branches[0];
    return matchedCourse.branches.includes(user.branch || '')
      ? (user.branch as string)
      : '__custom__';
  });
  const [customBranch, setCustomBranch] = useState(() => {
    if (!matchedCourse) return user.branch || '';
    return matchedCourse.branches.includes(user.branch || '') ? '' : user.branch || '';
  });
  const [semester, setSemester] = useState(user.semester || COURSE_CATALOG[0].semesters[0]);

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNickname(user.displayName);
    setLearnerType(user.learnerType);
  }, [user]);

  const selectedDef = getCourseDef(courseChoice);
  const resolvedCourse =
    courseChoice === '__custom__' ? customCourse.trim() : selectedDef?.label || courseChoice;
  const resolvedBranch =
    branchChoice === '__custom__' ? customBranch.trim() || 'General' : branchChoice || 'General';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const res = await api.updateProfile({
        displayName: nickname.trim(),
        learnerType,
        setupComplete: true,
        course: learnerType === 'college' ? resolvedCourse : null,
        branch: learnerType === 'college' ? resolvedBranch : null,
        semester: learnerType === 'college' ? semester : null,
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
      onUpdated(res.dashboard, res.courseSpace);
      playOptionClick();
      setSavedMsg('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto flex flex-col gap-6">
      <DarkLiquidHero
        compact
        eyebrow="Account & track"
        titleSans="Your"
        titleScript="profile"
        subtitle="Update your nickname or switch between College student and Other learner anytime."
      />

      <form
        onSubmit={handleSave}
        className="rounded-[26px] border border-[#0e1030]/10 bg-white/90 p-6 sm:p-8 shadow-sm flex flex-col gap-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#0e1030]/10">
          <div className="flex items-center gap-3.5">
            {user.photoUrl ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                className="w-12 h-12 rounded-full object-cover border border-[#0e1030]/10"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#2b3cff] text-white flex items-center justify-center font-display font-bold text-lg">
                {user.displayName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-display font-semibold text-lg text-[#0e1030]">{user.displayName}</p>
              <p className="text-xs text-[#545773] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#00a878]" />
                Private email: {user.email || 'Connected via Google'} (never shown publicly)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="btn-studio btn-studio-outline h-9 px-4 text-xs"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
            Nickname (shown on leaderboards)
          </label>
          <input
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={40}
            className="glass-input mt-2 w-full max-w-md h-11 rounded-2xl px-4 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773] mb-2">
            Learner track
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
            <button
              type="button"
              onClick={() => {
                playOptionClick();
                setLearnerType('college');
              }}
              className={`rounded-2xl border p-4 text-left transition-all cursor-pointer flex items-center gap-3 ${
                learnerType === 'college'
                  ? 'border-[#2b3cff] bg-[#2b3cff]/6'
                  : 'border-[#0e1030]/12 hover:border-[#0e1030]/28'
              }`}
            >
              <GraduationCap className={`w-5 h-5 ${learnerType === 'college' ? 'text-[#2b3cff]' : 'text-[#545773]'}`} />
              <div>
                <p className="font-semibold text-sm text-[#0e1030]">College student</p>
                <p className="text-xs text-[#545773]">My Course, Skills, Learn Ahead & Exam Mode</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                playOptionClick();
                setLearnerType('other');
              }}
              className={`rounded-2xl border p-4 text-left transition-all cursor-pointer flex items-center gap-3 ${
                learnerType === 'other'
                  ? 'border-[#00a878] bg-[#00a878]/6'
                  : 'border-[#0e1030]/12 hover:border-[#0e1030]/28'
              }`}
            >
              <Compass className={`w-5 h-5 ${learnerType === 'other' ? 'text-[#00a878]' : 'text-[#545773]'}`} />
              <div>
                <p className="font-semibold text-sm text-[#0e1030]">Other learner</p>
                <p className="text-xs text-[#545773]">School, JEE/NEET, or self-study</p>
              </div>
            </button>
          </div>
        </div>

        {learnerType === 'college' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#0e1030]/8">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                Course
              </label>
              <select
                value={courseChoice}
                onChange={(e) => {
                  const id = e.target.value;
                  setCourseChoice(id);
                  const d = getCourseDef(id);
                  if (d) {
                    setBranchChoice(d.branches[0] || '__custom__');
                    setSemester(d.semesters[0] || 'Year 1 / Semester 1');
                  } else {
                    setBranchChoice('__custom__');
                  }
                }}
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
                  Custom course
                </label>
                <input
                  type="text"
                  value={customCourse}
                  onChange={(e) => setCustomCourse(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                Branch / Specialisation
              </label>
              {selectedDef && courseChoice !== '__custom__' ? (
                <select
                  value={branchChoice}
                  onChange={(e) => setBranchChoice(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                >
                  {selectedDef.branches.map((b) => (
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
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                />
              )}
            </div>
            {courseChoice !== '__custom__' && branchChoice === '__custom__' && (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                  Custom branch
                </label>
                <input
                  type="text"
                  value={customBranch}
                  onChange={(e) => setCustomBranch(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#545773]">
                Year / Semester
              </label>
              {selectedDef && courseChoice !== '__custom__' ? (
                <select
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                >
                  {selectedDef.semesters.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="glass-input mt-2 w-full h-11 rounded-2xl px-4 text-sm"
                />
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[#e8366f]/10 border border-[#e8366f]/30 px-4 py-2.5 text-sm text-[#8a1339]">
            {error}
          </div>
        )}
        {savedMsg && (
          <div className="rounded-xl bg-[#00a878]/10 border border-[#00a878]/30 px-4 py-2.5 text-sm text-[#00694b] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> {savedMsg}
          </div>
        )}

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-studio btn-studio-primary h-11 px-6 text-sm">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'Saving...' : 'Save profile'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
