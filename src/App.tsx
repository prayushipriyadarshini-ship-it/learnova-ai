import { AnimatePresence, motion } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AmbientBackground } from './components/AmbientBackground';
import { LiquidWipe } from './components/LiquidWipe';
import { Sidebar, type PageId } from './components/Sidebar';
import { ErrorNotice } from './components/StateViews';
import { useAuth } from './context/AuthContext';
import { useMotion } from './context/MotionContext';
import { api } from './lib/api';
import { syncUserProfileToFirestore } from './lib/firebase';
import { DashboardPage } from './pages/DashboardPage';
import { DoubtSolverPage } from './pages/DoubtSolverPage';
import { ExploreSkillsPage } from './pages/ExploreSkillsPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LearnAheadPage } from './pages/LearnAheadPage';
import { MyProgressPage } from './pages/MyProgressPage';
import { MySubjectsPage } from './pages/MySubjectsPage';
import { ProfilePage } from './pages/ProfilePage';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { SignInPage } from './pages/SignInPage';
import type { CourseSpace, DashboardData, MaterialSummary } from './shared/types';

export default function App() {
  const { firebaseUser, authReady, signOutUser } = useAuth();
  const { reducedMotion, setCalmMode, setShowHeroBlobs } = useMotion();

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [courseSpace, setCourseSpace] = useState<CourseSpace | null>(null);
  const [materials, setMaterials] = useState<MaterialSummary[]>([]);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('');
  const [pendingChallengeCode, setPendingChallengeCode] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Drive shared 3D canvas calm background & glossy hero shapes based on current view
  useEffect(() => {
    const isSignedOut = !firebaseUser || !dashboard;
    setShowHeroBlobs(isSignedOut || activePage === 'dashboard');
    setCalmMode(!isSignedOut && activePage !== 'dashboard');
  }, [firebaseUser, dashboard, activePage, setCalmMode, setShowHeroBlobs]);

  const refreshAll = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      setGlobalError(null);
      const [dashData, matsData] = await Promise.all([api.getDashboard(), api.listMaterials()]);
      setDashboard(dashData);
      setMaterials(matsData.materials);
      setSelectedMaterialId((prev) =>
        prev && matsData.materials.some((m) => m.id === prev) ? prev : matsData.materials[0]?.id ?? ''
      );
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not refresh workspace data.');
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!authReady) return;

    if (!firebaseUser) {
      setDashboard(null);
      setCourseSpace(null);
      setMaterials([]);
      setSelectedMaterialId('');
      setGlobalError(null);
      setActivePage('dashboard');
      setLoadingWorkspace(false);
      return;
    }

    let cancelled = false;
    setLoadingWorkspace(true);
    setGlobalError(null);

    api
      .getSession()
      .then(async (dashData) => {
        if (cancelled) return;
        setDashboard(dashData);
        const [matsData, courseRes] = await Promise.all([
          api.listMaterials().catch(() => ({ materials: [] as MaterialSummary[] })),
          dashData.user.learnerType === 'college'
            ? api.getCourseSpace().catch(() => ({ courseSpace: null as CourseSpace | null }))
            : Promise.resolve({ courseSpace: null as CourseSpace | null }),
        ]);
        if (cancelled) return;
        setMaterials(matsData.materials);
        setCourseSpace(courseRes.courseSpace);
        setSelectedMaterialId(matsData.materials[0]?.id ?? '');
        if (dashData.user.setupComplete) {
          void syncUserProfileToFirestore({
            uid: dashData.user.id,
            email: dashData.user.email || firebaseUser.email || '',
            nickname: dashData.user.displayName,
            learnerType: dashData.user.learnerType,
            setupComplete: dashData.user.setupComplete,
            course: dashData.user.course || undefined,
            branch: dashData.user.branch || undefined,
            semester: dashData.user.semester || undefined,
          }).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setGlobalError(
            err instanceof Error ? err.message : 'Could not load your Learnova AI workspace.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingWorkspace(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser]);

  const handleSignOut = async () => {
    try {
      await signOutUser();
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Could not sign out cleanly.');
      return;
    }
    setDashboard(null);
    setCourseSpace(null);
    setMaterials([]);
    setSelectedMaterialId('');
    setPendingChallengeCode(null);
    setGlobalError(null);
    setActivePage('dashboard');
  };

  const handleSetupComplete = (nextDashboard: DashboardData, nextSpace: CourseSpace | null) => {
    setDashboard(nextDashboard);
    setCourseSpace(nextSpace);
    setActivePage(nextDashboard.user.learnerType === 'college' ? 'subjects' : 'dashboard');
  };

  const handleProfileUpdated = (nextDashboard: DashboardData, nextSpace: CourseSpace | null) => {
    setDashboard(nextDashboard);
    setCourseSpace(nextSpace);
    if (nextDashboard.user.learnerType !== 'college' && activePage === 'learnahead') {
      setActivePage('dashboard');
    }
  };

  const handleOpenQuizCode = (code: string) => {
    setPendingChallengeCode(code);
    setActivePage('subjects');
  };

  const handleSpaceUpdated = useCallback((space: CourseSpace | null) => {
    setCourseSpace(space);
  }, []);

  // 1. Waiting for Firebase Auth initialization or workspace fetch
  if (!authReady || (firebaseUser && loadingWorkspace && !dashboard)) {
    return (
      <div className="relative min-h-screen w-full">
        <AmbientBackground />
        <div className="relative z-10 flex min-h-screen w-full items-center justify-center">
          <div className="glass-panel flex items-center gap-3 rounded-full px-7 py-3.5 text-sm font-medium text-[#0e1030]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2b3cff]" />
            <span>Loading Learnova AI</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. Signed out — dark liquid hero Google sign-in
  if (!firebaseUser) {
    return <SignInPage />;
  }

  // 3. Signed in, server verification failed before dashboard loaded
  if (!dashboard) {
    return (
      <div className="relative min-h-screen w-full bg-[#f6f7fb] flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-4">
          <ErrorNotice
            message={globalError || 'We could not verify your session. Please sign in again.'}
            onDismiss={() => setGlobalError(null)}
          />
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full h-11 rounded-full bg-[#0e1030] text-white text-sm font-semibold hover:bg-[#2b3cff] transition-colors cursor-pointer"
          >
            Back to Sign In
          </button>
        </div>
      </div>
    );
  }

  // 4. First-time setup wizard (College vs Other)
  if (!dashboard.user.setupComplete) {
    return <SetupWizardPage initialUser={dashboard.user} onComplete={handleSetupComplete} />;
  }

  const isCollege = dashboard.user.learnerType === 'college';

  // 5. Full workspace
  return (
    <div className="relative min-h-screen w-full">
      {/* Single shared 3D fluid canvas across the entire app */}
      <AmbientBackground />

      <div className="relative z-10 flex min-h-screen w-full flex-col lg:flex-row">
        <LiquidWipe pageKey={activePage} />

        <Sidebar
          activePage={activePage}
          onNavigate={setActivePage}
          user={dashboard.user}
          onSignOut={handleSignOut}
        />

        <main className="relative z-10 min-w-0 flex-1 px-6 py-7 sm:px-10 lg:px-12 lg:py-10 xl:px-16">
          <div className="mx-auto w-full max-w-[1360px]">
            {globalError && (
              <div className="mb-6">
                <ErrorNotice message={globalError} onDismiss={() => setGlobalError(null)} />
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={activePage}
                initial={{ opacity: 0, y: reducedMotion ? 6 : 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reducedMotion ? -4 : -10 }}
                transition={{
                  duration: reducedMotion ? 0.72 : 0.46,
                  ease: [0.22, 1, 0.36, 1],
                }}
              >
                {activePage === 'dashboard' && (
                  <DashboardPage
                    dashboard={dashboard}
                    onNavigate={setActivePage}
                    onOpenQuizCode={handleOpenQuizCode}
                  />
                )}

                {activePage === 'subjects' && (
                  <MySubjectsPage
                    user={dashboard.user}
                    courseSpace={courseSpace}
                    onSpaceUpdated={handleSpaceUpdated}
                    initialChallengeCode={pendingChallengeCode}
                    onClearInitialCode={() => setPendingChallengeCode(null)}
                    onPointsChanged={() => void refreshAll()}
                  />
                )}

                {activePage === 'skills' && (
                  <ExploreSkillsPage user={dashboard.user} onPointsChanged={refreshAll} />
                )}

                {activePage === 'learnahead' && isCollege && (
                  <LearnAheadPage user={dashboard.user} />
                )}

                {activePage === 'doubt' && (
                  <DoubtSolverPage
                    materials={materials}
                    initialMaterialId={selectedMaterialId}
                    isMedical={dashboard.user.isMedical}
                    onGoToUpload={() => setActivePage('subjects')}
                  />
                )}

                {activePage === 'progress' && (
                  <MyProgressPage
                    onGoToSubjects={() => setActivePage('subjects')}
                  />
                )}

                {activePage === 'leaderboard' && (
                  <LeaderboardPage
                    user={dashboard.user}
                    onLaunchChallenge={handleOpenQuizCode}
                  />
                )}

                {activePage === 'profile' && (
                  <ProfilePage
                    user={dashboard.user}
                    onUpdated={handleProfileUpdated}
                    onSignOut={handleSignOut}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}
