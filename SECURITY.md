# Security

## Found something?

Can you make it leak, hang a tab, or do something it promises not to? Please use "Report a vulnerability" under this repository's Security tab. That keeps it private until it's fixed.

If you can't see that button, open an issue that says only that you've found something. Leave out the details, and we'll take it from there.

Only the newest version gets fixes.

## What it can touch

It asks for the `storage` permission and runs on `https://www.youtube.com/*`. That still means it can read and change the whole YouTube page you're on.

It sends nothing off your computer by itself. The share buttons do nothing until you press them. Then they open another site with your number in the address, and a joke if you added one. The browser also stops the popup, Settings and the welcome page from contacting any server on their own.

For the script on YouTube's page there's no such lock. There, you only have the code to go on, so we haven't squeezed or scrambled it.

## Is your copy the real one?

Every download has a long number, called a checksum, in `SHA256SUMS.txt` on the releases page. Work out the number for your copy, and see if they match.

Open a command window (Terminal on a Mac or Linux) in the folder that holds the zip. Put the zip's real name where it says `the-file.zip`.

- **On Windows**, run `certutil -hashfile the-file.zip SHA256`.
- **On a Mac**, run `shasum -a 256 the-file.zip`.
- **On Linux**, run `sha256sum the-file.zip`.

Or build it yourself from the code.

## The longer version

[What could go wrong, and who could do it](docs/threat-model.md) covers what YouTube can see, and which promises nobody could keep.
