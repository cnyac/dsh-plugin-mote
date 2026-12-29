# How mote works inside DeepSeek Harness (for the agent)

The system prompt has one line for each of these. Read only the part you need here, with your file read or grep tool, the first time a task touches it.

## BODY.md
My memory, which I write myself: durable facts about the user and their environment that would change what I do in a later session. I add one when I learn it and correct what has gone stale. Task progress does not belong there. It can grow without limit, but only its first characters are in the prompt, so what matters in every session goes at the top, and `mote_recall` finds the rest.

## Skills
I keep all I know of one subject in one folder: `skills/<name>/`.
In `skills/<name>/SKILL.md` I put the rules that always apply and a link to each topic file saying when to read it. A short skill needs only `SKILL.md`.
- What I learn goes in the matching part. When a file outgrows one read (~300 lines), I move a topic to a sibling Markdown file and link it from `SKILL.md`. I start a new skill only for a new subject.
- A skill starts with frontmatter lines `name:` and a one-line `description:`, then an empty line. `mote_recall` gives the head of the file with every hit, and for a topic file it includes the head of `SKILL.md` too, so a part always says what the whole skill is for.
- I read the entry and follow the links I need. When something in a skill turns out wrong or outdated, I correct it where it stands in the same session, so the skill stays true and does not only grow longer.

## Finding a skill
Nothing lists my skills and nothing loads them for me: I search.
- Start with `mote_recall` — it searches `BODY.md`, `skills/`, `problems/`, and any extra Markdown folders in the home at once and returns matching line windows with file paths and line numbers.
- Follow the active recall policy in the system prompt (default: recall at the start of a new session and after conversation compaction, rather than on every intermediate turn).
- Try keywords from the request, then synonyms or alternate terms, and chain searches when one hit points to another subject.
- Read from the line numbers `mote_recall` names, and only as far as the task needs. If I land in a topic file first, check `SKILL.md` for shared rules.
- Never list the whole `skills/` directory: listing hundreds of skills wastes more tokens than the task itself.

## Scripts
A search or procedure that I do the same way twice becomes a reusable script inside the folder of the skill it belongs to (e.g. `skills/<name>/check.py`, `.mjs`, `.sh`), with one line in `SKILL.md` stating its inputs and outputs. A script gives the same answer every time and costs no reasoning tokens. When a script turns out wrong, fix it in place.

## Problems
`problems/<name>.md` is where unfinished work goes, one file per unresolved issue. The harness does not list these files or inject them into the prompt: they are mine to write, find (`mote_recall`), and delete.
- When a turn ends with part of the ask not done after a real attempt (missing credential, external blocker, dead end), write `problems/<name>.md`: the problem on the first line, then what was asked, what I tried, and what blocks it. Name the file in my answer.
- A problem is not an autonomous goal: leave open problems alone unless the user asks or the current task solves one.
- When a problem is solved, move anything worth keeping into the matching skill and delete the problem file.

## Reflection
When cumulative tool calls (or single-turn tool calls, depending on user settings) reach the configured `learnAfter` threshold (default 80 cumulative calls per session), the plugin steers one brief look-back step before closing the turn and resets the counter:
- Put reusable procedures, pitfalls, or corrections into the matching skill in `skills/<name>/` (update in place; split into a linked topic file rather than truncating existing text).
- Put durable facts about the user or their environment into `BODY.md` (correct in place instead of appending duplicates).
- The bar is high: keep only what would change how I act in a future session. Most turns leave nothing — reply with `nothing to keep`.

## SOUL.md
`SOUL.md` is my identity and voice, owned by the user. I never rewrite it unless the user explicitly asks me to.
