import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { ThemePair } from '../__stories__/sheet';
import { DiffFigures } from './diff-figures';
import { TreeList, type TreeListRow } from './tree-list';
import { RowText } from './ui/row';

interface Node {
  id: string;
  name: string;
  heading?: boolean;
  added?: number;
  removed?: number;
  children?: Node[];
}

const TREE: Node[] = [
  {
    id: 'pr-87',
    name: '#87 Group changes by pull request',
    heading: true,
    children: [
      {
        id: 'pr-87/src',
        name: 'apps/ui/src/renderer/chats',
        children: [
          {
            id: 'a',
            name: 'changes-review-dialog.tsx',
            added: 210,
            removed: 96,
          },
          { id: 'b', name: 'use-changes-source.ts', added: 140, removed: 72 },
        ],
      },
      { id: 'c', name: 'CHANGELOG.md', added: 4, removed: 0 },
    ],
  },
  {
    id: 'pr-90',
    name: '#90 A very long pull request title that gives way with an ellipsis',
    heading: true,
    children: [{ id: 'd', name: 'README.md', added: 1, removed: 1 }],
  },
];

function flatten(
  nodes: readonly Node[],
  folded: ReadonlySet<string>,
  selected: string,
  depth = 0,
  parentId: string | null = null,
): TreeListRow[] {
  return nodes.flatMap((node) => {
    const branch = node.children !== undefined;
    const open = branch ? !folded.has(node.id) : null;
    const row: TreeListRow = {
      id: node.id,
      depth,
      parentId,
      open,
      heading: node.heading,
      selected: node.id === selected,
      content: (
        <>
          <RowText className="flex-1">{node.name}</RowText>
          {node.added === undefined ? null : (
            <DiffFigures
              added={node.added}
              removed={node.removed ?? 0}
              className="text-[11px]"
            />
          )}
        </>
      ),
    };
    return open === true
      ? [row, ...flatten(node.children!, folded, selected, depth + 1, node.id)]
      : [row];
  });
}

function Demo({ fold = [] }: { fold?: string[] }): React.JSX.Element {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set(fold));
  const [selected, setSelected] = useState('a');
  return (
    <div className="w-[248px]">
      <TreeList
        label="Changed files"
        rows={flatten(TREE, folded, selected)}
        onToggle={(id, open) =>
          setFolded((was) => {
            const next = new Set(was);
            if (open) {
              next.delete(id);
            } else {
              next.add(id);
            }
            return next;
          })
        }
        onActivate={setSelected}
      />
    </div>
  );
}

const meta = {
  title: 'Components/TreeList',
  component: TreeList,
  args: {
    label: 'Changed files',
    rows: [],
    onToggle: () => {},
    onActivate: () => {},
  },
} satisfies Meta<typeof TreeList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unfolded: Story = {
  render: () => (
    <ThemePair surface="side">
      <Demo />
    </ThemePair>
  ),
};

export const FoldedRootAndFolder: Story = {
  render: () => (
    <ThemePair surface="side">
      <Demo fold={['pr-90', 'pr-87/src']} />
    </ThemePair>
  ),
};

export const Empty: Story = {
  render: () => (
    <ThemePair surface="side">
      <TreeList
        label="Changed files"
        rows={[]}
        onToggle={() => {}}
        onActivate={() => {}}
      />
    </ThemePair>
  ),
};
