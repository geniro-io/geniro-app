import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import {
  parseArtifactPreviewHash,
  parsePluginPictureHash,
} from '../shared/artifact-preview-route';
import { parseBrowserWindowHash } from '../shared/browser-window-route';
import { parsePairKeyHash } from '../shared/remote';
import { renderLoadedApp } from './boot-app';
import { ErrorBoundary } from './components/error-boundary';
import { PairingScreen } from './components/pairing-screen';
import { StartupPage } from './components/startup-screen';
import { shrinkPageForKeyboard } from './keyboard-shrinks-page';
import {
  installRemoteBridge,
  onRemotePairingLost,
} from './remote/install-remote-bridge';
import { isRemoteRuntime, readPairing } from './remote/remote-session';
import { recoverFromStaleBundles } from './stale-bundle';
import { initTheme, setThemePreference } from './theme/apply-theme';
import { installWindowControlsInset } from './window-controls';

/**
 * And then the exact answer, once it can be read. Only a theme whose name is
 * neither `light` nor `dark` can differ from what `initTheme` already
 * resolved (see `apply-theme.ts`), so this is a correction that normally
 * corrects nothing rather than a second source of truth.
 *
 * Deferred until the app is actually rendered, because in a BROWSER this is a
 * bridge call and the bridge refuses an unpaired caller: fired at module
 * scope it was the first thing every fresh device did, and it answered 401
 * and logged a failure under the pairing screen before the user had typed
 * anything.
 */
function applyStoredTheme(): void {
  void window.geniro
    .getSettings()
    .then((settings) => setThemePreference(settings.theme))
    .catch((err: unknown) => {
      console.error('failed to read the stored theme preference', err);
    });
}

/**
 * The key a scanned QR code put in the address, taken out of it at once: the
 * address bar, the history and whatever reads the address later never hold it.
 */
function takeScannedKey(
  address = `${window.location.pathname}${window.location.search}`,
): string | null {
  const key = isRemoteRuntime() ? parsePairKeyHash(window.location.hash) : null;
  if (key === null) {
    return null;
  }
  window.history.replaceState(null, '', address);
  return key === '' ? null : key;
}

/**
 * FIRST statement, ahead of everything that could read `window.geniro` —
 * including `./App`, which is deliberately imported DYNAMICALLY inside
 * `renderApp` below rather than statically up here.
 *
 * That split is load-bearing, not stylistic. A static `import { App } from
 * './App'` is not source-order dependent the way a plain statement is: every
 * module in the static dependency graph is linked and fully evaluated before
 * ANY of this module's own top-level statements run, wherever those
 * statements sit relative to the import declarations — so a call merely
 * written "first" among static imports would still lose the race against
 * `./App`. The job here is a function CALL (`installRemoteBridge()`), which
 * has no hook into import evaluation order the way a side-effect import
 * does — so the only genuine fix is deferring the one import that could read
 * the bridge until after this line has already run, via a dynamic
 * `import('./App')`.
 */
export function startRenderer(): void {
  let scannedKey = takeScannedKey();
  installRemoteBridge();
  shrinkPageForKeyboard();

  // Before anything is imported lazily — the app itself is, a few lines down.
  recoverFromStaleBundles();

  // Before `createRoot`, so `<html data-theme>` is set for the FIRST paint —
  // after it, a dark-theme window shows one frame of the light palette.
  initTheme();

  const container = document.getElementById('root');

  if (container) {
    // ONE root for the life of the window, so the pairing screen's success
    // handler can hand off to the real app by re-rendering the SAME root
    // rather than calling `createRoot` a second time on a container React has
    // already mounted into (which React itself warns is a mistake).
    const root = createRoot(container);

    const browserWindow = parseBrowserWindowHash(window.location.hash);
    const artifactPreview = isRemoteRuntime()
      ? null
      : parseArtifactPreviewHash(window.location.hash);
    const pluginPicture = isRemoteRuntime()
      ? null
      : parsePluginPictureHash(window.location.hash);

    let pairingShown = false;
    let signedIn = false;

    function showStartup(): void {
      root.render(
        <StrictMode>
          <StartupPage since={Date.now()} />
        </StrictMode>,
      );
    }

    function showPairing(): void {
      pairingShown = true;
      const key = scannedKey;
      scannedKey = null;
      root.render(
        <StrictMode>
          <ErrorBoundary>
            <PairingScreen
              key={key ?? 'number'}
              onPaired={() => {
                signedIn = true;
                showStartup();
                renderApp();
              }}
              scannedKey={key}
            />
          </ErrorBoundary>
        </StrictMode>,
      );
    }

    function renderApp(): void {
      pairingShown = false;
      if (artifactPreview !== null) {
        setThemePreference(artifactPreview.theme);
        void renderLoadedApp(root, () =>
          import('./chats/artifact-preview-root').then((module) => ({
            App: module.artifactPreviewApp(artifactPreview),
          })),
        );
        return;
      }
      if (pluginPicture !== null) {
        setThemePreference(pluginPicture.theme);
        void renderLoadedApp(root, () =>
          import('./chats/plugin-picture-root').then((module) => ({
            App: module.pluginPictureApp(pluginPicture),
          })),
        );
        return;
      }
      applyStoredTheme();
      window.geniro.onSettingsChanged(applyStoredTheme);
      if (browserWindow !== null) {
        void renderLoadedApp(root, () =>
          import('./chats/browser/browser-window-root').then((module) => ({
            App: module.browserWindowApp(browserWindow),
          })),
        );
        return;
      }
      if (!isRemoteRuntime()) {
        installWindowControlsInset(window.geniro);
      }
      void renderLoadedApp(root, async () => {
        const { retireThreadCards } =
          await import('./command-center/retire-thread-cards');
        retireThreadCards();
        return import('./App');
      });
    }

    if (isRemoteRuntime()) {
      // A phone's browser has no preload bridge and therefore no daemon
      // token either — it has to ask the gateway whether this browser was
      // already let in before it can show anything else. A Mac that gives no
      // answer signs nobody out: the app says so and keeps trying, and hears
      // from the event stream if this browser turns out not to be paired.
      onRemotePairingLost(() => {
        signedIn = false;
        showPairing();
      });
      // Scanned while this address is open already, the code changes the
      // fragment alone and loads nothing. One that comes before the Mac said
      // whether this browser is signed in waits for that answer.
      window.addEventListener('hashchange', ({ oldURL }) => {
        const key = takeScannedKey(oldURL);
        if (key === null || signedIn) {
          return;
        }
        scannedKey = key;
        if (pairingShown) {
          showPairing();
        }
      });
      showStartup();
      void readPairing().then((pairing) => {
        if (pairing === 'unpaired') {
          showPairing();
          return;
        }
        if (pairing === 'paired') {
          signedIn = true;
          scannedKey = null;
        }
        renderApp();
      });
    } else {
      renderApp();
    }
  }
}
