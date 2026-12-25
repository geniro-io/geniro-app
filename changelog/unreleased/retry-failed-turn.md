### Fixed

- **Chats:** Retry on a failed turn runs that turn again, even from an older error, instead of repeating a later request that already worked or a message the agent never took
- **Cards:** Retry and Resend no longer send a press on a card with a password field again, with the hidden mask in place of the password; Geniro asks you to have the agent show the card again
- **Cards:** A one-time card button used on one device now shows as used on your other open devices too
- **Chats:** When **Trust this folder** is refused, the reason stands above the message box, where the Latest button no longer covers it on a phone
