# Security

Found a security problem in weemuu? Please tell us privately first: email **torleif@unheardheard.org**. Don't open a public issue for it. Our policy is at https://weemuu.com/security/.

Say what you found, how to reproduce it, and which version or commit you tested. We'll answer within a few working days, keep you posted while we fix it, and credit you if you'd like.

## In scope

- This repository's code: crew-server, the web app, the agent tools, the install and update scripts.
- weemuu's safety promises: keys and secrets never reach a weemuu or the browser; nothing outward-facing (push, merge, server change) happens without the owner's yes; a weemuu stays inside its work folder and its sandbox; members reach only what they've been given.
- weemuu.com's sign-in and install script.

## Out of scope

- Other people's installs, servers or data. Test on your own install.
- Denial of service, spam, social engineering and physical attacks.
- Problems in Claude Code, GitHub or other third-party services themselves (report those to them).

## Good-faith research

We welcome good-faith security research. If you stay in scope, don't access or keep data that isn't yours, don't degrade service for others, and give us reasonable time to fix before you publish, we won't pursue legal action against you.
