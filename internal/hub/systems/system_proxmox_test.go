//go:build testing

package systems

import (
	"encoding/json"
	"testing"

	"github.com/ifrahimm/safa/internal/entities/container"
	"github.com/ifrahimm/safa/internal/entities/proxmox"
	"github.com/ifrahimm/safa/internal/entities/system"
	"github.com/ifrahimm/safa/internal/entities/systemd"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMarshalRealtimeDataProxmox(t *testing.T) {
	data := &system.CombinedData{
		Info: system.Info{Proxmox: []uint16{2, 1}},
		Proxmox: []*proxmox.Guest{
			{VMID: 100, Name: "web", Status: "running", Cpu: 10, Mem: 1 << 20, NetIO: [2]uint64{1, 2}, DiskIO: [2]uint64{3, 4}, MaxMem: 99},
			{VMID: 101, Name: "off", Status: "stopped"},
		},
	}
	b, err := marshalRealtimeData("sys-1", data)
	require.NoError(t, err)

	var payload struct {
		Info struct {
			Proxmox []uint16 `json:"pve"`
		} `json:"info"`
		Pve      []map[string]any `json:"pve"`
		Monitors any              `json:"Monitors"`
	}
	require.NoError(t, json.Unmarshal(b, &payload))
	assert.Equal(t, []uint16{2, 1}, payload.Info.Proxmox)
	require.Len(t, payload.Pve, 1, "only running guests")
	assert.Equal(t, map[string]any{"i": 100.0, "n": "web", "c": 10.0, "m": 1.0, "b": []any{1.0, 2.0}, "d": []any{3.0, 4.0}}, payload.Pve[0])
	assert.Nil(t, payload.Monitors)

	// without guests the field is omitted
	b, err = marshalRealtimeData("sys-1", &system.CombinedData{})
	require.NoError(t, err)
	assert.NotContains(t, string(b), `"pve":[`)
}

func TestMarshalRealtimeDataLiveState(t *testing.T) {
	diskIO := [2]uint64{30, 40}
	data := &system.CombinedData{
		Info: system.Info{Cpu: 12.5, MemPct: 33},
		Stats: system.Stats{
			Bandwidth: [2]uint64{1000, 2000},
			SwapBytes: [2]uint64{4096, 1024},
			GPUData:   map[string]system.GPUData{"gpu": {}},
		},
		Containers: []*container.Stats{
			{Name: "nginx", Id: "c1", Image: "nginx:latest", Ports: "80:80", Stack: "web", Status: "Up 2 hours", Health: container.DockerHealthHealthy, Cpu: 1.5, Mem: 64, Bandwidth: [2]uint64{10, 20}, DiskIO: &diskIO, UpdateAvailable: true},
			nil,
		},
		SystemdServices: []*systemd.Service{
			{Name: "nginx.service", State: systemd.StatusActive, Sub: systemd.SubStateRunning, Cpu: 2.5, CpuPeak: 4, Mem: 4096, MemPeak: 8192},
			nil,
		},
		SystemdServicesUpdatedAt: 123_456,
	}

	b, err := marshalRealtimeData("sys-1", data)
	require.NoError(t, err)

	var payload struct {
		Info struct {
			Containers    []uint16 `json:"cn"`
			LastSeen      int64    `json:"ls"`
			SwapPct       *float64 `json:"sp"`
			BandwidthSent uint64   `json:"bs"`
			BandwidthRecv uint64   `json:"br"`
			Cpu           float64  `json:"cpu"`
			GpuPct        *float64 `json:"g"`
		} `json:"info"`
		Container  []map[string]any `json:"container"`
		Containers []map[string]any `json:"containers"`
		Services   []map[string]any `json:"services"`
	}
	require.NoError(t, json.Unmarshal(b, &payload), string(b))
	assert.Equal(t, []uint16{1, 0}, payload.Info.Containers)
	assert.Greater(t, payload.Info.LastSeen, int64(0))
	require.NotNil(t, payload.Info.SwapPct)
	assert.Equal(t, 25.0, *payload.Info.SwapPct)
	assert.Equal(t, uint64(1000), payload.Info.BandwidthSent)
	assert.Equal(t, uint64(2000), payload.Info.BandwidthRecv)
	assert.Equal(t, 12.5, payload.Info.Cpu)
	require.NotNil(t, payload.Info.GpuPct)
	assert.Equal(t, 0.0, *payload.Info.GpuPct)
	require.Len(t, payload.Container, 1, "existing chart field stays intact")
	require.Len(t, payload.Containers, 1)
	c := payload.Containers[0]
	assert.Equal(t, "c1", c["id"])
	assert.Equal(t, "sys-1", c["system"])
	assert.Equal(t, "nginx", c["name"])
	assert.Equal(t, "web", c["stack"])
	assert.Equal(t, "Up 2 hours", c["status"])
	assert.Equal(t, float64(container.DockerHealthHealthy), c["health"])
	assert.Equal(t, 1.5, c["cpu"])
	assert.Equal(t, float64(64), c["memory"])
	assert.Equal(t, float64(30), c["net"])
	assert.Equal(t, true, c["diskIo"])
	assert.Equal(t, float64(30), c["diskRead"])
	assert.Equal(t, float64(40), c["diskWrite"])
	assert.Equal(t, true, c["updatable"])
	assert.Greater(t, c["updated"], float64(0))

	require.Len(t, payload.Services, 1)
	s := payload.Services[0]
	assert.Equal(t, MakeStableHashId("sys-1", "nginx.service"), s["id"])
	assert.Equal(t, "sys-1", s["system"])
	assert.Equal(t, "nginx.service", s["name"])
	assert.Equal(t, float64(systemd.StatusActive), s["state"])
	assert.Equal(t, float64(systemd.SubStateRunning), s["sub"])
	assert.Equal(t, 2.5, s["cpu"])
	assert.Equal(t, float64(4), s["cpuPeak"])
	assert.Equal(t, float64(4096), s["memory"])
	assert.Equal(t, float64(8192), s["memPeak"])
	assert.Equal(t, float64(123_456), s["updated"])

	// nil systemd/container snapshots are omitted; explicit empty snapshots serialize as [].
	b, err = marshalRealtimeData("sys-1", &system.CombinedData{})
	require.NoError(t, err)
	assert.NotContains(t, string(b), `"services"`)
	assert.NotContains(t, string(b), `"containers"`)
	empty := &system.CombinedData{
		Containers:      []*container.Stats{},
		SystemdServices: []*systemd.Service{},
	}
	b, err = marshalRealtimeData("sys-1", empty)
	require.NoError(t, err)
	assert.Contains(t, string(b), `"containers":[]`)
	assert.Contains(t, string(b), `"services":[]`)
}

func TestMarshalRealtimeDataMigratesLegacyBandwidth(t *testing.T) {
	data := &system.CombinedData{
		Stats: system.Stats{NetworkSent: 1, NetworkRecv: 2},
	}
	b, err := marshalRealtimeData("sys-1", data)
	require.NoError(t, err)

	var payload struct {
		Info struct {
			Sent uint64 `json:"bs"`
			Recv uint64 `json:"br"`
		} `json:"info"`
	}
	require.NoError(t, json.Unmarshal(b, &payload))
	assert.Equal(t, uint64(1<<20), payload.Info.Sent)
	assert.Equal(t, uint64(2<<20), payload.Info.Recv)
}
