import { Routes } from '@angular/router';
import { provideOnlineSession } from './pages/multiplayer/online-lobby/online-session-provider';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'start',
    pathMatch: 'full'
  },
  {
    path: 'start',
    loadComponent: () => import('./pages/start/start.page').then((m) => m.StartPage)
  },
  {
    // Old name of the start screen; keeps saved links / bookmarks working.
    path: 'team-select',
    redirectTo: 'start',
    pathMatch: 'full'
  },
  {
    path: 'teams',
    loadComponent: () => import('./pages/teams/teams.page').then((m) => m.TeamsPage)
  },
  {
    path: 'custom-battle',
    loadComponent: () =>
      import('./pages/custom-battle/custom-battle.page').then((m) => m.CustomBattlePage)
  },
  {
    path: 'elite-four',
    data: { challenge: 'elite-four' },
    loadComponent: () =>
      import('./pages/elite-four/elite-four.page').then((m) => m.EliteFourPage)
  },
  {
    path: 'gym-challenge',
    data: { challenge: 'gyms' },
    loadComponent: () =>
      import('./pages/elite-four/elite-four.page').then((m) => m.EliteFourPage)
  },
  {
    path: 'masters-eight',
    data: { challenge: 'masters' },
    loadComponent: () =>
      import('./pages/elite-four/elite-four.page').then((m) => m.EliteFourPage)
  },
  {
    path: 'tournament',
    loadComponent: () => import('./pages/tournament/tournament.page').then((m) => m.TournamentPage)
  },
  {
    path: 'cups',
    loadComponent: () => import('./pages/cups/cups.page').then((m) => m.CupsPage)
  },
  {
    path: 'simulator',
    loadComponent: () => import('./pages/simulator/simulator.page').then((m) => m.SimulatorPage)
  },
  {
    path: 'stats',
    loadComponent: () => import('./pages/stats/stats.page').then((m) => m.StatsPage)
  },
  {
    path: 'minigames',
    loadComponent: () =>
      import('./pages/minigames/minigames.page').then((m) => m.MinigamesPage)
  },
  {
    path: 'minigames/:id',
    loadComponent: () =>
      import('./pages/minigames/minigame-play.page').then((m) => m.MinigamePlayPage)
  },
  {
    path: 'battle',
    loadComponent: () =>
      import('./pages/battle/battle.page').then((m) => m.BattlePage)
  },
  {
    path: 'debug-battle',
    data: { debug: true },
    loadComponent: () =>
      import('./pages/battle/battle.page').then((m) => m.BattlePage)
  },
  {
    // The saved replays list (docs/replay-concept.md, section 7.2).
    path: 'replays',
    loadComponent: () =>
      import('./pages/replays/replays.page').then((m) => m.ReplaysPage)
  },
  {
    // A replay's playback: the battle page fed by the ReplayFlow.
    path: 'replays/:id',
    data: { replay: true },
    loadComponent: () =>
      import('./pages/battle/battle.page').then((m) => m.BattlePage)
  },
  {
    path: 'multiplayer',
    loadComponent: () =>
      import('./pages/multiplayer/multiplayer.page').then((m) => m.MultiplayerPage)
  },
  {
    // Online lobby (plan online-server.md, W3-C); the ONLINE_SESSION token is
    // bound to W3-B's OnlineSessionService at this route.
    path: 'multiplayer/online',
    providers: [provideOnlineSession()],
    loadComponent: () =>
      import('./pages/multiplayer/online-lobby/online-lobby.page').then((m) => m.OnlineLobbyPage)
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage)
  }
];
