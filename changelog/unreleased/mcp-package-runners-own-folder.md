### Fixed

- **MCP servers:** a global server started with `pnpm dlx`, `yarn dlx`, `bunx`, `python -m`, or with `npx` inside a shell command or `env`, now gets its package and settings from outside the project you have open, as one started with plain `npx` already did. The server still works in the chat's folder, and a project's own servers are unchanged. `bunx` needs bun 1.2.21 or newer for this and starts as before with an older one; `yarn dlx` needs Yarn 3 or newer
