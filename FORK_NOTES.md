# Fork Notes

## Purpose

Safa is a renamed, full-rebranded fork of [Beszel](https://github.com/henrygd/beszel) by henrygd, maintained at [ifrahimm/safa](https://github.com/ifrahimm/safa). It adds a live `/map` page (hosts, Compose stacks, containers, services, and monitors) and a built-in `/diagrams` editor with live bindings to the monitoring core. The original MIT license and upstream attribution are preserved in `LICENSE` and `readme.md`.

## Upstream Baseline

- Upstream repository: `https://github.com/henrygd/beszel` (MIT, Copyright (c) 2024 henrygd)
- Pinned baseline commit: `3b4fce4fa5f2f0f20b063f2abb4ba55c9891a329` (post-`v0.21.2`, `feat: add per-container disk I/O monitoring (#2130)`)
- Why that baseline: the `v0.21.2` tag predates container `stack` labels and monitor `name` fields that the Map needs.
- Safa repository: `https://github.com/ifrahimm/safa`
- Remotes: `origin` = `https://github.com/ifrahimm/safa.git`; `upstream` = `https://github.com/henrygd/beszel.git`
- Branches: `main` is the Safa project branch. Upstream sync happens on a separate sync branch/PR and must stop on conflicts (see Sync-Bot Rules).

## Upstream Touchpoints

All Safa code lives in new files/directories except for these deliberate upstream touchpoints:

- `internal/site/src/components/router.tsx` — `/map` and `/diagrams` routes plus the shared unsaved-changes navigation guard
- `internal/site/src/main.tsx` — lazy imports and route branches
- `internal/site/src/components/navbar.tsx` — navigation links and icons
- `internal/site/package.json`, `internal/site/bun.lock`, `internal/site/package-lock.json` — `@xyflow/react@^13.1.0` and `@dagrejs/dagre@^3.1.5`
- `internal/hub/server.go`, `internal/hub/server_test.go` — `isAppRoute` allowlist for `/map` and `/diagrams/:id?`, with tests, so deep links and refreshes return `200`
- The full Safa rename changed identifiers/branding across upstream files (module path `github.com/ifrahimm/safa`, `SAFA_*` env vars, `X-Safa` agent header, `/api/safa/*`, `safa`/`safa-agent` binaries and images, UI wordmark/title, docs/tests/scripts). Upstream syncs will therefore conflict on many files; the sync bot must treat conflicts as expected and stop for review.
- `agent/smart.go` keeps the upstream `static.beszel.dev` URL for the Windows `smartctl-nc.exe` embedded at build time because its checksum matches that upstream asset. Replace it if a Safa-hosted mirror is published.

No agent protocol/data-field changes beyond the rename, no edits to existing migrations, and no manual edits to generated locale catalogs. New UI copy is English-only.

## New Directories and Files

- `internal/site/src/features/live/` — live status and binding resolution
- `internal/site/src/features/canvas/` — shared UI helpers (status dot, kiosk shell, narrow viewport hook)
- `internal/site/src/features/map/` — Map model, live view model, responsive host-board page, and detail drawers (no React Flow dependency)
- `internal/site/src/features/diagrams/` — Diagrams document, history, layout, repository, and editor/library UI
- `internal/site/tests/` — Bun tests for live status/bindings, Map, Diagrams, kiosk, and starter documents (`starter-diagrams.test.ts`)
- `internal/migrations/1798210000_diagrams.go` — additive migration for the `diagrams` collection (new file; never edit an existing migration)
- `internal/tests/diagrams_migration_test.go` — migration test
- `examples/diagrams/megumi.diagram.json`, `gojo.diagram.json`, `sukuna.diagram.json` — starter diagram examples with system/container live bindings (no monitor bindings)
- `deploy/safa/Dockerfile.hub`, `deploy/safa/Dockerfile.agent` — minimal Alpine images for the static hub and agent binaries
- `deploy/gojo/compose.yml` — hub (`safa`) + `safa-agent` compose example
- `deploy/sukuna/compose.yml` — `safa-agent` compose example
- `deploy/.gitignore` — ignores `agent.env` and `.env` secrets under `deploy/`

## Build, Test, and Deploy

Run from the repository root unless noted:

```sh
make test                                        # go test -tags='testing no_ui' ./...
gofmt -l internal/migrations/1798210000_diagrams.go internal/hub/server.go internal/hub/server_test.go internal/tests/diagrams_migration_test.go
cd internal/site && bun install
cd internal/site && bun run build                # Node.js >= 20 on PATH; Lingui + tsc + Vite; writes dist/ and compiled locales
cd internal/site && bun test
cd internal/site && ./node_modules/.bin/biome check src/features tests src/main.tsx src/components/navbar.tsx src/components/router.tsx
git checkout -- internal/site/src/locales         # restore tracked locale churn from builds
```

Static hub build for Alpine (do not use a dynamically linked binary):

```sh
CGO_ENABLED=0 make build-hub                      # writes build/safa_linux_amd64; restore locales afterwards
CGO_ENABLED=0 make build-hub SKIP_WEB=true        # rebuild binary from existing internal/site/dist
```

Container builds use temporary staging directories (do not commit binaries):

```sh
stage=$(mktemp -d)
cp deploy/safa/Dockerfile.hub "$stage/Dockerfile"
cp build/safa_linux_amd64 "$stage/safa"
docker build -t safa-fork:v1 "$stage"
rm -rf "$stage"

CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags "-w -s" -o build/safa-agent-static ./internal/cmd/agent
stage=$(mktemp -d)
cp deploy/safa/Dockerfile.agent "$stage/Dockerfile"
cp build/safa-agent-static "$stage/safa-agent"
docker build -t safa-agent-fork:v1 "$stage"
rm -rf "$stage"
```

Move images to the hosts with `docker save <image> | gzip | ssh <host> 'gunzip | docker load'`.

Deployment layout (keep secrets out of git; set `APP_URL` for your deployment):

- Hub host: `compose.yml` from `deploy/gojo/compose.yml` (hub on port 8090 + `safa-agent` on host network), `agent.env` mode `600` (ignored by `deploy/.gitignore`), `data/` persisted for `/safa_data`, `agent_data/` for `/var/lib/safa-agent`.
- Additional Docker agent hosts: `compose.yml` from `deploy/sukuna/compose.yml` (`safa-agent` on host network), `agent.env` mode `600`, `agent_data/`.
- Native systemd agent hosts: unit `/etc/systemd/system/safa-agent.service` running `/usr/local/bin/safa-agent` with `/etc/safa-agent.env` mode `600` and data directory `/var/lib/safa-agent`.

Ordering notes for a clean checkout:

- Run `bun run build` before `bun test`: tests import compiled locales (`@/locales/en/en`), which Lingui generates.
- Build the site before `make test`: Go packages embed `internal/site/dist`, and tests fail with `pattern all:dist: no matching files found` until it exists.
- Node.js >= 20 must be on PATH for `bun run build` (Lingui/Vite tooling).
- `bun run build` regenerates tracked `internal/site/src/locales/*.po` files. Do not include locale churn in fork changes; restore them with `git checkout -- internal/site/src/locales` after local builds. Compiled `*.ts` locale files are gitignored.
- Biome currently reports pre-existing errors/warnings in upstream `tests/utils.test.ts` and pre-existing `noExplicitAny` warnings in upstream `tests/containers-grouping.test.ts`; fork source and fork tests pass.

## Operational State

- Production hub runs the Safa build, requires normal Safa login, and serves `/map` and `/diagrams` (including deep links) with status `200`.
- Production hosts were migrated from Beszel paths, containers, and units to Safa on 2026-12-26 with data and agent tokens preserved. Host-specific URLs and deployment details are intentionally kept out of this repository.
- Starter diagrams are imported in production: the three starter diagram records use the wider Safa layout and their system/container bindings resolve.
- Container agents intentionally have no `journalctl`/`smartctl` inside the minimal agent image: systemd service log requests and SMART checks are unsupported there (stats and service state still report). Native agents run the binary directly. No network monitors are configured yet, so Map/Diagrams monitor states are honestly empty.

## Sync-Bot Rules

The fork is kept in sync by a user-owned upstream sync bot. On each upstream release:

1. Merge the new upstream stable tag into a sync branch based on `main`.
2. Run the verification commands above (`make test`, site build and tests, Biome check, and gofmt). If everything passes, open a PR.
3. Because Safa is a full rename, conflicts are expected across renamed imports, env vars, scripts, docs, and assets. Stop, open an issue or notification listing the upstream version and conflicted files, and do not auto-resolve conflicts in renamed/secondary upstream files or in the package/lock files. Never force-push or rewrite `main`.
