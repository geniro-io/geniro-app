import type { CloudState } from '../../utils/cloud-state';

/** What a turn in a vendor's cloud is given beside an ordinary one's input. */
export interface CloudTurn {
  /** The vendor's side of the chat as it was last written. */
  readonly state: CloudState;
  /** Go on with the run `state` names, sending nothing. */
  readonly attach: boolean;
  /** Writes the state by itself, before a request that must not be made twice. */
  save(state: CloudState): Promise<void>;
  /** The connection was lost, or is back. The agent works on either way. */
  connection(lost: boolean): void;
  /** The agent opened a pull request. */
  pullRequest(url: string): Promise<void>;
}
