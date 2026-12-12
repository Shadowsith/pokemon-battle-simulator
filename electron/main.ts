import { app } from 'electron';
import * as path from 'path';

import { createCapacitorElectronApp } from '@capawesome/capacitor-electron';

import config from './capacitor.electron.config';

// The app was renamed from "Pokemon Battle Simulator" to "Pkmn-Clash". Electron derives the
// userData folder (localStorage: saved teams, settings, runs) from the product name, so keep
// the old folder or existing desktop installs would start empty.
app.setPath('userData', path.join(app.getPath('appData'), 'Pokemon Battle Simulator'));

createCapacitorElectronApp(config);
