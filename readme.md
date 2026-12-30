<p align="center">
	<img src="internal/site/public/static/icon.svg" width="88" height="88" alt="Safa Pulse logo" />
</p>

<h1 align="center">Safa</h1>

Safa is a lightweight, self-hosted server monitoring dashboard with a live infrastructure map and a built-in architecture diagram editor.

Safa is a renamed fork of [Beszel](https://github.com/henrygd/beszel) by henrygd, licensed under the MIT License. It keeps Beszel's lightweight hub-and-agent monitoring core and adds:

- **Live Map**: hosts, Compose stacks, containers, systemd services, and network monitors organized into readable host boards with live status and detail drawers.
- **Diagrams**: a React Flow editor for hand-authored architecture diagrams with live bindings to monitored systems, containers, services, and monitors.
- **Presentation mode**: fullscreen read-only views for wallboards and dashboards.
- **Fork features**: everything from upstream Beszel — host/GPU/container metrics, systemd services, S.M.A.R.T., ZFS, alerts, network monitors, OAuth/OIDC, and automatic backups.

## Screenshots

| All Systems | Live Map |
| --- | --- |
| ![All Systems dashboard](docs/screenshots/dashboard.png) | ![Live Map with host boards](docs/screenshots/map.png) |

| System metrics | Diagram editor |
| --- | --- |
| ![System metrics dashboard](docs/screenshots/system.png) | ![Diagram editor](docs/screenshots/diagram-editor.png) |

## Architecture

- **Hub**: Go + PocketBase application serving the dashboard and API.
- **Agent**: lightweight Go binary running on each monitored host, reporting over WebSocket or SSH.

## Development

```sh
make test
cd internal/site && bun install && bun run build && bun test
```

Build static binaries for containers:

```sh
CGO_ENABLED=0 make build-hub
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags "-w -s" -o build/safa-agent-static ./internal/cmd/agent
```

## Attribution and License

Safa is based on [Beszel](https://github.com/henrygd/beszel), copyright (c) 2024 henrygd, and is distributed under the MIT License. See [LICENSE](LICENSE) for the full license text.
