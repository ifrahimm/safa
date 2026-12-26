//go:build testing

package email_test

import (
	"os"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/mails"
	safaTests "github.com/ifrahimm/safa/internal/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAuthEmailsUseSafaLayout(t *testing.T) {
	hub, user := safaTests.GetHubWithUser(t)
	defer hub.Cleanup()

	require.NoError(t, mails.SendRecordPasswordReset(hub, user))

	message := hub.TestMailer.LastMessage()
	assert.Contains(t, message.HTML, `class="card content"`, "should use the Safa layout")
	assert.Contains(t, message.HTML, "<title>"+message.Subject+"</title>")
	assert.Contains(t, message.HTML, "/_/#/auth/confirm-password-reset/", "should keep the template content")
	assert.NotContains(t, message.HTML, "Source Sans Pro", "should drop the PocketBase layout")

	if dir := os.Getenv("SAFA_EMAIL_PREVIEW_DIR"); dir != "" {
		require.NoError(t, os.WriteFile(dir+"/password_reset_email.html", []byte(message.HTML), 0o644))
	}
}
