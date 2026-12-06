import { createContext } from 'react';

import type { PracticeProjectPreset } from './use-practice';

export const PracticeProjectPresetContext =
  createContext<PracticeProjectPreset | null>(null);
