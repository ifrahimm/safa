//go:build !linux

package agent

import "github.com/ifrahimm/safa/internal/entities/smart"

func scanMdraidDevices() []string {
	return nil
}

func readMdraidSmartData(path string) (string, *smart.SmartData, bool) {
	return "", nil, false
}
