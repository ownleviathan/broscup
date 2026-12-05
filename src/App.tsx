import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Tournament, ScreenType, Language, FormState } from './types/tournament';
import { getStrings } from './data/strings';
import { loadStoredData, saveStoredData, resetStorage, claimOwner } from './utils/storage';
import { supabase } from './services/supabase';
import { authService } from './services/authService';
import { tournamentService } from './services/tournamentService';
import { useRealtimeTournament } from './hooks/useRealtimeTournament';
import { TopNav } from './components/Layout/TopNav';
import { BottomNav } from './components/Layout/BottomNav';
import { Toast } from './components/Layout/Toast';
import { LoginView } from './components/Auth/LoginView';
import { SignupView } from './components/Auth/SignupView';
import { NicknameView } from './components/Auth/NicknameView';
import { DashboardView } from './components/Dashboard/DashboardView';
import { CreateTournamentWizard } from './components/Wizard/CreateTournamentWizard';
import { JoinTournamentView } from './components/Join/JoinTournamentView';
import { TournamentDetailView } from './components/Tournament/TournamentDetailView';
import { HistoryView } from './components/History/HistoryView';
import { ProfileView } from './components/Profile/ProfileView';
import { AdminAllTournamentsView } from './components/Admin/AdminAllTournamentsView';

export const App: React.FC = () => {
  const [data, setData] = useState(() => loadStoredData());
  const [userId, setUserId] = useState<string | null>(null);
  const [userNick, setUserNick] = useState<string>(data.ownerNick || '');
  const [email, setEmail] = useState<string>('');
  const [lang, setLang] = useState<Language>(data.lang);
  const [screen, setScreen] = useState<ScreenType>(data.ownerNick ? 'dash' : 'auth');
  const [openTourId, setOpenTourId] = useState<string | null>(null);
  const [guestTour, setGuestTour] = useState<Tournament | null>(null);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('join');
    }
    return null;
  });
  const [toast, setToast] = useState<string | null>(null);
  const [windowWidth, setWindowWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );

  const isTablet = windowWidth >= 900;
  const L = getStrings(lang);
  const screenRef = useRef<ScreenType>(screen);
  screenRef.current = screen;
  const openTourIdRef = useRef<string | null>(openTourId);
  openTourIdRef.current = openTourId;

  // Flash toast helper
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  // Fetch tournaments from Supabase if user is logged in
  const refreshTournaments = useCallback(async (overrideUserId?: string) => {
    const activeUid = overrideUserId || userId;
    if (!activeUid || activeUid === '00000000-0000-4000-a000-000000000001') return;
    try {
      const dbTours = await tournamentService.fetchUserTournaments(activeUid);
      if (Array.isArray(dbTours)) {
        setData((prev) => {
          const activeOpenId = openTourIdRef.current;
          const openLocal = activeOpenId
            ? prev.tours.find((t) => t.id === activeOpenId)
            : undefined;
          const merged =
            openLocal && !dbTours.some((t) => t.id === openLocal.id)
              ? [openLocal, ...dbTours]
              : dbTours;
          return {
            ...prev,
            tours: merged
          };
        });
      }
    } catch (err) {
      console.warn('Could not fetch tournaments from DB:', err);
    }
  }, [userId]);

  // Hook for Supabase Realtime sync across all tournaments
  useRealtimeTournament(refreshTournaments);

  // Resize listener
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Check for shared tournament link ?t=... on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedCode = params.get('t');
    if (sharedCode) {
      tournamentService
        .fetchPublicTournament(sharedCode)
        .then((tour) => {
          if (tour) {
            setGuestTour(tour);
            setOpenTourId(tour.id);
            setScreen('tour');
          } else {
            showToast('Torneo no encontrado');
          }
        })
        .catch((err) => {
          console.warn('Error fetching shared tournament:', err);
        });
    }
  }, [showToast]);

  // Initialize Auth on mount and listen for real-time auth changes (like email verification)
  useEffect(() => {
    async function syncSession(session: any) {
      const urlParams = new URLSearchParams(window.location.search);
      const hasSharedLink = Boolean(urlParams.get('t'));
      const joinParam = urlParams.get('join');
      if (joinParam) {
        setPendingJoinCode(joinParam);
      }

      if (session && session.user) {
        setUserId(session.user.id);
        setEmail(session.user.email || '');

        try {
          const profile = await authService.getProfile(session.user.id);
          if (profile?.is_blocked) {
            showToast('Tu cuenta ha sido bloqueada por el administrador.');
            await authService.signOut();
            setUserId(null);
            setUserNick('');
            setScreen('auth');
            return;
          }
          const candidateNick = profile?.nickname || session.user.user_metadata?.nickname;
          const onAuthScreen =
            screenRef.current === 'auth' ||
            screenRef.current === 'signup' ||
            screenRef.current === 'nickname';
          if (candidateNick) {
            setUserNick(candidateNick);
            if (!hasSharedLink && onAuthScreen) {
              if (joinParam || pendingJoinCode) {
                setScreen('join');
              } else {
                setScreen('dash');
              }
            }
          } else {
            setUserNick('');
            if (!hasSharedLink) setScreen('nickname');
          }
        } catch (e) {
          console.warn('Profile fetch error:', e);
          const metaNick = session.user.user_metadata?.nickname;
          const onAuthScreen =
            screenRef.current === 'auth' ||
            screenRef.current === 'signup' ||
            screenRef.current === 'nickname';
          if (metaNick) {
            setUserNick(metaNick);
            if (!hasSharedLink && onAuthScreen) {
              if (joinParam || pendingJoinCode) {
                setScreen('join');
              } else {
                setScreen('dash');
              }
            }
          } else {
            setUserNick('');
            if (!hasSharedLink) setScreen('nickname');
          }
        }

        // Fetch DB tournaments
        if (session.user.id !== '00000000-0000-4000-a000-000000000001') {
          try {
            const dbTours = await tournamentService.fetchUserTournaments(session.user.id);
            if (Array.isArray(dbTours)) {
              setData((prev) => {
                const activeOpenId = openTourIdRef.current;
                const openLocal = activeOpenId
                  ? prev.tours.find((t) => t.id === activeOpenId)
                  : undefined;
                const merged =
                  openLocal && !dbTours.some((t) => t.id === openLocal.id)
                    ? [openLocal, ...dbTours]
                    : dbTours;
                return { ...prev, tours: merged };
              });
            }
          } catch (e) {
            console.warn('DB tournaments fetch on init:', e);
          }
        }
      } else {
        setUserId(null);
        setUserNick('');
        if (!hasSharedLink) {
          setScreen('auth');
        }
      }
    }

    authService.getCurrentSession().then(syncSession).catch(console.warn);

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return;
      syncSession(session);
    });

    return () => {
      authListener?.subscription.unsubscribe();
    };
  }, []);

  // Save to localStorage fallback
  useEffect(() => {
    saveStoredData(userNick || null, data.tours, lang);
  }, [data.tours, userNick, lang]);

  // Auth Handlers
  const handleLoginSuccess = async (userEmail: string, newUserId?: string) => {
    setEmail(userEmail);

    try {
      const session = await authService.getCurrentSession();
      const uid = newUserId || session?.user?.id;
      if (uid) {
        setUserId(uid);
        const profile = await authService.getProfile(uid);
        const candidateNick = profile?.nickname || session?.user?.user_metadata?.nickname;
        if (candidateNick) {
          setUserNick(candidateNick);
          setScreen('dash');
        } else {
          setScreen('nickname');
        }
        await refreshTournaments(uid);
        return;
      }
    } catch (err) {
      console.warn('Login session check:', err);
    }

    if (userNick) {
      setScreen('dash');
    } else {
      setScreen('nickname');
    }
  };

  const handleSignupSuccess = async (userEmail: string, newUserId?: string) => {
    setEmail(userEmail);
    try {
      const uid = newUserId || (await authService.getCurrentSession())?.user?.id;
      if (uid) {
        setUserId(uid);
      }
    } catch (e) {
      console.warn('Signup check:', e);
    }
    setScreen('nickname');
  };

  const handleConfirmNick = async (nick: string) => {
    const cleanNick = nick.trim();
    setUserNick(cleanNick);

    const uid = userId || (await authService.getCurrentSession())?.user?.id;
    if (uid) {
      setUserId(uid);
      try {
        await authService.updateNickname(uid, cleanNick);
      } catch (err) {
        console.warn('Could not update nickname in DB:', err);
      }
    }

    const updatedTours = claimOwner(cleanNick, data.tours);
    setData((prev) => ({
      ...prev,
      ownerNick: cleanNick,
      tours: updatedTours
    }));
    setScreen('dash');
    showToast(`${L.hello} ${cleanNick}`);
    refreshTournaments();
  };

  // Tournament Update Handlers
  const handleUpdateTournament = (updated: Tournament) => {
    setData((prev) => ({
      ...prev,
      tours: prev.tours.map((t) => (t.id === updated.id ? updated : t))
    }));
    if (guestTour?.id === updated.id) {
      setGuestTour(updated);
    }
  };

  const handleCreatedTournament = async (newTour: Tournament, formState?: FormState) => {
    let dbFailed = false;
    let dbErrorMsg = '';
    if (userId && userId !== '00000000-0000-4000-a000-000000000001' && formState) {
      try {
        const res = await tournamentService.createTournament(formState);
        if (res && res.id) {
          const createdOptimistic: Tournament = {
            ...newTour,
            id: res.id,
            createdBy: userId,
            members: newTour.members.map((m) => ({
              ...m,
              profileId: m.profileId || userId
            }))
          };
          setData((prev) => ({
            ...prev,
            tours: [createdOptimistic, ...prev.tours.filter((t) => t.id !== res.id)]
          }));
          openTourIdRef.current = res.id;
          setOpenTourId(res.id);
          setScreen('tour');
          showToast(formState.mode === 'offline' ? 'Torneo presencial creado con éxito' : L.tCopied);
          // Hydrate from DB in background without losing the just-created tournament
          refreshTournaments(userId);
          return;
        }
      } catch (err: any) {
        console.error('Create tournament in DB failed, using local fallback:', err);
        dbFailed = true;
        dbErrorMsg = err?.message || '';
      }
    }

    // Local fallback with profileId attached
    const localTourWithProfile: Tournament = {
      ...newTour,
      createdBy: userId || undefined,
      members: newTour.members.map((m) => ({
        ...m,
        profileId: m.profileId || userId || undefined
      }))
    };

    setData((prev) => ({
      ...prev,
      tours: [localTourWithProfile, ...prev.tours]
    }));
    setOpenTourId(newTour.id);
    setScreen('tour');
    showToast(
      dbFailed
        ? `Error al guardar en el servidor${dbErrorMsg ? `: ${dbErrorMsg}` : '. Guardado solo localmente.'}`
        : newTour.mode === 'offline'
        ? 'Torneo presencial creado con éxito'
        : L.tCopied
    );
  };

  const handleJoinTournament = async (tournamentId: string, teamName?: string) => {
    const cleanId = tournamentId.trim().toUpperCase();

    if (!userId) {
      setPendingJoinCode(cleanId);
      setScreen('auth');
      showToast('Inicia sesión o regístrate para unirte a este torneo.');
      return;
    }

    try {
      const res = await tournamentService.joinTournament(cleanId, teamName);
      const resolvedId = res?.tournamentId || cleanId;
      await refreshTournaments(userId);

      // Ensure the tournament is loaded in data.tours
      const exists = data.tours.some((t) => t.id.toUpperCase() === resolvedId.toUpperCase());
      if (!exists) {
        const fetched = await tournamentService.fetchPublicTournament(resolvedId);
        if (fetched) {
          setData((prev) => ({
            ...prev,
            tours: [fetched, ...prev.tours.filter((t) => t.id.toUpperCase() !== fetched.id.toUpperCase())]
          }));
        }
      }

      setOpenTourId(resolvedId);
      setScreen('tour');
      showToast(res?.already_member ? 'Ya eres participante de este torneo' : `${L.tJoined} ${resolvedId}`);
      return;
    } catch (err: any) {
      console.error('Join tournament DB call error:', err);
      const msg = (err?.message || '').toLowerCase();
      if (msg.includes('tournament_full')) {
        showToast('El torneo ya está completo.');
        return;
      }
      if (msg.includes('tournament_not_found')) {
        showToast(L.tCheckId);
        return;
      }
      if (msg.includes('not_authorized')) {
        setPendingJoinCode(cleanId);
        setScreen('auth');
        showToast('Debes iniciar sesión para unirte.');
        return;
      }

      // Check if it exists locally as fallback
      const localTarget = data.tours.find((t) => t.id.toUpperCase() === cleanId.toUpperCase());
      if (localTarget) {
        const already = localTarget.members.some(
          (m) =>
            (userId && m.profileId === userId) ||
            (userNick && m.nick.toLowerCase() === userNick.toLowerCase())
        );
        if (!already) {
          const updated: Tournament = {
            ...localTarget,
            members: [
              ...localTarget.members,
              { nick: userNick, role: 'jugador', paid: !localTarget.feeOn, profileId: userId, teamName }
            ]
          };
          handleUpdateTournament(updated);
          showToast(`${L.tJoined} ${localTarget.name}`);
        }
        setOpenTourId(localTarget.id);
        setScreen('tour');
        return;
      }

      showToast(err?.message ? `No se pudo unir: ${err.message}` : L.tCheckId);
    }
  };

  // Profile Handlers
  const handleUpdateNick = async (newNick: string) => {
    const oldNick = userNick;
    setUserNick(newNick);

    if (userId) {
      try {
        await authService.updateNickname(userId, newNick);
        await refreshTournaments();
      } catch (err) {
        console.warn('Could not update nickname in DB:', err);
      }
    }

    const updated = data.tours.map((t) => ({
      ...t,
      champ: t.champ === oldNick ? newNick : t.champ,
      members: t.members.map((m) => (m.nick === oldNick ? { ...m, nick: newNick } : m)),
      matches: t.matches.map((m) => ({
        ...m,
        a: m.a === oldNick ? newNick : m.a,
        b: m.b === oldNick ? newNick : m.b,
        bye: m.bye === oldNick ? newNick : m.bye
      })),
      groups: (t.groups || []).map((g) => ({
        ...g,
        nicks: g.nicks.map((n) => (n === oldNick ? newNick : n)),
        matches: g.matches.map((m) => ({
          ...m,
          a: m.a === oldNick ? newNick : m.a,
          b: m.b === oldNick ? newNick : m.b,
          bye: m.bye === oldNick ? newNick : m.bye
        }))
      })),
      rounds: (t.rounds || []).map((r) => ({
        ...r,
        matches: r.matches.map((m) => ({
          ...m,
          a: m.a === oldNick ? newNick : m.a,
          b: m.b === oldNick ? newNick : m.b
        }))
      }))
    }));

    setData((prev) => ({
      ...prev,
      ownerNick: newNick,
      tours: updated
    }));
    showToast(L.tNickSaved);
  };

  const handleToggleLang = async () => {
    const nextLang = lang === 'es' ? 'en' : 'es';
    setLang(nextLang);
    if (userId) {
      try {
        await authService.updateLocale(userId, nextLang);
      } catch (e) {
        console.warn('Could not save locale to DB:', e);
      }
    }
  };

  const handleLogout = async () => {
    try {
      await authService.signOut();
    } catch (e) {
      console.warn('Signout error:', e);
    }
    setUserId(null);
    setEmail('');
    setUserNick('');
    setData((prev) => ({
      ...prev,
      ownerNick: null,
      tours: []
    }));
    setScreen('auth');
  };

  const handleResetDemo = () => {
    const fresh = resetStorage();
    setData(fresh);
    setUserNick('');
    setScreen('auth');
    showToast(L.tDemoReset);
  };

  const currentTour =
    data.tours.find((t) => t.id === openTourId) ||
    (guestTour?.id === openTourId ? guestTour : null);

  const isMemberOfCurrentTour = currentTour
    ? currentTour.members.some(
        (m) =>
          (userId && m.profileId === userId) ||
          (userNick && m.nick.toLowerCase() === userNick.toLowerCase())
      )
    : false;

  const isGuestMode = !isMemberOfCurrentTour;
  const isAuthScreen = screen === 'auth' || screen === 'signup' || screen === 'nickname';

  return (
    <div
      style={{
        width: '100%',
        maxWidth: isTablet ? '1440px' : '100%',
        height: '100dvh',
        margin: '0 auto',
        background: 'var(--color-bg)',
        borderLeft: isTablet ? '2px solid var(--color-divider)' : 'none',
        borderRight: isTablet ? '2px solid var(--color-divider)' : 'none',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        boxSizing: 'border-box',
        overflow: 'hidden'
      }}
    >
      {/* Top Nav for Desktop and iPad */}
      {isTablet && !isAuthScreen && userId && (
        <TopNav
          currentScreen={screen}
          onNavigate={(s) => {
            setScreen(s);
            if (s !== 'tour') setOpenTourId(null);
          }}
          onOpenCreate={() => setScreen('create')}
          onOpenJoin={() => setScreen('join')}
          nick={userNick}
          email={email}
          L={L}
        />
      )}

      {/* Screen Routing */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        {screen === 'auth' && (
          <LoginView
            onLoginSuccess={handleLoginSuccess}
            onGoSignup={() => setScreen('signup')}
            lang={lang}
            onSetLang={setLang}
            L={L}
            isTablet={isTablet}
          />
        )}

        {screen === 'signup' && (
          <SignupView
            onSignupSuccess={handleSignupSuccess}
            onGoAuth={() => setScreen('auth')}
            lang={lang}
            onSetLang={setLang}
            L={L}
            isTablet={isTablet}
          />
        )}

        {screen === 'nickname' && (
          <NicknameView
            initialNick={userNick}
            onConfirm={handleConfirmNick}
            L={L}
          />
        )}

        {screen === 'dash' && (
          <DashboardView
            tournaments={data.tours}
            nick={userNick}
            userId={userId}
            onOpenTournament={(id) => {
              setOpenTourId(id);
              setScreen('tour');
            }}
            onGoCreate={() => setScreen('create')}
            onGoJoin={() => setScreen('join')}
            L={L}
            isTablet={isTablet}
          />
        )}

        {screen === 'create' && (
          <CreateTournamentWizard
            userNick={userNick}
            onCancel={() => setScreen('dash')}
            onCreated={(newTour, formState) => handleCreatedTournament(newTour, formState)}
            L={L}
            isTablet={isTablet}
          />
        )}

        {screen === 'join' && (
          <JoinTournamentView
            tournaments={data.tours}
            userNick={userNick}
            userId={userId}
            onJoin={(tourId, team) => {
              setPendingJoinCode(null);
              window.history.replaceState({}, '', window.location.pathname);
              handleJoinTournament(tourId, team);
            }}
            onCancel={() => {
              setPendingJoinCode(null);
              window.history.replaceState({}, '', window.location.pathname);
              setScreen('dash');
            }}
            L={L}
            isTablet={isTablet}
            initialCode={pendingJoinCode || undefined}
          />
        )}

        {screen === 'tour' && currentTour && (
          <TournamentDetailView
            tournament={currentTour}
            userNick={userNick}
            userId={userId}
            onUpdateTournament={handleUpdateTournament}
            onBack={() => {
              if (!userId) {
                setScreen('auth');
              } else {
                setScreen('dash');
              }
              setOpenTourId(null);
            }}
            onShowToast={showToast}
            L={L}
            isTablet={isTablet}
            isTestUser={email?.trim().toLowerCase() === 'test@broscup.com'}
            isGuestMode={isGuestMode}
            onGoAuth={() => setScreen('auth')}
          />
        )}

        {screen === 'admin-all' && (
          <AdminAllTournamentsView
            onSelectTournament={async (tourId) => {
              let target = data.tours.find((t) => t.id === tourId);
              if (!target) {
                const fetched = await tournamentService.fetchPublicTournament(tourId);
                if (fetched) {
                  setData((prev) => ({ ...prev, tours: [fetched, ...prev.tours] }));
                  target = fetched;
                }
              }
              if (target) {
                setOpenTourId(target.id);
                setScreen('tour');
              } else {
                showToast('No se pudo abrir el torneo');
              }
            }}
            onBack={() => setScreen('dash')}
            isTablet={isTablet}
            L={L}
            onShowToast={showToast}
          />
        )}

        {screen === 'history' && (
          <HistoryView
            tournaments={data.tours}
            userNick={userNick}
            userId={userId}
            onShowToast={showToast}
            L={L}
            isTablet={isTablet}
          />
        )}

        {screen === 'profile' && (
          <ProfileView
            userNick={userNick}
            email={email}
            lang={lang}
            onUpdateNick={handleUpdateNick}
            onToggleLang={handleToggleLang}
            onLogout={handleLogout}
            onResetDemo={handleResetDemo}
            onShowToast={showToast}
            L={L}
            isTablet={isTablet}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      {!isTablet && !isAuthScreen && userId && (
        <BottomNav
          currentScreen={screen}
          onNavigate={(s) => {
            setScreen(s);
            if (s !== 'tour') setOpenTourId(null);
          }}
          email={email}
          L={L}
        />
      )}

      {/* Floating Toast Notification */}
      <Toast message={toast} />
    </div>
  );
};
