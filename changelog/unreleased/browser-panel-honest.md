### Improved

- **Browser:** agents can press key chords such as Control+A and Shift+Tab, and scroll a list or panel inside a page by a number of pixels

### Fixed

- **Browser:** pressing ⌘R in the browser reloads the page and no longer the whole of Geniro with every open terminal; reloading Geniro itself asks first while terminals are open
- **Browser:** a localhost server that is not running shows why the page did not load and a **Try again** button, not a blank page, and an agent is told the page did not open
- **Browser:** an https page that did not load says why (the site does not exist, the connection was refused), not one code for everything
- **Browser:** a page's confirmation box no longer locks the tab while an agent works in it: the box is dismissed, the agent is told what it asked, and **Stop** always frees the tab
- **Browser:** a tab an agent opens no longer takes the place of the one you are using, and an address you type opens in the tab you typed it over
- **Browser:** an agent can click and press keys more than once in a tab that is not on screen; the second time used to fail after 18 seconds
- **Browser:** one picture or request with a bad certificate no longer hides a page that works
- **Browser:** the page stays in its place when Geniro is zoomed in or out
