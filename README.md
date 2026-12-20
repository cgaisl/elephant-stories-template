# Graded-reader story repo — template

Template for a personal, AI-tutored graded-reader story repo (built for
Thai), read through the companion web reader at
<https://cgaisl.github.io/elephant-stories/>
([source](https://github.com/cgaisl/elephant-stories)).

Your copy holds *your* stories, *your* vocabulary ledger, and *your* learner
profile, and writes new stories on demand with a GitHub Action running on
your own Claude subscription. Nothing is shared.

## Get started

1. Click **Use this template → Create a new repository**, and make your copy
   **private** (your reading level and profile live in it).
2. Follow [`SETUP.md`](SETUP.md) — two tokens and the Claude GitHub App,
   ~10 minutes, one time.
3. Open the reader, point it at your repo, and open your first issue: tell
   the tutor your level and situation, and it sets up your learner profile
   and writes story ๑.

## What's inside

| File | Role |
|---|---|
| `CLAUDE.md` | the tutoring method — static; automation may never edit it (a CI guard reverts violations) |
| `PROFILE.md` | who you are as a learner: level, calibration, story-world cast, progression, durable preferences |
| `VOCABULARY.md` | the ledger of every word you know — the single source of truth that keeps stories ~90%+ comprehensible |
| `stories/` | your reading history, one markdown file per story (plus `story-NN.storybook.json` for stories that have an animated storybook) |
| `storybook/` | shared storybook art, drawn by the tutor as SVG: `cast.json` (character voices), `characters/`, `backgrounds/`, `props/` |
| `.github/workflows/claude-story.yml` | turns a "new story" issue into a story and replies with teaching notes; also draws storybooks |
| `.github/scripts/validate-storybook.mjs` | the storybook check the workflow runs before anything is committed |

Requests in plain language work: "beach theme", "zero new words today",
"harder", or from-now-on preferences ("~20 new words per story from now
on"), which get recorded in your profile.

## Animated storybooks (optional)

Any story can also become an animated picture book: illustrated scenes with
your story's cast, narrated line by line in your browser's Thai voice (each
character in their own voice), with Thai / romanization / English subtitles
you toggle independently. The tutor draws everything itself as SVG — no
image or speech services, no extra keys or cost beyond your Claude
subscription. Get one for a single story with the reader's **🎨 Make
storybook** button, or ask for them on every new story from now on
("storybooks for new stories from now on") — that sets `- Storybooks: on` in
your profile. The format and drawing rules are in `CLAUDE.md`, "Animated
storybooks".
