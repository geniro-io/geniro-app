### Fixed

- A codex chat with no model picked no longer fails its first turn when your ChatGPT sign-in cannot run the model codex's config.toml names: it runs on the sign-in's default and says so
- A chart an artifact page draws with ECharts itself now fits the page again after the panel or window gets narrower or wider, on the desktop and on the phone

### Internal

- A daemon test that sometimes failed on CI now passes every time
