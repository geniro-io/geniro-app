### Fixed

- **Chats:** Retry on a failed turn runs that turn again, even from an older error, instead of repeating a later request that already worked or a message the agent never took
- **Cards:** Retry and Resend after a card with a password field no longer send the hidden mask to the agent; Geniro says it does not keep the password and asks you to have the agent show the card again
- **Cards:** A one-time card button used on one device now shows as used on your other open devices too
- **Chats:** When **Trust this folder** is refused, the reason stands above the message box, where the Latest button no longer covers it on a phone
