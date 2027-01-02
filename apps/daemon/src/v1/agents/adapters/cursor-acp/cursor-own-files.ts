import { OwnFiles, type OwnRoot } from '../own-files';

export class CursorOwnFiles extends OwnFiles {
  readonly roots: readonly OwnRoot[];

  constructor(cursorHome: string, sharedHome: string) {
    super();
    this.roots = [
      {
        id: 'cursor',
        dir: cursorHome,
        entries: [
          { path: 'rules', kind: 'tree', noun: 'rule' },
          { path: 'skills', kind: 'tree', noun: 'skill', byFolder: true },
          { path: 'agents', kind: 'tree', noun: 'agent' },
          { path: 'commands', kind: 'tree', noun: 'command' },
        ],
      },
      {
        id: 'agents',
        dir: sharedHome,
        entries: [
          { path: 'skills', kind: 'tree', noun: 'skill', byFolder: true },
        ],
      },
    ];
  }
}
