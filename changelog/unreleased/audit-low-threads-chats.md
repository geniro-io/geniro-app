### Fixed

- **Artifacts:** an artifact that fails to load says so and offers Retry, instead of staying blank
- **Artifacts:** an artifact shown as shared stays that way when the list of shared artifacts cannot be read again, and one that could not be checked at all says so and offers Retry instead of looking unshared
- **Files:** UTF-16 text files open as text, and a large file's copy button says it copies only the beginning
- **Cards:** skipping a question you have typed or pasted into asks before dropping your answer
- **Cards:** a slider you did not move sends the value it shows
- **Cards:** charts that stack several series scale to their total, long words no longer break a comparison into letters, and a short last line of figures no longer leaves empty grey cells
- **Thread:** a jump or a return to the latest messages that cannot load says why
- **Export:** an export says it is under way and is not started twice, and the JSON file leaves out the key Geniro opens an artifact with on your Mac; a link an agent shared in the chat is still in it
- **Chat list:** a list that did not load says so even after another error appears, and a new chat keeps the model, profile, folder or setting you picked, or set back to the default, before your settings finished loading
- **Chat list:** a drag that ends nowhere or is refused puts your pins and groups back, and chats of a deleted group no longer stay pinned in the list
- **Chat list:** deleting a group says how many chats move to Ungrouped, counting the ones not on screen
- **Chat list:** a search that failed is asked again once the connection is back, and a thread that could not be read is asked for again
- **New chat:** models and profiles picked on the Mac and on a phone at the same time are both remembered

### Internal

- Regression tests for the fixes above
