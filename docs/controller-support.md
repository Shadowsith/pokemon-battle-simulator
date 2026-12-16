# Controller support

## Goal

The whole app is playable with a gamepad (and, as the same code path, with the keyboard): a stick or the D-pad moves a focus ring, face buttons confirm and go back. The battle page is the most important part, every other page works through one generic layer. Touch behaviour is unchanged.

## Button map

Standard Gamepad API mapping. There is no A/B swap setting yet.

| UiAction | Pad (standard mapping) | Keyboard |
| --- | --- | --- |
| `up` `down` `left` `right` | D-pad (buttons 12-15), left stick (deadzone 0.5, dominant axis) | Arrow keys |
| `confirm` | A / Cross (button 0) | Enter, Space |
| `back` | B / Circle (button 1) | Escape, Backspace |
| `menu` | Start (button 9) | M |
| `prevTab` / `nextTab` | L1 / R1 (buttons 4 / 5) | PageUp / PageDown |

Directions auto-repeat: first repeat after 400 ms, then every 120 ms.

## Architecture

- `src/app/core/input/` (Angular-free, unit tested)
  - `ui-action.ts`: `UiAction`, `InputEvent { action, kind: press | repeat | release, source: pad | key }`, `PadHandler`.
  - `gamepad-mapper.ts`: pad snapshot + timestamp in, events out (edge detection, deadzone, repeat).
  - `keyboard-mapper.ts`: `KeyboardEvent` to event; ignores text fields (`input`, `textarea`, `[contenteditable]`, `ion-input`) so typing keeps working.
  - `spatial-nav.ts`: `pickNext(from, candidates, dir)`; candidates in the direction's half-plane, score = distance along the axis + 2 x cross-axis offset.
- `GamepadService` (`core/services/gamepad.service.ts`): polls with `requestAnimationFrame` only while a pad is connected, adds the keyboard listeners, exposes `events$` and `connected`.
- `FocusNavService` (`core/services/focus-nav.service.ts`): consumes `events$`, moves focus, clicks on confirm, handles back. A `pad-nav` class on the root shows the focus ring (`pad-focused`) after pad / key input and hides it on the next `pointerdown` / `touchstart`.

### Scope and focusables

Focus only moves inside the current scope: the topmost open `ion-popover`, else the last visible `[data-pad-scope]` element, else the visible `ion-page`. Focusable: buttons, links, `ion-button`, `ion-back-button`, `ion-select`, `ion-range`, inputs, `[tabindex]` and `[data-pad-focusable]`; disabled, hidden and zero-size elements are skipped.

| Attribute | Meaning |
| --- | --- |
| `data-pad-autofocus` | Gets focus first when nothing is focused in the scope (main action of a page / menu). |
| `data-pad-scope` | A modal-like region: navigation stays inside it. `data-pad-scope="overlay"` (picker / sheet overlays) also lets back close it by clicking the backdrop; a plain scope (battle menu, intro, result) is never clicked. |
| `data-pad-back` | The element back clicks inside a scope, before `.back-link` / `ion-back-button`. |
| `data-pad-focusable` | Makes a non-button element (clickable div, card, article) reachable; add `tabindex="0"` if `focus()` needs it. |
| `data-pad-ignore` | Subtree is skipped. |

Back: a page `PadHandler`, else close an open popover, else click `[data-pad-back]`, else `ion-back-button` / `.back-link` in the scope, else the scope element itself if it is `data-pad-scope="overlay"`. The first press after touch input only shows the ring.

### Adding a PadHandler

```ts
private readonly focusNav = inject(FocusNavService);

constructor() {
  const unregister = this.focusNav.register({
    onAction: (ev) => ev.action === 'back' && this.closeSheet(), // true = handled
  });
  inject(DestroyRef).onDestroy(unregister);
}
```

Handlers form a stack, the latest one is asked first. Used by `search-select` (while the list is open: up / down / confirm / back drive the list, like the keyboard handler) and the minigame page.

## Battle page

`BattlePad` (`pages/battle/services/battle-pad.service.ts`) registers a handler: `back` returns to the main menu from fight / target / bag / bagTarget / bagMove / pokemon / forfeit (not during a forced replacement); `confirm` on the intro starts the fight; all input is swallowed while `isAnimating()` so a queued press cannot fire into the next menu. `menu` (Start / M) opens the event log dialog (`battle-log-dialog`) from any phase but the intro; while it is open the dialog takes every input (up / down scroll, back / confirm close). After every menu change focus goes to the remembered option (the fight menu remembers the last move), else the first enabled one.

## Minigames

`MinigamePlayPage` listens to `events$` (source `pad` only; keyboard keeps its document listener) while the phase is `playing`: `confirm` press / release is the game button, directions are the pad buttons when the game has a pad. It registers a handler that swallows everything meanwhile, so focus does not move.

## Android notes

The WebView also turns pad D-pad / A / B into key events. `GamepadService` drops a key event within 80 ms of the same pad action. B must not also trigger the system back; check on a device whether a Capacitor `backButton` listener is needed.

## Testing

- Unit (Karma): mappers (edges, repeat timing, deadzone), `pickNext`, `FocusNavService` on a DOM fixture, `BattlePad`, search-select pad handling.
- E2E (Playwright, `e2e/controller.spec.ts`): keyboard-only run through a battle, and a fake gamepad (`addInitScript` stubbing `navigator.getGamepads` + `gamepadconnected`).
- Manual: Android with a Bluetooth pad, Electron with an Xbox pad.

## Not covered / follow-ups

- Setting to swap confirm / back (Nintendo layout).
- On-screen button hints (A / B icons).
- A focused `search-select` opens its list on focus (like the mouse); back closes it. Dense pages (team builder) may need local `data-pad-scope` tweaks after a manual pass.
