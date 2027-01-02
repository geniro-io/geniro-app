import { type RunConfig } from '../../shared/contracts';

export function runConfig(over: Partial<RunConfig> = {}): RunConfig {
  return {
    id: 'rc-1',
    name: 'Geniro app',
    cwd: '/Users/dev/geniro-app',
    branch: null,
    target: 'claude',
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
    ...over,
  };
}
