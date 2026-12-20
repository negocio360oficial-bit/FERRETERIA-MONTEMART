package main

import "testing"

func TestRutaApp(t *testing.T) {
	casos := map[string]string{
		"/": "", "": "", "/index.html": "index.html", "/assets/a.js": "assets/a.js",
		"/../../etc/passwd": "etc/passwd", "/assets/../index.html": "index.html", "//x//y": "x/y",
	}
	for in, want := range casos {
		if got := rutaApp(in); got != want {
			t.Errorf("rutaApp(%q) = %q, se esperaba %q", in, got, want)
		}
	}
}
