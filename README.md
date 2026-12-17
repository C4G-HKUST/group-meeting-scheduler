# Group Meeting Rotation

A small, free web app for running a group meeting rotation. Deployed on GitHub Pages;
state lives in `data/schedule.json` in this repository.

**v2 changed the model.** The old version generated 20–30 future Wednesdays and assigned a
presenter to every date. Group meetings get cancelled often, and every cancellation meant
finding the right row, marking it skipped, and repairing every date after it. v2 removes
the calendar entirely.

> No one is assigned to a date. A single pointer into a fixed queue decides who is up.

---

## What the page does

| Need | Action |
| --- | --- |
| See who is up right now | The status card shows the current presenter, their position, the round and who is next |
| Stop meetings for a while | **Pause meetings** — the queue freezes, nothing is skipped |
| Start meetings again | **Resume meetings** — the *same* person is still up |
| Move on after a talk | **Finish & advance** — optionally record the title / upload slides, pointer moves by one |
| Move on with no talk | **Skip this turn** — pointer moves by one, no presentation recorded |
| Fix the pointer after an unrecorded break | Click any member in the queue → **Set current** |
| Fix a misclick | **Undo last action** (one step) |
| Explain how we got here | Recent activity log plus the presentations / slides list |

Every action is saved immediately. There is no separate "Save All Changes" step and no
pile of pending edits to lose.

### Page layout

**Overview (the home view) shows only the status card and the rotation queue** — the two
things people actually open the page for. The activity log, slide downloads, member
roster, sign-in and sync controls are not stacked below the fold; they sit behind the
tabs at the top of the page:

| Tab | Contents |
| --- | --- |
| Overview | Current status, actions, rotation queue |
| Activity | Recent activity log, recorded presentations, slide downloads |
| Manage | Member roster, add a member, sign-in / sync status, reload from repo |

The tabs work on phones as well, and the deployment / repository note only appears on
Manage. Clicking the brand in the header always returns to Overview.

## The state model

`data/schedule.json`:

```json
{
  "settings": { "title": "C4G Group Meeting", "meetingDay": "wednesday" },
  "members": [ { "id": "alice", "name": "Alice Zhang", "email": "" } ],
  "rotation": [ "alice", "bob" ],
  "state": {
    "status": "active",
    "currentIndex": 0,
    "round": 1,
    "pausedAt": null,
    "pauseReason": "",
    "updatedAt": "...",
    "updatedBy": "group-admin"
  },
  "history": [
    { "id": "...", "at": "...", "type": "completed", "memberId": "alice",
      "index": 0, "round": 1, "note": "", "title": "", "files": [] }
  ],
  "presentations": [
    { "id": "...", "presenterId": "alice", "presentedAt": "2026-05-27",
      "title": "", "files": ["slides/2026-05-27_alice.pdf"] }
  ]
}
```

- `members` — the roster (18 people). **The relative order of existing members is never
  modified by the app.** New members are appended to the end only; removal / reordering is
  done by editing the JSON in the repo.
- `rotation` — the fixed queue order (18 people), also never reordered by the app.
  Tianlin Pan sits directly after Bo Yang; the other 17 keep their original order.
- `state.status` — `active` or `paused`. Pausing does **not** touch `currentIndex`.
- `state.currentIndex` — the only thing that decides the presenter. Advancing adds one,
  wrapping to `0` and incrementing `round`. It currently points at **Bo Yang** (index 16),
  with Tianlin Pan up next.
- `history` — one entry per action (`completed`, `skipped`, `pause`, `resume`,
  `calibrate`, `membership`, `undo`). This is what makes the current state explainable.
- `presentations` — talks with optional title and slide paths.

`settings.meetingDay` is kept as descriptive information only. No date is generated,
assigned to anyone, or used to derive the presenter.

The queue marks members before the pointer as **Earlier in queue**. That is a statement
about position, not a claim that a talk was recorded — important when the pointer is
calibrated by hand after a stretch of unrecorded meetings.

### Migrating a v1 file

`src/utils/migrate.js` normalises both formats at read time. For a v1 file it:

- keeps `members` and `rotation` byte-for-byte in their original order;
- derives `currentIndex` from the last `completed` entry in the old `schedule` array;
- converts every completed entry into a `presentations` record (slides preserved) and a
  `history` entry;
- **drops `skippedDates`** — v1 skipped calendar weeks, which no longer exist in v2.

The committed `data/schedule.json` has been migrated from the v1 data (one completed
presentation on 2026-05-27 by Yatian Wang), then calibrated by hand to Bo Yang for the
next meeting, with Tianlin Pan added after him. The calibration is recorded in `history`
so the state is traceable. Meetings between those two points were never recorded in the
repository; use **Set current** on the queue if the real rotation needs re-pointing again.

## Preview mode vs. live mode

| | Preview (default) | Live (signed in) |
| --- | --- | --- |
| Who can use it | Anyone with the URL | Anyone with the shared group password |
| Where changes go | `localStorage` in that browser only | Committed to `data/schedule.json` via the GitHub API |
| Full interaction | Yes | Yes |
| Slide upload | Hidden (no credentials) | Available |

Preview mode exists so the whole flow can be tried without a password. On sign-in the app
reloads the real repository state and keeps the local preview aside, offering
**Publish preview state to repo** if you want to promote it. Nothing is silently merged.

A failed GitHub write keeps the change locally and shows a **Retry sync** action. SHA
conflicts are retried automatically.

## Setup

[Group Meeting Scheduler](https://c4g-hkust.github.io/group-meeting-scheduler/) is deployed from C4G-HKUST/group-meeting-scheduler.

1. Configure the repository in src/composables/useGithubApi.js and worker.js.
2. Deploy worker.js with GH_TOKEN (repository contents read/write), GROUP_PASSWORD and SESSION_KEY stored as Cloudflare secrets. Never commit credentials.
3. Point the frontend at the Cloudflare gateway bound to the Worker.
4. Enable GitHub Pages with GitHub Actions as the source. Pushes to main deploy the site.

## Development

```bash
npm install
npm run dev      # local preview at http://localhost:5173
npm run build
npm run preview  # serve the production build
```

`src/utils/rotation.js` holds the pure queue helpers; `src/composables/useRotationState.js`
holds the state machine and persistence. Both are independent of Vue and easy to test.

## Architecture

```
Browser ←→ GitHub Pages (static SPA, no CDN assets)
              ↕ Cloudflare gateway and Worker → GitHub REST API
         GitHub repo: data/schedule.json + slides/
```

- Reads need no authentication (raw.githubusercontent.com); writes need the shared password.
- All state is version-controlled in the repository, so any change can be audited or reverted.
- Vue 3 + Vite + Tailwind CSS are bundled at build time. No external scripts, fonts or images.

## Deliberate limitations

- No per-person dates, no swapping two dates, no per-week skip list — those existed to
  maintain a calendar that no longer exists.
- Members can only be appended, not removed or reordered, to guarantee the existing order
  stays intact.
- Undo covers one action. Slides already uploaded to `slides/` are not deleted by undo.
