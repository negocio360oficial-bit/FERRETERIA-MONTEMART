package main

import "testing"

func TestTipoImagen(t *testing.T) {
	casos := map[string]string{
		"RIFF\x10\x00\x00\x00WEBPVP8 ": "image/webp",
		"\xff\xd8\xff\xe0\x00\x10JFIF":  "image/jpeg",
		"\x89PNG\r\n\x1a\n":             "image/png",
		"<html><script>":                "",
		"MZ\x90\x00":                    "",
		"":                              "",
	}
	for in, want := range casos {
		if got := tipoImagen([]byte(in)); got != want {
			t.Errorf("tipoImagen(%q) = %q, se esperaba %q", in, got, want)
		}
	}
}
