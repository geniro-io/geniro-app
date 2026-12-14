### Fixed

- The debugger switch in Settings no longer takes port 9229, which other dev servers need. The daemon now opens it on 127.0.0.1:47619.
- On a phone, a team's runs and spend are written short when they are large, so the line is no longer cut off
- **Updates:** Geniro still finds a new version once GitHub's request limit for your network is used up
- **Updates:** a scheduled check that failed now shows in Settings, with its reason and Retry
- A thread asks for your decision again when its agent records the same outcome after your reply, and its card on the Command center graph says so too
- A thread's card in the Command center shows its latest words without markdown marks

### Internal

- Tests no longer leave processes running, or fail under load
