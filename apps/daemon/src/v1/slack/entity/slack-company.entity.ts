import { Entity, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';
import { TimestampsEntity } from '@packages/mikroorm';

/** The company app the user set up for their colleagues, one a profile. Its Client ID is public. */
@Entity({ tableName: 'slack_companies' })
export class SlackCompany extends TimestampsEntity {
  @PrimaryKey({ type: 'string' })
  profileId!: string;

  @Property({ type: 'string' })
  clientId!: string;
}
