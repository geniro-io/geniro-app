# 📄 Files agents link

Back to [all features](README.md).

Agents often point you at a file they wrote: a report, a plan in Markdown, a log, a JSON dump, a screenshot, a demo video. A click on such a link now shows you what you need: a text file opens right inside Geniro, and a file that only makes sense in another app is shown in Finder.

## What opens where

| The link names                                               | A click                                                                                  |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Markdown (`.md`)                                             | opens in Geniro, drawn as a page, with a **Source** switch                               |
| Text, code, JSON, YAML, CSV, logs, diffs                     | opens in Geniro as numbered, highlighted lines                                           |
| HTML and SVG                                                 | opens in Geniro as their source; nothing in them runs                                    |
| A picture (png, jpg, gif, webp)                              | opens in the image viewer                                                                |
| A name with no extension (`/etc/shells`, `bin/deploy`)       | is read first: a text file opens in Geniro, a folder or a binary file is shown in Finder |
| Video, audio, an archive, a PDF, other binary data, a folder | is shown in Finder                                                                       |

The link wears a small icon for its kind of file, and its tooltip says what the click does: **Open in Geniro** or **Show in Finder**.

**Right-click** a file link to choose for yourself: **Open in Geniro**, **Show in Finder** or **Copy path**, whatever the file is. A file that may hold a secret still asks before its contents show. A paired phone has no Finder, so its menu holds the first and last.

## In the viewer

- **Copy contents** copies the whole text. On a file shown only from its beginning it reads **Copy the beginning** and copies what is shown.
- **Show in Finder** selects the file in its folder; nothing is launched.
- **Open in editor** hands a text file to your Mac's default text editor (the one macOS opens plain text with). A script or a `.command` file opens there as text and never runs.
- The file opens as a page, with the title bar and the menu in sight. **Back** or **Esc** returns to the chat where you left it.

## What waits for you

- **Outside the thread's folders.** Geniro shows files from the thread's own folder, the worktrees it worked in, its project's folder and the temporary folders agents write to straight away. A file anywhere else first says so, and its contents appear only after you press **Show anyway** — once, for that file. A hard link asks too, since its contents may also live somewhere else.
- **Files that may hold a secret.** An `.env` file, a private key (`id_rsa`, `.pem`, `.key`), anything under `.ssh`, `.npmrc`, `.netrc`, `.git-credentials`, `.pgpass`, a `credentials` or `.credentials` file, and the logins of Docker (`.docker/config.json`), Kubernetes (`.kube/config`) and AWS (`.aws/credentials`) ask the same question, wherever they live.
- **Geniro's own files are never shown.** Its settings, its database, its logs, its plugins and the key it starts with stay out of the viewer, asked or not. The pictures, pages and files it keeps for your chats and cards are shown as usual, and so is your own work kept in its folder (cards' worktrees, the practice project): from another thread it asks first, like any file outside the thread's folders.
- **Pictures don't ask.** A picture opens straight in the image viewer, wherever it lives, as pictures drawn in a message always have. The viewer opens at once and says it is loading. When Geniro cannot show the picture (it is too large, say), the viewer says why and offers Finder; when the Mac did not answer, it offers **Retry** and tries again by itself once the connection is back.
- **Large files.** Up to 2 MB a file is shown whole. A larger one offers **Load the beginning** (its first 256 KB), clearly marked as only the beginning.
- **Binary files and folders** are not shown as text; Finder is the way in. Text means UTF-8, or UTF-16 that starts with its byte order mark.
- **A file or a picture that is gone** says it was deleted or moved.

## How an agent picks

Geniro tells every agent how links work. A plain link to a file's full path is opened by its type, as in the table above. An agent that wants something else puts `open:` or `reveal:` before the path: `[run log](open:/full/path/run.log)` opens the log in Geniro, `[demo](reveal:/full/path/demo.mp4)` shows the video in Finder.

Links on a task card — its description and its report — work the same way, measured against the card's own folders.

## On your phone

On a paired phone ([your phone](your-phone.md)) text files and pictures open in the same viewer, read through your Mac. Finder and the Mac's editor are out of reach there, so **Copy path** takes their place, and a click on a link to a video, an archive or a folder copies its path. A link to a name with no extension opens the viewer there, which shows the text, or says it is a folder or not text, with **Copy path** in its header. A link whose address Geniro has made harmless does nothing on the phone.
