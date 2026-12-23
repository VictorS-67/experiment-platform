# The part of the skill review-page

The skill `review-page` makes a page on which a person decides an open question of the repo: the fault on an example, its cause, what each option touches, and the decision. Its `REFERENCE.md` tells what a part of a repo is. This page tells what a script cannot know of this repo.

## The files

The part is `scripts/review/`. No file of the app imports it.

- `examples.mjs` makes the examples. `values.mjs` holds what a person fills in, and in which order.
- `measure.mjs` measures one version of the code. It starts `worker.mjs` for each task. The worker uses `world.mjs` (an experiment with its admins, its participants and their responses), `app.mjs` (the built app, and the functions that ran) and `browser.mjs` (a participant at the screen, and the pictures).
- `figures.py` and `figure.html` draw the pictures.
- `part.test.ts` fails in `npm run test` when the part has no value for an action, an endpoint that writes, or a parameter of a route or a query, and when one of the names that it holds for the browser is no longer in the app. It does not run the measurement, which needs Docker.

Use it in this order, with `<today>` a clone of the repo at the commit of the review and `<option>` a copy of it with one change. Both need `npm ci`. Neither needs an `.env`.

1. `node scripts/review/examples.mjs <review>/examples` writes the examples and their `examples.json`.
2. `node scripts/review/measure.mjs <today> <review>/examples <review>/probes/today.json --jobs 9` measures today's code. Run it a second time into `again.json`, and once for each option.
3. `node scripts/review/measure.mjs <today> <review>/examples <review>/runs/today.json --pictures <review>/pictures.json` takes the pictures of the review. Run it once for each option too.
4. Then `touches.py`, `build.py` and `shots.cjs`, as the skill says. In `spec.json`, `code_files` is `["src/*", "supabase/*", "!*.test.*"]`.

The measurement has two parts. It asks for each page, form and endpoint as each kind of visitor, and it reads what each form leaves in the database. Then it takes one participant from the link to the end in a browser (on `visits`, to the wait after the first visit), and reads the saved responses from the database. A participant who cannot go on to the end is an error, in the row "a participant: errors in the page". On `pairs`, a second participant does the same, and one result holds the orders of the two.

It needs Docker, the Supabase CLI through `npx`, Python 3 and the browser of the repo's Playwright. It takes about 30 seconds with 9 jobs, and more jobs do not help. Five versions side by side, with 2 jobs each, take about one minute. It works in a temporary folder, with a Supabase of its own that it makes from the migrations of the copy. It uses the four ports from `--ports` (56320 when left out) and one port for each job from `--site` (5400 when left out). To run two versions at the same time, give the second one other ports. It reads no `.env`, it refuses a database at another address, and it removes the folder and the Supabase at the end.

Change the part with the app in these cases:

- a new action, endpoint that writes, or query parameter: `values.mjs`. Until then the measurement does not run it, and names it under "not run";
- a new kind of phase: `examples.mjs`, `responsesOf` in `world.mjs`, and `step` in `browser.mjs`;
- a new table that holds a row of an experiment: `TABLES` in `world.mjs`;
- a new role: `ADMINS` in `world.mjs`.

The part covers the main path. A decision about a button, a script or a rare path calls for a run of its own: add it with that review.

## Examples worth showing

A page shows one ordinary experiment: `ratings`, with two phases, rate then review, in English and Japanese. The other two serve the measurement only. Each of them reaches code that `ratings` does not: `visits` (chunks, blocks and a break) and `pairs` (a timeline phase with moving figures). A page shows one of them only where its decision is about it.

To make a failing example from the ordinary one, change one thing:

- its status: write another `status` in its row of `examples.json`. The same config can stand in two rows, for example as `draft` and as `active`. The examples of the part are all `active`;
- its config: change it in a script of the review, and check it with `ExperimentConfigSchema`;
- its people: every world holds an owner, an editor, a viewer, an admin who was not invited, a participant who has finished (Ana), one who is halfway (Ben), one who has just joined (Cam), and somebody who is not signed in.

## What counts as correct

- For who gets in: the correct answer is a decision of a person, so take it from the issue. The same experiment with the status `active` shows what a visitor gets when they are let in.
- For what a participant sees and for what is saved: the twin is the same experiment without the setting that shows the fault. It holds for `GET` runs and for the screens of a participant.
- It does not hold for a random order. The order of a participant comes from the id of the participant, and the id comes from the slug of the experiment, so two experiments give two orders. It does not hold either for a run that shows the status.
- For the data export: the rows that `world.mjs` wrote are known, so the responses in the file can be compared with them.

## The figures

A picture is a screen of the app. `<review>/pictures.json` lists the pictures: the id of an example, then a list with these fields.

- `name`, and `as`: `owner`, `editor`, `viewer`, `stranger`, `ana`, `ben`, `cam` or `nobody`. `nobody` stands for a participant who opens the link for the first time;
- `at`: the route, such as `/e/[slug]`;
- `size`: width and height, 370 by 262 when left out;
- `press`: the words of buttons and links to press first;
- `parts`: pieces of the page in place of the whole. `["Quick Links"]` is the card with this heading, and `["Which emotion", "Stimuli"]` goes from the first text to the second. The pieces are named `<name> 1`, `<name> 2`;
- `right`: the status, or the words, that this visitor must get. The number of pictures that do not have it becomes `off`, and 0 reads as "Correct". Give it to every picture of the example: when one has none, or the example has no picture, there is no `off`, and the page never says "Correct".

`figures.py` and `figure.html` read these fields of an example in `review.json`:

- `before_pictures`: the names of the pictures for "before", one under the other;
- `screens`: the names of the pictures for "today", for the correct result and for the cells of the decision: one screen, or one for each visitor;
- `twin`: the id of the example whose own `screens` are the correct result, in the same order;
- `pictures`, in a step: the names of the pictures of this step.

A blue frame means that the visitor got the page. A dashed grey frame means that they did not.

## What the measurement does not see

- **The dashboard in a browser.** The pages are asked for and the forms are sent, but no button is pressed. What runs in the browser is not seen: the editor of the config, the import of stimuli, the dialogs, the sign-in with a new password.
- **What a participant does off the main path.** Coming back halfway, going back, saying no, another language, the keyboard, a lost connection, a field that is filled in and then hidden, the second visit after the wait.
- **What no example has.** The tutorial, stimuli that are clips, sounds or pictures, the response widgets other than `likert` and `textarea`, recordings, conditions between response widgets, branches between phases, several responses to one stimulus in the browser, the questions on the last page.
- **The statuses.** The examples are `active`. For a decision about another status, add a row to `examples.json`.
- **Some requests of some visitors.** A participant sends no form of the dashboard. An editor, a viewer and an admin who was not invited send nothing as a participant. A page with a query, such as an export in another format, is asked for as the owner and as nobody only.
- **A visitor's effect on the next one, where a page only shows something.** All these requests use one experiment, in one fixed order.
- **What the backup holds of other experiments.** Other runs work in the same database, so only the rows of the run's own experiment are compared.
- **The scripts** of `scripts/`, and the limits on requests.
- **Two refusals that differ.** `touches.py` takes two errors as the same, so 403 in place of 404 is not seen. What a refused request still writes is not seen either.
- **Two participants side by side**, but for their orders on `pairs`.
- **Looks.** It compares words, controls, bars and addresses. It does not compare colors, sizes, places or fonts, and it does not see what the player of the moving figures draws.
- **Phones and other browsers.** It uses one Chromium at 1280 by 900. The Google Fonts are blocked.
- **Speed**, and what happens when many requests come at once.
- **The online services.** The settings of Vercel and of the online Supabase are not seen. Letters go to the test mailbox of Supabase, and its limits on sign-ins and letters are raised.
- **A page or an action that only an option has.** `touches.py` compares the runs that today's code has. Look at such a page by hand.
