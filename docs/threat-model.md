# What could go wrong, and who could do it

For anyone deciding whether to trust this. You don't need to know about security to read it.

## What's worth protecting

1. **Your evening.** The sound, your place in the video, and whatever you were typing.
2. **Your privacy.** What you watch, and when.
3. **Your account.** How YouTube feels about you.

## What YouTube can see

The extension works inside YouTube's page, so that page can look back at it. It can see:

- **Every refresh.** To YouTube it looks like you loading the page again. On 24 and 26 December it asked our test browser to prove it wasn't a bot. We'd used that automated browser a lot, so we can't say whether the refreshes caused it.
- **A small note in the tab.** It holds the video's id, your place and the number of refreshes. YouTube's page could change it, or delete it.
- **The cover, and the joke on it.** Your own jokes included.

It can't see your settings, your numbers or your log. Those sit in the browser's own store for extensions.

## What the extension can see

One permission sounds like very little. In fact, anything that runs on YouTube's page can read all of that page.

The code looks at these things:

- The player, the video, the Skip button and the address.
- Where the keyboard is, and whether a text box is empty.
- How far you've scrolled, and whether picture in picture is on.
- Your queue, and whether shuffle or loop is on.
- YouTube's own note of whether you'd muted the sound.
- Whether you're in full screen, whether the tab is in view, and that you've just used a key or the mouse. Never which key.

You don't have to take our word for it. The code is all here to read.

## Who could cause trouble

| Who | How | What would happen | What stops it |
|---|---|---|---|
| A nasty version of YouTube's page | It fakes an ad, or wipes the note in the tab | Extra refreshes. Annoying, but nothing leaves your computer | Limits on what the note may say. A page that wipes it every time could still keep the refreshes going |
| YouTube, with no bad intent | It changes its page | Ads aren't spotted, and nothing says so | All that we know about the page is in one file, ready to mend |
| Another extension | It works on the same page | They could trip over each other. One that means harm could hold up the counting and the log for a couple of seconds at a time | The dodging doesn't wait for either. We haven't tried it beside an ad blocker |
| Somebody who sends you a set of jokes | They hide something in the file | At worst, a rude line on your video | It's only ever shown as plain text, and most hidden characters are refused |
| Somebody who offers you a doctored copy | They change the code and pass it on | Bad. It could read your YouTube page without asking for anything new | Download it from here only, and [check that it's the real one](../SECURITY.md#is-your-copy-the-real-one) |
| Us | We make a mistake | It depends on the mistake | More than 1,800 tests, reviews, and now you |

## Promises we keep

- It asks for one permission, `storage`, and runs on www.youtube.com only.
- It stores no titles, no links and no video ids outside the open tab. [Privacy](privacy.md) has the whole list.
- It sends nothing off your computer by itself. The share buttons do nothing until you press them. Then they open another site with your number in the address, and a joke if you added one. The browser also stops the popup, Settings and the welcome page from contacting any server on their own.
- What you type is never kept. It only checks whether the box is empty.

## Promises nobody could keep

- **"YouTube can't tell."** It can.
- **"YouTube won't mind."** We don't know.
- **"It'll always work."** It'll work until YouTube changes something.
- **"The sound always comes back."** If a tab stays muted by us for more than an hour, say while the computer sleeps, you may have to switch the sound on yourself.
- **"Remove it and it's gone at once."** In a tab that's already open, the old script carries on until you reload.

Found something we've missed? [SECURITY.md](../SECURITY.md) says how to tell us.
