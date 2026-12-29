### Improved

- **Browser:** a download says when it failed or finished, and when a long one starts; a click shows the file in Finder
- **Plugins:** a block shows the first 100 rows of a long list, and says that a picture, video or sound is not shown instead of drawing an empty box

### Fixed

- **Plugins:** a refresh that fails keeps the last data that worked on show, dimmed, and the buttons wait for a refresh that works
- **Plugins:** a block no longer shows data from before a button ran, and a command that printed nothing says so
- **Plugins:** a block whose file no longer reads stays and says so, instead of vanishing
- **Plugins:** a block's command no longer refreshes while another screen is on show, and saving folders works again after the file changed elsewhere; when the folders themselves changed there, such as on your phone, the dialog says so and saves only once you pick the new list or keep yours
- **Plugins:** an agent no longer makes a second block with the name of one already there, and hears that a switched-off plugin shows no block
- **Browser:** ⇧⌘B, ⌘J, ⌘K and ⌘1–9 work while a web page has the keyboard, unless the page uses the key itself; in the browser's own window they bring the main window forward
- **Browser:** Open in new window works in a thread with no tabs, a sign-in prompt goes away with its page, and a chat link the panel cannot open goes to your system browser
- **Browser:** an agent is told a tab was closed instead of that the browser failed, and Show in browser on an older message no longer jumps to a newer page after a restart
- **Browser:** a site with an unusual status line no longer breaks the app
- **Browser:** a link in a chat to an IPv6 address, such as `http://[::1]:5173`, opens that page instead of a web search for it
- **Terminal:** in a small window the panel stays on screen, the line you type in included, and leaves room for the message field also with the debug log open
