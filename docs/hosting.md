# Hosting OpenTodo Factory

One container, one volume (`/data`), no database to run. Everything is in `/data/factory.db`.

| Variable | What it is |
| --- | --- |
| `OTFACTORY_PUBLIC_URL` | The address people and agents open, such as `https://factory.example.com`. Agents cannot sign in without it when a proxy is in front. |
| `OTFACTORY_SETUP_CODE` | The code that makes the first account. Without it, one is made up and written in the log. |
| `OTFACTORY_BACKUPS` | How many daily backups to keep in `/data/backups` (7; 0 for none). |
| `OTFACTORY_GITHUB_TOKEN` | Optional. Can be set in the app instead: Settings › Server. |
| `OTFACTORY_ANTHROPIC_API_KEY` | Optional, for the AI inside the app. Can be set in the app instead. |
| `OTFACTORY_LOG_FORMAT` | `json` for logs a machine reads. |

After the first account there is no open sign-up: people come in with an invitation.

## Coolify

New resource, this repository, build pack **Docker Compose**, file `/coolify.yaml`. Give the service `factory` its domain
and set `OTFACTORY_SETUP_CODE` to a long random text. Deploy, open the address, make the first account with that code.

## GitHub

A fine-grained token for the repositories of your projects, with **Contents: read**, **Pull requests: read**, **Actions: read** (to see that a release was approved) and
**Issues: read and write**. With it the factory makes issues of changes, takes issues in, and follows pull requests.

## The AI inside the app

Optional: agents over MCP do everything without it. With an Anthropic API key, the app itself turns inputs into proposals
and thinks along about them, and the key's account pays for the tokens. The model, Claude Opus 5.6, needs an organization with
30-day data retention.

## Backups

`docker compose exec factory /opentodofactory backup` makes one now. To go back, stop the container, put the file in place
of `/data/factory.db`, remove `factory.db-wal` and `factory.db-shm`, and start it.

A lost password: `docker compose exec factory /opentodofactory reset-password EMAIL`.
