### Fixed

- **Teams:** an agent that goes on working after a background command ended hands its caller its final report, not the interim message it gave while it waited
- **Teams:** a teammate call that reads stalled keeps Resume and Stop call when a background command of that agent ends or the lead writes to it, until the agent itself does something again
- **Teams:** the lead can close the run's goals when a background command woke it, where it was refused as if it were an ordinary member
- An agent woken by a background command can ask you with Geniro's own question card, in a chat and as a team's lead; the card waits for your answer through a restart or a Stop. A tool that stays closed until your next message now tells the agent why and what to do instead
