import { describe, expect, test } from "bun:test"
import {
	DIAGRAM_EDGE_STYLES,
	DIAGRAM_ICONS,
	DIAGRAM_NODE_TYPES,
	DIAGRAM_VERSION,
	DIAGRAM_ZONE_COLORS,
	createEmptyDocument,
	createNodeId,
	isNodeBinding,
	parseDiagramDocument,
	parseDiagramJson,
	serializeDiagramDocument,
} from "../src/features/diagrams/document"
import type { NodeBinding } from "../src/features/live/bindings"

const okDocument = (input: unknown) => {
	const result = parseDiagramDocument(input)
	if (!result.ok) throw new Error(`expected ok result, got: ${result.error}`)
	return result.document
}

describe("diagram document constants", () => {
	test("exposes the v1 constants", () => {
		expect(DIAGRAM_VERSION).toBe(1)
		expect(DIAGRAM_NODE_TYPES).toContain("generic")
		expect(DIAGRAM_NODE_TYPES).toContain("container")
		expect(DIAGRAM_ICONS).toContain("server")
		expect(DIAGRAM_ZONE_COLORS).toContain("rose")
		expect(DIAGRAM_EDGE_STYLES).toEqual(["default", "dashed", "emphasis"])
	})
})

describe("createEmptyDocument", () => {
	test("returns the canonical empty v1 document", () => {
		expect(createEmptyDocument()).toEqual({
			version: 1,
			viewport: { x: 0, y: 0, zoom: 1 },
			nodes: [],
			edges: [],
		})
	})

	test("returns fresh collections on each call", () => {
		const first = createEmptyDocument()
		first.nodes.push({
			id: "card-1",
			kind: "node",
			position: { x: 0, y: 0 },
			data: { label: "Card", type: "generic" },
		})
		expect(createEmptyDocument().nodes).toEqual([])
	})
})

describe("parseDiagramDocument rejections", () => {
	test.each([
		["null", null],
		["undefined", undefined],
		["array", []],
		["string", "diagram"],
		["number", 42],
		["boolean", true],
		["version 2", { version: 2 }],
		["missing version", {}],
		["non-array nodes", { version: 1, nodes: "bad" }],
		["non-array edges", { version: 1, edges: { a: 1 } }],
	])("rejects %s", (_name, input) => {
		const result = parseDiagramDocument(input)
		expect(result.ok).toBe(false)
		if (result.ok) return
		expect(result.error.length).toBeGreaterThan(0)
	})
})

describe("parseDiagramDocument normalization", () => {
	test("fills missing collections and viewport for {version:1}", () => {
		expect(okDocument({ version: 1 })).toEqual({
			version: 1,
			viewport: { x: 0, y: 0, zoom: 1 },
			nodes: [],
			edges: [],
		})
	})

	test("preserves finite viewport values and falls back for missing or non-finite ones", () => {
		expect(okDocument({ version: 1, viewport: { x: 12.5, y: -8, zoom: 1.75 } }).viewport).toEqual({
			x: 12.5,
			y: -8,
			zoom: 1.75,
		})
		expect(okDocument({ version: 1, viewport: { x: Number.NaN, y: Infinity, zoom: -Infinity } }).viewport).toEqual({
			x: 0,
			y: 0,
			zoom: 1,
		})
		expect(okDocument({ version: 1, viewport: { x: "3", y: null, zoom: "2" } }).viewport).toEqual({
			x: 0,
			y: 0,
			zoom: 1,
		})
	})

	test("trims labels and sublabels, omitting empty optional values", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "card-1",
					kind: "node",
					position: { x: 1, y: 2 },
					data: { label: "  Web Server  ", sublabel: "  Public  ", type: "frontend" },
				},
				{
					id: "card-2",
					kind: "node",
					position: { x: 3, y: 4 },
					data: { label: "  Worker  ", sublabel: "   ", type: "backend" },
				},
			],
		})
		expect(document.nodes).toEqual([
			{
				id: "card-1",
				kind: "node",
				position: { x: 1, y: 2 },
				data: { label: "Web Server", sublabel: "Public", type: "frontend" },
			},
			{
				id: "card-2",
				kind: "node",
				position: { x: 3, y: 4 },
				data: { label: "Worker", type: "backend" },
			},
		])
	})

	test("normalizes card type, icon, showLiveValues, and binding", () => {
		const validBinding: NodeBinding = { kind: "container", systemId: "sys-1", containerName: "nginx" }
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "card-1",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Card",
						type: "not-a-type",
						icon: "not-an-icon",
						showLiveValues: "yes",
						binding: { kind: "unknown", systemId: "sys-1" },
					},
				},
				{
					id: "card-2",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Bound",
						type: "container",
						icon: "box",
						showLiveValues: true,
						binding: validBinding,
					},
				},
				{
					id: "card-3",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Bad bindings",
						type: "system",
						icon: "shield",
						binding: { kind: "system", systemId: "" },
					},
				},
				{
					id: "card-4",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Bad container binding",
						type: "service",
						binding: { kind: "container", systemId: "sys-1", containerName: 42 },
					},
				},
			],
		})
		expect(document.nodes).toEqual([
			{
				id: "card-1",
				kind: "node",
				position: { x: 0, y: 0 },
				data: { label: "Card", type: "generic" },
			},
			{
				id: "card-2",
				kind: "node",
				position: { x: 0, y: 0 },
				data: { label: "Bound", type: "container", icon: "box", showLiveValues: true, binding: validBinding },
			},
			{
				id: "card-3",
				kind: "node",
				position: { x: 0, y: 0 },
				data: { label: "Bad bindings", type: "system", icon: "shield" },
			},
			{
				id: "card-4",
				kind: "node",
				position: { x: 0, y: 0 },
				data: { label: "Bad container binding", type: "service" },
			},
		])
	})

	test("skips invalid node entries and keeps the first duplicate id", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				null,
				"string",
				{},
				{ id: "", kind: "node", data: { label: "Empty id" } },
				{ id: "bad-kind", kind: "other", data: { label: "Bad kind" } },
				{
					id: "dup",
					kind: "node",
					position: { x: 1, y: 1 },
					data: { label: "First", type: "generic" },
				},
				{
					id: "dup",
					kind: "node",
					position: { x: 9, y: 9 },
					data: { label: "Second", type: "generic" },
				},
			],
		})
		expect(document.nodes).toEqual([
			{ id: "dup", kind: "node", position: { x: 1, y: 1 }, data: { label: "First", type: "generic" } },
		])
	})

	test("defaults non-finite node positions to zero", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "card-1",
					kind: "node",
					position: { x: Infinity, y: "bad" },
					data: { label: "Card", type: "generic" },
				},
				{ id: "card-2", kind: "node", data: { label: "No position", type: "generic" } },
			],
		})
		expect(document.nodes.map((node) => node.position)).toEqual([
			{ x: 0, y: 0 },
			{ x: 0, y: 0 },
		])
	})

	test("normalizes zone size and color, strips parentId, and orders zones before cards", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "card-1",
					kind: "node",
					parentId: "zone-1",
					position: { x: 10, y: 20 },
					data: { label: "Inside", type: "backend" },
				},
				{
					id: "zone-1",
					kind: "zone",
					parentId: "zone-2",
					position: { x: 0, y: 0 },
					size: { width: 640, height: 480 },
					data: { label: "  Production  ", color: "blue" },
				},
				{
					id: "zone-2",
					kind: "zone",
					position: { x: 5, y: 5 },
					size: { width: "wide", height: Number.NaN },
					data: { label: "Fallback Zone", color: "not-a-color" },
				},
			],
		})
		expect(document.nodes).toEqual([
			{
				id: "zone-1",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 640, height: 480 },
				data: { label: "Production", color: "blue" },
			},
			{
				id: "zone-2",
				kind: "zone",
				position: { x: 5, y: 5 },
				size: { width: 360, height: 260 },
				data: { label: "Fallback Zone", color: "default" },
			},
			{
				id: "card-1",
				kind: "node",
				parentId: "zone-1",
				position: { x: 10, y: 20 },
				data: { label: "Inside", type: "backend" },
			},
		])
		expect("parentId" in document.nodes[0]).toBe(false)
		expect("parentId" in document.nodes[1]).toBe(false)
	})

	test("clears card parentIds that do not reference a surviving zone", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "card-missing-parent",
					kind: "node",
					parentId: "does-not-exist",
					position: { x: 0, y: 0 },
					data: { label: "Missing parent", type: "generic" },
				},
				{
					id: "card-card-parent",
					kind: "node",
					parentId: "card-missing-parent",
					position: { x: 0, y: 0 },
					data: { label: "Card parent", type: "generic" },
				},
				{
					id: "zone-invalid",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 100, height: 100 },
					data: { label: "Odd zone", color: "amber" },
				},
				{
					id: "card-valid-parent",
					kind: "node",
					parentId: "zone-invalid",
					position: { x: 0, y: 0 },
					data: { label: "Valid parent", type: "generic" },
				},
			],
		})
		const cards = document.nodes.filter((node) => node.kind === "node")
		expect(cards[0]).not.toHaveProperty("parentId")
		expect(cards[1]).not.toHaveProperty("parentId")
		expect(cards[2]).toMatchObject({ id: "card-valid-parent", parentId: "zone-invalid" })
	})

	test("normalizes edges, drops invalid/orphan edges, and omits empty labels", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{ id: "a", kind: "node", position: { x: 0, y: 0 }, data: { label: "A", type: "frontend" } },
				{ id: "b", kind: "node", position: { x: 0, y: 0 }, data: { label: "B", type: "backend" } },
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 100, height: 100 },
					data: { label: "Zone", color: "default" },
				},
			],
			edges: [
				{ id: "e1", source: "a", target: "b", label: "  Calls  ", style: "emphasis" },
				{ id: "e2", source: "a", target: "zone-1", style: "bogus" },
				{ id: "e3", source: "a", target: "b", label: "   ", style: "dashed" },
				{ id: "e1", source: "b", target: "a", style: "default" },
				{ id: "e-missing-source", target: "b", style: "default" },
				{ id: "e-missing-target", source: "a", style: "default" },
				{ id: "e-empty-source", source: "", target: "b", style: "default" },
				{ id: "e-unknown-source", source: "ghost", target: "b", style: "default" },
				{ id: "e-unknown-target", source: "a", target: "ghost", style: "default" },
				{ id: "", source: "a", target: "b", style: "default" },
				null,
			],
		})
		expect(document.edges).toEqual([
			{ id: "e1", source: "a", target: "b", label: "Calls", style: "emphasis" },
			{ id: "e3", source: "a", target: "b", style: "dashed" },
		])
	})

	test("drops edges whose source or target is a zone", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{ id: "card-1", kind: "node", position: { x: 0, y: 0 }, data: { label: "Card", type: "generic" } },
				{ id: "card-2", kind: "node", position: { x: 0, y: 0 }, data: { label: "Card 2", type: "generic" } },
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 100, height: 100 },
					data: { label: "Zone", color: "default" },
				},
			],
			edges: [
				{ id: "card-to-zone", source: "card-1", target: "zone-1", style: "default" },
				{ id: "zone-to-card", source: "zone-1", target: "card-2", style: "default" },
				{ id: "zone-to-zone", source: "zone-1", target: "zone-1", style: "default" },
				{ id: "card-to-card", source: "card-1", target: "card-2", style: "default" },
			],
		})
		expect(document.edges).toEqual([{ id: "card-to-card", source: "card-1", target: "card-2", style: "default" }])
	})

	test("drops edges whose id collides with a card or zone id and keeps edge-edge dedupe", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{ id: "card-1", kind: "node", position: { x: 0, y: 0 }, data: { label: "Card", type: "generic" } },
				{ id: "card-2", kind: "node", position: { x: 0, y: 0 }, data: { label: "Card 2", type: "generic" } },
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 100, height: 100 },
					data: { label: "Zone", color: "default" },
				},
			],
			edges: [
				{ id: "card-1", source: "card-1", target: "card-2", style: "default" },
				{ id: "zone-1", source: "card-1", target: "card-2", style: "default" },
				{ id: "shared-edge", source: "card-1", target: "card-2", style: "dashed" },
				{ id: "shared-edge", source: "card-2", target: "card-1", style: "emphasis" },
				{ id: "valid-edge", source: "card-1", target: "card-2", style: "emphasis" },
			],
		})
		expect(document.nodes.map((node) => node.id)).toEqual(["zone-1", "card-1", "card-2"])
		expect(document.edges).toEqual([
			{ id: "shared-edge", source: "card-1", target: "card-2", style: "dashed" },
			{ id: "valid-edge", source: "card-1", target: "card-2", style: "emphasis" },
		])
	})

	test("trims binding identifiers and drops bindings empty after trimming", () => {
		const document = okDocument({
			version: 1,
			nodes: [
				{
					id: "system-binding",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "System", type: "system", binding: { kind: "system", systemId: "  sys-1  " } },
				},
				{
					id: "container-binding",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Container",
						type: "container",
						binding: { kind: "container", systemId: " sys-1 ", containerName: " nginx " },
					},
				},
				{
					id: "service-binding",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Service",
						type: "service",
						binding: { kind: "service", systemId: " sys-1 ", serviceName: " nginx.service " },
					},
				},
				{
					id: "monitor-binding",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "Monitor", type: "monitor", binding: { kind: "monitor", monitorId: " mon-1 " } },
				},
				{
					id: "blank-system",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "Blank system", type: "system", binding: { kind: "system", systemId: "   " } },
				},
				{
					id: "blank-container",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Blank container",
						type: "container",
						binding: { kind: "container", systemId: "sys-1", containerName: "   " },
					},
				},
				{
					id: "blank-service",
					kind: "node",
					position: { x: 0, y: 0 },
					data: {
						label: "Blank service",
						type: "service",
						binding: { kind: "service", systemId: "  ", serviceName: "nginx.service" },
					},
				},
				{
					id: "blank-monitor",
					kind: "node",
					position: { x: 0, y: 0 },
					data: { label: "Blank monitor", type: "monitor", binding: { kind: "monitor", monitorId: "  " } },
				},
			],
		})
		expect(document.nodes.map((node) => (node.kind === "node" ? node.data.binding : undefined))).toEqual([
			{ kind: "system", systemId: "sys-1" },
			{ kind: "container", systemId: "sys-1", containerName: "nginx" },
			{ kind: "service", systemId: "sys-1", serviceName: "nginx.service" },
			{ kind: "monitor", monitorId: "mon-1" },
			undefined,
			undefined,
			undefined,
			undefined,
		])
	})
})

describe("JSON import/export", () => {
	test("parseDiagramJson rejects malformed JSON with a non-empty error", () => {
		const result = parseDiagramJson("{not json")
		expect(result.ok).toBe(false)
		if (result.ok) return
		expect(result.error.length).toBeGreaterThan(0)
	})

	test("serializes with 2-space indentation", () => {
		const document = createEmptyDocument()
		const text = serializeDiagramDocument(document)
		expect(text).toBe(JSON.stringify(document, null, 2))
		expect(text).toContain('\n  "version": 1')
	})

	test("round-trips normalized documents", () => {
		const input = {
			version: 1,
			viewport: { x: 24, y: -12, zoom: 1.25 },
			nodes: [
				{
					id: "zone-1",
					kind: "zone",
					position: { x: 0, y: 0 },
					size: { width: 500, height: 400 },
					data: { label: " Zone ", color: "green" },
				},
				{
					id: "card-1",
					kind: "node",
					parentId: "zone-1",
					position: { x: 40, y: 60 },
					data: {
						label: " API ",
						sublabel: " HTTP ",
						type: "backend",
						icon: "server",
						showLiveValues: true,
						binding: { kind: "monitor", monitorId: "mon-1" },
					},
				},
				{
					id: "card-2",
					kind: "node",
					parentId: "zone-1",
					position: { x: 80, y: 100 },
					data: { label: "DB", type: "database", icon: "database" },
				},
			],
			edges: [{ id: "edge-1", source: "card-1", target: "card-2", label: "SQL", style: "default" }],
		}
		const first = okDocument(input)
		const exported = serializeDiagramDocument(first)
		const reparsed = parseDiagramJson(exported)
		expect(reparsed.ok).toBe(true)
		if (!reparsed.ok) return
		expect(reparsed.document).toEqual(first)
	})
})

describe("createNodeId", () => {
	test("uses the requested prefix and generates unique ids", () => {
		const first = createNodeId("zone")
		const second = createNodeId("zone")
		expect(first.startsWith("zone-")).toBe(true)
		expect(second.startsWith("zone-")).toBe(true)
		expect(first).not.toBe(second)
	})

	test("falls back to a non-empty prefix", () => {
		const id = createNodeId()
		expect(id.length).toBeGreaterThan(0)
		expect(id).not.toStartWith("-")
	})
})

describe("isNodeBinding", () => {
	test("accepts all four valid binding kinds", () => {
		expect(isNodeBinding({ kind: "system", systemId: "sys-1" })).toBe(true)
		expect(isNodeBinding({ kind: "container", systemId: "sys-1", containerName: "nginx" })).toBe(true)
		expect(isNodeBinding({ kind: "service", systemId: "sys-1", serviceName: "docker" })).toBe(true)
		expect(isNodeBinding({ kind: "monitor", monitorId: "mon-1" })).toBe(true)
		expect(isNodeBinding({ kind: "system", systemId: " sys-1 " })).toBe(true)
	})

	test("rejects malformed and unknown bindings", () => {
		expect(isNodeBinding(null)).toBe(false)
		expect(isNodeBinding(undefined)).toBe(false)
		expect(isNodeBinding("system")).toBe(false)
		expect(isNodeBinding([])).toBe(false)
		expect(isNodeBinding({})).toBe(false)
		expect(isNodeBinding({ kind: "unknown", systemId: "sys-1" })).toBe(false)
		expect(isNodeBinding({ kind: "system", systemId: "" })).toBe(false)
		expect(isNodeBinding({ kind: "system", systemId: "   " })).toBe(false)
		expect(isNodeBinding({ kind: "system" })).toBe(false)
		expect(isNodeBinding({ kind: "container", systemId: "sys-1" })).toBe(false)
		expect(isNodeBinding({ kind: "container", systemId: "sys-1", containerName: "  " })).toBe(false)
		expect(isNodeBinding({ kind: "service", systemId: "sys-1", serviceName: "" })).toBe(false)
		expect(isNodeBinding({ kind: "monitor", monitorId: "" })).toBe(false)
	})
})
