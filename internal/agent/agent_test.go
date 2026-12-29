package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2/option"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
	"github.com/OpenTodoApp/OpenTodoFactory/internal/tools"
)

// said streams one answer of the model as the API does.
func said(w http.ResponseWriter, stop, start, delta string) {
	w.Header().Set("Content-Type", "text/event-stream")
	for _, e := range [][2]string{
		{"message_start", `{"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"x","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1}}}`},
		{"content_block_start", `{"type":"content_block_start","index":0,"content_block":` + start + `}`},
		{"content_block_delta", `{"type":"content_block_delta","index":0,"delta":` + delta + `}`},
		{"content_block_stop", `{"type":"content_block_stop","index":0}`},
		{"message_delta", `{"type":"message_delta","delta":{"stop_reason":"` + stop + `","stop_sequence":null},"usage":{"output_tokens":5}}`},
		{"message_stop", `{"type":"message_stop"}`},
	} {
		_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", e[0], e[1])
	}
}

func TestTheModelTurnsTheInboxIntoWork(t *testing.T) {
	ctx := context.Background()
	s, err := store.Open(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	u, _ := s.AddOwner(ctx, "a@example.org", "Ada", "x")
	ada := store.Actor{UserID: u.ID, Name: "Ada", Kind: store.Human}
	p, err := s.AddProject(ctx, ada, store.Project{Name: "P", Key: "PX"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.AddInput(ctx, ada, p, "idea", "dark mode please", store.About{}); err != nil {
		t.Fatal(err)
	}
	proposal, _ := json.Marshal(`{"features":[{"slug":"looks","title":"Looks","purpose":"Easy on the eyes."}],"changes":[{"slug":"dark","title":"Dark mode","summary":"The app is easy on the eyes at night.","inputs":["PX-1"],"requirements":[{"feature":"looks","op":"add","name":"Dark","text":"It SHALL be dark.\n\n#### Scenario: Night\n- **WHEN** night\n- **THEN** dark"}]}]}`)
	turn, seen := 0, ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer k" {
			w.WriteHeader(401)
			return
		}
		seen = r.Header.Get("Anthropic-Beta")
		if turn++; turn == 1 {
			said(w, "tool_use", `{"type":"tool_use","id":"t1","name":"propose","input":{}}`, `{"type":"input_json_delta","partial_json":`+string(proposal)+`}`)
			return
		}
		said(w, "end_turn", `{"type":"text","text":""}`, `{"type":"text_delta","text":"One change."}`)
	}))
	defer srv.Close()
	a := &Agent{Tools: &tools.Set{Store: s}, Key: func() string { return "k" }, Model: func() string { return "" }, Told: func(int64) {},
		Options: []option.RequestOption{option.WithBaseURL(srv.URL), option.WithMaxRetries(0)}}
	if _, err := a.Start(ada, p, Inbox, "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Start(ada, p, Inbox, "", nil); err != ErrBusy && a.Jobs(p.ID)[0].State == "running" {
		t.Fatal("two at once")
	}
	for range 200 {
		if a.Jobs(p.ID)[0].State != "running" {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	j := a.Jobs(p.ID)[len(a.Jobs(p.ID))-1]
	if j.State != "done" || len(j.Steps) != 2 || j.Steps[1].Text != "One change." {
		t.Fatalf("%+v", j)
	}
	all, _ := s.Changes(ctx, p, store.Proposed, 0)
	if len(all) != 1 || all[0].By != Name || all[0].ByKind != store.Agent {
		t.Fatalf("%+v", all)
	}
	if !strings.Contains(seen, "server-side-fallback") {
		t.Fatal(seen)
	}
}
