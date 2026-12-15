# Changelog

Notable changes to diskboard. Each release on GitHub uses the matching section below as its notes.

## [Unreleased]

## [1.1.0] - 2026-12-14

### Added

- English UI. diskboard follows your browser's language and you can switch between English and Chinese at the bottom of the sidebar.
- Built-in cleanup rules have English names, descriptions and hints. Your own rules can add them with an `en` block.

### Changed

- Placeholders in cleanup commands are now in English, such as `<runtime-id>` and `<model>`.
- Errors in your `rules.yaml` are reported in English.

## [1.0.1] - 2026-12-14

### Changed

- New logo and app icon, also used in the sidebar and as the browser tab icon.

## [1.0.0] - 2026-12-14

First public release.

- Scan the whole data volume and see where the space went, folder by folder, with a layered band chart.
- Cleanup suggestions from built-in rules (Xcode, simulators, Docker, package caches, stale `node_modules`, old installers and more), each rated by risk.
- Move items to the Trash, or copy the official cleanup command. Nothing is ever deleted permanently.
- Compare any two scans to find the folders that grew.
- Demo mode with made-up data: `bun run demo`.

[Unreleased]: https://github.com/deronendless/diskboard/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/deronendless/diskboard/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/deronendless/diskboard/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/deronendless/diskboard/releases/tag/v1.0.0
