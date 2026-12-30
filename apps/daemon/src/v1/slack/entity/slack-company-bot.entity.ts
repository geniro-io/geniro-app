import { DateTimeType } from '@mikro-orm/core';
import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/**
 * A bot of the user's own that a company app made, for as long as it stands in
 * Slack: the connected one, one an admin has yet to approve, or one left behind.
 */
@Entity({ tableName: 'slack_company_bots' })
export class SlackCompanyBot extends TimestampsEntity {
  /** Also the account of the Keychain item that holds the company app's key, while there is one. */
  @PrimaryKey({ type: 'string' })
  id: string = crypto.randomUUID();

  @Property({ type: 'string' })
  profileId!: string;

  /** The company app, by its Client ID. */
  @Property({ type: 'string' })
  clientId!: string;

  /** Null before the app is made, and once it is deleted while its key is not given back. */
  @Property({ type: 'string', nullable: true })
  appId: string | null = null;

  /** What the user called it. */
  @Property({ type: 'string' })
  name!: string;

  /** Whose it is: who signed in when it was made. */
  @Property({ type: 'string' })
  teamId!: string;

  @Property({ type: 'string' })
  userId!: string;

  /** Null until it is installed. */
  @Property({ type: 'string', nullable: true })
  botUserId: string | null = null;

  @Property({ type: 'string', nullable: true })
  botName: string | null = null;

  /** The bot the connection still names, where that one was deleted in Slack and this app is made in its place. */
  @Property({ type: 'string', nullable: true })
  replaces: string | null = null;

  /** An admin was asked to approve it and has not answered. */
  @Property({ type: 'boolean' })
  asked = false;

  /** The company app can still change, delete and install it. */
  @Property({ type: 'boolean' })
  controlled = false;

  /** Since when the Keychain holds a key of the company app for it; null while it holds none. */
  @Property({ type: DateTimeType, nullable: true })
  keySince: Date | null = null;
}
