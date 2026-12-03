import type React from 'react';

import {
  SHORTCUT_AREA_LABELS,
  type ShortcutArea,
  shortcutKeys,
  SHORTCUTS,
} from '../../shared/shortcuts';
import { SettingsGroup, SettingsGroups } from './settings-group';
import { SettingsPanel, SettingsPanelRow } from './settings-panel';
import { Dialog } from './ui/dialog';
import { Kbd } from './ui/kbd';

const AREAS = Object.keys(SHORTCUT_AREA_LABELS) as ShortcutArea[];

/** Every keyboard shortcut, grouped by where it acts: ⌘/, Help → Keyboard Shortcuts and Settings open it. */
export function ShortcutsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element | null {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      viewer
      className="max-w-[560px]">
      <div data-slot="shortcuts-dialog" className="flex flex-col gap-[12px]">
        <p className="m-0 type-description text-muted-foreground">
          The same keys as Claude Code.
        </p>
        <SettingsGroups>
          {AREAS.map((area) => (
            <SettingsGroup key={area} title={SHORTCUT_AREA_LABELS[area]}>
              <SettingsPanel>
                {SHORTCUTS.filter((shortcut) => shortcut.area === area).map(
                  (shortcut) => (
                    <SettingsPanelRow key={shortcut.id} label={shortcut.label}>
                      <span
                        data-slot="shortcut-keys"
                        data-shortcut={shortcut.id}
                        className="flex items-center gap-[4px]">
                        {shortcutKeys(shortcut).map((keys) => (
                          <Kbd key={keys} variant="tone">
                            {keys}
                          </Kbd>
                        ))}
                      </span>
                    </SettingsPanelRow>
                  ),
                )}
              </SettingsPanel>
            </SettingsGroup>
          ))}
        </SettingsGroups>
      </div>
    </Dialog>
  );
}
