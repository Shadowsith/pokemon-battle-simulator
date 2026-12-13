import { inject } from '@angular/core';
import { OnlineSessionService } from '../../../core/multiplayer/online-session.service';
import { ONLINE_SESSION, type OnlineSessionApi } from './online-session.api';

/**
 * Binds the lobby's `ONLINE_SESSION` token to W3-B's `OnlineSessionService`.
 * This is the only file of the online lobby that imports the service, so the
 * page, its components and their specs compile and test independently of the
 * parallel W3-B deliverable; only app builds (which include the routes) need
 * the service file to exist.
 */
export function provideOnlineSession() {
  return {
    provide: ONLINE_SESSION,
    useFactory: (): OnlineSessionApi => inject(OnlineSessionService),
  };
}
