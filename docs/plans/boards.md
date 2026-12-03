# Boards: what a Weemuu makes, seen where it's talked about

"flexible enough to show prototypes, click throughs, pdfs, images, and link to files created
by tools we have given them … linked to the project and chats and get unique IDs".
Design: https://claude.ai/artifact/QD43cheUNvet5BUYLYo6K9 (8 artboards; approved "plan and then build").

## 1. What a board is

One thing a Weemuu made, with an ID in the project's own numbers (HAR-7), the conversation it came
from, who made it, and its versions. Kinds:

| Kind | Holds | Shown in the chat as | Opened as |
|---|---|---|---|
| `library` | frames: colours (value, file:line), type, components, photos/voice, loose ends | 4 miniatures drawn by Weemuu | the board page: frames, notes, questions |
| `prototype` | 1–12 HTML screens and the taps between them (`flow`) | phone-screen miniatures | the player: device frame, screen strip, notes per screen |
| `images` | 1–24 images (png, jpg, webp, gif) | a thumbnail grid | a gallery |
| `pdf` | one PDF | an icon, page count | opened in a new tab |
| `file` | one file a tool made (csv, xlsx, pptx, md, txt, json, mp4 …) | a file card: name, size, the tool | a preview where Weemuu can (csv, md, txt, json), else Download |

Every board may carry **questions** (`asks`: text and 2–4 options). The owner answers on the board; the
answers go back to its maker as one message in the board's thread. A `library` board's last step is
"Make it the standard", which is that message ("Write HAR-7 into Oldbox's design library").

## 2. IDs

Boards share the project's numbers with tasks: the next number is one past the highest task *or*
board number of that project, under the same advisory lock (`lean.task:<project>`). So `@HAR-7`
means one thing, whatever it is. A board needs a project: in a thread without one the tool refuses
with "Add a project to this conversation first" (the owner has Add a project in the thread header).
`/api/names/:ref` resolves a board ref as it does a task's, so `@HAR-7` links in every chat, and
`n.html?HAR-7` opens the board's own page (versions, files, where it belongs, talked about in).

## 3. Data (migration 125)

- `board` (id, ref unique, project_id, n, kind, title, about, chat_id, agent_id, created_at,
  current_version, answered_at)
- `board_version` (board_id, v, note, frames jsonb, flow jsonb, files jsonb
  `[{name, path, size, type, tool}]`, run_id, created_at); v counts from 1, never overwritten.
- `board_answer` (board_id, ask_id, answer, at): the owner's answers.
- `message.board_id`: a message of kind `board` in the thread is the card.
- Files on disk: `<data>/boards/<board id>/v<n>/<name>`, written by crew-server (the service user),
  never by the agent. Caps: 10 MB a file, 40 MB a version, 24 files.

## 4. The agent tool: `show_board` (its own `safety:` commit; who gets it is a safety rule)

`show_board {kind, title, about, frames?, screens?, flow?, files?, asks?, board?}`:
- In a chat run (read-only tools): inline content only, `frames` (library) or `screens` (prototype
  HTML, ≤ 200 KB each). No files.
- In a task run: also `files`, paths inside the task copy (resolved and checked to stay inside it,
  no links), copied by crew-server into the board's folder. A kit's output (a tool we gave them) is a
  file; its `tool` is the kit's name when the path is under the run's kit output.
- `board: "HAR-7"` adds a new version to that board instead of a new board (its maker or the keeper).
- Answers `{ref, url}`; the run says "Here it is: HAR-7" and the card shows in the thread.
Given to: LEAN_CHAT_TOOLS and LEAN_TASK_TOOLS (every live Weemuu). Never to Bob.

## 5. Serving what an agent made (its own `safety:` commit)

Agent HTML and SVG never run on Weemuu's origin with the owner's session:
- Prototype screens: `GET /api/boards/:ref/v/:n/screens/:i` with
  `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; img-src data: blob: 'self';
  style-src 'unsafe-inline'; font-src https://fonts.gstatic.com; style-src-elem 'unsafe-inline'
  https://fonts.googleapis.com`, `X-Content-Type-Options: nosniff`, shown in
  `<iframe sandbox="allow-scripts">` (no same-origin: no cookies, no API). A tap moves the player
  through `flow`, not a link inside the screen.
- Images: served with their type, nosniff, `Content-Disposition: inline`; SVG not accepted (v1).
- PDF and other files: `Content-Disposition: attachment` unless the preview (csv, md, txt, json) is
  drawn by Weemuu itself from text, with textContent.
- Everything behind the owner's session and `who-may` (a member sees boards of projects they're on).

## 6. The pages

- **The card** in the thread (chat.ts): kind icon, ID chip, title, version, maker; miniatures by kind;
  "Answer N questions" (your turn) or "Open"; a prototype's "Click through it".
- **The board page** `board.html?ref=HAR-7`: per kind (library frames, player, gallery, file),
  maker's notes, a note on a frame/screen (posts to the thread with the frame named), questions.
- **The record** `n.html?HAR-7`: versions, files, where it belongs (project, made in, by, builds on,
  used by), talked about in.
- **Made of › Boards**: the project's boards as miniatures, newest first, with their state.

## 7. Build order (each step: tests, screenshots, one commit)

B1 data + IDs + service + read routes + record resolution (names) ·
B2 `show_board` tool (safety) + file copy · B3 serving with the sandbox (safety) ·
B4 the chat card + `board.html` (library, images, file, pdf) · B5 the prototype player ·
B6 questions and answers back to the thread · B7 Made of › Boards and `@HAR-7` links.
