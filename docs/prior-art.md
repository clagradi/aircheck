# Prior art and differentiation

Research checked on 25–26 December 2026. A web search cannot establish that an idea has never existed.

| Precedent | Overlap | Consequence for AIRCheck |
| --- | --- | --- |
| [AREA MAN LIVES, developer description](https://www.numinousgames.com/games) and [review in Gibby’s Guide](https://gibbysguide.org/content/gibbysguidev24_lores.pdf) | A radio station, voice-controlled characters, and a time loop already exist together. | Do not pitch a radio time loop as the invention. The developer confirms the radio and voice premise, and the review describes the loop. |
| [Alt-Frequencies](https://store.steampowered.com/app/1035050/AltFrequencies/) | The listener records and rebroadcasts radio snippets in a time loop. | In AIRCheck, the exact last completed word determines which facts still exist. On side B, waiting for one more word can turn a winning edit into a loss. |
| [The Past Within](https://store.steampowered.com/app/1515210/The_Past_Within/) | Cooperative puzzles with private information across past and future. | Do not frame asymmetric timelines as new. AIRCheck currently works for one caller. |
| [AI Dungeon](https://aidungeon.com/) | Interactive AI stories and persistent narrative context. | Narrative generation alone does not distinguish the project. AIRCheck makes its memory rule explicit and computable. |
| [Twilio interruption tutorial](https://www.twilio.com/en-us/blog/insights/ai-voice-agent-interruption-handling) | Trimming conversation context with `utteranceUntilInterrupt` is an established integration pattern. | Do not claim interruption-aware history as a new technical discovery. |

The proposed product experiment is a puzzle in which a cut is an editing operation on the story. The played prefix is the only memory that survives the reset. A shorter cut can undo a previous correction. The source of a phone cut is Twilio’s reported text boundary. The source of a browser cut is clearly labelled synthetic.

The prototype implements that rule in code and exposes the retained fragment so a player can inspect it. The model interprets free speech, while the story engine determines the changed world and ending.

## Validation still needed

Have five uncoached adults attempt the first correction, then the full puzzle. Record time to first successful cut, mistaken cuts, hints used, and whether each can explain why a repair was lost. Ask whether they would call for a second short story. These are proposed measurements, with no results claimed.

Test a real phone call before making any claim about live latency, audible cutoff precision or naturalness. A local scripted playthrough does not establish those properties.
