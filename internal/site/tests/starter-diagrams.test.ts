import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { autoLayoutDocument } from "../src/features/diagrams/layout"
import {
	DIAGRAM_EDGE_STYLES,
	DIAGRAM_ICONS,
	DIAGRAM_NODE_TYPES,
	DIAGRAM_ZONE_COLORS,
	type DiagramCardNode,
	type DiagramDocument,
	type DiagramZoneNode,
	isNodeBinding,
	parseDiagramJson,
	serializeDiagramDocument,
} from "../src/features/diagrams/document"

const STARTERS = [
	{
		name: "megumi",
		systemId: "xxajhzat7jp2fgc",
		containerBindings: [] as string[],
	},
	{
		name: "gojo",
		systemId: "1kcwdttaueajial",
		containerBindings: [
			"caddy",
			"headscale",
			"blocky",
			"anubis",
			"forgejo",
			"pocket-id",
			"openclaw",
			"immich-server",
			"immich-db",
			"portfolio",
		],
	},
	{
		name: "sukuna",
		systemId: "8ngpea2rids2251",
		containerBindings: [
			"ferrofin",
			"swingmusic",
			"sonarr",
			"radarr",
			"lidarr",
			"prowlarr",
			"bazarr",
			"qbittorrent",
			"gluetun",
			"n8n",
			"open-notebook-open_notebook-1",
			"opencode",
			"stirling-pdf",
			"vaultwarden",
		],
	},
] as const

async function readStarter(name: string): Promise<DiagramDocument> {
	const url = new URL(`../../../examples/diagrams/${name}.diagram.json`, import.meta.url)
	const text = await readFile(url, "utf8")
	const result = parseDiagramJson(text)
	if (!result.ok) throw new Error(`${name} failed to parse: ${result.error}`)
	return result.document
}

describe("starter diagrams", () => {
	test.each(STARTERS)("$name parses as a valid v1 document", async ({ name }) => {
		const document = await readStarter(name)
		expect(document.version).toBe(1)
		expect(Number.isFinite(document.viewport.x)).toBe(true)
		expect(Number.isFinite(document.viewport.y)).toBe(true)
		expect(Number.isFinite(document.viewport.zoom)).toBe(true)

		const zones = document.nodes.filter((node): node is DiagramZoneNode => node.kind === "zone")
		const cards = document.nodes.filter((node): node is DiagramCardNode => node.kind === "node")
		expect(zones.length).toBeGreaterThanOrEqual(1)
		expect(cards.length).toBeGreaterThanOrEqual(8)
		expect(new Set(document.nodes.map((node) => node.id)).size).toBe(document.nodes.length)

		const zoneIds = new Set(zones.map((zone) => zone.id))
		const cardIds = new Set(cards.map((card) => card.id))
		for (const card of cards) {
			if (card.parentId !== undefined) {
				expect(zoneIds.has(card.parentId)).toBe(true)
			}
			if (card.data.binding !== undefined) {
				expect(isNodeBinding(card.data.binding)).toBe(true)
			}
		}

		expect(new Set(document.edges.map((edge) => edge.id)).size).toBe(document.edges.length)
		const allIds = [...document.nodes.map((node) => node.id), ...document.edges.map((edge) => edge.id)]
		expect(new Set(allIds).size).toBe(allIds.length)
		for (const edge of document.edges) {
			expect(cardIds.has(edge.source)).toBe(true)
			expect(cardIds.has(edge.target)).toBe(true)
			expect(["default", "dashed", "emphasis"]).toContain(edge.style)
		}
	})

	test.each(STARTERS)("$name uses spacious auto-layout positions", async ({ name }) => {
		const document = await readStarter(name)
		expect(document.nodes).toEqual(autoLayoutDocument(document).nodes)
	})

	test.each(STARTERS)("$name round-trips through serialization unchanged", async ({ name }) => {
		const document = await readStarter(name)
		const serialized = serializeDiagramDocument(document)
		const reparsed = parseDiagramJson(serialized)
		expect(reparsed.ok).toBe(true)
		if (!reparsed.ok) return
		expect(reparsed.document).toEqual(document)
		expect(serializeDiagramDocument(reparsed.document)).toBe(serialized)
	})

	test.each(STARTERS)("$name binds to real deployed entities and avoids absent ones", async ({
		name,
		systemId,
		containerBindings,
	}) => {
		const document = await readStarter(name)
		const cards = document.nodes.filter((node): node is DiagramCardNode => node.kind === "node")
		const bindings = cards.flatMap((card) => (card.data.binding ? [card.data.binding] : []))

		const systemBindings = bindings.filter((binding) => binding.kind === "system")
		expect(systemBindings.length).toBeGreaterThanOrEqual(1)
		expect(systemBindings.some((binding) => binding.systemId === systemId)).toBe(true)

		// There are no network monitors in the deployed hub data.
		expect(bindings.some((binding) => binding.kind === "monitor")).toBe(false)

		const boundContainers = bindings
			.filter((binding) => binding.kind === "container")
			.map((binding) => {
				if (binding.kind !== "container") throw new Error("unreachable")
				expect(binding.systemId).toBe(systemId)
				return binding.containerName
			})
		expect(boundContainers.sort()).toEqual([...containerBindings].sort())

		// Megumi has zero containers, so it must not contain container bindings.
		if (name === "megumi") {
			expect(boundContainers).toEqual([])
		}
	})

	test("starter documents only reference valid icons, node types, zone colors, and edge styles", async () => {
		for (const starter of STARTERS) {
			const document = await readStarter(starter.name)
			for (const node of document.nodes) {
				if (node.kind === "zone") {
					expect(DIAGRAM_ZONE_COLORS).toContain(node.data.color)
					continue
				}
				expect(DIAGRAM_NODE_TYPES).toContain(node.data.type)
				if (node.data.icon !== undefined) {
					expect(DIAGRAM_ICONS).toContain(node.data.icon)
				}
			}
			for (const edge of document.edges) {
				expect(DIAGRAM_EDGE_STYLES).toContain(edge.style)
			}
		}
	})
})
