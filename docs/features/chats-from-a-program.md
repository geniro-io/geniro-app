# 🔑 Chats from a program

> Experimental.

Let a script, a scheduled job or another program of yours start a chat, follow it and answer the agent. The chat is an ordinary one: you see it in Geniro, marked with the key that started it, and can take it over at any moment.

**Settings → Access keys → New key** makes a key. It is shown once.

| Right     | What a program with the key can do                                                                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read      | See every chat and what is said in it. Nothing else.                                                                                                                                                              |
| Run chats | The same, and start chats, write to them, answer a question, allow a command once and stop a turn. Such a program can run commands on this Mac through your agents, so give it only to one you trust as yourself. |

- **The address works on this Mac only.** It stands under the keys. It is not on your network and not on the link outside your Wi-Fi.
- **Revoke** ends a key at once, with everything it had open. The chats it started stay.
- What only you may decide stays in Geniro: a change of a file, a plan, a card that changes your settings, a secret. The program is told that the chat waits for you there.

## From a console

The `geniro` command comes with the app. **Settings → Access keys** shows the line that adds it to your terminal.

```bash
geniro login http://127.0.0.1:51234     # then paste the key
geniro chat "Which tests fail?" --agent linus --project shelf
```

It prints what the agent writes and asks you when the agent asks. Ctrl+C leaves the chat and not the agent; `geniro watch <chat>` comes back to it. In a script it never waits for a person: it prints the question with the command that answers it and ends with code 3. `--json` prints one event a line. `geniro --help` lists the rest and every exit code.

The key is kept in the Keychain on a Mac, and on Linux in `~/.config/geniro/credentials.json`, a file only you can read. `geniro logout` forgets it.

## From JavaScript, or anything that speaks HTTP

[`packages/client`](../../packages/client/README.md) is a small package for Node 24 without dependencies. It is not published; build it from this repository. Any other language can use the address itself: [`openapi.json`](../../packages/client/openapi.json) describes it.

```bash
curl http://127.0.0.1:51234/api/v1/chats -H "Authorization: Bearer $GENIRO_KEY"
```

A monitor needs no key: `/health/check` at the same address answers 200 while Geniro is ready for programs.

## On your own server

A key can be made on a [server of yours](machines.md) too, and used from any computer over your own SSH: [Geniro on your own server](../own-server.md#programs).
