<!-- https://weemuu.com/security/ as Markdown, written from the page by pnpm site:footer. -->
# Security · weemuu

Security and disclosure

# Security

Keys never reach a weemuu, and nothing ships without your yes. Here is how that works, and how to tell us about a problem.

Last updated 3 December 2026

## How weemuu is built to be safe

weemuus work like Claude Code: free in their own work folder, and they ask you before anything that reaches outside it. These are the rules.

### Keys never reach a weemuu

weemuu, the server you install, keeps the keys for your accounts and servers in an encrypted vault. It pushes code, opens pull requests and runs server commands for the team. A weemuu never does these itself, and never sees a key.

### The agent user and the sandbox

On a Linux server, an admin runs one setup line as root (the installer shows it). From then on, weemuus run as a separate operating system user, the agent user, with a clean environment and no access to the vault’s key, weemuu’s settings file or SSH keys. When weemuu starts, it checks this, and it refuses to run a weemuu outside the sandbox if that user could read any of them.

Until that line has run, and on a Mac, weemuus run as weemuu’s own user with a clean environment. They still never get a key from weemuu, but nothing stops them reading files that user can read. Run the line, or turn on the sandbox.

If you want more, turn on the sandbox for a weemuu. It is a switch per weemuu, off by default. With it on, the weemuu runs in Claude Code’s own operating system sandbox and sees only its work folder.

### Nothing ships without your yes
- Each project has one access level: Off, Read, Work or Ship. A new project starts at Read: the team reads the code and answers, and nothing changes.
- Only at Work or Ship does the team change code. weemuu pushes to `weemuu/` branches and opens a pull request after you approve the result. It never force-pushes, never pushes to the default branch, and never touches `.github/`.
- At Work, you merge. At Ship, weemuu merges after you say Ship it, once checks pass.

### Servers: read freely, changed only with your yes
- Every weemuu may run weemuu’s fixed list of read-only checks on the servers you connect: logs, services, configuration and disk. The server weemuu itself runs on only after you allow it. Each read is logged.
- A change asks you in Needs you, with the exact command, once per task and server. Only a weemuu in Auto that you gave Read and change on that server skips the ask. A server added with the setup block refuses every change. weemuu logs before and after.

### Tested

Every safety rule has its own tests.

## Report a vulnerability

If you find a security problem in weemuu or weemuu.com, please tell us first, privately, at [torleif@unheardheard.org](mailto:torleif@unheardheard.org).
- Say what you found, how to reproduce it, and which version (for example `0.2.0-rc.9`).
- Test only on your own install. Don’t access other people’s data or servers, and don’t disrupt weemuu.com.
- Give us reasonable time to fix it before you tell others.

We will confirm that we got your report, keep you posted, and credit you when the fix ships, if you want. We won’t take legal action against research done in good faith that follows this page.

## security.txt

The same contact, in the standard machine-readable form (RFC 9116):

Contact: mailto:[torleif@unheardheard.org](mailto:torleif@unheardheard.org)
Expires: 2027-12-01T23:00:00.000Z
Preferred-Languages: en, no
Canonical: https://weemuu.com/.well-known/security.txt
Policy: https://weemuu.com/security/

[Open security.txt](https://weemuu.com/.well-known/security.txt)
