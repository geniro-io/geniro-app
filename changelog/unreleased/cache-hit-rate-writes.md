### Fixed

- **Cache hit rate counts cache writes:** the Stats page and Where the run went now count tokens written to the cache as prompt, so a session that keeps rewriting its cache no longer reads 99.9%. The tile shows the share written beside it.
