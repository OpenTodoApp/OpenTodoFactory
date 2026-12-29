// Package skills holds the skill that teaches an agent to work with OpenTodo Factory, over MCP or with otf.
package skills

import _ "embed"

// Factory is opentodo-factory/SKILL.md.
//
//go:embed opentodo-factory/SKILL.md
var Factory string
