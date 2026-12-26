import type { Edge, Node } from "@xyflow/react"
import { type LiveSnapshot, type ResolvedLiveState, resolveBinding } from "@/features/live/bindings"
import type { ContainerRecord, NetworkMonitorRecord, SystemdRecord } from "@/types"
import type { MapHostGroup, MapModel, MapStackGroup } from "./map-model"

export type MapNodeKind = "host" | "stack" | "container" | "services" | "monitor"

export interface MapFlowData extends Record<string, unknown> {
	kind: MapNodeKind
	host?: MapHostGroup
	stack?: MapStackGroup
	container?: ContainerRecord
	monitor?: NetworkMonitorRecord
	services?: SystemdRecord[]
	notableServices?: SystemdRecord[]
	live?: ResolvedLiveState
}

const HOST_WIDTH = 380
const HOST_GAP = 40
const HOST_PADDING = 16
const HOST_HEADER_HEIGHT = 72

const STACK_HEADER_HEIGHT = 36
const STACK_PADDING = 12
const STACK_GAP = 12
const CONTAINER_HEIGHT = 64
const CONTAINER_GAP = 8

const SERVICES_HEADER_HEIGHT = 44
const SERVICE_ROW_HEIGHT = 28
const SERVICES_BOTTOM_PADDING = 12
const SECTION_GAP = 16

const MONITOR_HEIGHT = 56
const MONITOR_GAP = 8

const NODE_TYPE: Record<MapNodeKind, string> = {
	host: "mapHost",
	stack: "mapStack",
	container: "mapContainer",
	services: "mapServices",
	monitor: "mapMonitor",
}

type MapNode = Node<MapFlowData>

interface NodeOptions {
	id: string
	parentId?: string
	position: { x: number; y: number }
	width: number
	height: number
	data: MapFlowData
}

function createNode(options: NodeOptions): MapNode {
	const node: MapNode = {
		id: options.id,
		type: NODE_TYPE[options.data.kind],
		position: { ...options.position },
		width: options.width,
		height: options.height,
		style: { width: options.width, height: options.height },
		data: options.data,
	}
	if (options.parentId) {
		node.parentId = options.parentId
	}
	return node
}

export function buildMapLayout(model: MapModel, snapshot: LiveSnapshot): { nodes: Node<MapFlowData>[]; edges: Edge[] } {
	const nodes: MapNode[] = []
	const usedIds = new Set<string>()

	const uniqueId = (base: string): string => {
		let id = base
		let suffix = 2
		while (usedIds.has(id)) {
			id = `${base}:${suffix}`
			suffix += 1
		}
		usedIds.add(id)
		return id
	}

	const stackWidth = HOST_WIDTH - HOST_PADDING * 2
	const containerWidth = stackWidth - STACK_PADDING * 2

	model.hosts.forEach((host, hostIndex) => {
		const hostId = host.system.id
		const hostNodeId = uniqueId(`host:${hostId}`)
		const hostX = hostIndex * (HOST_WIDTH + HOST_GAP)
		const hostLive = resolveBinding({ kind: "system", systemId: hostId }, snapshot)

		const childNodes: MapNode[] = []
		let cursorY = HOST_HEADER_HEIGHT

		for (const stack of host.stacks) {
			const stackHeight =
				STACK_HEADER_HEIGHT +
				stack.containers.length * CONTAINER_HEIGHT +
				Math.max(0, stack.containers.length - 1) * CONTAINER_GAP +
				STACK_PADDING
			const stackNodeId = uniqueId(`stack:${stack.id}`)
			const stackY = cursorY

			childNodes.push(
				createNode({
					id: stackNodeId,
					parentId: hostNodeId,
					position: { x: HOST_PADDING, y: stackY },
					width: stackWidth,
					height: stackHeight,
					data: { kind: "stack", stack },
				})
			)

			stack.containers.forEach((container, containerIndex) => {
				const containerY = STACK_HEADER_HEIGHT + containerIndex * (CONTAINER_HEIGHT + CONTAINER_GAP)
				const containerLive = resolveBinding(
					{ kind: "container", systemId: hostId, containerName: container.name },
					snapshot
				)
				childNodes.push(
					createNode({
						id: uniqueId(`container:${hostId}:${container.name}`),
						parentId: stackNodeId,
						position: { x: STACK_PADDING, y: containerY },
						width: containerWidth,
						height: CONTAINER_HEIGHT,
						data: { kind: "container", container, live: containerLive },
					})
				)
			})

			cursorY += stackHeight + STACK_GAP
		}

		const servicesHeight =
			SERVICES_HEADER_HEIGHT + host.notableServices.length * SERVICE_ROW_HEIGHT + SERVICES_BOTTOM_PADDING
		childNodes.push(
			createNode({
				id: uniqueId(`services:${hostId}`),
				parentId: hostNodeId,
				position: { x: HOST_PADDING, y: cursorY },
				width: stackWidth,
				height: servicesHeight,
				data: {
					kind: "services",
					host,
					services: host.services,
					notableServices: host.notableServices,
				},
			})
		)
		cursorY += servicesHeight + SECTION_GAP

		for (const monitor of host.monitors) {
			const monitorLive = resolveBinding({ kind: "monitor", monitorId: monitor.id }, snapshot)
			childNodes.push(
				createNode({
					id: uniqueId(`monitor:${monitor.id}`),
					parentId: hostNodeId,
					position: { x: HOST_PADDING, y: cursorY },
					width: stackWidth,
					height: MONITOR_HEIGHT,
					data: { kind: "monitor", monitor, live: monitorLive },
				})
			)
			cursorY += MONITOR_HEIGHT + MONITOR_GAP
		}

		const hostHeight = cursorY + HOST_PADDING
		const hostNode = createNode({
			id: hostNodeId,
			position: { x: hostX, y: 0 },
			width: HOST_WIDTH,
			height: hostHeight,
			data: { kind: "host", host, live: hostLive },
		})

		nodes.push(hostNode, ...childNodes)
	})

	return { nodes, edges: [] }
}
