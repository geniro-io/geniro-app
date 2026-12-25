### Fixed

- **Chats:** Stop pressed while an agent's script is just starting a Geniro action, such as changing a task or sending a message, now keeps that action from running
- **Teams:** When an agent asks the agent that called it a question and stops waiting before the answer comes, the answer still reaches it and it goes on with its work
- **Teams:** Resend of an answer that was not sent goes to the agent that asked the question, not to the team's lead, and so do the pictures added to an answer
- **Cards:** A password typed on a card stays out of the chat history when the agent makes that field visible while your press waits for its turn
