package main

import (
	"bufio"
	"errors"
	"os"
	"strings"
)

// Local development can reuse an existing dotenv file without sourcing it
// or importing unrelated database, cookie and host secrets.
func googleSettings(path string) (string, string, string, error) {
	origin, id, secret := os.Getenv("LAST_ENCLAVE_ORIGIN"), os.Getenv("GOOGLE_CLIENT_ID"), os.Getenv("GOOGLE_CLIENT_SECRET")
	if path == "" {
		return origin, id, secret, nil
	}
	if origin != "" && origin != "http://localhost:8091" {
		return "", "", "", errors.New("-google-env is only for http://localhost:8091")
	}
	f, err := os.Open(path)
	if err != nil {
		return "", "", "", err
	}
	defer f.Close()
	id, secret = "", ""
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		key, value, ok := strings.Cut(strings.TrimSpace(scanner.Text()), "=")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		if len(value) >= 2 && (value[0] == '"' || value[0] == '\'') && value[0] == value[len(value)-1] {
			value = value[1 : len(value)-1]
		}
		switch key {
		case "GOOGLE_CLIENT_ID":
			id = value
		case "GOOGLE_CLIENT_SECRET":
			secret = value
		}
	}
	if err := scanner.Err(); err != nil {
		return "", "", "", err
	}
	return "http://localhost:8091", id, secret, nil
}
