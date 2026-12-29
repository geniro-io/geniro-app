import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** The Slack app this profile listens through; its tokens are the Keychain item named by `id`. */
@Entity({ tableName: 'slack_connections' })
export class SlackConnection extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  id: string = crypto.randomUUID();

  /** A database copied to another profile must not listen through this one's app. */
  @Property({ type: 'string', unique: true })
  profileId!: string;

  @Property({ type: 'string' })
  teamId!: string;

  @Property({ type: 'string' })
  teamName!: string;

  @Property({ type: 'string' })
  botUserId!: string;

  @Property({ type: 'string' })
  botName!: string;
}
