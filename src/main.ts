// Import @capacitor/core eagerly so window.Capacitor is fully initialized
// (isPluginAvailable, registerPlugin, …) before any Ionic code runs.
// The Electron preload seeds window.Capacitor with PluginHeaders only;
// @capacitor/core merges its API into that object on load.
import '@capacitor/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { WebHostContext } from './app/core/multiplayer/web-host';

// Web guest mode (docs/local-webserver-concept.md, 5.2): must run before the
// first session service, which picks its transport from it.
WebHostContext.detect();

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
