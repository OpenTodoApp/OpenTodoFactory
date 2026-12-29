package github

import (
	"context"
	"net/http"

	"github.com/OpenTodoApp/OpenTodoFactory/internal/store"
)

// Look asks GitHub about a step that waits for a person, when it is a run in the project's repository. It says whether the run
// waits there for somebody now, and closes the step when it did and no longer does. A run that was never seen waiting says
// nothing: it may not have come that far, and what was approved in an earlier attempt does not count.
func (f *Follower) Look(ctx context.Context, p *store.Project, d store.Decision) (waits bool, err error) {
	if d.Step == nil || len(d.Step.Pages) == 0 || !f.Ready() {
		return false, nil
	}
	id := p.Run(d.Step.Pages[0].URL)
	if id == "" {
		return false, nil
	}
	path := "/repos/" + p.Repo + "/actions/runs/" + id
	var run struct {
		Status     string `json:"status"`
		Conclusion string `json:"conclusion"`
	}
	if err := f.Client.json(ctx, http.MethodGet, path, nil, &run); err != nil {
		return false, err
	}
	if run.Status == "waiting" {
		if d.Step.Watched {
			return true, nil
		}
		return true, f.Store.Watch(ctx, bot, p, d.Ref)
	}
	if !d.Step.Watched {
		return false, nil
	}
	if run.Conclusion == "cancelled" || run.Conclusion == "skipped" || run.Conclusion == "stale" {
		return false, f.Store.EndStep(ctx, bot, p, d.Ref, "", "")
	}
	var reviews []struct {
		State string `json:"state"`
		User  struct {
			Login string `json:"login"`
		} `json:"user"`
	}
	if err := f.Client.json(ctx, http.MethodGet, path+"/approvals", nil, &reviews); err != nil {
		return false, err
	}
	how := store.StepDone
	for _, r := range reviews {
		if r.State == "rejected" && run.Conclusion == "failure" { // a run that goes on was not rejected this time
			how = store.StepRejected
		}
	}
	by := ""
	for _, r := range reviews {
		if (r.State == "rejected") != (how == store.StepRejected) || r.User.Login == "" {
			continue
		}
		if by != "" && by != r.User.Login { // several did, and which of them it was now is not said
			by = ""
			break
		}
		by = r.User.Login
	}
	return false, f.Store.EndStep(ctx, bot, p, d.Ref, how, by)
}

// steps looks at all that wait. One that cannot be seen waits for the person's word.
func (f *Follower) steps(ctx context.Context, p *store.Project) error {
	all, err := f.Store.Steps(ctx, p)
	if err != nil {
		return err
	}
	for _, d := range all {
		if _, err := f.Look(ctx, p, d); err != nil && ctx.Err() == nil {
			f.Log.Warn("cannot look at a step on GitHub", "project", p.Slug, "step", d.Ref, "error", err)
		}
	}
	return nil
}
