import { describe, expect, mock, test } from "bun:test"
import type { DiagramDocument, DiagramNode } from "../src/features/diagrams/document"

mock.module("@lingui/core/macro", () => ({
	t: (strings: string | TemplateStringsArray) => (typeof strings === "string" ? strings : (strings?.[0] ?? "")),
	plural: (_count: number, forms: { other?: string }) => forms.other ?? "",
}))
mock.module("@lingui/react/macro", () => ({
	Trans: ({ children }: { children?: unknown }) => children,
	useLingui: () => ({ t: (value: string) => value }),
}))

const { parseDiagramDocument } = await import("../src/features/diagrams/document")
const { autoLayoutDocument } = await import("../src/features/diagrams/layout")
const { fromReactFlow, toReactFlow } = await import("../src/features/diagrams/canvas-model")

const card = (id: string, overrides: Record<string, unknown> = {}) => ({
	id,
	kind: "node",
	position: { x: 0, y: 0 },
	data: { label: id, type: "generic" },
	...overrides,
})

function buildDocument(): DiagramDocument {
	const result = parseDiagramDocument({
		version: 1,
		viewport: { x: 12, y: -8, zoom: 1.4 },
		nodes: [
			{
				id: "zone-1",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 100, height: 100 },
				data: { label: "Zone One", color: "blue" },
			},
			{
				id: "zone-2",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 50, height: 50 },
				data: { label: "Zone Two", color: "green" },
			},
			{
				id: "zone-empty",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 280, height: 200 },
				data: { label: "Empty Zone", color: "amber" },
			},
			card("card-1", {
				parentId: "zone-1",
				position: { x: 10, y: 10 },
				data: { label: "Frontend", sublabel: "Web", type: "frontend", icon: "globe" },
			}),
			card("card-2", {
				parentId: "zone-1",
				position: { x: 10, y: 10 },
				data: {
					label: "API",
					type: "backend",
					showLiveValues: true,
					binding: { kind: "system", systemId: "sys-1" },
				},
			}),
			card("card-3", {
				parentId: "zone-1",
				position: { x: 10, y: 10 },
				data: { label: "Worker", type: "service" },
			}),
			card("card-4", { parentId: "zone-2", position: { x: 5, y: 5 }, data: { label: "DB", type: "database" } }),
			card("card-5", { parentId: "zone-2", position: { x: 5, y: 5 }, data: { label: "Cache", type: "storage" } }),
			card("card-6", { position: { x: 0, y: 0 }, data: { label: "Ingress", type: "cloud" } }),
			card("card-7", { position: { x: 0, y: 0 }, data: { label: "Queue", type: "generic" } }),
			card("card-8", { position: { x: 0, y: 0 }, data: { label: "Monitor", type: "external" } }),
		],
		edges: [
			{ id: "e1", source: "card-1", target: "card-2", label: "Calls", style: "emphasis" },
			{ id: "e2", source: "card-2", target: "card-3", style: "dashed" },
			{ id: "e3", source: "card-4", target: "card-5", label: "Reads", style: "default" },
			{ id: "e4", source: "card-3", target: "card-6", label: "Publishes", style: "default" },
			{ id: "e5", source: "card-6", target: "card-7", style: "default" },
			{ id: "e6", source: "card-6", target: "card-8", style: "emphasis" },
		],
	})
	if (!result.ok) throw new Error(result.error)
	return result.document
}

const stripLayout = (node: DiagramNode) => {
	if (node.kind === "zone") {
		const { position: _position, size: _size, ...rest } = node
		return rest
	}
	const { position: _position, ...rest } = node
	return rest
}

describe("autoLayoutDocument", () => {
	test("preserves all non-layout fields and produces documents valid for parse/flow round-trips", () => {
		const document = buildDocument()
		const snapshot = JSON.parse(JSON.stringify(document)) as DiagramDocument

		const result = autoLayoutDocument(document)

		expect(document).toEqual(snapshot)
		expect(result).not.toBe(document)
		expect(result.version).toBe(document.version)
		expect(result.viewport).toEqual(document.viewport)
		expect(result.nodes.map((node) => node.id)).toEqual(document.nodes.map((node) => node.id))
		expect(result.edges).toEqual(document.edges)

		for (const original of document.nodes) {
			const updated = result.nodes.find((node) => node.id === original.id)
			expect(updated).toBeDefined()
			if (!updated) continue
			expect(stripLayout(updated)).toEqual(stripLayout(original))
			if (original.kind === "node") {
				expect(updated.kind === "node" ? updated.parentId : undefined).toBe(original.parentId)
			}
		}

		const reparsed = parseDiagramDocument(result)
		expect(reparsed.ok).toBe(true)
		if (reparsed.ok) expect(reparsed.document).toEqual(result)

		const graph = toReactFlow(result)
		expect(fromReactFlow(graph, result.viewport)).toEqual(result)
	})

	test("produces finite positions/sizes and is deterministic", () => {
		const document = buildDocument()
		const first = autoLayoutDocument(document)
		const second = autoLayoutDocument(document)
		const fromClone = autoLayoutDocument(JSON.parse(JSON.stringify(document)) as DiagramDocument)

		expect(second).toEqual(first)
		expect(fromClone).toEqual(first)

		for (const node of first.nodes) {
			expect(Number.isFinite(node.position.x)).toBe(true)
			expect(Number.isFinite(node.position.y)).toBe(true)
			if (node.kind === "zone") {
				expect(Number.isFinite(node.size.width)).toBe(true)
				expect(Number.isFinite(node.size.height)).toBe(true)
				expect(node.size.width).toBeGreaterThan(0)
				expect(node.size.height).toBeGreaterThan(0)
			}
		}
	})

	test("keeps zone children inside the zone and resizes zones to fit them", () => {
		const document = buildDocument()
		const result = autoLayoutDocument(document)
		const zones = new Map(result.nodes.filter((node) => node.kind === "zone").map((node) => [node.id, node]))

		const childCards = result.nodes.filter(
			(node): node is Extract<DiagramNode, { kind: "node" }> => node.kind === "node" && Boolean(node.parentId)
		)
		expect(childCards.length).toBeGreaterThan(0)

		for (const child of childCards) {
			const zone = zones.get(child.parentId ?? "")
			expect(zone).toBeDefined()
			if (!zone) continue
			expect(child.position.x).toBeGreaterThan(0)
			expect(child.position.y).toBeGreaterThan(0)
			expect(child.position.x).toBeLessThan(zone.size.width)
			expect(child.position.y).toBeLessThan(zone.size.height)
		}

		for (const [zoneId, originalSize] of [
			["zone-1", { width: 100, height: 100 }],
			["zone-2", { width: 50, height: 50 }],
		] as const) {
			const zone = zones.get(zoneId)
			const children = childCards.filter((child) => child.parentId === zoneId)
			expect(zone).toBeDefined()
			expect(children.length).toBeGreaterThan(0)
			if (!zone) continue
			const maxX = Math.max(...children.map((child) => child.position.x))
			const maxY = Math.max(...children.map((child) => child.position.y))
			expect(zone.size.width).toBeGreaterThan(originalSize.width)
			expect(zone.size.height).toBeGreaterThan(originalSize.height)
			expect(zone.size.width).toBeGreaterThan(maxX + 40)
			expect(zone.size.height).toBeGreaterThan(maxY + 40)
		}

		const emptyZone = zones.get("zone-empty")
		expect(emptyZone?.size).toEqual({ width: 280, height: 200 })
	})

	test("gives top-level nodes and zones distinct positions", () => {
		const result = autoLayoutDocument(buildDocument())
		const topLevel = result.nodes.filter((node) => node.kind === "zone" || (node.kind === "node" && !node.parentId))
		expect(topLevel.length).toBeGreaterThan(1)
		const coordinates = topLevel.map((node) => `${node.position.x},${node.position.y}`)
		expect(new Set(coordinates).size).toBe(topLevel.length)
	})

	test("returns a deep-equal empty document for an empty document", () => {
		const empty = parseDiagramDocument({ version: 1 })
		expect(empty.ok).toBe(true)
		if (!empty.ok) return
		const result = autoLayoutDocument(empty.document)
		expect(result).toEqual(empty.document)
	})

	test("leaves room between ranks and siblings for readable edge labels", () => {
		const parsed = parseDiagramDocument({
			version: 1,
			nodes: [card("a"), card("b"), card("c")],
			edges: [
				{ id: "e1", source: "a", target: "b", label: "A very long edge label", style: "default" },
				{ id: "e2", source: "b", target: "c", label: "Another long edge label", style: "default" },
			],
		})
		expect(parsed.ok).toBe(true)
		if (!parsed.ok) return

		const result = autoLayoutDocument(parsed.document)
		const byId = new Map(result.nodes.map((node) => [node.id, node]))
		const a = byId.get("a")
		const b = byId.get("b")
		const c = byId.get("c")
		expect(a && b && c).toBeTruthy()
		if (!a || !b || !c) return

		expect(b.position.x - (a.position.x + 200)).toBeGreaterThanOrEqual(160)
		expect(c.position.x - (b.position.x + 200)).toBeGreaterThanOrEqual(160)
	})

	test("lays out ungrouped nodes without edges at finite non-overlapping positions", () => {
		const parsed = parseDiagramDocument({
			version: 1,
			nodes: [card("a"), card("b"), card("c")],
		})
		expect(parsed.ok).toBe(true)
		if (!parsed.ok) return

		const result = autoLayoutDocument(parsed.document)
		const positions = result.nodes.map((node) => node.position)
		for (const position of positions) {
			expect(Number.isFinite(position.x)).toBe(true)
			expect(Number.isFinite(position.y)).toBe(true)
		}
		for (let i = 0; i < positions.length; i += 1) {
			for (let j = i + 1; j < positions.length; j += 1) {
				const a = positions[i]
				const b = positions[j]
				const separated = Math.abs(a.x - b.x) >= 50 || Math.abs(a.y - b.y) >= 50
				expect(separated).toBe(true)
			}
		}
	})
})
