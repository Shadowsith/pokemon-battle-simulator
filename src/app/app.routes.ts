import { Routes } from '@angular/router';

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
    loadComponent: () =>
      import('./pages/tournament/tournament.page').then((m) => m.TournamentPage)
  },
  {
    path: 'cups',
    loadComponent: () => import('./pages/cups/cups.page').then((m) => m.CupsPage)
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
    path: 'multiplayer',
    loadComponent: () =>
      import('./pages/multiplayer/multiplayer.page').then((m) => m.MultiplayerPage)
  },
  {
    path: 'settings',
    loadComponent: () =>
      import('./pages/settings/settings.page').then((m) => m.SettingsPage)
  }
];
