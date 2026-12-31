const VERSION = '4.17.0';

/** The one release of Slack's own command-line tool Geniro runs, from its project's GitHub releases, by the hash it was published with. */
const ARCHIVES: Partial<
  Record<string, { name: string; bytes: number; sha256: string }>
> = {
  arm64: {
    name: `slack_cli_${VERSION}_macOS_arm64.tar.gz`,
    bytes: 9_644_340,
    sha256: 'c97fe66080a2e93c9b62a6cee0bd59139e943573bd1e4ba5b2fad685c266b7df',
  },
  x64: {
    name: `slack_cli_${VERSION}_macOS_amd64.tar.gz`,
    bytes: 10_748_922,
    sha256: 'cba082a23995ff3d87b8b11a6b7b0eccd14df0f4a3c224de5bba48738873c45a',
  },
};

export interface SlackCliArchive {
  url: string;
  bytes: number;
  sha256: string;
}

/** Where the tool comes from: its archive, or on a stand a program already there; null on a machine it is not made for. */
export type SlackCliSource =
  { archive: SlackCliArchive } | { program: string } | null;

export function slackCliRelease(arch: string): SlackCliSource {
  const archive = ARCHIVES[arch];
  return archive === undefined
    ? null
    : {
        archive: {
          url: `https://github.com/slackapi/slack-cli/releases/download/v${VERSION}/${archive.name}`,
          bytes: archive.bytes,
          sha256: archive.sha256,
        },
      };
}
