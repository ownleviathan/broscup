import React, { useState } from 'react';
import {
  Tournament,
  TournamentTab,
  Match,
  Member,
  StringsDict
} from '../../types/tournament';
import {
  typeLabel,
  standings,
  rrMatches,
  bracket,
  propagate,
  winnerOf
} from '../../utils/tournamentEngine';
import { tournamentService } from '../../services/tournamentService';
import { StandingsTab } from './StandingsTab';
import { FixturesTab } from './FixturesTab';
import { BracketTab } from './BracketTab';
import { GroupsTab } from './GroupsTab';
import { PeopleTab } from './PeopleTab';
import { ScoreModal } from './ScoreModal';
import { AdminSheet, SheetMode } from './AdminSheet';
import { AddPlayerModal } from './AddPlayerModal';
import { InvitePlayersModal } from './InvitePlayersModal';
import { ArrowLeft, Settings, Users, UserPlus, Trophy, BarChart3, Layers, Share2, Copy, Eye, Play, Plus, Minus } from 'lucide-react';

interface TournamentDetailViewProps {
  tournament: Tournament;
  userNick: string;
  userId?: string | null;
  onUpdateTournament: (updated: Tournament) => void;
  onBack: () => void;
  onShowToast: (msg: string) => void;
  L: StringsDict;
  isTablet: boolean;
  isTestUser?: boolean;
  isGuestMode?: boolean;
  onGoAuth?: () => void;
}

export const TournamentDetailView: React.FC<TournamentDetailViewProps> = ({
  tournament,
  userNick,
  userId,
  onUpdateTournament,
  onBack,
  onShowToast,
  L,
  isTablet,
  isTestUser = false,
  isGuestMode = false,
  onGoAuth
}) => {
  const [activeTab, setActiveTab] = useState<TournamentTab>('tabla');
  const [editingMatch, setEditingMatch] = useState<Match | null>(null);
  const [sheetMode, setSheetMode] = useState<SheetMode | null>(null);
  const [targetMember, setTargetMember] = useState<Member | null>(null);
  const [showAddPlayerModal, setShowAddPlayerModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);

  const myMember = isGuestMode
    ? undefined
    : tournament.members.find(
        (p) =>
          (userId && p.profileId && p.profileId === userId) ||
          (userNick && p.nick && p.nick.toLowerCase() === userNick.toLowerCase())
      );
  const myRole = myMember?.role || 'jugador';
  const isCreator = Boolean(
    (userId && tournament.createdBy && tournament.createdBy === userId) ||
    (userId && tournament.members.some((m) => m.role === 'admin' && m.profileId === userId)) ||
    (userNick && tournament.members.some((m) => m.role === 'admin' && m.nick.toLowerCase() === userNick.toLowerCase()))
  );
  const isAdmin = isGuestMode ? isTestUser : (myRole === 'admin' || isCreator || isTestUser);
  const canManage = isGuestMode ? isTestUser : (isAdmin || myRole === 'ayudante');

  const isLeague = tournament.type === 'liga';
  const isLeagueStarted = isLeague
    ? (tournament.started !== undefined
        ? tournament.started
        : (tournament.matches.length > 0 && tournament.matches.some((m) => m.played)))
    : true;
  const isLeagueNotStarted = isLeague && !isLeagueStarted;
  const isWaiting = tournament.members.length < tournament.teams && !tournament.closed;

  // Tabs based on tournament type
  const tabDefs: { key: TournamentTab; label: string }[] = [];
  if (tournament.type === 'liga') {
    tabDefs.push({ key: 'tabla', label: L.tabTable });
    tabDefs.push({ key: 'partidos', label: L.tabMatches });
    if ((tournament.rounds || []).length > 0) {
      tabDefs.push({ key: 'bracket', label: L.tabBracket });
    }
    tabDefs.push({ key: 'gente', label: L.tabPeople });
  } else if (tournament.type === 'copa') {
    tabDefs.push({ key: 'bracket', label: L.tabBracket });
    tabDefs.push({ key: 'gente', label: L.tabPeople });
  } else {
    // Grupos
    tabDefs.push({ key: 'tabla', label: L.tabGroups });
    tabDefs.push({ key: 'partidos', label: L.tabMatches });
    tabDefs.push({ key: 'bracket', label: L.tabBracket });
    tabDefs.push({ key: 'gente', label: L.tabPeople });
  }

  // Simulation handler (fills remaining player slots and builds calendar)
  const handleSimulate = async () => {
    try {
      await tournamentService.simulateRemainingMembers(tournament.id);
      onShowToast(L.tFull);
      const freshTours = await tournamentService.fetchUserTournaments();
      const fresh = freshTours.find((t) => t.id === tournament.id);
      if (fresh) {
        onUpdateTournament(fresh);
        return;
      }
    } catch (err) {
      console.warn('DB simulate failed, using local fallback:', err);
    }

    const pool = [
      'sara.gg', 'mrpato', 'jandro', 'kiki_22', 'tono', 'valen',
      'rmz', 'lolo', 'bruno', 'ceci', 'fer', 'moni', 'zeta__',
      'gigi', 'pau.rl', 'tincho', 'marukk'
    ];

    const updated = { ...tournament };
    const needed = updated.teams - updated.members.length;
    const available = pool.filter((n) => !updated.members.some((m) => m.nick === n));
    const extraMembers: Member[] = available.slice(0, needed).map((n) => ({
      nick: n,
      role: 'jugador',
      paid: !updated.feeOn
    }));

    updated.members = [...updated.members, ...extraMembers];
    const allNicks = updated.members.map((m) => m.nick);

    if (updated.type === 'copa') {
      updated.rounds = bracket(allNicks, L, { legs: updated.legs, semiLegs: updated.semiLegs, finalLegs: updated.finalLegs });
      updated.matches = [];
    } else if (updated.type === 'liga') {
      updated.started = false;
      updated.matches = [];
      updated.rounds = [];
    } else {
      // Grupos
      const numGroups = allNicks.length % 4 === 0 ? allNicks.length / 4 : 2;
      const perGroup = Math.ceil(allNicks.length / numGroups);
      updated.groups = [];

      for (let i = 0; i < allNicks.length; i += perGroup) {
        const letter = String.fromCharCode(65 + updated.groups.length);
        const gNicks = allNicks.slice(i, i + perGroup);
        updated.groups.push({
          name: `${L.group} ${letter}`,
          letter,
          nicks: gNicks,
          matches: rrMatches(gNicks, updated.groupLegs || 1).map((m) => ({ ...m, id: letter + m.id }))
        });
      }
      updated.matches = updated.groups.flatMap((g) => g.matches);
      const letters = updated.groups.map((g) => g.letter);
      const seeds: string[] = [];
      letters.forEach((l, idx) => {
        seeds.push(`1º ${l}`, `2º ${letters[(idx + 1) % letters.length]}`);
      });
      updated.rounds = bracket(seeds, L, { legs: updated.legs, semiLegs: updated.semiLegs, finalLegs: updated.finalLegs });
    }

    onUpdateTournament(updated);
    onShowToast(updated.type === 'liga' ? L.readyToStartLeague : L.tFull);
  };

  // Add player (by identifier for online, or nickname for offline)
  const handleAddPlayer = async (identifier: string, teamName?: string) => {
    if (tournament.mode === 'offline') {
      try {
        const res = await tournamentService.addOfflineMember(tournament.id, identifier, teamName);
        const freshTours = await tournamentService.fetchUserTournaments();
        const fresh = freshTours.find((t) => t.id === tournament.id);
        if (fresh) {
          onUpdateTournament(fresh);
        }
        onShowToast(res.full ? '¡Torneo completo! Fixture generado.' : `Jugador "${identifier}" agregado.`);
        return;
      } catch (err: any) {
        console.warn('DB addOfflineMember failed, using local fallback:', err);
        // Local fallback for offline mode
        const newMember: Member = {
          nick: identifier,
          role: 'jugador',
          paid: true,
          teamName: teamName || undefined
        };
        const updated: Tournament = {
          ...tournament,
          members: [...tournament.members, newMember]
        };
        if (updated.members.length === updated.teams) {
          const allNicks = updated.members.map((m) => m.nick);
          if (updated.type === 'copa') {
            updated.rounds = bracket(allNicks, L, { legs: updated.legs, semiLegs: updated.semiLegs, finalLegs: updated.finalLegs });
            updated.matches = [];
          } else if (updated.type === 'liga') {
            updated.started = false;
            updated.matches = [];
            updated.rounds = [];
          } else {
            const numGroups = allNicks.length % 4 === 0 ? allNicks.length / 4 : 2;
            const perGroup = Math.ceil(allNicks.length / numGroups);
            updated.groups = [];
            for (let i = 0; i < allNicks.length; i += perGroup) {
              const letter = String.fromCharCode(65 + updated.groups.length);
              const gNicks = allNicks.slice(i, i + perGroup);
              updated.groups.push({
                name: `${L.group} ${letter}`,
                letter,
                nicks: gNicks,
                matches: rrMatches(gNicks, updated.groupLegs || 1).map((m) => ({ ...m, id: letter + m.id }))
              });
            }
            updated.matches = updated.groups.flatMap((g) => g.matches);
            const letters = updated.groups.map((g) => g.letter);
            const seeds: string[] = [];
            letters.forEach((l, idx) => {
              seeds.push(`1º ${l}`, `2º ${letters[(idx + 1) % letters.length]}`);
            });
            updated.rounds = bracket(seeds, L, { legs: updated.legs, semiLegs: updated.semiLegs, finalLegs: updated.finalLegs });
          }
          onUpdateTournament(updated);
          onShowToast(updated.type === 'liga' ? L.readyToStartLeague : '¡Torneo completo! Fixture generado.');
        } else {
          onUpdateTournament(updated);
          onShowToast(`Jugador "${identifier}" agregado.`);
        }
        return;
      }
    }

    // Online mode: Add player by registered email or nickname
    try {
      const res = await tournamentService.addPlayerByIdentifier(tournament.id, identifier, teamName);
      let fresh: Tournament | undefined;
      try {
        const freshTours = await tournamentService.fetchUserTournaments();
        fresh = freshTours.find((t) => t.id === tournament.id);
      } catch (fetchErr) {
        console.warn('Could not fetch user tournaments:', fetchErr);
      }
      if (!fresh) {
        fresh = (await tournamentService.fetchPublicTournament(tournament.id)) || undefined;
      }
      if (fresh) {
        onUpdateTournament(fresh);
      } else {
        const newMember: Member = {
          nick: res.nickname || identifier,
          role: 'jugador',
          paid: !tournament.feeOn,
          profileId: res.profileId,
          teamName: teamName || undefined
        };
        onUpdateTournament({
          ...tournament,
          members: [...tournament.members, newMember]
        });
      }
      onShowToast(res.full ? '¡Torneo completo! Fixture generado.' : `Jugador "${res.nickname}" inscrito en el torneo.`);
    } catch (err: any) {
      console.error('Error adding player by identifier:', err);
      throw err;
    }
  };

  // Adjust league teams count (slots) before start
  const handleAdjustTeams = (delta: number) => {
    if (tournament.type !== 'liga' || isLeagueStarted) return;
    const currentTeams = Number(tournament.teams) || 4;
    const newTeams = currentTeams + delta;
    const minAllowed = Math.max(2, tournament.members.length);
    const maxAllowed = 20;

    if (newTeams < minAllowed) {
      onShowToast(L.slotsMinAlert);
      return;
    }
    if (newTeams > maxAllowed) {
      return;
    }

    const updated: Tournament = {
      ...tournament,
      teams: newTeams,
      started: false
    };
    onUpdateTournament(updated);
    onShowToast(`${L.adjustSlots}: ${newTeams}`);
  };

  // Start league: generate matches and allow scoring
  const handleStartLeague = () => {
    if (tournament.type !== 'liga') return;
    if (tournament.members.length !== tournament.teams) {
      const missing = tournament.teams - tournament.members.length;
      onShowToast(L.missingPlayersToStart.replace('{count}', String(missing)));
      return;
    }
    const allNicks = tournament.members.map((m) => m.nick);
    const updated: Tournament = {
      ...tournament,
      started: true,
      matches: rrMatches(allNicks, tournament.legs || 1),
      rounds: []
    };
    onUpdateTournament(updated);
    onShowToast(L.leagueStartedSuccess);
  };

  // Start play-off for finished league
  const handleStartPlayoff = async () => {
    try {
      await tournamentService.startPlayoff(tournament.id);
      const freshTours = await tournamentService.fetchUserTournaments();
      const fresh = freshTours.find((t) => t.id === tournament.id);
      if (fresh) {
        onUpdateTournament(fresh);
        setActiveTab('bracket');
        onShowToast(L.tPlayoff);
        return;
      }
    } catch (err) {
      console.warn('DB startPlayoff call failed, using local fallback:', err);
    }

    const st = standings(tournament.members, tournament.matches);
    const n = tournament.finals === 'top2' ? 2 : Math.min(4, st.length);
    const seeds = n === 2 ? [st[0].nick, st[1].nick] : [st[0].nick, st[3].nick, st[1].nick, st[2].nick];

    const built = bracket(seeds, L);
    const configuredRounds = built.map((r, i) => {
      const isFinal = i === built.length - 1;
      const two = isFinal ? Number(tournament.finalLegs) === 2 : Number(tournament.semiLegs) === 2;
      return {
        ...r,
        name: two ? `${r.name} · ${L.fl2}` : r.name,
        matches: r.matches.map((m) => ({ ...m, legs: two ? 2 : 1 }))
      };
    });

    const updated: Tournament = {
      ...tournament,
      rounds: configuredRounds
    };

    onUpdateTournament(updated);
    setActiveTab('bracket');
    onShowToast(L.tPlayoff);
  };

  // Save score handler
  const handleSaveScore = (scores: {
    sa: number;
    sb: number;
    s2a?: number;
    s2b?: number;
    penaltyWinner?: 'a' | 'b' | null;
  }) => {
    if (!editingMatch) return;

    const isTwoLegs = Number(editingMatch.legs) === 2;
    const isLeg2Done = scores.s2a != null && scores.s2b != null;
    const isFullyPlayed = isTwoLegs ? isLeg2Done : true;

    const updated = { ...tournament };
    const applyScore = (m: Match) => ({
      ...m,
      sa: scores.sa,
      sb: scores.sb,
      s2a: scores.s2a ?? null,
      s2b: scores.s2b ?? null,
      penaltyWinner: scores.penaltyWinner ?? null,
      played: isFullyPlayed
    });

    // 1. Update in matches
    updated.matches = updated.matches.map((m) => (m.id === editingMatch.id ? applyScore(m) : m));

    // 2. Update in groups if exists
    if (updated.groups && updated.groups.length) {
      updated.groups = updated.groups.map((g) => ({
        ...g,
        matches: g.matches.map((m) => (m.id === editingMatch.id ? applyScore(m) : m))
      }));

      // Check if group stage finished to update seeds in knockout
      const qual: Record<string, string> = {};
      updated.groups.forEach((g) => {
        if (g.matches.filter((m) => m.a && m.b).every((m) => m.played)) {
          const st = standings(
            g.nicks.map((n) => ({ nick: n })),
            g.matches
          );
          if (st[0]) qual[`1º ${g.letter}`] = st[0].nick;
          if (st[1]) qual[`2º ${g.letter}`] = st[1].nick;
        }
      });

      if (updated.rounds) {
        updated.rounds = updated.rounds.map((r) => ({
          ...r,
          matches: r.matches.map((m) => ({
            ...m,
            a: qual[m.a] || m.a,
            b: qual[m.b] || m.b
          }))
        }));
      }
    }

    // 3. Update in rounds if exists
    if (updated.rounds && updated.rounds.length) {
      updated.rounds = updated.rounds.map((r) => ({
        ...r,
        matches: r.matches.map((m) => (m.id === editingMatch.id ? applyScore(m) : m))
      }));
      propagate(updated.rounds, L);
    }

    onUpdateTournament(updated);
    setEditingMatch(null);
    onShowToast(isFullyPlayed ? L.tScoreSaved : 'Partido de Ida guardado.');

    // Also persist to Supabase if connected
    tournamentService
      .saveMatchScore(
        editingMatch.id,
        scores.sa,
        scores.sb,
        scores.s2a,
        scores.s2b,
        scores.penaltyWinner
      )
      .catch((err) => {
        console.warn('Could not save score in DB, kept local:', err);
      });
  };

  // Toggle paid status
  const handleTogglePaid = (nick: string) => {
    const updated: Tournament = {
      ...tournament,
      members: tournament.members.map((m) => (m.nick === nick ? { ...m, paid: !m.paid } : m))
    };
    onUpdateTournament(updated);

    const targetMember = tournament.members.find((m) => m.nick === nick);
    if (targetMember?.profileId) {
      tournamentService.togglePaid(tournament.id, targetMember.profileId).catch((err) => {
        console.warn('Could not toggle paid in DB:', err);
      });
    }
  };

  // Toggle helper role
  const handleToggleHelper = (nick: string) => {
    const updated: Tournament = {
      ...tournament,
      members: tournament.members.map((m) =>
        m.nick === nick ? { ...m, role: m.role === 'ayudante' ? 'jugador' : 'ayudante' } : m
      )
    };
    onUpdateTournament(updated);
    setSheetMode(null);
    onShowToast(L.tRoleSaved);

    const targetMember = tournament.members.find((m) => m.nick === nick);
    if (targetMember?.profileId) {
      tournamentService.toggleHelper(tournament.id, targetMember.profileId).catch((err) => {
        console.warn('Could not toggle helper in DB:', err);
      });
    }
  };

  // Remove member
  const handleRemoveMember = (nick: string) => {
    const updated: Tournament = {
      ...tournament,
      members: tournament.members.filter((m) => m.nick !== nick)
    };
    if (updated.type === 'liga' && !updated.started) {
      updated.matches = [];
    }
    onUpdateTournament(updated);
    setSheetMode(null);
    onShowToast(`${nick} ${L.tRemoved}`);

    const targetMember = tournament.members.find((m) => m.nick === nick);
    if (targetMember?.profileId) {
      tournamentService.removeMember(tournament.id, targetMember.profileId).catch((err) => {
        console.warn('Could not remove member in DB:', err);
      });
    }
  };

  // Rename tournament
  const handleRename = (newName: string) => {
    const updated: Tournament = {
      ...tournament,
      name: newName
    };
    onUpdateTournament(updated);
    setSheetMode(null);
    onShowToast(L.tRenamed);

    tournamentService.renameTournament(tournament.id, newName).catch((err) => {
      console.warn('Could not rename tournament in DB, kept local:', err);
    });
  };

  // Copy tournament ID
  const handleCopyId = () => {
    navigator.clipboard.writeText(tournament.id);
    setSheetMode(null);
    onShowToast(L.tCopied);
  };

  // Close tournament
  const handleCloseTournament = () => {
    const lastRound = tournament.rounds && tournament.rounds.length ? tournament.rounds[tournament.rounds.length - 1] : null;
    const lastMatch = lastRound?.matches[0];
    const champ =
      lastMatch && lastMatch.played
        ? winnerOf(lastMatch)
        : (standings(tournament.members, tournament.matches)[0] || { nick: '—' }).nick;

    const updated: Tournament = {
      ...tournament,
      closed: true,
      champ
    };
    onUpdateTournament(updated);
    setSheetMode(null);
    onShowToast(`${L.tClosed} ${champ}`);
    onBack();

    tournamentService.closeTournament(tournament.id).catch((err) => {
      console.warn('Could not close tournament in DB, kept local:', err);
    });
  };

  // Confirm leave
  const handleConfirmLeave = () => {
    const updated: Tournament = {
      ...tournament,
      members: tournament.members.filter((m) => m.nick !== userNick)
    };
    onUpdateTournament(updated);
    setSheetMode(null);
    onShowToast(L.tLeft);
    onBack();

    tournamentService.leaveTournament(tournament.id).catch((err) => {
      console.warn('Could not leave tournament in DB:', err);
    });
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Guest Mode Notice Banner */}
      {isGuestMode && (
        <div
          style={{
            background: 'linear-gradient(90deg, #1e3a8a 0%, #172554 100%)',
            color: '#fff',
            padding: '12px clamp(20px, 3vw, 56px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            borderBottom: '2px solid #3b82f6',
            zIndex: 40
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Eye size={18} style={{ color: '#60a5fa' }} />
            <span style={{ fontSize: '13px' }}>
              <strong>Modo Invitado:</strong> Estás viendo este torneo en modo de solo lectura.
            </span>
          </div>
          {onGoAuth && (
            <button
              className="btn btn-primary"
              style={{
                padding: '6px 14px',
                fontSize: '12px',
                minHeight: '32px',
                background: '#fff',
                color: '#1e3a8a',
                border: 'none',
                fontWeight: 800
              }}
              onClick={onGoAuth}
            >
              Iniciar Sesión / Registrarse
            </button>
          )}
        </div>
      )}

      {/* Top Header */}
      <div
        style={{
          borderBottom: '2px solid var(--color-divider)',
          padding: isTablet ? '26px clamp(24px, 4vw, 56px) 0' : '16px 20px 0',
          background: 'var(--color-bg)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <button
              className="btn btn-icon btn-secondary"
              style={{ borderColor: 'var(--color-divider)' }}
              onClick={onBack}
            >
              <ArrowLeft size={18} />
            </button>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  font: `800 ${isTablet ? '32px' : '20px'} var(--font-heading)`,
                  letterSpacing: '-.02em',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {tournament.name}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--color-neutral-700)',
                  fontFamily: 'var(--font-mono)',
                  marginTop: '2px'
                }}
              >
                {tournament.type === 'copa' ? <Trophy size={14} color="var(--color-accent)" /> : tournament.type === 'grupos' ? <Layers size={14} color="var(--color-accent)" /> : <BarChart3 size={14} color="var(--color-accent)" />}
                <span>
                  {tournament.game} · {typeLabel(tournament.type, L)}
                  {tournament.type === 'liga' && Number(tournament.legs) === 2 ? ` ${L.legs2.toLowerCase()}` : ''} ·{' '}
                  {tournament.id} {tournament.mode === 'offline' ? '· Presencial' : ''}
                </span>
              </div>
            </div>
          </div>

          {isAdmin && (
            <button
              className="btn btn-secondary btn-icon"
              style={{ borderColor: 'var(--color-divider)' }}
              onClick={() => setSheetMode('admin')}
            >
              <Settings size={18} />
            </button>
          )}
        </div>

        {/* Tab Navigation */}
        <div style={{ display: 'flex', gap: '20px', marginTop: '16px' }}>
          {tabDefs.map((t) => {
            const isActive = activeTab === t.key;
            return (
              <div
                key={t.key}
                style={{
                  cursor: 'pointer',
                  paddingBottom: '10px',
                  borderBottom: `3px solid ${isActive ? 'var(--color-accent)' : 'transparent'}`,
                  font: '800 13px var(--font-heading)',
                  letterSpacing: '.1em',
                  textTransform: 'uppercase',
                  color: isActive ? 'var(--color-accent)' : 'var(--color-neutral-600)',
                  transition: 'color 0.15s ease'
                }}
                onClick={() => setActiveTab(t.key)}
              >
                {t.label}
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Tab Content */}
      <div style={{ flex: 1, overflow: 'auto' }}>
        <div
          style={{
            maxWidth: isTablet ? '1280px' : '100%',
            margin: '0 auto',
            width: '100%',
            boxSizing: 'border-box',
            padding: isTablet ? '32px clamp(24px, 4vw, 56px) 48px' : '18px 20px 24px'
          }}
        >
          {/* Prominent Tournament Room Code Banner */}
          <div
            style={{
              background: 'var(--color-surface)',
              border: '2px solid var(--color-divider)',
              padding: isTablet ? '18px 24px' : '16px',
              marginBottom: '20px',
              display: 'flex',
              flexDirection: isTablet ? 'row' : 'column',
              alignItems: isTablet ? 'center' : 'stretch',
              justifyContent: 'space-between',
              gap: '16px',
              boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div
                style={{
                  width: '46px',
                  height: '46px',
                  background: 'var(--color-accent)',
                  color: 'var(--color-bg)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0
                }}
              >
                <Share2 size={22} />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '11px',
                    textTransform: 'uppercase',
                    letterSpacing: '.12em',
                    color: 'var(--color-neutral-600)',
                    fontWeight: 800
                  }}
                >
                  Código de Sala / Torneo
                </div>
                <div
                  style={{
                    fontFamily: 'monospace',
                    fontWeight: 900,
                    fontSize: isTablet ? '26px' : '20px',
                    letterSpacing: '.06em',
                    color: 'var(--color-text)',
                    lineHeight: 1.1,
                    marginTop: '2px'
                  }}
                >
                  {tournament.id}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                className="btn btn-secondary"
                style={{
                  gap: '8px',
                  paddingInline: '16px',
                  minHeight: '40px',
                  flex: isTablet ? 'initial' : 1,
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 800
                }}
                onClick={() => {
                  navigator.clipboard.writeText(tournament.id);
                  onShowToast(`Código copiado: ${tournament.id}`);
                }}
              >
                <Copy size={16} />
                <span>Copiar Código</span>
              </button>

              {tournament.mode !== 'offline' && canManage && (
                <button
                  className="btn btn-primary"
                  style={{
                    gap: '8px',
                    paddingInline: '16px',
                    minHeight: '40px',
                    flex: isTablet ? 'initial' : 1,
                    justifyContent: 'center',
                    fontSize: '12px',
                    fontWeight: 800
                  }}
                  onClick={() => setShowInviteModal(true)}
                >
                  <Share2 size={16} />
                  <span>Invitar Amigos</span>
                </button>
              )}

              <button
                className="btn btn-secondary"
                style={{
                  gap: '8px',
                  paddingInline: '16px',
                  minHeight: '40px',
                  flex: isTablet ? 'initial' : 1,
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 800
                }}
                onClick={() => {
                  const guestUrl = `${window.location.origin}${window.location.pathname}?t=${tournament.id}`;
                  navigator.clipboard.writeText(guestUrl);
                  onShowToast('Enlace de invitado copiado al portapapeles');
                }}
              >
                <Eye size={16} />
                <span>Enlace de Espectador</span>
              </button>
            </div>
          </div>

          {/* Pre-Liga Control & Status Card */}
          {isLeagueNotStarted && (
            <div
              style={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-divider)',
                borderLeft: '4px solid var(--color-accent)',
                padding: isTablet ? '20px 24px' : '16px',
                marginBottom: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
              }}
            >
              {/* Header row: title and status badge */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}
              >
                <div>
                  <div
                    style={{
                      font: '800 12px var(--font-heading)',
                      letterSpacing: '.14em',
                      textTransform: 'uppercase',
                      color: 'var(--color-accent)'
                    }}
                  >
                    Fase de Preparación de la Liga
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-neutral-600)', marginTop: '2px' }}>
                    {tournament.members.length === tournament.teams
                      ? L.readyToStartLeague
                      : L.missingPlayersToStart.replace(
                          '{count}',
                          String(tournament.teams - tournament.members.length)
                        )}
                  </div>
                </div>

                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    background:
                      tournament.members.length === tournament.teams
                        ? 'rgba(34, 197, 94, 0.15)'
                        : 'rgba(234, 179, 8, 0.15)',
                    color: tournament.members.length === tournament.teams ? '#15803d' : '#a16207',
                    fontFamily: 'var(--font-heading)',
                    fontWeight: 800,
                    fontSize: '12px',
                    borderRadius: '4px'
                  }}
                >
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background:
                        tournament.members.length === tournament.teams ? '#22c55e' : '#eab308'
                    }}
                  />
                  <span>
                    {tournament.members.length} / {tournament.teams} Participantes
                  </span>
                </div>
              </div>

              {/* Admin Participant Slots Adjustment & Start Button */}
              {isAdmin ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: isTablet ? 'row' : 'column',
                    alignItems: isTablet ? 'center' : 'stretch',
                    justifyContent: 'space-between',
                    gap: '16px',
                    paddingTop: '12px',
                    borderTop: '1px solid var(--color-divider)'
                  }}
                >
                  {/* Slot Stepper */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-neutral-800)' }}>
                      {L.adjustSlots}:
                    </span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-icon"
                        style={{ width: '36px', height: '36px', borderColor: 'var(--color-divider)' }}
                        disabled={tournament.teams <= Math.max(2, tournament.members.length)}
                        onClick={() => handleAdjustTeams(-1)}
                        title={
                          tournament.teams <= Math.max(2, tournament.members.length)
                            ? L.slotsMinAlert
                            : 'Reducir número de participantes'
                        }
                      >
                        <Minus size={15} />
                      </button>
                      <div
                        style={{
                          minWidth: '42px',
                          textAlign: 'center',
                          fontFamily: 'var(--font-heading)',
                          fontWeight: 900,
                          fontSize: '17px'
                        }}
                      >
                        {tournament.teams}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-icon"
                        style={{ width: '36px', height: '36px', borderColor: 'var(--color-divider)' }}
                        disabled={tournament.teams >= 20}
                        onClick={() => handleAdjustTeams(1)}
                        title="Aumentar número de participantes"
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--color-neutral-600)' }}>
                      (Mín. {Math.max(2, tournament.members.length)})
                    </span>
                  </div>

                  {/* Start Liga Button */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{
                        gap: '8px',
                        minHeight: '42px',
                        paddingInline: '22px',
                        fontWeight: 900,
                        fontSize: '14px',
                        letterSpacing: '.03em',
                        opacity: tournament.members.length === tournament.teams ? 1 : 0.45,
                        cursor:
                          tournament.members.length === tournament.teams
                            ? 'pointer'
                            : 'not-allowed',
                        boxShadow:
                          tournament.members.length === tournament.teams
                            ? '0 4px 12px rgba(0,0,0,0.12)'
                            : 'none'
                      }}
                      disabled={tournament.members.length !== tournament.teams}
                      onClick={handleStartLeague}
                      title={
                        tournament.members.length !== tournament.teams
                          ? L.missingPlayersToStart.replace(
                              '{count}',
                              String(tournament.teams - tournament.members.length)
                            )
                          : L.readyToStartLeague
                      }
                    >
                      <Play size={16} fill="currentColor" />
                      <span>{L.startLeague}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: '13px', color: 'var(--color-neutral-700)', lineHeight: 1.45 }}>
                  {tournament.members.length === tournament.teams
                    ? 'Todos los cupos están cubiertos. Esperando a que el creador inicie la liga para comenzar los partidos.'
                    : 'Esperando a que se completen los cupos para que el creador pueda iniciar la liga.'}
                </div>
              )}

              {/* Secondary buttons for adding/inviting players */}
              {tournament.members.length < tournament.teams && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '4px' }}>
                  {canManage && (
                    <button
                      className="btn btn-secondary"
                      style={{ gap: '8px', minHeight: '36px', paddingInline: '14px', fontSize: '12px', fontWeight: 700 }}
                      onClick={() => setShowAddPlayerModal(true)}
                    >
                      <UserPlus size={15} />
                      <span>Agregar jugador</span>
                    </button>
                  )}
                  {tournament.mode !== 'offline' && canManage && (
                    <button
                      className="btn btn-secondary"
                      style={{ gap: '8px', minHeight: '36px', paddingInline: '14px', fontSize: '12px', fontWeight: 700 }}
                      onClick={() => setShowInviteModal(true)}
                    >
                      <Share2 size={15} />
                      <span>Invitar Amigos</span>
                    </button>
                  )}
                  {isTestUser && (
                    <button
                      className="btn btn-secondary"
                      style={{ gap: '8px', minHeight: '36px', paddingInline: '14px', fontSize: '12px', fontWeight: 700 }}
                      onClick={handleSimulate}
                    >
                      <Users size={15} />
                      <span>{L.simulate}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Waiting for players registration banner */}
          {!isLeague && isWaiting && (
            <div
              style={{
                background: 'var(--color-surface)',
                border: '1px solid var(--color-divider)',
                borderLeft: '4px solid var(--color-accent-2)',
                padding: '16px 20px',
                marginBottom: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div
                  style={{
                    font: '800 12px var(--font-heading)',
                    letterSpacing: '.14em',
                    textTransform: 'uppercase',
                    color: 'var(--color-accent-2-700)'
                  }}
                >
                  {L.openReg}
                </div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-neutral-700)' }}>
                  {tournament.members.length} {L.ofWord} {tournament.teams}
                </div>
              </div>
              <div style={{ fontSize: '13px', color: 'var(--color-neutral-700)', lineHeight: 1.45 }}>
                {tournament.mode === 'offline'
                  ? 'Torneo presencial: Agrega a los participantes que van a jugar en esta consola.'
                  : L.waitSub}
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                {canManage && (
                  <button
                    className="btn btn-primary"
                    style={{ alignSelf: 'flex-start', gap: '8px', minHeight: '38px', paddingInline: '16px' }}
                    onClick={() => setShowAddPlayerModal(true)}
                  >
                    <UserPlus size={16} />
                    <span>Agregar jugador</span>
                  </button>
                )}
                {tournament.mode !== 'offline' && canManage && (
                  <button
                    className="btn btn-secondary"
                    style={{ alignSelf: 'flex-start', gap: '8px', minHeight: '38px', paddingInline: '16px' }}
                    onClick={() => setShowInviteModal(true)}
                  >
                    <Share2 size={16} />
                    <span>Invitar Amigos</span>
                  </button>
                )}
                {isTestUser && (
                  <button
                    className="btn btn-secondary"
                    style={{ alignSelf: 'flex-start', gap: '8px', minHeight: '38px', paddingInline: '14px' }}
                    onClick={handleSimulate}
                  >
                    <Users size={16} />
                    <span>{L.simulate}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Render Active Tab */}
          {activeTab === 'tabla' && tournament.type === 'liga' && (
            <StandingsTab
              tournament={tournament}
              userNick={userNick}
              onStartPlayoff={handleStartPlayoff}
              canManage={canManage}
              onCloseTournament={handleCloseTournament}
              L={L}
              onOpenAddPlayer={canManage ? () => setShowAddPlayerModal(true) : undefined}
            />
          )}

          {activeTab === 'tabla' && tournament.type === 'grupos' && (
            <GroupsTab
              tournament={tournament}
              userNick={userNick}
              L={L}
            />
          )}

          {activeTab === 'partidos' && (
            <FixturesTab
              tournament={tournament}
              userNick={userNick}
              onOpenScore={(m) => setEditingMatch(m)}
              canManage={canManage}
              L={L}
              onShowToast={onShowToast}
            />
          )}

          {activeTab === 'bracket' && (
            <BracketTab
              tournament={tournament}
              userNick={userNick}
              onOpenScore={(m) => setEditingMatch(m)}
              canManage={canManage}
              onCloseTournament={handleCloseTournament}
              L={L}
              isTablet={isTablet}
            />
          )}

          {activeTab === 'gente' && (
            <PeopleTab
              tournament={tournament}
              userNick={userNick}
              isAdmin={isAdmin}
              onTogglePaid={handleTogglePaid}
              onOpenManageMember={(m) => {
                setTargetMember(m);
                setSheetMode('member');
              }}
              onAskLeave={() => setSheetMode('leave')}
              onOpenAddPlayer={canManage ? () => setShowAddPlayerModal(true) : undefined}
              L={L}
            />
          )}
        </div>
      </div>

      {/* Score Modal */}
      {editingMatch && (
        <ScoreModal
          match={editingMatch}
          onSave={handleSaveScore}
          onClose={() => setEditingMatch(null)}
          L={L}
          isKnockout={
            tournament.type === 'copa' ||
            (tournament.rounds || []).some((r) => r.matches.some((m) => m.id === editingMatch.id)) ||
            editingMatch.jornada == null
          }
        />
      )}

      {/* Admin Actions Sheet */}
      {sheetMode && (
        <AdminSheet
          mode={sheetMode}
          tournament={tournament}
          targetMember={targetMember}
          onClose={() => {
            setSheetMode(null);
            setTargetMember(null);
          }}
          onRename={handleRename}
          onCopyId={handleCopyId}
          onCloseTournament={handleCloseTournament}
          onToggleHelper={handleToggleHelper}
          onTogglePaid={handleTogglePaid}
          onRemoveMember={handleRemoveMember}
          onConfirmLeave={handleConfirmLeave}
          L={L}
        />
      )}

      {/* Add Player Modal */}
      {showAddPlayerModal && (
        <AddPlayerModal
          onAdd={handleAddPlayer}
          onClose={() => setShowAddPlayerModal(false)}
          L={L}
          isOffline={tournament.mode === 'offline'}
        />
      )}

      {/* Invite Players Modal */}
      {showInviteModal && (
        <InvitePlayersModal
          tournament={tournament}
          onClose={() => setShowInviteModal(false)}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
