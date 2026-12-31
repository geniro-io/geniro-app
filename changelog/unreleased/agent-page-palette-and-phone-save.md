### Fixed

- An artifact an agent published keeps its rounded corners and its see-through dark overlays under Geniro's colours, instead of squared corners and a solid black or grey block
- An agent can publish an artifact whose script or comment mentions an image tag, instead of the artifact being refused as if it held a missing picture, and a picture is no longer left out after a comment or a title that merely looks like a tag
- An artifact an agent published no longer loses a picture a script of it draws when the agent edits the artifact, and a `>` in a picture's description no longer makes the artifact refused

### Internal

- Two specs that failed now and then when the machine was busy, the monitor delivery one and the question draft one, no longer do
