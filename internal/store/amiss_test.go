package store

import "testing"

func TestANoteThatSaysFinished(t *testing.T) {
	for note, want := range map[string]bool{
		"All checks passed, archived.":                            true,
		"Nothing needed from you. It is done.":                    true,
		"Finished, not published yet.":                            true,
		"Built and tested, waits for main":                        true,
		"Built and finished locally; main is closed":              true,
		"Controlli passati, archiviato.":                          true,
		"Finito, non ancora pubblicato":                           true,
		"Tutto è fatto":                                           true,
		"1.1 is done, now the page.":                              false,
		"The first part is done.":                                 false,
		"It is not done yet":                                      false,
		"It isn't finished":                                       false,
		"I report again when all checks have passed":              false,
		"Non è finito":                                            false,
		"Quando tutti i controlli sono passati apro la richiesta": false,
		"Began with the tests":                                    false,
		"Lavoro finché tutto è fatto":                             false,
		"":                                                        false,
	} {
		if saysFinished(note) != want {
			t.Errorf("%q: %v", note, !want)
		}
	}
}
