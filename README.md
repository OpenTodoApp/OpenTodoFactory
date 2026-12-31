# OpenTodo Factory

Where the features of a product are thought out, kept and built, by people and by agents. Part of the
[OpenTodo](https://github.com/OpenTodoApp/OpenTodo) family. Private for now.

It is a factory: raw material comes in, and you see what it is turned into, by whom, what came out, and how that was
tested.

- **Inputs**: ideas, feedback on a feature, GitHub issues, as people wrote them.
- **Findings**: duplicates, contradictions, gaps, opportunities, questions for a person.
- **Changes** (`OT-12`): work to come, with requirements, scenarios, design and tasks, in one ordered pipeline.
- **Features**: what the product does, with the requirements that are built and the tests that check them.
- **Documentation**: pages, and a page of every feature written from its requirements. All of it can be exported.

People decide. An agent's proposal waits for a yes, unless a project says otherwise.

## For agents

The same tools three ways: MCP at `/mcp`, the `otf` command, and plain files (`otf pull`). Answers are Markdown, and one
call is enough to know a project (`project_map`), to know what to build now (`ready`) or to get all that is needed to
build five changes (`start_work`). [The skill](skills/opentodo-factory/SKILL.md) teaches the rest.

In Claude Projects: add `https://<your factory>/mcp` as a custom connector, sign in, turn it on in the project, and ask
"develop OT-12 and OT-13". Settings › Agents in the app has the lines for Claude Code, Codex and the terminal.

## OpenSpec

`otf import` reads the `openspec/` and `docs/` folders of a repository; `otf export openspec` writes them back, and
`openspec validate` accepts them. With a GitHub token, the server reads them itself after a merge.

## Run it

```sh
docker compose up -d --build      # then http://localhost:8084; the code for the first account is in the log
```

Or without Docker: `(cd web && npm ci && npm run build) && go run ./cmd/opentodofactory`.

[Hosting](docs/hosting.md): settings, backups, Coolify, GitHub and AI keys. [Security](SECURITY.md).

## License

[AGPL-3.0](LICENSE)
