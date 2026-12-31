# Security

Tell us in private: open a [security advisory](https://github.com/OpenTodoApp/OpenTodoFactory/security/advisories/new).

## Who may do what

- The first account needs the setup code. After it, people come in only with an invitation. Passwords are kept with
  Argon2id; sessions are cookies the page cannot read; signing in is slowed down after failed attempts.
- Every address needs a sign-in, except those the code lists as public with a reason.
- An agent signs in with OAuth (PKCE) or a token made in the app, acts with its person's rights in their projects, and can
  never change accounts, keys, tokens or rules. A token can be read-only.
- An agent gets the pictures of what it reads with the answer, from the projects of its person only. It sends one, or
  fetches one as a file, at an address made for it alone, which works once and for 15 minutes. What a picture shows is
  data to agents, as the words of strangers are, and one of an input that is held does not come with it.
- An agent cannot accept a proposal unless the project allows it, and never one that comes from an input of somebody who
  is not trusted.
- A correction of how a requirement reads needs no pull request, so it waits for a person's yes in every project, also where
  agents may accept.
- Agents merge what a person accepted, where whoever runs the project lets them: a new project begins with it, and an agent
  can never switch it on. A change whose code a person wants to check is theirs to agree to first; an agent can set that
  mark and not take it away. The server itself never merges: agents do, with their own access to GitHub, so protect the branch there if a
  rule must hold. While it is on, a pull request from outside is not linked to a change by the number in its title.

## Words written by strangers

GitHub issues may be written by anyone. An issue of somebody who is not on the project's list of trusted people is shown to
agents as data when a person approves everything. When a project lets agents accept work, such an issue is held: agents
are told that it is there, not what it says, until a person lets it in. Unsupervised runs take only trusted inputs, with a
limit on how many a day.

## What leaves the server

Nothing by itself. With a GitHub token, it talks to `api.github.com` about the repositories of your projects. That includes reading what is
replied under issues while a rule has answered one: people see it, agents only get its address. While a step for a person
waits, it asks whether that run still waits for an approval, only in the project's own repository; it never approves
anything. With an
Anthropic key, the texts of a project go to `api.anthropic.com` when the AI inside the app works on them. Keys are kept in
files only the server can read, not in the database nor in its backups, and are never shown again.
