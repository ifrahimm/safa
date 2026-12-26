import { describe, expect, test } from "bun:test"
import {
	addDiagramEdge,
	addDiagramNode,
	removeDiagramElements,
	updateCardData,
	updateEdgeData,
	updateZoneData,
} from "../src/features/diagrams/mutations"
import { DIAGRAM_VERSION, parseDiagramDocument } from "../src/features/diagrams/document"
import type { DiagramDocument, DiagramEdge, DiagramNode } from "../src/features/diagrams/document"

function buildDocument(): DiagramDocument {
	const result = parseDiagramDocument({
		version: DIAGRAM_VERSION,
		viewport: { x: 10, y: 20, zoom: 1.5 },
		nodes: [
			{
				id: "zone-1",
				kind: "zone",
				position: { x: 0, y: 0 },
				size: { width: 400, height: 300 },
				data: { label: "Zone One", color: "blue" },
			},
			{
				id: "zone-2",
				kind: "zone",
				position: { x: 500, y: 0 },
				size: { width: 360, height: 260 },
				data: { label: "Zone Two", color: "green" },
			},
			{
				id: "card-1",
				kind: "node",
				parentId: "zone-1",
				position: { x: 20, y: 40 },
				data: { label: "Card 1", sublabel: "One", type: "frontend" },
			},
			{
				id: "card-2",
				kind: "node",
				parentId: "zone-1",
				position: { x: 20, y: 140 },
				data: { label: "Card 2", type: "backend" },
			},
			{
				id: "card-3",
				kind: "node",
				parentId: "zone-2",
				position: { x: 20, y: 40 },
				data: { label: "Card 3", type: "database" },
			},
			{
				id: "card-4",
				kind: "node",
				position: { x: 900, y: 100 },
				data: { label: "Card 4", type: "generic" },
			},
		],
		edges: [
			{ id: "e1", source: "card-1", target: "card-2", label: "One to Two", style: "default" },
			{ id: "e2", source: "card-1", target: "card-4", style: "dashed" },
			{ id: "e3", source: "card-3", target: "card-4", label: "Three to Four", style: "emphasis" },
			{ id: "e4", source: "card-4", target: "card-3", style: "default" },
		],
	})
	if (!result.ok) throw new Error(result.error)
	return result.document
}

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T
}

describe("removeDiagramElements", () => {
	test("removes a zone, cascades to child cards, and drops incident edges", () => {
		const document = buildDocument()
		const snapshot = clone(document)

		const result = removeDiagramElements(document, ["zone-1"])

		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		expect(result.nodes.map((node) => node.id)).toEqual(["zone-2", "card-3", "card-4"])
		expect(result.edges.map((edge) => edge.id)).toEqual(["e3", "e4"])
		expect(result.version).toBe(document.version)
		expect(result.viewport).toEqual(document.viewport)
	})

	test("removes explicit nodes and edges, ignoring unknown ids", () => {
		const document = buildDocument()
		const snapshot = clone(document)

		const result = removeDiagramElements(document, ["card-1", "e3", "not-real"])
		expect(result.nodes.map((node) => node.id)).toEqual(["zone-1", "zone-2", "card-2", "card-3", "card-4"])
		// e1 and e2 are incident to removed card-1; e3 was requested directly.
		expect(result.edges.map((edge) => edge.id)).toEqual(["e4"])
		expect(document).toEqual(snapshot)

		const noop = removeDiagramElements(document, ["missing-id"])
		expect(noop).toEqual(document)
		expect(document).toEqual(snapshot)
	})

	test("returns a new document when ids is empty", () => {
		const document = buildDocument()
		const result = removeDiagramElements(document, [])
		expect(result).toEqual(document)
		expect(result).not.toBe(document)
		expect(result.nodes).not.toBe(document.nodes)
		expect(result.edges).not.toBe(document.edges)
	})

	test("drops colliding edge ids during parse so deleting remaining edges keeps nodes", () => {
		const parsed = parseDiagramDocument({
			version: DIAGRAM_VERSION,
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
				{ id: "e-valid", source: "card-1", target: "card-2", style: "default" },
			],
		})
		if (!parsed.ok) throw new Error(parsed.error)
		expect(parsed.document.edges.map((edge) => edge.id)).toEqual(["e-valid"])

		const result = removeDiagramElements(parsed.document, ["e-valid"])
		expect(result.edges).toEqual([])
		expect(result.nodes.map((node) => node.id)).toEqual(["zone-1", "card-1", "card-2"])
	})
})

describe("update functions", () => {
	test("updateCardData patches card data immutably", () => {
		const document = buildDocument()
		const snapshot = clone(document)

		const result = updateCardData(document, "card-1", {
			label: "Renamed",
			showLiveValues: true,
			sublabel: undefined,
		})

		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		const card = result.nodes.find((node) => node.id === "card-1")
		expect(card?.kind === "node" ? card.data : undefined).toEqual({
			label: "Renamed",
			type: "frontend",
			showLiveValues: true,
		})
		expect(card).not.toBe(document.nodes.find((node) => node.id === "card-1"))
		expect(result.edges).toEqual(document.edges)
		expect(result.nodes.find((node) => node.id === "card-2")).toBe(document.nodes.find((node) => node.id === "card-2"))
	})

	test("updateCardData ignores unknown ids and zones", () => {
		const document = buildDocument()
		expect(updateCardData(document, "missing", { label: "X" })).toEqual(document)
		expect(updateCardData(document, "zone-1", { label: "X" })).toEqual(document)
	})

	test("updateZoneData patches zone data immutably", () => {
		const document = buildDocument()
		const snapshot = clone(document)

		const result = updateZoneData(document, "zone-1", { label: "Production", color: "amber" })
		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		const zone = result.nodes.find((node) => node.id === "zone-1")
		expect(zone?.kind === "zone" ? zone.data : undefined).toEqual({ label: "Production", color: "amber" })
		expect(zone).not.toBe(document.nodes.find((node) => node.id === "zone-1"))
		expect(result.nodes.find((node) => node.id === "card-1")).toBe(document.nodes.find((node) => node.id === "card-1"))
		expect(updateZoneData(document, "card-1", { label: "Nope" })).toEqual(document)
	})

	test("updateEdgeData patches edge label and style immutably", () => {
		const document = buildDocument()
		const snapshot = clone(document)

		const result = updateEdgeData(document, "e1", { label: "Renamed edge", style: "dashed" })
		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		expect(result.edges.find((edge) => edge.id === "e1")).toEqual({
			id: "e1",
			source: "card-1",
			target: "card-2",
			label: "Renamed edge",
			style: "dashed",
		})
		expect(result.edges.find((edge) => edge.id === "e2")).toBe(document.edges.find((edge) => edge.id === "e2"))

		const cleared = updateEdgeData(document, "e1", { label: undefined })
		const clearedEdge = cleared.edges.find((edge) => edge.id === "e1") as DiagramEdge
		expect(clearedEdge).toEqual({ id: "e1", source: "card-1", target: "card-2", style: "default" })
		expect("label" in clearedEdge).toBe(false)

		expect(updateEdgeData(document, "missing", { style: "emphasis" })).toEqual(document)
	})
})

describe("add functions", () => {
	test("addDiagramNode appends cards while keeping zones before cards", () => {
		const document = buildDocument()
		const snapshot = clone(document)
		const newCard: DiagramNode = {
			id: "card-5",
			kind: "node",
			parentId: "zone-1",
			position: { x: 40, y: 200 },
			data: { label: "Card 5", type: "security" },
		}

		const result = addDiagramNode(document, newCard)
		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		expect(result.nodes).toEqual([...document.nodes, newCard])
		expect(result.nodes.map((node) => node.id)).toEqual([
			"zone-1",
			"zone-2",
			"card-1",
			"card-2",
			"card-3",
			"card-4",
			"card-5",
		])
		expect(result.edges).toEqual(document.edges)
	})

	test("addDiagramNode inserts a new zone before all cards", () => {
		const document = buildDocument()
		const newZone: DiagramNode = {
			id: "zone-3",
			kind: "zone",
			position: { x: 1000, y: 0 },
			size: { width: 320, height: 240 },
			data: { label: "Zone Three", color: "violet" },
		}

		const result = addDiagramNode(document, newZone)
		const kinds = result.nodes.map((node) => node.kind)
		const firstCardIndex = kinds.indexOf("node")
		expect(kinds.lastIndexOf("zone")).toBeLessThan(firstCardIndex)
		expect(result.nodes.map((node) => node.id)).toEqual([
			"zone-1",
			"zone-2",
			"zone-3",
			"card-1",
			"card-2",
			"card-3",
			"card-4",
		])
	})

	test("addDiagramEdge appends an edge without mutating the input", () => {
		const document = buildDocument()
		const snapshot = clone(document)
		const edge: DiagramEdge = {
			id: "e5",
			source: "card-2",
			target: "card-4",
			label: "New",
			style: "emphasis",
		}

		const result = addDiagramEdge(document, edge)
		expect(result).not.toBe(document)
		expect(document).toEqual(snapshot)
		expect(result.edges).toEqual([...document.edges, edge])
		expect(result.nodes).toEqual(document.nodes)
	})
})
