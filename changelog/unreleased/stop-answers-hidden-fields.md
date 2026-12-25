### Fixed

- **Chats:** Stop pressed while an agent's script is just starting a Geniro action, such as changing a task or sending a message, now keeps that action from running
- **Chats:** An action or command its script stopped before it ran now reads **not sent** in the thread, not "failed" or "Ran 1 command"
- **Teams:** When an agent asks the agent that called it a question and stops waiting before the answer comes, the answer still reaches it and it goes on with its work, also after Geniro restarts
- **Teams:** Resend of an answer that was not sent goes to the agent that asked the question, not to the team's lead, and so do the pictures added to an answer; when Geniro cannot tell who asked, it says so, sends nothing and keeps the text you changed in the message box
- **Cards:** A password typed on a card stays out of the chat history when the agent makes that field visible while your press waits for its turn, and when the card trims or formats what you typed
