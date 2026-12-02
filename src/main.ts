// Import @capacitor/core eagerly so window.Capacitor is fully initialized
// (isPluginAvailable, registerPlugin, …) before any Ionic code runs.
// The Electron preload seeds window.Capacitor with PluginHeaders only;
// @capacitor/core merges its API into that object on load.
import '@capacitor/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
