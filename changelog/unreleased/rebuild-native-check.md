### Internal

- `pnpm rebuild:native` now proves better-sqlite3 loads under Electron and fails loudly when it does not, instead of printing "Rebuild Complete" either way; the seed rule now says which runtime rows a seed may write.
