# Attachments in every chat



## What the owner does

- In any thread's composer (chat.html: project, task, server and coffee threads alike): paste a
  picture (⌘V / long-press Paste), drop files on the thread, or press the paperclip and pick files.
- Each file shows at once as a chip over the composer (a small picture for images, its name and size
  otherwise) with × to take it off; it uploads while you write. Send is ready when the uploads are.
- A message may be only files. Up to 10 files a message, 25 MB each.
- In the thread: pictures as a small grid (tap: full size), a video plays in place, a PDF and every
  other file as a chip that opens or downloads.

## What a Weemuu gets

The files of the message it answers (and of earlier unanswered ones in the thread) are copied into
its run's own folder (`attachments/`), the folder is added to what it may read (`--add-dir`), and
Read is among its tools for that turn, also in a chat with no project. The prompt says where they
are and what each is:

| Kind | Claude Code reads it | The line in the prompt |
|---|---|---|
| png, jpg, gif, webp | yes, as an image | "a picture: read it" |
| pdf | yes | "a PDF: read it" |
| text, code, md, csv, json, yaml, html, svg (as text) | yes | "a text file: read it" |
| docx, xlsx, pptx | no; in a task run with the pandoc or python kit, yes | "a Word file: you can't read it in a chat; say so and ask for a PDF" (chat), "read it with pandoc if you have it" (task) |
| mp4, mov, webm | no; a task run with the ffmpeg kit can take frames | the same honesty: can't watch it, ask for screenshots, or frames with ffmpeg in a task |

Nothing of the owner's file runs on Weemuu's server: no conversion with Weemuu's own user
(ffmpeg or pandoc on an untrusted file run only as the agent user, by the Weemuu, in a task).

## Server

- Migration 134: `chat_file` (id, chat_id, name, type, size, show, sha256, by owner/member,
  created_at, message_id once sent); `message.attachments` jsonb (the sent files' ids, names,
  types, sizes, shows); a message's body may be empty when it has files.
- Files at `<data>/chat-files/<chat id>/<file id>/<name>`, written by crew-server only, 0640.
- `POST /api/chats/:id/files` (raw body, `x-file-name`, content type; origin checked; whoever may
  post in the thread): checked by name and first bytes (a picture is a picture), 25 MB, 40 a thread
  an hour; returns the file. `POST /api/chats/:id/messages` takes `files: [id…]` (unsent, this
  thread's, this person's).
- `GET /api/chats/:id/files/:file/:name` (whoever sees the thread): pictures and video inline,
  PDF inline, text as text/plain, everything else as a download; `content-security-policy:
  default-src 'none'; sandbox` and nosniff on all, like board files.
- The runner (`runs/runner.ts`) takes `attachments: {from, name}[]`: copies them into
  `<run dir>/attachments/` (agent user readable), adds `--add-dir` and Read, and puts the folder's
  path in the prompt where it says `@ATTACHMENTS@`.

## nginx (needs the owner's yes on each server)

The site config's `client_max_body_size 64k` stays for everything but uploads:
`location ~ ^/api/chats/[0-9a-f-]+/files$ { client_max_body_size 25m; … }` in
`scripts/enable-https.sh`, and the same block added by hand to photon.example.com and
nova.example.com (ops user, `nginx -t`, reload).

## Steps

1. Migration, file store, the two routes, `post` with files; db tests.
2. The runner's attachments; chats.reply and coffeeReply hand them over; the prompt lines.
3. Web: the composer (paste, drop, paperclip, chips, upload), the thread's attachments; e2e at
   phone, touch and desktop; screenshots.
4. nginx block (enable-https.sh); ask, then deploy.
