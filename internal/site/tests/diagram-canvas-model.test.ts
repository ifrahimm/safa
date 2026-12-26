import { describe, expect, mock, test } from "bun:test"
import type { ContainerRecord, NetworkMonitorRecord, SystemRecord, SystemdRecord } from "../src/types"
import type { DiagramDocument } from "../src/features/diagrams/document"
import type { DiagramCardFlowData, DiagramFlowNode } from "../src/features/diagrams/canvas-model"

mock.module("@lingui/core/macro", () => ({
	t: (strings: string | TemplateStringsArray) => (typeof strings === "string" ? strings : (strings?.[0] ?? "")),
	plural: (_count: number, forms: { other?: string }) => forms.other ?? "",
}))
mock.module("@lingui/react/macro", () => ({
	Trans: ({ children }: { children?: unknown }) => children,
	useLingui: () => ({ t: (value: string) => value }),
}))

const { ContainerHealth } = await import("../src/lib/enums")
const { parseDiagramDocument } = await import("../src/features/diagrams/document")
const { applyLiveStates, fromReactFlow, toReactFlow } = await import("../src/features/diagrams/canvas-model")
const { isDiagramDirty } = await import("../src/features/diagrams/history")
const { resolveBinding } = await import("../src/features/live/bindings")
type LiveSnapshot = import("../src/features/live/bindings").LiveSnapshot

const makeSystem = (id: string, name: string, status: SystemRecord["status"]): SystemRecord =>
	({ id, name, status, info: { cpu: 12, mp: 34 } }) as unknown as SystemRecord

const makeContainer = (systemId: string, name: string, overrides: Partial<ContainerRecord> = {}): ContainerRecord =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		image: "nginx:latest",
		health: ContainerHealth.None,
		status: "Up 2 hours",
		cpu: 0.4,
		memory: 128,
		...overrides,
	}) as unknown as ContainerRecord

const makeService = (systemId: string, name: string): SystemdRecord =>
	({
		id: `${systemId}-${name}`,
		system: systemId,
		name,
		state: 1,
		sub: 1,
		cpu: 0.2,
		memory: 64 * 1024 * 1024,
	}) as unknown as SystemdRecord

const systemRecord = makeSystem("sys-1", "Megumi", "up")
const containerRecord = makeContainer("sys-1", "nginx", { health: ContainerHealth.Healthy })
const serviceRecord = makeService("sys-1", "nginx.service")

const healthySnapshot: LiveSnapshot = {
	systems: { "sys-1": systemRecord },
	containers: [containerRecord],
	services: [serviceRecord],
	monitors: [] as NetworkMonitorRecord[],
}

function buildDocument(): DiagramDocument {
	const result = parseDiagramDocument({
		version: 1,
		viewport: { x: 24, y: -16, zoom: 1.25 },
		nodes: [
			{
				id: "zone-1",
				kind: "zone",
				position: { x: 100, y: 80 },
				size: { width: 420, height: 320 },
				data: { label: "Production", color: "blue" },
			},
			{
				id: "card-nginx",
				kind: "node",
				parentId: "zone-1",
				position: { x: 24, y: 40 },
				data: {
					label: "Nginx",
					sublabel: "Web",
					type: "container",
					icon: "box",
					showLiveValues: true,
					binding: { kind: "container", systemId: "sys-1", containerName: "nginx" },
				},
			},
			{
				id: "card-api",
				kind: "node",
				parentId: "zone-1",
				position: { x: 240, y: 40 },
				data: {
					label: "API",
					type: "service",
					binding: { kind: "service", systemId: "sys-1", serviceName: "nginx.service" },
				},
			},
			{
				id: "card-missing",
				kind: "node",
				parentId: "zone-1",
				position: { x: 240, y: 180 },
				data: {
					label: "Ghost",
					type: "container",
					binding: { kind: "container", systemId: "sys-1", containerName: "ghost" },
				},
			},
			{
				id: "card-static",
				kind: "node",
				position: { x: 580, y: 120 },
				data: { label: "External", type: "external" },
			},
		],
		edges: [
			{ id: "edge-1", source: "card-nginx", target: "card-api", label: "calls", style: "emphasis" },
			{ id: "edge-2", source: "card-api", target: "card-missing", style: "dashed" },
			{ id: "edge-3", source: "card-api", target: "card-static", style: "default" },
		],
	})
	if (!result.ok) throw new Error(result.error)
	return result.document
}

function cardLive(node: DiagramFlowNode | undefined) {
	return (node?.data as DiagramCardFlowData).live
}

describe("toReactFlow", () => {
	test("maps zones, cards, bindings, and edges to React Flow shapes", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)

		expect(graph.nodes.map((node) => node.id)).toEqual([
			"zone-1",
			"card-nginx",
			"card-api",
			"card-missing",
			"card-static",
		])

		const zoneNode = graph.nodes.find((node) => node.id === "zone-1")
		expect(zoneNode?.type).toBe("diagramZone")
		expect(zoneNode?.style).toMatchObject({ width: 420, height: 320 })
		expect(zoneNode?.parentId).toBeUndefined()

		const nginxNode = graph.nodes.find((node) => node.id === "card-nginx")
		const sourceCard = document.nodes.find((node) => node.id === "card-nginx")
		expect(nginxNode?.type).toBe("diagramCard")
		expect(nginxNode?.parentId).toBe("zone-1")
		expect(nginxNode?.data.diagramNode).toEqual(sourceCard)
		expect(cardLive(nginxNode)).toEqual(
			resolveBinding({ kind: "container", systemId: "sys-1", containerName: "nginx" }, healthySnapshot)
		)
		expect(cardLive(nginxNode)).toMatchObject({ status: "good", resolved: true })

		const callsEdge = graph.edges.find((edge) => edge.id === "edge-1")
		expect(callsEdge).toMatchObject({
			source: "card-nginx",
			target: "card-api",
			label: "calls",
			type: "smoothstep",
			data: { style: "emphasis" },
			labelShowBg: true,
			labelBgPadding: [8, 4],
			labelBgBorderRadius: 6,
			labelBgStyle: { fill: "var(--card)", stroke: "var(--border)", strokeWidth: 1 },
			labelStyle: { fill: "var(--foreground)", fontSize: 11, fontWeight: 600 },
		})
		expect(callsEdge?.markerEnd).toBeTruthy()

		const dashedEdge = graph.edges.find((edge) => edge.id === "edge-2")
		expect(dashedEdge?.label).toBeUndefined()
		expect(dashedEdge?.labelShowBg).toBeUndefined()
		expect(dashedEdge?.data?.style).toBe("dashed")
		expect(dashedEdge?.style?.strokeDasharray).toBeTruthy()

		const defaultEdge = graph.edges.find((edge) => edge.id === "edge-3")
		expect(defaultEdge?.data?.style).toBe("default")
		expect(defaultEdge?.style?.strokeDasharray).toBeUndefined()
		expect(Number(callsEdge?.style?.strokeWidth)).toBeGreaterThan(Number(defaultEdge?.style?.strokeWidth))
	})

	test("orders zone nodes before child cards even when input nodes are unordered", () => {
		const document = buildDocument()
		const unordered: DiagramDocument = {
			...document,
			nodes: [...document.nodes].reverse(),
		}
		const graph = toReactFlow(unordered, healthySnapshot)
		const firstCardIndex = graph.nodes.findIndex((node) => node.type === "diagramCard")
		const lastZoneIndex = graph.nodes.map((node) => node.type).lastIndexOf("diagramZone")
		expect(lastZoneIndex).toBeGreaterThanOrEqual(0)
		expect(lastZoneIndex).toBeLessThan(firstCardIndex)
	})

	test("resolves unresolved bindings to unknown and static nodes to static", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)

		expect(cardLive(graph.nodes.find((node) => node.id === "card-missing"))).toEqual({
			status: "unknown",
			resolved: false,
		})
		expect(cardLive(graph.nodes.find((node) => node.id === "card-static"))).toEqual({
			status: "static",
			resolved: true,
		})
	})

	test("treats bound nodes as unresolved when no snapshot is supplied", () => {
		const graph = toReactFlow(buildDocument())
		expect(cardLive(graph.nodes.find((node) => node.id === "card-nginx"))).toEqual({
			status: "unknown",
			resolved: false,
		})
		expect(cardLive(graph.nodes.find((node) => node.id === "card-static"))).toEqual({
			status: "static",
			resolved: true,
		})
	})
})

describe("applyLiveStates", () => {
	test("updates only card live state when a container becomes unhealthy or missing", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)

		const unhealthySnapshot: LiveSnapshot = {
			...healthySnapshot,
			containers: [makeContainer("sys-1", "nginx", { health: ContainerHealth.Unhealthy })],
		}
		const unhealthyGraph = applyLiveStates(graph, unhealthySnapshot)
		const unhealthyNginx = unhealthyGraph.nodes.find((node) => node.id === "card-nginx")
		expect(cardLive(unhealthyNginx)).toMatchObject({ status: "bad", resolved: true })
		expect(cardLive(graph.nodes.find((node) => node.id === "card-nginx"))).toMatchObject({
			status: "good",
			resolved: true,
		})
		expect(unhealthyNginx).not.toBe(graph.nodes.find((node) => node.id === "card-nginx"))

		// Unaffected nodes and edges keep their references.
		expect(unhealthyGraph.nodes.find((node) => node.id === "card-api")).toBe(
			graph.nodes.find((node) => node.id === "card-api")
		)
		expect(unhealthyGraph.nodes.find((node) => node.id === "zone-1")).toBe(
			graph.nodes.find((node) => node.id === "zone-1")
		)
		expect(unhealthyGraph.edges).toBe(graph.edges)

		const missingSnapshot: LiveSnapshot = { ...healthySnapshot, containers: [] }
		const missingGraph = applyLiveStates(unhealthyGraph, missingSnapshot)
		expect(cardLive(missingGraph.nodes.find((node) => node.id === "card-nginx"))).toEqual({
			status: "unknown",
			resolved: false,
		})

		// Geometry, labels, parent links, and edges are byte-for-byte identical.
		const stripLive = (nodes: DiagramFlowNode[]) =>
			nodes.map((node) => ({
				...node,
				data: { ...node.data, live: undefined },
			}))
		expect(stripLive(missingGraph.nodes)).toEqual(stripLive(graph.nodes))
		expect(missingGraph.edges).toEqual(graph.edges)

		// Document round-trip stays unchanged and clean.
		const roundTripped = fromReactFlow(missingGraph, document.viewport)
		expect(roundTripped).toEqual(document)
		expect(isDiagramDirty(roundTripped, document)).toBe(false)
	})
})

describe("fromReactFlow", () => {
	test("round-trips edited positions, zone size, parent, and added edges", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)

		const editedNodes = graph.nodes.map((node) => {
			if (node.id === "zone-1") {
				return { ...node, style: { ...node.style, width: 520, height: 410 } }
			}
			if (node.id === "card-api") {
				return { ...node, position: { x: node.position.x + 15, y: node.position.y - 5 } }
			}
			if (node.id === "card-static") {
				return { ...node, parentId: "zone-1" }
			}
			return node
		})
		const editedEdges = [
			...graph.edges,
			{
				id: "edge-new",
				source: "card-nginx",
				target: "card-static",
				label: "  new  ",
				type: "smoothstep",
				data: { style: "dashed" as const },
			},
			{
				id: "edge-ghost",
				source: "card-nginx",
				target: "ghost",
				type: "smoothstep",
				data: { style: "default" as const },
			},
		]

		const result = fromReactFlow({ nodes: editedNodes, edges: editedEdges }, document.viewport)

		const zone = result.nodes.find((node) => node.id === "zone-1")
		expect(zone?.kind === "zone" ? zone.size : undefined).toEqual({ width: 520, height: 410 })
		expect(zone?.position).toEqual({ x: 100, y: 80 })

		const api = result.nodes.find((node) => node.id === "card-api")
		const originalApi = document.nodes.find((node) => node.id === "card-api")
		expect(api?.position).toEqual({
			x: (originalApi?.position.x ?? 0) + 15,
			y: (originalApi?.position.y ?? 0) - 5,
		})

		const staticCard = result.nodes.find((node) => node.id === "card-static")
		expect(staticCard).toMatchObject({ kind: "node", parentId: "zone-1" })

		expect(result.edges).toContainEqual({
			id: "edge-new",
			source: "card-nginx",
			target: "card-static",
			label: "new",
			style: "dashed",
		})
		expect(result.edges.find((edge) => edge.id === "edge-ghost")).toBeUndefined()

		// Zones always precede cards in the normalized output.
		const lastZoneIndex = result.nodes.map((node) => node.kind).lastIndexOf("zone")
		const firstCardIndex = result.nodes.findIndex((node) => node.kind === "node")
		expect(lastZoneIndex).toBeLessThan(firstCardIndex)

		const reparsed = parseDiagramDocument(result)
		expect(reparsed.ok).toBe(true)
		if (reparsed.ok) expect(reparsed.document).toEqual(result)
	})

	test("drops edges whose endpoint node no longer exists", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)
		const result = fromReactFlow(
			{
				nodes: graph.nodes.filter((node) => node.id !== "card-static"),
				edges: graph.edges,
			},
			document.viewport
		)
		expect(result.edges.find((edge) => edge.id === "edge-3")).toBeUndefined()
		expect(result.edges.map((edge) => edge.id)).toEqual(["edge-1", "edge-2"])
	})

	test("normalizes malformed graph shapes instead of leaking them", () => {
		const document = buildDocument()
		const graph = toReactFlow(document, healthySnapshot)
		const withZoneEdge = {
			nodes: graph.nodes,
			edges: [
				...graph.edges,
				{
					id: "edge-to-zone",
					source: "card-nginx",
					target: "zone-1",
					type: "smoothstep",
					data: { style: "bogus" as "default" },
				},
			],
		}
		const result = fromReactFlow(withZoneEdge, document.viewport)
		expect(result.edges.find((edge) => edge.id === "edge-to-zone")).toBeUndefined()
	})
})
