# One GitHub App per Weemuu, named after it

Asked by the owner on 8 Dec 2026, not built yet.

## Why
Each press of Connect GitHub makes a new GitHub App named "Weemuu" with six random characters
(`apps/crew-server/src/connections/github-app.ts`: `appManifest`, `randomBytes(3)`). The owner's
GitHub account has four: 0a70fe (photon.example.com's), 47e5ae, 4aff9a and 8942a6. Nothing says
which Weemuu each one belongs to.

## What changes
- The app is named after the Weemuu it serves, its address or name ("Weemuu photon"), not random
  characters. GitHub app names are unique across GitHub, so a short suffix is added only when the
  name is taken.
- When this Weemuu already has a working GitHub App, Connect GitHub reuses it (installs it on more
  repos) instead of making another.
- Connections shows which app this Weemuu uses, with a link to it on GitHub, so the owner can
  delete the ones nobody uses.

## Done when
- Connecting GitHub again on the same Weemuu makes no new app.
- A new Weemuu's app is named after it.
- Connections names the app and links to it.
