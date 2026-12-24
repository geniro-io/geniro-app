### Fixed

- **Questions:** your answer no longer gets lost while the agent's sub-agents are still working; it goes out when the turn ends, or shows as not sent with Resend if you stop the chat or quit first
- **Questions:** an answer given after the agent stopped waiting for it now starts its next turn
- **Questions:** a Codex question no longer expires after 30 minutes, and neither does a turn waiting on another agent
- **Questions:** a question left open by a stopped or crashed agent closes by itself, so queued messages go out again
