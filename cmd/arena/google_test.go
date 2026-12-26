package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReadOnlyGoogleSettings(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	t.Setenv("LAST_ENCLAVE_ORIGIN", "")
	t.Setenv("LAST_ENCLAVE_HOST_KEY", "original")
	if err := os.WriteFile(path, []byte("GOOGLE_CLIENT_ID='id'\nLAST_ENCLAVE_HOST_KEY=wrong\nGOOGLE_CLIENT_SECRET=\"value=1\"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	origin, id, secret, err := googleSettings(path)
	if err != nil || origin != "http://localhost:8091" || id != "id" || secret != "value=1" || os.Getenv("LAST_ENCLAVE_HOST_KEY") != "original" {
		t.Fatal("incorrect local settings")
	}
	t.Setenv("LAST_ENCLAVE_ORIGIN", "https://example.com")
	if _, _, _, err := googleSettings(path); err == nil {
		t.Fatal("local settings accepted on public origin")
	}
}
