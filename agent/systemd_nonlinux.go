//go:build !linux

package agent

import (
	"errors"

	"github.com/ifrahimm/safa/internal/entities/systemd"
)

// systemdManager manages the collection of systemd service statistics.
type systemdManager struct {
	hasFreshStats bool
	logsEnabled   bool
}

// newSystemdManager creates a new systemdManager.
func newSystemdManager() (*systemdManager, error) {
	return &systemdManager{}, nil
}

// getServiceStats returns nil for non-linux systems.
func (sm *systemdManager) getServiceStats(conn any, refresh bool) []*systemd.Service {
	return nil
}

// snapshotServiceStats returns nil on non-linux systems.
func (sm *systemdManager) snapshotServiceStats() []*systemd.Service {
	return nil
}

// snapshotServiceStatsWithTime returns no services on non-linux systems.
func (sm *systemdManager) snapshotServiceStatsWithTime() ([]*systemd.Service, int64) {
	return nil, 0
}

// getServiceStatsUpdatedAt returns 0 on non-linux systems.
func (sm *systemdManager) getServiceStatsUpdatedAt() int64 {
	return 0
}

// getFreshServiceStats returns no services on non-linux systems.
func (sm *systemdManager) getFreshServiceStats() ([]*systemd.Service, bool) {
	return nil, false
}

// getServiceStatsCount returns 0 for non-linux systems.
func (sm *systemdManager) getServiceStatsCount() int {
	return 0
}

// getFailedServiceCount returns 0 for non-linux systems.
func (sm *systemdManager) getFailedServiceCount() uint16 {
	return 0
}

func (sm *systemdManager) getServiceDetails(string) (systemd.ServiceDetails, error) {
	return nil, errors.New("systemd manager unavailable")
}

func (sm *systemdManager) getServiceLogs(string) (string, error) {
	return "", errors.New("systemd manager unavailable")
}
