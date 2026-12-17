---
title: Give a Weemuu a program or a tool
summary: Install a program and switch it on for a Weemuu, turn Weemuu's own tools on or off, add an MCP server, and answer a Weemuu that asks for a program.
kind: how-to
order: 13
verified: 0.2.0-rc.46
covers:
  - apps/web/src/tools.ts
  - apps/web/src/tools-view.ts
  - apps/web/src/item-card-view.ts
  - apps/crew-server/src/lean/tools.ts
  - apps/crew-server/src/lean/kits.ts
  - apps/crew-server/src/lean/kit-routes.ts
  - apps/crew-server/src/kits/kits.ts
---

Only the owner gives programs and tools. Open **Setup** › **Tools**. The page has two parts: **Programs** and **Connections for weemuus**.


![Tools: programs to install, then each Weemuu’s tools](/shots/tools.png)

## Install a program and give it to a Weemuu

Programs are things a Weemuu runs in its tasks, such as Python 3.12, SolidCraft, Blender, FreeCAD, ffmpeg, ImageMagick or Pandoc. Weemuu installs them in its own folder, never as root, and checks each download.

A program that is built on another installs that one too: **SolidCraft** brings **CAD**, whose Python drives it. SolidCraft is for Macs for now; on Linux its row says *No build here*.

1. Under **Programs**, find the program. Its row says who has it, or *Nobody yet*.
2. Press **Install**. The row says *Installing…* and then *Installed*. Press **Cancel** to stop it. If it says *Didn't install*, press **Try again**.
3. Press the program's name to open it. It lists each Weemuu with a switch.
4. Turn the switch on for each Weemuu that should have it.

The Weemuu has it from its next run. You can switch it on before the program is installed: the Weemuu gets it once it is. A row that says *No build here* can't be installed on your server.

## Watch the work in SolidCraft

On a Mac with **SolidCraft** installed, you can watch a Weemuu's part take shape.

1. Press **SolidCraft** to open it.
2. Turn on **Show the work in SolidCraft on this Mac**.

From the next run, each time the Weemuu saves a stage of its design, a SolidCraft window on this Mac shows it. The window is read-only, and Weemuu drives it: the Weemuu only saves files in its own folder and can't reach the window. If you close the window, it stays closed until the Weemuu's next run.

## Remove a program

1. Press the program's name to open it.
2. Press **Remove**.

The program is gone from the server. Its Weemuus keep it on their list, so pressing **Install** again gives it back to them.

## Turn a tool on or off for a Weemuu

Under **Connections for weemuus**, each Weemuu has its own list. Each tool has a switch, and *Weemuu* or *MCP* beside it to say where it comes from. A *Weemuu* tool is one of Weemuu's own: it answers through weemuu, so nothing outside is reached without you.

1. Find the Weemuu.
2. Turn the tool's switch on or off.

It counts from that Weemuu's next run.

## Add an MCP server

1. Under **Add an MCP server**, write a short name, such as *notes*.
2. Under **The command that starts it**, write the command, such as `notes-mcp --read-only /srv/notes`.
3. Under **For**, pick the Weemuu.
4. Press **Add**.

The command runs as it is: no shell and no secrets. Runs have no internet, so the server must work offline. To take it away, press its name and **Remove**.

## When a Weemuu asks for a program

A Weemuu can ask for a program while it works. A **Program** card comes to [Your turn on Work](/how-to/answer-needs-you/).

- Press **Install and give to Kooti** (or **Give it to Kooti** when it is installed already). Once it is installed, Kooti goes on in the same thread with it. If the install fails, Kooti is told why and goes on without it.
- Press **Not now**, and Kooti goes on without it.

**See your work** gives a Weemuu `look`. With it, a Weemuu opens what it built in a browser on your server, at phone or big-screen size. It taps through the screens, takes a picture of each and checks them against the design. It can load real data from the services you name. It only reads from them, and it never sends your sign-in.

Remove it later on **Tools**.
