package arena

import (
	"image/jpeg"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestLinkPreviews(t *testing.T) {
	b := newTable(t, random)
	handler := b.s.WithSite(os.DirFS("../../web"), os.DirFS("../../site"))
	get := func(url string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("GET", url, nil)
		req.Header.Set("User-Agent", "TelegramBot (like TwitterBot)")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("preview request for %s returned %d", req.URL.Path, w.Code)
		}
		return w
	}
	for path, image := range map[string]string{
		"/":    "https://fogofkings.com/art/share-home.jpg",
		b.link: "https://game.fogofkings.com/art/share-invite.jpg",
	} {
		head, _, _ := strings.Cut(get(localOrigin+path).Body.String(), "</head>")
		for _, tag := range []string{
			`property="og:image" content="` + image + `"`,
			`name="twitter:image" content="` + image + `"`,
			`name="twitter:card" content="summary_large_image"`,
			`property="og:image:width" content="1200"`,
			`property="og:image:height" content="630"`,
		} {
			if !strings.Contains(head, tag) {
				t.Errorf("missing %s", tag)
			}
		}
		if strings.Contains(head, b.link) || strings.Contains(head, "Host One") {
			t.Error("preview includes private invitation details")
		}
		res := get(image)
		cfg, err := jpeg.DecodeConfig(res.Body)
		if err != nil || cfg.Width != 1200 || cfg.Height != 630 || res.Header().Get("Content-Type") != "image/jpeg" {
			t.Errorf("invalid preview image %s: %+v, %v", image, cfg, err)
		}
	}
	if b.watch(b.host).Players.Opponent.Here {
		t.Fatal("preview took the guest seat")
	}
}
