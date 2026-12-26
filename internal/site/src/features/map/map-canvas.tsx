import "@xyflow/react/dist/style.css"
import {
	Background,
	BackgroundVariant,
	Controls,
	ReactFlow,
	type Edge,
	type Node,
	type NodeMouseHandler,
} from "@xyflow/react"
import { useCallback } from "react"
import { useTheme } from "@/components/theme-provider"
import type { ContainerRecord, NetworkMonitorRecord } from "@/types"
import type { MapFlowData } from "./map-layout"
import type { MapHostGroup } from "./map-model"
import { MAP_NODE_TYPES } from "./map-nodes"

const nodeTypes = MAP_NODE_TYPES
const fitViewOptions = { padding: 0.15 }

export interface MapCanvasProps {
	nodes: Node<MapFlowData>[]
	edges: Edge[]
	onHostClick: (host: MapHostGroup) => void
	onContainerClick: (container: ContainerRecord) => void
	onServicesClick: (host: MapHostGroup) => void
	onMonitorClick: (monitor: NetworkMonitorRecord) => void
}

export function MapCanvas({
	nodes,
	edges,
	onHostClick,
	onContainerClick,
	onServicesClick,
	onMonitorClick,
}: MapCanvasProps) {
	const { resolvedTheme } = useTheme()

	const handleNodeClick = useCallback<NodeMouseHandler<Node<MapFlowData>>>(
		(_event, node) => {
			switch (node.data.kind) {
				case "host":
					if (node.data.host) onHostClick(node.data.host)
					break
				case "container":
					if (node.data.container) onContainerClick(node.data.container)
					break
				case "services":
					if (node.data.host) onServicesClick(node.data.host)
					break
				case "monitor":
					if (node.data.monitor) onMonitorClick(node.data.monitor)
					break
			}
		},
		[onContainerClick, onHostClick, onMonitorClick, onServicesClick]
	)

	return (
		<ReactFlow
			nodes={nodes}
			edges={edges}
			nodeTypes={nodeTypes}
			fitView
			fitViewOptions={fitViewOptions}
			minZoom={0.2}
			maxZoom={2}
			onlyRenderVisibleElements
			nodesDraggable={false}
			nodesConnectable={false}
			deleteKeyCode={null}
			panOnDrag
			zoomOnScroll
			forceColorMode={resolvedTheme}
			onNodeClick={handleNodeClick}
			className="h-full w-full"
		>
			<Background variant={BackgroundVariant.Dots} gap={20} size={1} />
			<Controls showInteractive={false} />
		</ReactFlow>
	)
}
